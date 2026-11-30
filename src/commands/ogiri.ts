import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildOgiriBoardEmbed,
  buildOgiriButtons,
  cancelOgiriSession,
  finishAndJudgeOgiri,
  getOgiriSession,
  startOgiriSession,
  type OgiriSession,
} from "../discord/ogiriGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateOgiriTopic } from "../gemini.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_SECONDS = 60;

export const ogiriCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ogiri")
    .setDescription("AI審査員が採点＆ツッコミしてくれる大喜利バトル")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("大喜利バトルを開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, 学校, 会社）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("自分でお題を直接指定したい場合に入力（任意）")
            .setMaxLength(150)
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("seconds")
            .setDescription("投稿受付時間（20〜180秒、デフォルト60秒）")
            .setMinValue(20)
            .setMaxValue(180)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中の大喜利バトルを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getOgiriSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでに大喜利バトルが進行中です！中止するには `/ogiri cancel` を実行してください。",
          ephemeral: true,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;
      const seconds =
        interaction.options.getInteger("seconds") ?? DEFAULT_SECONDS;

      await interaction.deferReply();

      try {
        const topic = customTopic ?? (await generateOgiriTopic(theme));
        const endUnix = Math.floor((Date.now() + seconds * 1000) / 1000);

        const session: OgiriSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          topic,
          endUnix,
          entries: new Map(),
          judging: false,
        };

        startOgiriSession(session);
        const msg = await interaction.editReply({
          embeds: [buildOgiriBoardEmbed(session)],
          components: [buildOgiriButtons(false)],
        });
        session.boardMessage = msg;

        session.timer = setTimeout(() => {
          void finishAndJudgeOgiri(session);
        }, seconds * 1000);
      } catch (error) {
        console.error("Gemini API error (/ogiri start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelOgiriSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中の大喜利バトルを中止しました。"
          : "このチャンネルで進行中の大喜利バトルはありません。",
        ephemeral: true,
      });
    }
  },
};
