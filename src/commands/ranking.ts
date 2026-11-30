import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildRankingLobbyButtons,
  buildRankingLobbyEmbed,
  cancelRankingSession,
  getRankingSession,
  startRankingSession,
  type RankingSession,
} from "../discord/rankingGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateRankingTopic } from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const rankingCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ranking")
    .setDescription(
      "みんなでランキング！各自が参加者をこっそり順位付けして一斉開示",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("ランキングの参加者募集を開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, 恋愛, 職場, 異世界）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("お題を直接指定したい場合に入力（任意）")
            .setMaxLength(150)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のランキングを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getRankingSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにランキングが進行中です！中止するには `/ranking cancel` を実行してください。",
          ephemeral: true,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;

      await interaction.deferReply();

      try {
        const topic = customTopic ?? (await generateRankingTopic(theme));
        const hostName =
          interaction.user.displayName || interaction.user.username;

        const session: RankingSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          theme,
          round: 1,
          previousTopics: [topic],
          totalScores: new Map(),
          topic,
          phase: "lobby",
          members: new Map([
            [interaction.user.id, { userId: interaction.user.id, name: hostName }],
          ]),
          drafts: new Map(),
          draftComments: new Map(),
          submissions: new Map(),
          finalizing: false,
        };

        startRankingSession(session);
        const msg = await interaction.editReply({
          embeds: [buildRankingLobbyEmbed(session)],
          components: [buildRankingLobbyButtons(session.members.size)],
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/ranking start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelRankingSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のランキングを中止しました。"
          : "このチャンネルで進行中のランキングはありません。",
        ephemeral: true,
      });
    }
  },
};
