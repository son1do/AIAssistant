const STREAM_UPDATE_INTERVAL_MS = 1000;
const STREAM_PREVIEW_LIMIT = 1980;

export function getErrorStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

/**
 * Gemini API の 429 エラー文字列から待ち時間（秒）を抽出する
 */
export function parseRetryDelaySeconds(error: unknown): number | undefined {
  const message = error instanceof Error ? error.message : String(error);

  // JSON 内の "retryDelay":"20588s" 形式
  const retryDelayMatch = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (retryDelayMatch) {
    return Math.ceil(Number(retryDelayMatch[1]));
  }

  // "Please retry in 5h43m8.86s." / "Please retry in 45.2s." 形式
  const humanMatch = message.match(
    /Please retry in (?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s/i,
  );
  if (humanMatch) {
    const hours = Number(humanMatch[1] || 0);
    const minutes = Number(humanMatch[2] || 0);
    const seconds = Number(humanMatch[3] || 0);
    return Math.ceil(hours * 3600 + minutes * 60 + seconds);
  }

  return undefined;
}

export function isLongQuotaLimit(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (/limit:\s*0/i.test(message) || /PerDay/i.test(message)) {
    return true;
  }
  const delaySec = parseRetryDelaySeconds(error);
  return delaySec !== undefined && delaySec >= 60;
}

function formatDurationJa(totalSeconds: number): string {
  if (totalSeconds < 60) {
    return `約 ${totalSeconds} 秒`;
  }
  const totalMinutes = Math.ceil(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `約 ${totalMinutes} 分`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `約 ${hours} 時間 ${minutes} 分` : `約 ${hours} 時間`;
}

export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "GeminiApiDisabledError") {
    const reason =
      "reason" in error && typeof (error as { reason?: unknown }).reason === "string"
        ? (error as { reason: string }).reason.trim()
        : "";
    const reasonText = reason ? `（理由: ${reason}）` : "";
    return `⏸️ 現在 Gemini API（課金が発生する AI 機能）は管理者によって停止されています${reasonText}。再開するには管理者が \`/gemini on\` を実行してください。`;
  }

  if (error instanceof Error && error.name === "AbortError") {
    return "Gemini API の応答がタイムアウトしました。少し時間を置いてもう一度お試しください。";
  }

  const status = getErrorStatus(error);
  if (status === 503) {
    return "現在 Gemini API が混雑しています。少し時間を置いてもう一度お試しください。";
  }

  if (status === 429) {
    const rawMessage = error instanceof Error ? error.message : String(error);
    if (/limit:\s*0/i.test(rawMessage)) {
      return "このモデルは無料枠の上限が 0 回のため利用できません。課金設定を有効にするか、別のモデルを指定してください。";
    }

    const delaySec = parseRetryDelaySeconds(error);
    const isDaily = /PerDay/i.test(rawMessage);
    const limitKind = isDaily
      ? "1日のリクエスト上限"
      : "API のリクエスト上限";

    if (delaySec !== undefined) {
      return `${limitKind}に達しました（**${formatDurationJa(delaySec)}後**に回復見込み）。しばらく時間を置いてお試しください。`;
    }
    return `${limitKind}に達しました。少し時間を置いてもう一度お試しください。`;
  }

  return "エラーが発生しました。しばらくしてからもう一度お試しください。";
}

function formatStreamPreview(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "考え中… ▍";
  if (trimmed.length <= STREAM_PREVIEW_LIMIT) {
    return `${trimmed} ▍`;
  }
  return `${trimmed.slice(0, STREAM_PREVIEW_LIMIT)}\n…（生成中 ▍）`;
}

export function createStreamUpdater(
  updateFn: (content: string) => Promise<unknown>,
) {
  let latestText = "";
  let lastSentPreview = "";
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> = Promise.resolve();

  const flush = () => {
    timer = null;
    if (stopped) return;
    const preview = formatStreamPreview(latestText);
    if (preview === lastSentPreview) return;
    lastSentPreview = preview;
    inFlight = inFlight.then(async () => {
      if (stopped) return;
      try {
        await updateFn(preview);
      } catch (error) {
        console.warn("[Stream] メッセージ更新スキップ:", error);
      }
    });
  };

  return {
    push(text: string) {
      if (stopped) return;
      latestText = text;
      if (!lastSentPreview) {
        // 最初のチャンクはすぐ表示
        flush();
        return;
      }
      if (!timer) {
        timer = setTimeout(flush, STREAM_UPDATE_INTERVAL_MS);
      }
    },
    async stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await inFlight;
    },
  };
}
