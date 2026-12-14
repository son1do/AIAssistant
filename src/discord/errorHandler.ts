import fs from "node:fs";
import path from "node:path";
import { EmbedBuilder, Events, Team, type Client } from "discord.js";

const DEFAULT_CRASH_LOG_PATH = path.resolve(
  process.cwd(),
  "data",
  "crash-reports.jsonl",
);
const MAX_CRASH_LOG_BYTES = 1024 * 1024; // 1MB

export interface CrashLogEntry {
  timestamp: string;
  pid: number;
  source: string;
  name: string;
  message: string;
  stack?: string;
}

/**
 * 未捕捉エラーを data/crash-reports.jsonl へ追記保存する（1MB 超過時は自動ローテート）。
 */
export function appendCrashLog(
  source: string,
  details: FormattedError,
  logPath = DEFAULT_CRASH_LOG_PATH,
): boolean {
  try {
    const dir = path.dirname(logPath);
    fs.mkdirSync(dir, { recursive: true });
    try {
      const st = fs.statSync(logPath);
      if (st.size >= MAX_CRASH_LOG_BYTES) {
        fs.renameSync(logPath, `${logPath}.prev`);
      }
    } catch {}
    const entry: CrashLogEntry = {
      timestamp: new Date().toISOString(),
      pid: process.pid,
      source,
      name: details.name,
      message: details.message.slice(0, 2000),
      ...(details.stack ? { stack: details.stack.slice(0, 4000) } : {}),
    };
    fs.appendFileSync(logPath, `${JSON.stringify(entry)}\n`, "utf8");
    return true;
  } catch {
    return false;
  }
}

/**
 * 短時間に致命的エラーが連続発生したか判定し、再起動ラッパーへ委ねるタイミングを検知する。
 */
export class FatalErrorStormGuard {
  private readonly timestamps: number[] = [];

  constructor(
    private readonly threshold = 5,
    private readonly windowMs = 60_000,
  ) {}

  recordAndShouldExit(now = Date.now()): boolean {
    while (
      this.timestamps.length > 0 &&
      now - this.timestamps[0] >= this.windowMs
    ) {
      this.timestamps.shift();
    }
    this.timestamps.push(now);
    return this.timestamps.length >= this.threshold;
  }
}

const TRANSIENT_GATEWAY_ERROR_PATTERNS = [
  /Unexpected server response:\s*(50[234]|52\d)\b/i,
  /\b(ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPIPE)\b/i,
  /socket hang up/i,
  /WebSocket was closed before the connection was established/i,
  /Opening handshake has timed out/i,
];

/**
 * Discord Gateway 側の一時的な 502/503/504 やネットワーク瞬断（discord.js が自動再接続する対象）かを判定する。
 */
export function isTransientDiscordGatewayError(error: unknown): boolean {
  const parts: string[] = [];
  if (error instanceof Error) {
    parts.push(error.message);
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" || typeof code === "number") {
      parts.push(String(code));
    }
  } else if (typeof error === "string") {
    parts.push(error);
  }
  const combined = parts.join(" ");
  if (!combined) return false;
  return TRANSIENT_GATEWAY_ERROR_PATTERNS.some((re) => re.test(combined));
}

export interface FormattedError {
  name: string;
  message: string;
  stack?: string;
}

export function sanitizeErrorText(text: string, secrets: string[] = []): string {
  let result = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      result = result.split(secret).join("[REDACTED]");
    }
  }
  return result;
}

export function formatErrorDetails(
  error: unknown,
  secrets: string[] = [],
): FormattedError {
  if (error instanceof Error) {
    return {
      name: error.name || "Error",
      message: sanitizeErrorText(error.message || "(メッセージなし)", secrets),
      stack: error.stack ? sanitizeErrorText(error.stack, secrets) : undefined,
    };
  }
  if (typeof error === "string") {
    return {
      name: "Error",
      message: sanitizeErrorText(error, secrets),
    };
  }
  try {
    return {
      name: "UnknownError",
      message: sanitizeErrorText(JSON.stringify(error), secrets),
    };
  } catch {
    return {
      name: "UnknownError",
      message: sanitizeErrorText(String(error), secrets),
    };
  }
}

export class ErrorNotifyRateLimiter {
  private readonly lastSentByKey = new Map<string, number>();
  private readonly recentTimestamps: number[] = [];

  constructor(
    private readonly dedupeWindowMs = 60_000,
    private readonly maxPerWindow = 3,
    private readonly windowMs = 60_000,
  ) {}

  shouldNotify(key: string, now = Date.now()): boolean {
    const prev = this.lastSentByKey.get(key);
    if (prev !== undefined && now - prev < this.dedupeWindowMs) {
      return false;
    }

    while (
      this.recentTimestamps.length > 0 &&
      now - this.recentTimestamps[0] >= this.windowMs
    ) {
      this.recentTimestamps.shift();
    }

    if (this.recentTimestamps.length >= this.maxPerWindow) {
      return false;
    }

    this.lastSentByKey.set(key, now);
    this.recentTimestamps.push(now);

    if (this.lastSentByKey.size > 100) {
      for (const [k, ts] of this.lastSentByKey) {
        if (now - ts >= this.dedupeWindowMs) {
          this.lastSentByKey.delete(k);
        }
      }
    }

    return true;
  }
}

export function buildErrorNotifyEmbed(
  source: string,
  details: FormattedError,
): EmbedBuilder {
  const stackSnippet = details.stack
    ? details.stack.slice(0, 950)
    : undefined;

  const embed = new EmbedBuilder()
    .setColor(0xe53935)
    .setTitle(`🚨 Bot 重大エラー検知 (${source})`)
    .addFields(
      {
        name: "種別",
        value: `\`${details.name.slice(0, 100)}\``,
        inline: true,
      },
      {
        name: "プロセス PID",
        value: `\`${process.pid}\``,
        inline: true,
      },
      {
        name: "エラー内容",
        value: `\`\`\`\n${details.message.slice(0, 980)}\n\`\`\``,
      },
    )
    .setFooter({
      text: "プロセスは自動継続中です（同一エラーは60秒間まとめられます）",
    })
    .setTimestamp();

  if (stackSnippet) {
    embed.addFields({
      name: "スタックトレース",
      value: `\`\`\`\n${stackSnippet}\n\`\`\``,
    });
  }

  return embed;
}

export interface GlobalErrorHandlerOptions {
  ownerId?: string;
  secrets?: string[];
  crashLogPath?: string;
  exitOnFatalStorm?: boolean;
  onFatalStorm?: () => void;
}

export function installGlobalErrorHandlers(
  client: Client,
  options: GlobalErrorHandlerOptions = {},
): void {
  const rateLimiter = new ErrorNotifyRateLimiter();
  const stormGuard = new FatalErrorStormGuard();
  const secrets = (options.secrets ?? []).filter((s) => s.length >= 6);
  const crashLogPath = options.crashLogPath ?? DEFAULT_CRASH_LOG_PATH;
  const exitOnFatalStorm = options.exitOnFatalStorm !== false;
  let resolvedOwnerId: string | undefined = options.ownerId;
  let ownerFetched = Boolean(resolvedOwnerId);

  async function resolveOwnerId(): Promise<string | undefined> {
    if (resolvedOwnerId) return resolvedOwnerId;
    if (ownerFetched || !client.isReady() || !client.application) {
      return resolvedOwnerId;
    }
    ownerFetched = true;
    try {
      const app = await client.application.fetch();
      if (app.owner instanceof Team) {
        resolvedOwnerId = app.owner.ownerId ?? undefined;
      } else if (app.owner) {
        resolvedOwnerId = app.owner.id;
      }
    } catch {
      // オーナー取得失敗時は無視
    }
    return resolvedOwnerId;
  }

  client.once(Events.ClientReady, () => {
    void resolveOwnerId();
  });

  async function notifyOwner(source: string, error: unknown): Promise<void> {
    const details = formatErrorDetails(error, secrets);
    const key = `${source}:${details.name}:${details.message.slice(0, 120)}`;
    if (!rateLimiter.shouldNotify(key)) {
      return;
    }

    if (!client.isReady()) return;
    const ownerId = await resolveOwnerId();
    if (!ownerId) return;

    try {
      const owner = await client.users.fetch(ownerId);
      const embed = buildErrorNotifyEmbed(source, details);
      await owner.send({ embeds: [embed] });
    } catch (dmError) {
      console.error("[GlobalError] オーナーへの DM 通知に失敗しました:", dmError);
    }
  }

  function recordAndCheckStorm(source: string, details: FormattedError): void {
    appendCrashLog(source, details, crashLogPath);
    if (stormGuard.recordAndShouldExit()) {
      console.error(
        `[GlobalError][SelfHeal] 短時間に未捕捉エラーが連続発生したため安全終了し、ウォッチドッグによる自動再起動へ移行します (source=${source})`,
      );
      if (options.onFatalStorm) {
        options.onFatalStorm();
      } else if (exitOnFatalStorm) {
        setTimeout(() => process.exit(1), 500).unref?.();
      }
    }
  }

  process.on("unhandledRejection", (reason) => {
    const details = formatErrorDetails(reason, secrets);
    console.error(
      `[GlobalError][unhandledRejection] ${details.name}: ${details.message}`,
      details.stack ?? "",
    );
    recordAndCheckStorm("unhandledRejection", details);
    void notifyOwner("unhandledRejection", reason);
  });

  process.on("uncaughtException", (error, origin) => {
    const details = formatErrorDetails(error, secrets);
    const source = origin || "uncaughtException";
    console.error(
      `[GlobalError][${source}] ${details.name}: ${details.message}`,
      details.stack ?? "",
    );
    recordAndCheckStorm(source, details);
    void notifyOwner(source, error);
  });

  client.on(Events.Error, (error) => {
    const details = formatErrorDetails(error, secrets);
    console.error(
      `[GlobalError][DiscordClientError] ${details.name}: ${details.message}`,
      details.stack ?? "",
    );
    appendCrashLog("DiscordClientError", details, crashLogPath);
    void notifyOwner("DiscordClientError", error);
  });

  const transientShardGuard = new FatalErrorStormGuard(3, 5 * 60_000);

  client.on(Events.ShardError, (error, shardId) => {
    const details = formatErrorDetails(error, secrets);
    if (isTransientDiscordGatewayError(error)) {
      console.warn(
        `[GlobalError][ShardError#${shardId}] 一時的な Discord Gateway 接続エラーのため自動再接続を待機します (${details.name}: ${details.message})`,
      );
      if (transientShardGuard.recordAndShouldExit()) {
        appendCrashLog(`ShardError#${shardId}`, details, crashLogPath);
        void notifyOwner(`ShardError#${shardId} (連続発生)`, error);
      }
      return;
    }
    const stackLines = details.stack
      ? details.stack.split("\n").slice(1).join("\n")
      : "";
    console.error(
      `[GlobalError][ShardError#${shardId}] ${details.name}: ${details.message}`,
      stackLines,
    );
    appendCrashLog(`ShardError#${shardId}`, details, crashLogPath);
    void notifyOwner(`ShardError#${shardId}`, error);
  });
}
