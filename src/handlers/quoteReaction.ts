import crypto from "node:crypto";
import type {
  MessageReaction,
  PartialMessageReaction,
  PartialUser,
  User,
} from "discord.js";
import {
  getGuildQuoteThreshold,
  isChannelMuted,
  upsertGuildQuote,
} from "../state.js";

const QUOTE_EMOJIS = new Set(["⭐", "🌟"]);

export async function handleQuoteReaction(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<void> {
  if (user.bot) return;
  const emojiName = reaction.emoji.name;
  if (!emojiName || !QUOTE_EMOJIS.has(emojiName)) return;
  if (isChannelMuted(reaction.message.channelId)) return;

  try {
    if (reaction.partial) {
      await reaction.fetch();
    }
    if (reaction.message.partial) {
      await reaction.message.fetch();
    }
  } catch (error) {
    console.error("[Quote] リアクション対象メッセージの取得エラー:", error);
    return;
  }

  const message = reaction.message;
  if (!message.author || message.author.bot) return;

  const scopeId = message.guildId ?? message.channelId;
  const threshold = getGuildQuoteThreshold(scopeId);
  const count = reaction.count ?? 0;
  if (count < threshold) return;

  const content = (message.content ?? "").trim();
  const imageAttachment = [...message.attachments.values()].find((a) =>
    a.contentType?.startsWith("image/"),
  );
  if (!content && !imageAttachment) return;

  const authorName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;

  const { added, entry } = upsertGuildQuote(scopeId, {
    id: crypto.randomBytes(3).toString("hex"),
    messageId: message.id,
    channelId: message.channelId,
    authorId: message.author.id,
    authorName,
    content: content.slice(0, 800),
    messageUrl: message.url,
    stars: count,
    savedAt: Date.now(),
    imageUrl: imageAttachment?.url,
  });

  if (added) {
    try {
      await message.reply({
        content: `🌟 **サーバー名言集にクリップしました！**（⭐ ${entry.stars}件｜ID: \`${entry.id}\`｜\`/quote\` でいつでも見返せます）`,
        allowedMentions: { repliedUser: false },
      });
    } catch {
      // 返信権限がない場合は無視
    }
    console.log(
      `[Quote] 名言を自動保存: scope=${scopeId} id=${entry.id} stars=${entry.stars}`,
    );
  }
}
