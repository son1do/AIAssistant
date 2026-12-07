import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { searchWithGeminiStream } from "../gemini.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

const MAX_DISPLAY_SOURCES = 5;

export type TripStyleKey =
  | "gourmet"
  | "sightseeing"
  | "relax"
  | "activity"
  | "photo"
  | "budget";

export type TripTransportKey = "public" | "car" | "walk";

export const TRIP_STYLE_LABELS: Record<TripStyleKey, string> = {
  gourmet: "グルメ・食べ歩き重視",
  sightseeing: "王道観光・絶景めぐり",
  relax: "温泉・カフェでのんびり",
  activity: "アクティビティ・体験重視",
  photo: "映えスポット・穴場めぐり",
  budget: "節約・コスパ最強",
};

export const TRIP_TRANSPORT_LABELS: Record<TripTransportKey, string> = {
  public: "公共交通機関（電車・バス）",
  car: "車・レンタカー",
  walk: "徒歩・自転車中心",
};

export interface TripPromptInput {
  destination: string;
  days: number;
  budget?: string;
  style?: TripStyleKey;
  companions?: string;
  transport?: TripTransportKey;
  notes?: string;
}

export function buildTripPrompt(input: TripPromptInput): string {
  const safeDays = Math.max(1, Math.min(7, Math.floor(input.days)));
  const durationLabel =
    safeDays === 1 ? "日帰り（1日間）" : `${safeDays - 1}泊${safeDays}日`;

  const conditions: string[] = [
    `- 行き先: ${input.destination.trim()}`,
    `- 日数: ${durationLabel}`,
  ];
  if (input.budget?.trim()) {
    conditions.push(`- 予算目安: ${input.budget.trim()}`);
  }
  if (input.style) {
    conditions.push(`- 旅のテーマ・好み: ${TRIP_STYLE_LABELS[input.style]}`);
  }
  if (input.companions?.trim()) {
    conditions.push(`- 同行者・人数: ${input.companions.trim()}`);
  }
  if (input.transport) {
    conditions.push(`- 主な移動手段: ${TRIP_TRANSPORT_LABELS[input.transport]}`);
  }
  if (input.notes?.trim()) {
    conditions.push(`- その他の希望・条件: ${input.notes.trim()}`);
  }

  return [
    "あなたはプロの旅行プランナーです。以下の条件に合わせて、実際に無理なく回れる現実的な旅行・お出かけモデルコースを日本語で作成してください。",
    "最新の営業状況や人気スポット・ご当地グルメも考慮し、移動動線が無駄にならないように組んでください。",
    "",
    "必ず以下の見出し構造で見やすく出力してください：",
    "## 🗺️ プラン概要＆おすすめポイント",
    "（このプランの魅力を 2〜3 行で簡潔に）",
    "",
    `## 📅 時間割モデルコース（${durationLabel}）`,
    "（Day 1 〜 最終日まで、具体的な時刻・スポット名・移動手段と所要時間・おすすめグルメや見どころを箇条書きで）",
    "",
    "## 💰 概算予算の内訳（1人あたり）",
    "（交通・宿泊・食費・観光/お土産の目安と合計）",
    "",
    "## 🎒 予約のコツ・持ち物・雨天時の代替案",
    "（事前予約が必要なスポット、注意点、雨の日に差し替えられる屋内スポットを簡潔に）",
    "",
    "---",
    "【旅行条件】",
    ...conditions,
  ].join("\n");
}

export const tripCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("trip")
    .setDescription(
      "行き先・日数・予算・好みから時間割付きの旅行・お出かけモデルコースを作成します",
    )
    .addStringOption((opt) =>
      opt
        .setName("destination")
        .setDescription("行き先（例: 京都、金沢、箱根、沖縄、ソウル）")
        .setMaxLength(100)
        .setRequired(true),
    )
    .addIntegerOption((opt) =>
      opt
        .setName("days")
        .setDescription("日数（1=日帰り / 2=1泊2日 / 最大7日間・省略時は2）")
        .setMinValue(1)
        .setMaxValue(7)
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("budget")
        .setDescription("予算目安（例: 1人3万円、宿抜き2万円、コスパ重視）")
        .setMaxLength(60)
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("style")
        .setDescription("旅のテーマ・好み（任意）")
        .addChoices(
          { name: "🍜 グルメ・食べ歩き重視", value: "gourmet" },
          { name: "🏯 王道観光・絶景めぐり", value: "sightseeing" },
          { name: "♨️ 温泉・カフェでのんびり", value: "relax" },
          { name: "🎢 アクティビティ・体験重視", value: "activity" },
          { name: "📸 映えスポット・穴場めぐり", value: "photo" },
          { name: "👛 節約・コスパ最強", value: "budget" },
        )
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("companions")
        .setDescription("同行者・人数（例: 一人旅、友人3人、カップル、家族連れ）")
        .setMaxLength(60)
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("transport")
        .setDescription("主な移動手段（任意）")
        .addChoices(
          { name: "🚃 公共交通機関（電車・バス）", value: "public" },
          { name: "🚗 車・レンタカー", value: "car" },
          { name: "🚶 徒歩・自転車中心", value: "walk" },
        )
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("notes")
        .setDescription("行きたい場所・出発地・季節・苦手なもの等の希望（任意）")
        .setMaxLength(300)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const destination = interaction.options.getString("destination", true).trim();
    const days = interaction.options.getInteger("days") ?? 2;
    const budget = interaction.options.getString("budget") ?? undefined;
    const style = (interaction.options.getString("style") ??
      undefined) as TripStyleKey | undefined;
    const companions = interaction.options.getString("companions") ?? undefined;
    const transport = (interaction.options.getString("transport") ??
      undefined) as TripTransportKey | undefined;
    const notes = interaction.options.getString("notes") ?? undefined;

    await interaction.deferReply();

    const prompt = buildTripPrompt({
      destination,
      days,
      budget,
      style,
      companions,
      transport,
      notes,
    });

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const { answer, sources } = await searchWithGeminiStream(
        interaction.channelId,
        prompt,
        (text) => updater.push(text),
      );
      await updater.stop();

      const durationText = days === 1 ? "日帰り" : `${days - 1}泊${days}日`;
      const headerParts = [`🗺️ **${destination}（${durationText}）モデルコース**`];
      if (budget?.trim()) headerParts.push(`💰 ${budget.trim()}`);
      if (style) headerParts.push(`✨ ${TRIP_STYLE_LABELS[style]}`);

      let fullOutput = `${headerParts.join(" / ")}\n\n${answer}`;
      if (sources.length > 0) {
        const sourceLines = sources
          .slice(0, MAX_DISPLAY_SOURCES)
          .map((s) => `• [${s.title}](<${s.uri}>)`);
        fullOutput += `\n\n**🔗 参考リンク**\n${sourceLines.join("\n")}`;
      }

      const chunks = splitMessage(fullOutput);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/trip):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
