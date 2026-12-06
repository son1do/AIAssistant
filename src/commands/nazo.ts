import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildNazoButtons,
  buildNazoQuestionEmbed,
  cancelNazoSession,
  getNazoSession,
  startNazoSession,
} from "../discord/nazoGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateNazoPuzzle, type NazoDifficulty } from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const nazoCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("nazo")
    .setDescription("AIが出題するひらめき謎解き・なぞなぞ早押しゲーム")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("早押し謎解きを出題します")
        .addStringOption((option) =>
          option
            .setName("difficulty")
            .setDescription("難易度（省略時は「ふつう」）")
            .addChoices(
              { name: "かんたん", value: "easy" },
              { name: "ふつう", value: "normal" },
              { name: "むずかしい", value: "hard" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("genre")
            .setDescription("テーマや種類（任意・例: 漢字謎, 暗号, 食べ物）")
            .setMaxLength(50)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで出題中の謎解きを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getNazoSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでに謎解きが出題中です！中止するには `/nazo cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const difficulty =
        (interaction.options.getString("difficulty") as NazoDifficulty | null) ??
        "normal";
      const genre = interaction.options.getString("genre")?.trim() || undefined;

      await interaction.deferReply();

      try {
        const puzzle = await generateNazoPuzzle(difficulty, genre);
        const session = startNazoSession(
          interaction.channelId,
          interaction.user.id,
          difficulty,
          puzzle,
        );

        const msg = await interaction.editReply({
          embeds: [buildNazoQuestionEmbed(session)],
          components: [buildNazoButtons(0, false)],
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/nazo start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelNazoSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? `🛑 出題中の謎解きを中止しました（正解は **${ended.puzzle.answer}** でした）。`
          : "このチャンネルで出題中の謎解きはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
