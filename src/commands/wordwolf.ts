import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildLobbyButtons,
  buildLobbyEmbed,
  cancelWordWolfSession,
  createWordWolfSession,
  getWordWolfSession,
  type WordWolfSession,
} from "../discord/wordwolfGame.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_MINUTES = 3;

export const wordwolfCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("wordwolf")
    .setDescription("AIがお題を自動生成するボタン式ワードウルフ（3〜10人）")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("ワードウルフの参加者募集を開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のテーマを自由入力（例: 食べ物, FF14, 学校 / 省略時は「なんでも」）")
            .setMaxLength(60)
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("minutes")
            .setDescription("議論時間（1〜10分、デフォルト3分）")
            .setMinValue(1)
            .setMaxValue(10)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のワードウルフを強制終了します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getWordWolfSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにワードウルフが進行中です！終了するには `/wordwolf cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme =
        interaction.options.getString("theme")?.trim() || "なんでも";
      const minutes =
        interaction.options.getInteger("minutes") ?? DEFAULT_MINUTES;

      const hostName =
        interaction.user.displayName || interaction.user.username;

      const session: WordWolfSession = {
        channelId: interaction.channelId,
        hostId: interaction.user.id,
        theme,
        minutes,
        phase: "lobby",
        players: new Map([[interaction.user.id, { id: interaction.user.id, displayName: hostName }]]),
        wolfIds: new Set(),
        votes: new Map(),
        busy: false,
      };

      createWordWolfSession(session);

      const response = await interaction.reply({
        embeds: [buildLobbyEmbed(session)],
        components: [buildLobbyButtons(session.players.size)],
        fetchReply: true,
      });
      session.boardMessage = response;
      return;
    }

    if (sub === "cancel") {
      const ended = cancelWordWolfSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のワードウルフを終了しました。"
          : "このチャンネルで進行中のワードウルフはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
