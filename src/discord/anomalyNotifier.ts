import fs from "node:fs";
import path from "node:path";
import { type Client, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { dispatchExternalWebhookEvent } from "./externalWebhookHub.js";
import { readRecentLogLines, subscribeLogLine } from "../logger.js";
import { STATE_FILE_PATH } from "../state/persistence.js";

export interface AnomalyAlertConfig {
  enabled: boolean;
  channelId: string | null;
  notifyOwnerDm: boolean;
  notifyOnStartup: boolean;
  errorSpikeThreshold: number; // 5分間のエラー件数しきい値
  reconnectThreshold: number; // 5分間の再接続回数しきい値
}

const DEFAULT_CONFIG: AnomalyAlertConfig = {
  enabled: true,
  channelId: process.env.ADMIN_ALERT_CHANNEL_ID?.trim() || null,
  notifyOwnerDm: true,
  notifyOnStartup: true,
  errorSpikeThreshold: 5,
  reconnectThreshold: 3,
};

let cachedConfig: AnomalyAlertConfig | null = null;
let cachedPath = "";
let boundClient: Client | null = null;
let unsubLog: (() => void) | null = null;

const errorTimestamps: number[] = [];
const reconnectTimestamps: number[] = [];
const lastNotifiedAt = new Map<string, number>();

const WINDOW_MS = 5 * 60 * 1000; // 5分ウィンドウ
const COOLDOWN_MS = 15 * 60 * 1000; // 同一種別は15分クールダウン

function getConfigPath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "anomaly-alert.json");
}

export function getAnomalyAlertConfig(): AnomalyAlertConfig {
  const filePath = getConfigPath();
  if (cachedConfig && cachedPath === filePath) return { ...cachedConfig };
  cachedPath = filePath;
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, "utf8"),
      ) as Partial<AnomalyAlertConfig>;
      cachedConfig = {
        ...DEFAULT_CONFIG,
        ...parsed,
        errorSpikeThreshold: Math.max(
          2,
          Math.min(50, Number(parsed.errorSpikeThreshold ?? 5)),
        ),
        reconnectThreshold: Math.max(
          2,
          Math.min(20, Number(parsed.reconnectThreshold ?? 3)),
        ),
      };
      return { ...cachedConfig };
    }
  } catch {
    // ignore corrupt file
  }
  cachedConfig = { ...DEFAULT_CONFIG };
  return { ...cachedConfig };
}

export function updateAnomalyAlertConfig(
  patch: Partial<AnomalyAlertConfig>,
): AnomalyAlertConfig {
  const cur = getAnomalyAlertConfig();
  const next: AnomalyAlertConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    channelId:
      patch.channelId === undefined
        ? cur.channelId
        : patch.channelId?.trim() || null,
    notifyOwnerDm:
      typeof patch.notifyOwnerDm === "boolean"
        ? patch.notifyOwnerDm
        : cur.notifyOwnerDm,
    notifyOnStartup:
      typeof patch.notifyOnStartup === "boolean"
        ? patch.notifyOnStartup
        : cur.notifyOnStartup,
    errorSpikeThreshold:
      typeof patch.errorSpikeThreshold === "number" &&
      Number.isFinite(patch.errorSpikeThreshold)
        ? Math.max(2, Math.min(50, Math.round(patch.errorSpikeThreshold)))
        : cur.errorSpikeThreshold,
    reconnectThreshold:
      typeof patch.reconnectThreshold === "number" &&
      Number.isFinite(patch.reconnectThreshold)
        ? Math.max(2, Math.min(20, Math.round(patch.reconnectThreshold)))
        : cur.reconnectThreshold,
  };
  const filePath = getConfigPath();
  cachedPath = filePath;
  cachedConfig = next;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore disk errors
  }
  return { ...next };
}

function getRecentLogSnippet(limit = 10): string {
  try {
    const res = readRecentLogLines({ level: "WARN", limit });
    if (!res.lines.length) return "(直近の WARN/ERROR ログはありません)";
    return res.lines
      .slice(-limit)
      .join("\n")
      .slice(0, 950);
  } catch {
    return "(ログ取得失敗)";
  }
}

export async function dispatchAdminAnomalyAlert(
  client: Client,
  input: {
    kind: "startup" | "error_spike" | "reconnect_loop" | "test";
    title: string;
    description: string;
    color?: number;
    includeLogs?: boolean;
  },
): Promise<{ sentChannel: boolean; sentDm: boolean }> {
  const cfg = getAnomalyAlertConfig();
  if (!cfg.enabled && input.kind !== "test") {
    return { sentChannel: false, sentDm: false };
  }
  if (input.kind !== "test" && input.kind !== "startup") {
    const prev = lastNotifiedAt.get(input.kind) ?? 0;
    if (Date.now() - prev < COOLDOWN_MS) {
      return { sentChannel: false, sentDm: false };
    }
    lastNotifiedAt.set(input.kind, Date.now());
  }

  void dispatchExternalWebhookEvent("anomaly", {
    title: input.title,
    message: input.description,
    severity: input.kind === "startup" || input.kind === "test" ? "info" : "error",
    meta: { anomalyKind: input.kind },
  });

  const embed = new EmbedBuilder()
    .setColor(input.color ?? (input.kind === "startup" ? 0x22c55e : 0xef4444))
    .setTitle(input.title)
    .setDescription(input.description)
    .setTimestamp();

  if (input.includeLogs !== false) {
    const logs = getRecentLogSnippet(10);
    embed.addFields({
      name: "🪵 直近のログ (WARN/ERROR)",
      value: `\`\`\`\n${logs}\n\`\`\``,
    });
  }

  let sentChannel = false;
  let sentDm = false;

  if (cfg.channelId) {
    try {
      const ch = await client.channels.fetch(cfg.channelId);
      if (ch?.isTextBased() && "send" in ch) {
        await ch.send({ embeds: [embed] });
        sentChannel = true;
      }
    } catch {
      // ignore channel delivery errors
    }
  }

  if (cfg.notifyOwnerDm) {
    try {
      let ownerId = config.botOwnerId;
      if (!ownerId && client.application) {
        await client.application.fetch().catch(() => null);
        const owner = client.application.owner;
        if (owner && "id" in owner) {
          ownerId = owner.id;
        }
      }
      if (ownerId) {
        const user = await client.users.fetch(ownerId);
        await user.send({ embeds: [embed] });
        sentDm = true;
      }
    } catch {
      // ignore DM failure
    }
  }

  return { sentChannel, sentDm };
}

export function evaluateErrorSpike(
  nowMs = Date.now(),
  threshold = getAnomalyAlertConfig().errorSpikeThreshold,
): { spiked: boolean; count: number } {
  errorTimestamps.push(nowMs);
  const cutoff = nowMs - WINDOW_MS;
  while (errorTimestamps.length > 0 && errorTimestamps[0] < cutoff) {
    errorTimestamps.shift();
  }
  return {
    spiked: errorTimestamps.length >= threshold,
    count: errorTimestamps.length,
  };
}

export function evaluateReconnectLoop(
  nowMs = Date.now(),
  threshold = getAnomalyAlertConfig().reconnectThreshold,
): { looped: boolean; count: number } {
  reconnectTimestamps.push(nowMs);
  const cutoff = nowMs - WINDOW_MS;
  while (reconnectTimestamps.length > 0 && reconnectTimestamps[0] < cutoff) {
    reconnectTimestamps.shift();
  }
  return {
    looped: reconnectTimestamps.length >= threshold,
    count: reconnectTimestamps.length,
  };
}

export function attachAnomalyNotifier(client: Client): void {
  boundClient = client;
  if (unsubLog) unsubLog();
  unsubLog = subscribeLogLine((ev) => {
    if (ev.level !== "ERROR" || !boundClient) return;
    const { spiked, count } = evaluateErrorSpike();
    if (spiked) {
      void dispatchAdminAnomalyAlert(boundClient, {
        kind: "error_spike",
        title: "🚨 エラー急増を検知しました",
        description: `直近 5 分間で **${count} 件** のエラーログが記録されました。\n最新: \`${ev.line.slice(0, 180)}\``,
        color: 0xef4444,
        includeLogs: true,
      });
    }
  });

  client.on("shardReconnecting", (shardId) => {
    const { looped, count } = evaluateReconnectLoop();
    if (looped && boundClient) {
      void dispatchAdminAnomalyAlert(boundClient, {
        kind: "reconnect_loop",
        title: "⚠️ Discord 再接続ループを検知",
        description: `Shard #${shardId} で直近 5 分間に **${count} 回** の再接続が発生しています。ネットワークまたは Discord API の障害を確認してください。`,
        color: 0xf59e0b,
        includeLogs: true,
      });
    }
  });
}

export async function notifyBotStartupIfEnabled(client: Client): Promise<void> {
  const cfg = getAnomalyAlertConfig();
  if (!cfg.enabled || !cfg.notifyOnStartup) return;
  await dispatchAdminAnomalyAlert(client, {
    kind: "startup",
    title: "🟢 Bot が起動・再起動しました",
    description: [
      `• **Bot**: ${client.user?.tag ?? "Unknown"}`,
      `• **参加サーバー**: ${client.guilds.cache.size} サーバー`,
      `• **Node.js**: ${process.version} (PID: ${process.pid})`,
    ].join("\n"),
    color: 0x22c55e,
    includeLogs: false,
  });
}

export function getAnomalyStats() {
  const cutoff = Date.now() - WINDOW_MS;
  return {
    recentErrors5m: errorTimestamps.filter((t) => t >= cutoff).length,
    recentReconnects5m: reconnectTimestamps.filter((t) => t >= cutoff).length,
    config: getAnomalyAlertConfig(),
  };
}

export function resetAnomalyNotifierForTests(): void {
  errorTimestamps.length = 0;
  reconnectTimestamps.length = 0;
  lastNotifiedAt.clear();
  cachedConfig = null;
  cachedPath = "";
}
