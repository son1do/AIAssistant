import {
  EmbedBuilder,
  PermissionFlagsBits,
  type Message,
} from "discord.js";
import { isChannelMuted } from "../state.js";

export interface ParsedDiscordMessageLink {
  guildId: string;
  channelId: string;
  messageId: string;
  url: string;
}

const MAX_LINKS_PER_MESSAGE = 3;
const MESSAGE_LINK_REGEX =
  /https?:\/\/(?:(?:ptb|canary)\.)?(?:discord\.com|discordapp\.com)\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})/gi;

export function extractDiscordMessageLinks(
  content: string,
  maxLinks = MAX_LINKS_PER_MESSAGE,
): ParsedDiscordMessageLink[] {
  if (!content) return [];
  // スポイラー ||...|| や山括弧 <https://...> で抑止されたURLを除外
  const sanitized = content
    .replace(/\|\|[\s\S]*?\|\|/g, " ")
    .replace(/<https?:\/\/[^>]+>/g, " ");

  const results: ParsedDiscordMessageLink[] = [];
  const seen = new Set<string>();

  for (const match of sanitized.matchAll(MESSAGE_LINK_REGEX)) {
    const [url, guildId, channelId, messageId] = match;
    const key = `${guildId}/${channelId}/${messageId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ guildId, channelId, messageId, url });
    if (results.length >= maxLinks) break;
  }

  return results;
}

export interface PreviewMessageLike {
  url: string;
  content: string;
  createdTimestamp: number;
  authorName: string;
  authorIconUrl?: string;
  channelName: string;
  imageUrl?: string;
  otherAttachments: Array<{ name: string; url: string }>;
  fallbackEmbedSummary?: string;
}

export function buildMessageLinkPreviewEmbed(
  data: PreviewMessageLike,
): EmbedBuilder {
  const rawBody = data.content.trim();
  const body =
    rawBody.length > 1800
      ? `${rawBody.slice(0, 1800)}…`
      : rawBody || data.fallbackEmbedSummary || "*(本文なし)*";

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor({
      name: data.authorName,
      iconURL: data.authorIconUrl,
    })
    .setDescription(body)
    .addFields({
      name: "🔗 元メッセージ",
      value: `[#${data.channelName} のメッセージへジャンプ](${data.url})`,
      inline: false,
    })
    .setFooter({ text: `#${data.channelName}` })
    .setTimestamp(data.createdTimestamp);

  if (data.imageUrl) {
    embed.setImage(data.imageUrl);
  }

  if (data.otherAttachments.length > 0) {
    const filesText = data.otherAttachments
      .slice(0, 5)
      .map((a) => `• [${a.name}](${a.url})`)
      .join("\n")
      .slice(0, 1020);
    embed.addFields({
      name: `📎 添付ファイル（${data.otherAttachments.length}件）`,
      value: filesText,
      inline: false,
    });
  }

  return embed;
}

function isImageAttachment(contentType: string | null, name: string | null): boolean {
  if (contentType && contentType.startsWith("image/")) return true;
  if (name && /\.(png|jpe?g|gif|webp)$/i.test(name)) return true;
  return false;
}

function isChannelNsfw(channel: unknown): boolean {
  if (!channel || typeof channel !== "object") return false;
  if ("nsfw" in channel && typeof (channel as { nsfw?: unknown }).nsfw === "boolean") {
    return (channel as { nsfw: boolean }).nsfw;
  }
  if (
    "parent" in channel &&
    (channel as { parent?: { nsfw?: boolean } | null }).parent?.nsfw === true
  ) {
    return true;
  }
  return false;
}

export async function handleMessageLinkExpansion(
  message: Message,
): Promise<boolean> {
  if (message.author.bot) return false;
  if (!message.guild || !message.guildId) return false;
  if (isChannelMuted(message.channelId)) return false;

  const links = extractDiscordMessageLinks(message.content);
  if (links.length === 0) return false;

  const targetChannelIsNsfw = isChannelNsfw(message.channel);
  const embeds: EmbedBuilder[] = [];

  for (const link of links) {
    // 同一サーバー内のメッセージリンクのみ展開（外部サーバー情報漏洩を防止）
    if (link.guildId !== message.guildId) continue;

    try {
      const sourceChannel = await message.guild.channels
        .fetch(link.channelId)
        .catch(() => null);
      if (!sourceChannel || !sourceChannel.isTextBased()) {
        continue;
      }

      // NSFW チャンネルのメッセージを非 NSFW チャンネルへ展開しない
      if (isChannelNsfw(sourceChannel) && !targetChannelIsNsfw) {
        continue;
      }

      // 投稿者本人に元チャンネルの閲覧権限があるかチェック
      const member =
        message.member ??
        (await message.guild.members.fetch(message.author.id).catch(() => null));
      if (!member) continue;
      const memberPerms = sourceChannel.permissionsFor(member);
      if (
        !memberPerms?.has(PermissionFlagsBits.ViewChannel) ||
        !memberPerms?.has(PermissionFlagsBits.ReadMessageHistory)
      ) {
        continue;
      }

      const referenced = await sourceChannel.messages
        .fetch(link.messageId)
        .catch(() => null);
      if (!referenced) continue;

      const attachments = [...referenced.attachments.values()];
      const firstImage = attachments.find((a) =>
        isImageAttachment(a.contentType, a.name),
      );
      const otherAttachments = attachments
        .filter((a) => a.id !== firstImage?.id)
        .map((a) => ({ name: a.name || "file", url: a.url }));

      const firstEmbed = referenced.embeds[0];
      const fallbackEmbedSummary = firstEmbed
        ? [firstEmbed.title, firstEmbed.description]
            .filter(Boolean)
            .join("\n")
            .slice(0, 600) || undefined
        : undefined;

      const authorName =
        referenced.member?.displayName ||
        referenced.author.displayName ||
        referenced.author.username;

      embeds.push(
        buildMessageLinkPreviewEmbed({
          url: referenced.url,
          content: referenced.content,
          createdTimestamp: referenced.createdTimestamp,
          authorName,
          authorIconUrl: referenced.author.displayAvatarURL(),
          channelName: "name" in sourceChannel && sourceChannel.name
            ? sourceChannel.name
            : "unknown",
          imageUrl: firstImage?.url,
          otherAttachments,
          fallbackEmbedSummary,
        }),
      );
    } catch {
      // 取得不可のリンクは無視
    }
  }

  if (embeds.length === 0) return false;

  await message
    .reply({
      embeds,
      allowedMentions: { repliedUser: false },
    })
    .catch(() => {});
  return true;
}
