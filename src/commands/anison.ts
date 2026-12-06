import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { fetchNextAnisonQuestion } from "../discord/anisonFetcher.js";
import {
  buildAnisonAudioAttachment,
  buildAnisonBoardEmbed,
  buildAnisonButtons,
  buildShuffledChoices,
  cancelAnisonSession,
  getAnisonSession,
  revealAnisonAnswer,
  startAnisonSession,
  type AnisonSession,
} from "../discord/anisonGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import type { AnisonEra } from "../gemini.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_DURATION_SEC = 45;

export const anisonCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("anison")
    .setDescription(
      "30秒試聴音源を聴いてアニメ名を当てるアニソン4択クイズ！",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("アニソン当てクイズを開始します")
        .addStringOption((option) =>
          option
            .setName("era")
            .setDescription("出題する年代（省略時は全年代ミックス）")
            .addChoices(
              { name: "全年代ミックス（名作定番）", value: "all" },
              { name: "1990年代（懐かし名作）", value: "1990s" },
              { name: "2000年代", value: "2000s" },
              { name: "2010年代", value: "2010s" },
              { name: "2020年代（近年のヒット）", value: "2020s" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("ジャンル・縛り（任意・例: ジャンプ, ロボット, 映画, 恋愛）")
            .setMaxLength(40)
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("seconds")
            .setDescription("1問あたりの制限時間（15〜120秒・省略時は45秒）")
            .setMinValue(15)
            .setMaxValue(120)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のアニソン当てクイズを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getAnisonSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにアニソン当てクイズが進行中です！中止するには `/anison cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const era =
        (interaction.options.getString("era") as AnisonEra | null) ?? "all";
      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const durationSec =
        interaction.options.getInteger("seconds") ?? DEFAULT_DURATION_SEC;

      await interaction.deferReply();

      try {
        const question = await fetchNextAnisonQuestion(era, theme, []);
        const { choices, correctIndex } = buildShuffledChoices(question);
        const endUnix = Math.floor(Date.now() / 1000) + durationSec;

        const session: AnisonSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          era,
          theme,
          durationSec,
          round: 1,
          previousSongs: [
            `${question.candidate.songTitle} (${question.candidate.animeTitle})`,
          ],
          totalScores: new Map(),
          question,
          choices,
          correctIndex,
          answers: new Map(),
          endUnix,
          phase: "answering",
          busy: false,
        };

        startAnisonSession(session);
        const msg = await interaction.editReply({
          embeds: [buildAnisonBoardEmbed(session)],
          components: buildAnisonButtons(session, false),
          files: [buildAnisonAudioAttachment(session)],
        });
        session.boardMessage = msg;

        session.timer = setTimeout(() => {
          void revealAnisonAnswer(session);
        }, durationSec * 1000);
      } catch (error) {
        console.error("Anison start error:", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelAnisonSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のアニソン当てクイズを中止しました。"
          : "このチャンネルで進行中のアニソン当てクイズはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
