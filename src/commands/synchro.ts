import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  buildSynchroCollectButtons,
  buildSynchroCollectEmbed,
  cancelSynchroSession,
  getSynchroSession,
  startSynchroSession,
  type SynchroSession,
} from "../discord/synchroGame.js";
import { generateSynchroTopic } from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const synchroCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("synchro")
    .setDescription("以心伝心・全員一致チャレンジ！お題の答えを全員で揃えよう")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("全員一致チャレンジを開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, 食べ物, アニメ, 日常）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("1問目のお題を直接指定したい場合に入力（任意）")
            .setMaxLength(100)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中の全員一致チャレンジを終了します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getSynchroSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでに全員一致チャレンジが進行中です！終了するには `/synchro cancel` を実行してください。",
          ephemeral: true,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;

      await interaction.deferReply();

      try {
        const topic = customTopic ?? (await generateSynchroTopic(theme));

        const session: SynchroSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          theme,
          round: 1,
          successCount: 0,
          topic,
          previousTopics: [topic],
          phase: "collecting",
          entries: new Map(),
          busy: false,
        };

        startSynchroSession(session);
        const msg = await interaction.editReply({
          embeds: [buildSynchroCollectEmbed(session)],
          components: [buildSynchroCollectButtons(0, false)],
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/synchro start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelSynchroSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中の全員一致チャレンジを終了しました。"
          : "このチャンネルで進行中の全員一致チャレンジはありません。",
        ephemeral: true,
      });
    }
  },
};
