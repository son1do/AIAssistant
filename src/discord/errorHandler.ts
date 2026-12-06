import { EmbedBuilder, Events, Team, type Client } from "discord.js";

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
}

export function installGlobalErrorHandlers(
  client: Client,
  options: GlobalErrorHandlerOptions = {},
): void {
  const rateLimiter = new ErrorNotifyRateLimiter();
  const secrets = (options.secrets ?? []).filter((s) => s.length >= 6);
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

  process.on("unhandledRejection", (reason) => {
    const details = formatErrorDetails(reason, secrets);
    console.error(
      `[GlobalError][unhandledRejection] ${details.name}: ${details.message}`,
      details.stack ?? "",
    );
    void notifyOwner("unhandledRejection", reason);
  });

  process.on("uncaughtException", (error, origin) => {
    const details = formatErrorDetails(error, secrets);
    console.error(
      `[GlobalError][${origin || "uncaughtException"}] ${details.name}: ${details.message}`,
      details.stack ?? "",
    );
    void notifyOwner(origin || "uncaughtException", error);
  });

  client.on(Events.Error, (error) => {
    const details = formatErrorDetails(error, secrets);
    console.error(
      `[GlobalError][DiscordClientError] ${details.name}: ${details.message}`,
      details.stack ?? "",
    );
    void notifyOwner("DiscordClientError", error);
  });

  client.on(Events.ShardError, (error, shardId) => {
    const details = formatErrorDetails(error, secrets);
    console.error(
      `[GlobalError][ShardError#${shardId}] ${details.name}: ${details.message}`,
      details.stack ?? "",
    );
    void notifyOwner(`ShardError#${shardId}`, error);
  });
}
