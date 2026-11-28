const STREAM_UPDATE_INTERVAL_MS = 1000;
const STREAM_PREVIEW_LIMIT = 1980;

export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "AbortError") {
    return "Gemini API の応答がタイムアウトしました。少し時間を置いてもう一度お試しください。";
  }
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;

  if (status === 503) {
    return "現在 Gemini API が混雑しています。少し時間を置いてもう一度お試しください。";
  }
  if (status === 429) {
    return "API のリクエスト上限に達しました。少し時間を置いてもう一度お試しください。";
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
