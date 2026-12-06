import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildJustOneLobbyButtons,
  buildJustOneLobbyEmbed,
  cancelJustOneSession,
  getJustOneSession,
  startJustOneSession,
  type JustOneSession,
} from "../discord/justoneGame.js";
import type { SlashCommand } from "./index.js";

export const justoneCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("justone")
    .setDescription(
      "ジャストワン風・かぶり禁止ヒント協力ゲーム（3〜10人）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("ジャストワンの参加者募集を開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, 食べ物, アニメ / 省略時はなんでも）")
            .setMaxLength(50)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のジャストワンを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getJustOneSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにジャストワンが進行中です！中止するには `/justone cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme =
        interaction.options.getString("theme")?.trim() || "なんでも";
      const hostName =
        interaction.user.displayName || interaction.user.username;

      const session: JustOneSession = {
        channelId: interaction.channelId,
        hostId: interaction.user.id,
        theme,
        phase: "lobby",
        players: new Map([
          [interaction.user.id, { userId: interaction.user.id, name: hostName }],
        ]),
        normalizedAnswers: new Set(),
        clues: new Map(),
        busy: false,
      };

      startJustOneSession(session);
      const msg = await interaction.reply({
        embeds: [buildJustOneLobbyEmbed(session)],
        components: [buildJustOneLobbyButtons(session.players.size)],
        fetchReply: true,
      });
      session.boardMessage = msg;
      return;
    }

    if (sub === "cancel") {
      const ended = cancelJustOneSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のジャストワンを中止しました。"
          : "このチャンネルで進行中のジャストワンはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
