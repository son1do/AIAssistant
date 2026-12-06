import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildCodenamesComponents,
  buildCodenamesEmbed,
  cancelCodenamesSession,
  createNewCodenamesSession,
  getCodenamesSession,
  startCodenamesSession,
} from "../discord/codenamesGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import type { SlashCommand } from "./index.js";

export const codenamesCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("codenames")
    .setDescription(
      "コードネーム風・AIスパイマスター協力推理！暗殺者を避けて味方ワードを全確保しよう",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("コードネーム（4×4盤面）を開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("盤面ワードのテーマ（任意・例: FF14, グルメ, アニメ, 旅行）")
            .setMaxLength(50)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のコードネームを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      const existing = getCodenamesSession(interaction.channelId);
      if (existing && existing.phase === "playing") {
        await interaction.reply({
          content:
            "このチャンネルではすでにコードネームが進行中です！中止するには `/codenames cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      await interaction.deferReply();

      try {
        const session = await createNewCodenamesSession(
          interaction.channelId,
          interaction.user.id,
          theme,
        );
        startCodenamesSession(session);
        const msg = await interaction.editReply({
          embeds: [buildCodenamesEmbed(session)],
          components: buildCodenamesComponents(session),
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/codenames start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelCodenamesSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のコードネームを中止しました。"
          : "このチャンネルで進行中のコードネームはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
