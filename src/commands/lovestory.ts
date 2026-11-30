import {
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  LOVE_STORY_GENRE_LABELS,
  generateLoveStory,
  type LoveStoryGenre,
} from "../gemini.js";
import type { SlashCommand } from "./index.js";

function formatHeartBar(value: number): string {
  const filled = Math.max(1, Math.min(5, Math.round(value / 20)));
  return `${"❤️".repeat(filled)}${"🤍".repeat(5 - filled)}`;
}

export const lovestoryCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("lovestory")
    .setDescription("好きな2人の創作ラブストーリーをAIが執筆します")
    .addStringOption((option) =>
      option
        .setName("person1")
        .setDescription("1人目の名前（例: 太郎, 勇者, ラーメン）")
        .setMaxLength(60)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("person2")
        .setDescription("2人目の名前（例: 花子, 魔王, チャーハン）")
        .setMaxLength(60)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("genre")
        .setDescription("ジャンル・作風（省略時は王道ラブコメ）")
        .addChoices(
          { name: "王道ラブコメ（甘酸っぱくて楽しい）", value: "romcom" },
          { name: "切ない純愛ドラマ（映画・小説風）", value: "drama" },
          { name: "異世界ファンタジー恋愛（運命の出会い）", value: "fantasy" },
          { name: "ドタバタギャグ恋愛（ツッコミ満載）", value: "comedy" },
          { name: "昼ドラ・愛憎劇（急展開あり）", value: "suspense" },
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("setting")
        .setDescription("舞台・シチュエーション（任意・例: 雨のバス停, 会社の残業, 学園祭）")
        .setMaxLength(60)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const person1 = interaction.options.getString("person1", true).trim();
    const person2 = interaction.options.getString("person2", true).trim();
    const genre =
      (interaction.options.getString("genre") as LoveStoryGenre | null) ??
      "romcom";
    const setting = interaction.options.getString("setting")?.trim() || undefined;

    console.log(
      `[/lovestory] 受信: ${interaction.user.tag} -> "${person1}" × "${person2}" (${genre})`,
    );
    await interaction.deferReply();

    try {
      const story = await generateLoveStory(person1, person2, genre, setting);

      const embed = new EmbedBuilder()
        .setColor(0xff6b9d)
        .setTitle(`💘 『${story.title}』`)
        .setDescription(
          [
            `💑 **主演**: **${person1}** × **${person2}**（${story.relationshipTag}）`,
            `📍 **舞台**: ${story.setting}`,
            `💗 **相性度**: ${formatHeartBar(story.compatibility)} **${story.compatibility}%**`,
          ].join("\n"),
        )
        .addFields(
          {
            name: "🌸 第一幕：出会い",
            value: story.chapters[0].slice(0, 1020),
          },
          {
            name: "💓 第二幕：急接近",
            value: story.chapters[1].slice(0, 1020),
          },
          {
            name: "✨ 第三幕：クライマックス",
            value: story.chapters[2].slice(0, 1020),
          },
          {
            name: "💬 劇中の名セリフ",
            value: `> 「${story.famousQuote.slice(0, 950)}」`,
          },
          {
            name: "🎬 エピローグ",
            value: story.ending.slice(0, 1020),
          },
        )
        .setFooter({
          text: `ジャンル: ${LOVE_STORY_GENRE_LABELS[genre]}｜もう一度別ルートを見るには /lovestory`,
        });

      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Gemini API error (/lovestory):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
