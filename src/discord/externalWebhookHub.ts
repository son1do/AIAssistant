import crypto from "node:crypto";
import {
  getAllExternalWebhooks,
  getExternalWebhook,
  recordExternalWebhookDelivery,
  type ExternalWebhookEventKind,
  type ExternalWebhookFormat,
  type ExternalWebhookTarget,
} from "../state.js";

export interface ExternalWebhookPayloadInput {
  title: string;
  message: string;
  severity?: "info" | "warn" | "error";
  meta?: Record<string, unknown>;
}

export function maskWebhookUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const path = u.pathname;
    const maskedPath =
      path.length <= 12
        ? `${path.slice(0, 4)}****`
        : `${path.slice(0, 10)}...${path.slice(-4)}`;
    return `${u.protocol}//${u.host}${maskedPath}`;
  } catch {
    return rawUrl.slice(0, 18) + "...";
  }
}

export function signWebhookPayload(secret: string, bodyText: string): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(bodyText, "utf8")
    .digest("hex");
  return `sha256=${digest}`;
}

export function buildExternalWebhookPayload(
  format: ExternalWebhookFormat,
  eventKind: ExternalWebhookEventKind,
  input: ExternalWebhookPayloadInput,
  nowMs = Date.now(),
): Record<string, unknown> {
  const severity = input.severity ?? (eventKind === "error" || eventKind === "anomaly" ? "error" : eventKind === "budget" || eventKind === "breaker" ? "warn" : "info");
  const iso = new Date(nowMs).toISOString();

  if (format === "slack") {
    return {
      text: `*${input.title}*\n${input.message}`,
      blocks: [
        {
          type: "header",
          text: {
            type: "plain_text",
            text: input.title.slice(0, 140),
          },
        },
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: input.message.slice(0, 2800),
          },
        },
        {
          type: "context",
          elements: [
            {
              type: "mrkdwn",
              text: `Event: \`${eventKind}\` | Severity: \`${severity}\` | ${iso}`,
            },
          ],
        },
      ],
    };
  }

  if (format === "discord") {
    const color =
      severity === "error" ? 0xef4444 : severity === "warn" ? 0xf59e0b : 0x3b82f6;
    return {
      content: `**[${eventKind.toUpperCase()}]** ${input.title}`,
      embeds: [
        {
          title: input.title.slice(0, 240),
          description: input.message.slice(0, 3800),
          color,
          timestamp: iso,
          footer: { text: `Discord Gemini Bot Webhook Hub (${eventKind})` },
        },
      ],
    };
  }

  return {
    source: "discord-gemini-bot",
    event: eventKind,
    severity,
    title: input.title,
    message: input.message,
    timestamp: iso,
    ts: nowMs,
    ...(input.meta ? { meta: input.meta } : {}),
  };
}

async function deliverSingleWebhook(
  target: ExternalWebhookTarget,
  eventKind: ExternalWebhookEventKind,
  input: ExternalWebhookPayloadInput,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string; ok: boolean; status?: number; error?: string }> {
  const bodyObj = buildExternalWebhookPayload(target.format, eventKind, input);
  const bodyText = JSON.stringify(bodyObj);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "DiscordGeminiBot-WebhookHub/1.0",
    "X-Webhook-Event": eventKind,
  };
  if (target.secret) {
    headers["X-Webhook-Signature"] = signWebhookPayload(target.secret, bodyText);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchFn(target.url, {
      method: "POST",
      headers,
      body: bodyText,
      signal: controller.signal,
    });
    const ok = res.ok;
    recordExternalWebhookDelivery(target.id, {
      ok,
      status: res.status,
      error: ok ? undefined : `HTTP ${res.status}`,
    });
    return {
      id: target.id,
      ok,
      status: res.status,
      error: ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    recordExternalWebhookDelivery(target.id, {
      ok: false,
      error: errMsg,
    });
    return { id: target.id, ok: false, error: errMsg };
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchExternalWebhookEvent(
  eventKind: ExternalWebhookEventKind,
  input: ExternalWebhookPayloadInput,
  options?: { fetchFn?: typeof fetch },
): Promise<{ attempted: number; delivered: number; failed: number }> {
  const targets = getAllExternalWebhooks().filter(
    (w) => w.enabled && (eventKind === "test" || w.events.includes(eventKind)),
  );
  if (targets.length === 0) {
    return { attempted: 0, delivered: 0, failed: 0 };
  }
  const results = await Promise.all(
    targets.map((t) =>
      deliverSingleWebhook(t, eventKind, input, options?.fetchFn ?? fetch),
    ),
  );
  const delivered = results.filter((r) => r.ok).length;
  return {
    attempted: targets.length,
    delivered,
    failed: targets.length - delivered,
  };
}

export async function sendExternalWebhookTest(
  id: string,
  options?: { fetchFn?: typeof fetch },
): Promise<{ ok: boolean; status?: number; error?: string; notFound?: boolean }> {
  const target = getExternalWebhook(id);
  if (!target) {
    return { ok: false, notFound: true, error: "Webhook が見つかりません" };
  }
  const res = await deliverSingleWebhook(
    target,
    "test",
    {
      title: "🧪 外部 Webhook 転送ハブ テスト送信",
      message: `ターゲット「${target.name}」への JSON 転送疎通テストです。`,
      severity: "info",
      meta: { targetId: target.id, format: target.format },
    },
    options?.fetchFn ?? fetch,
  );
  return { ok: res.ok, status: res.status, error: res.error };
}
