import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildDebateComponents,
  buildDebateEmbed,
  createDebateSession,
} from "../discord/debateGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateDebateBattle, type DebateStyle } from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const debateCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("debate")
    .setDescription(
      "AI が 2 つの陣営に分かれて白熱ディベート！ユーザーがボタンで勝敗投票できます",
    )
    .addStringOption((option) =>
      option
        .setName("topic")
        .setDescription("討論テーマ（例: きのこ vs たけのこ / 朝型と夜型どっちが得？）")
        .setMaxLength(100)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("side_a")
        .setDescription("A陣営の名前（省略時はテーマから AI が自動設定）")
        .setMaxLength(20)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("side_b")
        .setDescription("B陣営の名前（省略時はテーマから AI が自動設定）")
        .setMaxLength(20)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("style")
        .setDescription("討論の雰囲気（省略時は白熱ガチ討論）")
        .addChoices(
          { name: "🔥 白熱ガチ討論（デフォルト）", value: "heated" },
          { name: "🧠 論理的ディベート", value: "serious" },
          { name: "😂 ボケ＆ツッコミ系", value: "funny" },
          { name: "🐙 関西弁バトル", value: "kansai" },
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const topic = interaction.options.getString("topic", true).trim();
    const sideA = interaction.options.getString("side_a")?.trim() || undefined;
    const sideB = interaction.options.getString("side_b")?.trim() || undefined;
    const style =
      (interaction.options.getString("style") as DebateStyle | null) ??
      "heated";

    await interaction.deferReply();
    try {
      const content = await generateDebateBattle(topic, sideA, sideB, style);
      const session = createDebateSession(interaction.user.id, style, content);

      await interaction.editReply({
        embeds: [buildDebateEmbed(session)],
        components: buildDebateComponents(session),
      });
    } catch (error) {
      console.error("Gemini API error (/debate):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
