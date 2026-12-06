import type {
  MessageReaction,
  PartialMessageReaction,
  PartialUser,
  User,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import { translateText } from "../gemini.js";
import { isChannelMuted } from "../state.js";
import { splitMessage } from "../utils.js";

const FLAG_LANGUAGES: Record<string, string> = {
  "🇯🇵": "日本語",
  "🇺🇸": "英語",
  "🇬🇧": "英語",
  "🇰🇷": "韓国語",
  "🇨🇳": "中国語（簡体字）",
  "🇹🇼": "中国語（繁体字）",
  "🇫🇷": "フランス語",
  "🇩🇪": "ドイツ語",
  "🇪🇸": "スペイン語",
  "🇮🇹": "イタリア語",
  "🇵🇹": "ポルトガル語",
  "🇧🇷": "ポルトガル語",
  "🇷🇺": "ロシア語",
};

// 同じメッセージ・同じ言語への重複翻訳を防ぐためのキャッシュ
const translatedCache = new Set<string>();
const MAX_TRANSLATED_CACHE = 500;

export async function handleReactionTranslate(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<void> {
  if (user.bot) return;
  if (isChannelMuted(reaction.message.channelId)) return;

  try {
    if (reaction.partial) {
      await reaction.fetch();
    }
    if (reaction.message.partial) {
      await reaction.message.fetch();
    }
  } catch (error) {
    console.error("[翻訳] リアクション対象メッセージの取得エラー:", error);
    return;
  }

  const emoji = reaction.emoji.name;
  console.log(
    `[Reaction] 受信: emoji=${emoji ?? "(null)"} by ${user.tag ?? user.id}`,
  );
  if (!emoji) return;

  const targetLanguage = FLAG_LANGUAGES[emoji];
  if (!targetLanguage) return;

  const message = reaction.message;
  const sourceText = message.content?.trim();
  if (!sourceText) {
    console.warn(
      "[翻訳] メッセージ本文が空のためスキップしました（画像のみ、または Discord Developer Portal の MESSAGE CONTENT INTENT がオフの可能性があります）。",
    );
    return;
  }

  const cacheKey = `${message.id}:${targetLanguage}`;
  if (translatedCache.has(cacheKey)) return;
  translatedCache.add(cacheKey);
  if (translatedCache.size > MAX_TRANSLATED_CACHE) {
    const oldest = translatedCache.values().next().value;
    if (oldest) translatedCache.delete(oldest);
  }

  console.log(
    `[翻訳] ${emoji} (${targetLanguage}) by ${user.tag ?? user.id} -> "${sourceText.slice(0, 40)}"`,
  );

  if ("sendTyping" in message.channel) {
    await message.channel.sendTyping();
  }

  try {
    const translated = await translateText(sourceText, targetLanguage);
    const header = `${emoji} **${targetLanguage}への翻訳:**\n`;
    const chunks = splitMessage(header + translated);

    await message.reply({
      content: chunks[0],
      allowedMentions: { repliedUser: false },
    });
    for (const chunk of chunks.slice(1)) {
      if ("send" in message.channel) {
        await message.channel.send(chunk);
      }
    }
    console.log(`[翻訳] 返信完了 (${translated.length}文字)`);
  } catch (error) {
    translatedCache.delete(cacheKey);
    console.error("Gemini API error (translate):", error);
    await message.reply({
      content: formatErrorMessage(error),
      allowedMentions: { repliedUser: false },
    });
  }
}
