import {
  EmbedBuilder,
  type Message,
  type PartialMessage,
} from "discord.js";
import { getGuildAuditLogConfig } from "../state.js";
import { recordModerationEvent } from "./moderationHistory.js";

const MAX_FIELD_CHARS = 1000;

function truncateForField(text: string | null | undefined, fallback: string): string {
  const trimmed = text?.trim();
  if (!trimmed) return fallback;
  if (trimmed.length <= MAX_FIELD_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_FIELD_CHARS - 1)}…`;
}

export interface DeleteAuditPayload {
  messageId: string;
  channelId: string;
  authorId?: string;
  authorTag?: string;
  authorAvatarUrl?: string;
  content?: string | null;
  attachmentNames?: string[];
  isPartial?: boolean;
  deletedAt?: Date;
}

export interface UpdateAuditPayload {
  messageId: string;
  channelId: string;
  messageUrl?: string;
  authorId?: string;
  authorTag?: string;
  authorAvatarUrl?: string;
  beforeContent?: string | null;
  afterContent?: string | null;
  editedAt?: Date;
}

export function shouldSkipAuditUpdate(
  beforeContent: string | null | undefined,
  afterContent: string | null | undefined,
): boolean {
  const before = beforeContent ?? "";
  const after = afterContent ?? "";
  return before === after;
}

export function buildMessageDeleteAuditEmbed(
  data: DeleteAuditPayload,
): EmbedBuilder {
  const authorLabel = data.authorId
    ? `<@${data.authorId}> (${data.authorTag ?? data.authorId})`
    : "不明（キャッシュ外）";

  const contentFallback = data.isPartial
    ? "_（キャッシュ外のメッセージのため本文を取得できませんでした）_"
    : "_（本文なし）_";

  const embed = new EmbedBuilder()
    .setColor(0xe53935)
    .setTitle("🗑️ メッセージ削除ログ")
    .addFields(
      { name: "送信者", value: authorLabel, inline: true },
      { name: "チャンネル", value: `<#${data.channelId}>`, inline: true },
      {
        name: "削除された本文",
        value: truncateForField(data.content, contentFallback),
      },
    )
    .setFooter({ text: `Message ID: ${data.messageId}` })
    .setTimestamp(data.deletedAt ?? new Date());

  if (data.authorAvatarUrl) {
    embed.setThumbnail(data.authorAvatarUrl);
  }

  if (data.attachmentNames && data.attachmentNames.length > 0) {
    embed.addFields({
      name: `📎 添付ファイル (${data.attachmentNames.length}件)`,
      value: truncateForField(
        data.attachmentNames.map((n) => `• ${n}`).join("\n"),
        "-",
      ),
    });
  }

  return embed;
}

export function buildMessageUpdateAuditEmbed(
  data: UpdateAuditPayload,
): EmbedBuilder {
  const authorLabel = data.authorId
    ? `<@${data.authorId}> (${data.authorTag ?? data.authorId})`
    : "不明";

  const embed = new EmbedBuilder()
    .setColor(0xfbbc04)
    .setTitle("✏️ メッセージ編集ログ")
    .addFields(
      { name: "送信者", value: authorLabel, inline: true },
      { name: "チャンネル", value: `<#${data.channelId}>`, inline: true },
      {
        name: "編集前",
        value: truncateForField(
          data.beforeContent,
          "_（キャッシュ外または本文なし）_",
        ),
      },
      {
        name: "編集後",
        value: truncateForField(data.afterContent, "_（本文なし）_"),
      },
    )
    .setFooter({ text: `Message ID: ${data.messageId}` })
    .setTimestamp(data.editedAt ?? new Date());

  if (data.messageUrl) {
    embed.setDescription(`[元のメッセージへジャンプ](${data.messageUrl})`);
  }
  if (data.authorAvatarUrl) {
    embed.setThumbnail(data.authorAvatarUrl);
  }

  return embed;
}

export async function handleMessageDeleteAudit(
  message: Message | PartialMessage,
): Promise<void> {
  if (!message.guildId) return;
  if (message.author?.bot) return;

  const cfg = getGuildAuditLogConfig(message.guildId);
  if (!cfg) return;
  // ログ出力先チャンネル自体の削除は無限ループ防止のため記録しない
  if (message.channelId === cfg.logChannelId) return;

  try {
    const logChannel = await message.client.channels.fetch(cfg.logChannelId);
    if (!logChannel || !logChannel.isTextBased() || !("send" in logChannel)) {
      return;
    }

    const attachmentNames =
      message.attachments && message.attachments.size > 0
        ? [...message.attachments.values()].map(
            (a) => a.name || a.url,
          )
        : undefined;

    const embed = buildMessageDeleteAuditEmbed({
      messageId: message.id,
      channelId: message.channelId,
      authorId: message.author?.id,
      authorTag: message.author?.tag,
      authorAvatarUrl: message.author?.displayAvatarURL(),
      content: message.content,
      attachmentNames,
      isPartial: message.partial && !message.content,
      deletedAt: new Date(),
    });

    await logChannel.send({
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
    recordModerationEvent({
      kind: "audit_delete",
      guildId: message.guildId,
      guildName: message.guild?.name ?? message.guildId,
      channelId: message.channelId,
      userId: message.author?.id,
      userName: message.author?.tag ?? "不明",
      action: "メッセージ削除",
      detail: message.content?.trim() || "(キャッシュ外/本文なし)",
    });
  } catch (error) {
    console.error("[AuditLog] 削除ログ送信エラー:", error);
  }
}

export async function handleMessageUpdateAudit(
  oldMessage: Message | PartialMessage,
  newMessage: Message | PartialMessage,
): Promise<void> {
  const guildId = newMessage.guildId ?? oldMessage.guildId;
  if (!guildId) return;

  const author = newMessage.author ?? oldMessage.author;
  if (author?.bot) return;

  const cfg = getGuildAuditLogConfig(guildId);
  if (!cfg) return;
  if (newMessage.channelId === cfg.logChannelId) return;

  // リンク埋め込み展開のみなど、本文が変わっていない更新は無視
  if (shouldSkipAuditUpdate(oldMessage.content, newMessage.content)) {
    return;
  }

  try {
    const logChannel = await newMessage.client.channels.fetch(cfg.logChannelId);
    if (!logChannel || !logChannel.isTextBased() || !("send" in logChannel)) {
      return;
    }

    const embed = buildMessageUpdateAuditEmbed({
      messageId: newMessage.id,
      channelId: newMessage.channelId,
      messageUrl: newMessage.url,
      authorId: author?.id,
      authorTag: author?.tag,
      authorAvatarUrl: author?.displayAvatarURL(),
      beforeContent: oldMessage.content,
      afterContent: newMessage.content,
      editedAt: new Date(),
    });

    await logChannel.send({
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
    recordModerationEvent({
      kind: "audit_edit",
      guildId,
      guildName: newMessage.guild?.name ?? oldMessage.guild?.name ?? guildId,
      channelId: newMessage.channelId,
      userId: author?.id,
      userName: author?.tag ?? "不明",
      action: "メッセージ編集",
      detail: `${oldMessage.content?.trim().slice(0, 60) || "(空)"} → ${newMessage.content?.trim().slice(0, 60) || "(空)"}`,
    });
  } catch (error) {
    console.error("[AuditLog] 編集ログ送信エラー:", error);
  }
}
