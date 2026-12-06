import { EmbedBuilder } from "discord.js";
import type { DailyFortuneEntry, FortuneRank } from "../state.js";

const FORTUNE_WEIGHTS: Array<{ rank: FortuneRank; weight: number }> = [
  { rank: "超大吉", weight: 3 },
  { rank: "大吉", weight: 15 },
  { rank: "中吉", weight: 22 },
  { rank: "小吉", weight: 22 },
  { rank: "吉", weight: 18 },
  { rank: "末吉", weight: 12 },
  { rank: "凶", weight: 6 },
  { rank: "大凶", weight: 2 },
];

const FORTUNE_META: Record<FortuneRank, { color: number; emoji: string }> = {
  超大吉: { color: 0xffd700, emoji: "✨👑✨" },
  大吉: { color: 0xfbbc04, emoji: "🌟" },
  中吉: { color: 0x34a853, emoji: "🍀" },
  小吉: { color: 0x4285f4, emoji: "🌤️" },
  吉: { color: 0x26a69a, emoji: "🎋" },
  末吉: { color: 0x9e9e9e, emoji: "🍃" },
  凶: { color: 0xef6c00, emoji: "🌧️" },
  大凶: { color: 0xe53935, emoji: "⚡" },
};

export function rollFortuneRank(randomValue = Math.random()): FortuneRank {
  const totalWeight = FORTUNE_WEIGHTS.reduce((sum, w) => sum + w.weight, 0);
  const clamped = Math.max(0, Math.min(0.999999999, randomValue));
  let cursor = clamped * totalWeight;
  for (const item of FORTUNE_WEIGHTS) {
    cursor -= item.weight;
    if (cursor < 0) {
      return item.rank;
    }
  }
  return "吉";
}

export function buildFortuneEmbed(
  userName: string,
  entry: DailyFortuneEntry,
  alreadyDrawn: boolean,
): EmbedBuilder {
  const meta = FORTUNE_META[entry.rank] ?? FORTUNE_META["吉"];

  return new EmbedBuilder()
    .setColor(meta.color)
    .setTitle(`🔮 ${userName} さんの今日の運勢（${entry.dateKey}）`)
    .setDescription(
      `## ${meta.emoji} 【 ${entry.rank} 】 ${meta.emoji}\n**${entry.headline}**`,
    )
    .addFields(
      { name: "💼 仕事・勉強", value: entry.workOrStudy, inline: true },
      { name: "💞 対人・恋愛", value: entry.socialOrLove, inline: true },
      { name: "💰 金運・ツキ", value: entry.moneyOrLuck, inline: true },
      { name: "🎁 ラッキーアイテム", value: `**${entry.luckyItem}**`, inline: true },
      { name: "🎨 ラッキーカラー", value: `**${entry.luckyColor}**`, inline: true },
      { name: "🎙️ AI のひとこと助言", value: entry.advice },
    )
    .setFooter({
      text: alreadyDrawn
        ? "※ 本日分のおみくじはすでに引いています（明日 0:00 にリセット）"
        : "1日1回引ける AI おみくじ（明日 0:00 にリセット）",
    })
    .setTimestamp();
}
