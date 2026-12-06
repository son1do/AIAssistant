import type { Message } from "discord.js";
import { translateText } from "../gemini.js";
import {
  getChannelTranslateBridge,
  type TranslateBridgePair,
} from "../state.js";
import { splitMessage } from "../utils.js";

export const TRANSLATE_BRIDGE_LABELS: Record<TranslateBridgePair, string> = {
  "ja-en": "🇯🇵 日本語 ⇔ 🇺🇸 英語",
  "ja-ko": "🇯🇵 日本語 ⇔ 🇰🇷 韓国語",
  "ja-zh": "🇯🇵 日本語 ⇔ 🇨🇳 中国語",
  "en-ko": "🇺🇸 英語 ⇔ 🇰🇷 韓国語",
};

const HAS_JAPANESE_KANA = /[\u3040-\u309F\u30A0-\u30FF]/;
const HAS_CJK = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;
const HAS_HANGUL = /[\uAC00-\uD7AF\u1100-\u11FF]/;

/**
 * URL・メンション・カスタム絵文字・記号/数字のみの投稿は自動翻訳をスキップする
 */
export function shouldSkipAutoTranslate(content: string): boolean {
  const stripped = content
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/<a?:\w+:\d+>/g, "")
    .replace(/<[@#][!&]?\d+>/g, "")
    .replace(/[\s\p{P}\p{S}\d]+/gu, "")
    .trim();

  return stripped.length < 2;
}

export function detectTargetLanguageForBridge(
  text: string,
  pair: TranslateBridgePair,
): { targetLanguage: string; badge: string } {
  if (pair === "ja-en") {
    return HAS_CJK.test(text)
      ? { targetLanguage: "英語", badge: "🇺🇸 EN" }
      : { targetLanguage: "日本語", badge: "🇯🇵 JA" };
  }
  if (pair === "ja-ko") {
    return HAS_HANGUL.test(text)
      ? { targetLanguage: "日本語", badge: "🇯🇵 JA" }
      : { targetLanguage: "韓国語", badge: "🇰🇷 KO" };
  }
  if (pair === "ja-zh") {
    return HAS_JAPANESE_KANA.test(text)
      ? { targetLanguage: "中国語（簡体字）", badge: "🇨🇳 ZH" }
      : { targetLanguage: "日本語", badge: "🇯🇵 JA" };
  }
  // en-ko
  return HAS_HANGUL.test(text)
    ? { targetLanguage: "英語", badge: "🇺🇸 EN" }
    : { targetLanguage: "韓国語", badge: "🇰🇷 KO" };
}

export async function handleTranslateBridgeMessage(
  message: Message,
): Promise<boolean> {
  const cfg = getChannelTranslateBridge(message.channelId);
  if (!cfg) return false;

  const content = message.content.trim();
  if (shouldSkipAutoTranslate(content)) return false;

  const { targetLanguage, badge } = detectTargetLanguageForBridge(
    content,
    cfg.pair,
  );

  try {
    const translated = await translateText(content, targetLanguage);
    const chunks = splitMessage(`🌐 **${badge}**: ${translated}`);
    await message.reply({
      content: chunks[0],
      allowedMentions: { repliedUser: false },
    });
    for (const chunk of chunks.slice(1)) {
      if ("send" in message.channel) {
        await message.channel.send(chunk);
      }
    }
    return true;
  } catch (error) {
    console.error("[TranslateBridge] 自動翻訳エラー:", error);
    return false;
  }
}
