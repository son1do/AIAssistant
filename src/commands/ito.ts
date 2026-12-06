import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildItoLobbyButtons,
  buildItoLobbyEmbed,
  cancelItoSession,
  getItoSession,
  startItoSession,
  type ItoSession,
} from "../discord/itoGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateItoTopic, type ItoTopic } from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const itoCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ito")
    .setDescription("ito風・価値観合わせ協力ゲーム（1〜100の数字を例えだけで小さい順に並べろ！）")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("itoの参加者募集を開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, 食べ物, 生き物, 日常）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("お題を直接指定したい場合に入力（任意）")
            .setMaxLength(100)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のitoを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getItoSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでに ito が進行中です！中止するには `/ito cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;

      await interaction.deferReply();

      try {
        const topic: ItoTopic = customTopic
          ? { topic: customTopic, lowLabel: "小さい・弱い・低い", highLabel: "大きい・強い・高い" }
          : await generateItoTopic(theme);

        const hostName =
          interaction.user.displayName || interaction.user.username;

        const session: ItoSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          topic,
          phase: "lobby",
          players: new Map([
            [
              interaction.user.id,
              { userId: interaction.user.id, name: hostName, number: 0 },
            ],
          ]),
          playedOrder: [],
          finishing: false,
        };

        startItoSession(session);
        const msg = await interaction.editReply({
          embeds: [buildItoLobbyEmbed(session)],
          components: [buildItoLobbyButtons(session.players.size)],
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/ito start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelItoSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中の ito を中止しました。"
          : "このチャンネルで進行中の ito はありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
