import {
  EmbedBuilder,
  PermissionFlagsBits,
  type Message,
} from "discord.js";
import {
  getGuildAuditLogConfig,
  getGuildAutoModConfig,
} from "../state.js";
import { recordModerationEvent } from "./moderationHistory.js";

const INVITE_URL_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\/([A-Za-z0-9-]{2,32})/gi;

const SPAM_ALERT_COOLDOWN_MS = 10_000;
const WARNING_AUTO_DELETE_MS = 10_000;

const userMessageTimestamps = new Map<string, number[]>();
const userSpamCooldown = new Map<string, number>();

export function extractDiscordInviteCodes(content: string): string[] {
  const codes = new Set<string>();
  INVITE_URL_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INVITE_URL_REGEX.exec(content)) !== null) {
    if (match[1]) codes.add(match[1]);
  }
  return [...codes];
}

export function recordAndCheckSpam(
  guildId: string,
  userId: string,
  nowMs: number,
  maxMessages: number,
  windowSec: number,
): boolean {
  const key = `${guildId}:${userId}`;
  const windowMs = windowSec * 1000;
  const prev = userMessageTimestamps.get(key) ?? [];
  const recent = prev.filter((ts) => nowMs - ts <= windowMs);
  recent.push(nowMs);
  userMessageTimestamps.set(key, recent);

  if (recent.length < maxMessages) {
    return false;
  }

  const lastAlert = userSpamCooldown.get(key) ?? 0;
  if (nowMs - lastAlert < SPAM_ALERT_COOLDOWN_MS) {
    return false;
  }
  userSpamCooldown.set(key, nowMs);
  // 発火後はウィンドウをクリアして連続誤爆を防ぐ
  userMessageTimestamps.set(key, []);
  return true;
}

export function resetSpamTrackerForTest(guildId: string, userId: string): void {
  const key = `${guildId}:${userId}`;
  userMessageTimestamps.delete(key);
  userSpamCooldown.delete(key);
}

export function pruneAutoModTrackers(
  nowMs = Date.now(),
  maxWindowMs = 5 * 60_000,
): number {
  let removed = 0;
  for (const [key, lastAlert] of userSpamCooldown) {
    if (nowMs - lastAlert >= SPAM_ALERT_COOLDOWN_MS) {
      userSpamCooldown.delete(key);
      removed++;
    }
  }
  for (const [key, timestamps] of userMessageTimestamps) {
    const recent = timestamps.filter((ts) => nowMs - ts <= maxWindowMs);
    if (recent.length === 0) {
      userMessageTimestamps.delete(key);
      removed++;
    } else if (recent.length !== timestamps.length) {
      userMessageTimestamps.set(key, recent);
    }
  }
  return removed;
}

async function sendAutoModAuditLog(
  message: Message,
  reasonLabel: string,
  deleted: boolean,
): Promise<void> {
  if (!message.guildId) return;
  const auditCfg = getGuildAuditLogConfig(message.guildId);
  if (!auditCfg) return;

  try {
    const logChannel = await message.client.channels.fetch(auditCfg.logChannelId);
    if (!logChannel || !logChannel.isTextBased() || !("send" in logChannel)) {
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(0xd93025)
      .setTitle(`🚫 AutoMod 検知：${reasonLabel}`)
      .addFields(
        {
          name: "対象ユーザー",
          value: `<@${message.author.id}> (${message.author.tag})`,
          inline: true,
        },
        { name: "チャンネル", value: `<#${message.channelId}>`, inline: true },
        {
          name: "対応",
          value: deleted ? "メッセージ自動削除＋警告" : "警告のみ",
          inline: true,
        },
        {
          name: "該当メッセージ",
          value: message.content?.trim().slice(0, 1000) || "_（本文なし）_",
        },
      )
      .setFooter({ text: `Message ID: ${message.id}` })
      .setTimestamp();

    await logChannel.send({
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error("[AutoMod] 監査ログ送信エラー:", error);
  }
}

export async function handleAutoModMessage(message: Message): Promise<boolean> {
  if (!message.guild || !message.guildId) return false;
  if (message.author.bot) return false;

  const cfg = getGuildAutoModConfig(message.guildId);
  if (!cfg) return false;

  // 管理者・メッセージ管理権限を持つモデレーターは除外
  if (
    message.member?.permissions.has(PermissionFlagsBits.Administrator) ||
    message.member?.permissions.has(PermissionFlagsBits.ManageMessages)
  ) {
    return false;
  }

  let violation: { kind: "invite" | "spam"; label: string; warning: string } | null =
    null;

  if (cfg.blockInvites && message.content) {
    const codes = extractDiscordInviteCodes(message.content);
    if (codes.length > 0) {
      let isExternal = true;
      try {
        const guildInvites = await message.guild.invites.fetch();
        const ownCodes = new Set(guildInvites.map((inv) => inv.code));
        isExternal = codes.some((c) => !ownCodes.has(c));
      } catch {
        // 招待一覧の閲覧権限がない場合は全招待リンクを外部扱いとする
        isExternal = true;
      }

      if (isExternal) {
        violation = {
          kind: "invite",
          label: "外部 Discord 招待リンク",
          warning: `🚫 <@${message.author.id}> 外部 Discord サーバーへの招待リンク投稿は禁止されています。`,
        };
      }
    }
  }

  if (
    !violation &&
    cfg.blockSpam &&
    recordAndCheckSpam(
      message.guildId,
      message.author.id,
      Date.now(),
      cfg.spamMaxMessages,
      cfg.spamWindowSec,
    )
  ) {
    violation = {
      kind: "spam",
      label: `短時間連投スパム（${cfg.spamWindowSec}秒以内に${cfg.spamMaxMessages}件）`,
      warning: `🚫 <@${message.author.id}> 短時間での連続投稿（スパム）が検知されました。少し間隔をあけて投稿してください。`,
    };
  }

  if (!violation) return false;

  let deleted = false;
  if (cfg.deleteOffending && message.deletable) {
    try {
      await message.delete();
      deleted = true;
    } catch (error) {
      console.error("[AutoMod] メッセージ削除エラー:", error);
    }
  }

  if ("send" in message.channel) {
    try {
      const warnMsg = await message.channel.send({
        content: violation.warning,
      });
      setTimeout(() => {
        void warnMsg.delete().catch(() => {});
      }, WARNING_AUTO_DELETE_MS).unref();
    } catch (error) {
      console.error("[AutoMod] 警告送信エラー:", error);
    }
  }

  recordModerationEvent({
    kind: violation.kind === "invite" ? "automod_invite" : "automod_spam",
    guildId: message.guildId,
    guildName: message.guild.name,
    channelId: message.channelId,
    userId: message.author.id,
    userName: message.author.tag,
    action: deleted ? "自動削除＋警告" : "警告のみ",
    detail: message.content?.trim() || violation.label,
  });

  await sendAutoModAuditLog(message, violation.label, deleted);
  return true;
}
