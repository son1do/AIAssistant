import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  buildSurvivalEnterButton,
  buildSurvivalSituationEmbed,
  registerSurvivalSituation,
} from "../discord/survivalGame.js";
import { generateSurvivalSituation } from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const survivalCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("survival")
    .setDescription(
      "極限サバイバルのお題を出題！ボタンから持ち物3つを入力して生存審査します",
    )
    .addStringOption((option) =>
      option
        .setName("theme")
        .setDescription(
          "シチュエーションのテーマ（任意・例: ゾンビ, 雪山, 宇宙, FF14 / 省略時はランダム）",
        )
        .setMaxLength(60)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const theme = interaction.options.getString("theme")?.trim() || undefined;
    console.log(
      `[/survival] お題生成: ${interaction.user.tag} (theme=${theme ?? "random"})`,
    );
    await interaction.deferReply();

    try {
      const situation = await generateSurvivalSituation(theme);
      const id = registerSurvivalSituation(situation);

      await interaction.editReply({
        embeds: [buildSurvivalSituationEmbed(situation)],
        components: [buildSurvivalEnterButton(id)],
      });
    } catch (error) {
      console.error("Gemini API error (/survival):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
