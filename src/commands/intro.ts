import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { fetchNextIntroQuestion } from "../discord/introFetcher.js";
import {
  buildIntroAudioAttachment,
  buildIntroBoardEmbed,
  buildIntroButtons,
  buildShuffledIntroChoices,
  cancelIntroSession,
  getIntroSession,
  revealIntroAnswer,
  startIntroSession,
  type IntroSession,
} from "../discord/introGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import type { AnisonEra, IntroGenre } from "../gemini.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_DURATION_SEC = 45;

export const introCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("intro")
    .setDescription(
      "ジャンル自由の30秒試聴イントロドン！J-POP・ボカロ・邦ロック・洋楽・アーティスト縛り対応",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("イントロクイズを開始します")
        .addStringOption((option) =>
          option
            .setName("genre")
            .setDescription("音楽ジャンル（省略時はJ-POP）")
            .addChoices(
              { name: "J-POP（王道ヒット曲）", value: "jpop" },
              { name: "ボカロ（ボーカロイド名曲）", value: "vocaloid" },
              { name: "邦ロック（バンド名曲）", value: "jrock" },
              { name: "洋楽（世界的大ヒット）", value: "western" },
              { name: "懐メロ（平成・昭和の名曲）", value: "classic_jp" },
              { name: "ゲーム音楽・サントラ", value: "game" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("artist")
            .setDescription(
              "アーティスト縛り（任意・例: 米津玄師, YOASOBI, Vaundy, Mrs. GREEN APPLE）",
            )
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("era")
            .setDescription("年代指定（省略時は全年代）")
            .addChoices(
              { name: "全年代", value: "all" },
              { name: "1990年代", value: "1990s" },
              { name: "2000年代", value: "2000s" },
              { name: "2010年代", value: "2010s" },
              { name: "2020年代", value: "2020s" },
            )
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
        .setDescription("このチャンネルで進行中のイントロクイズを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getIntroSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにイントロクイズが進行中です！中止するには `/intro cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const genre =
        (interaction.options.getString("genre") as IntroGenre | null) ?? "jpop";
      const artistFilter =
        interaction.options.getString("artist")?.trim() || undefined;
      const era =
        (interaction.options.getString("era") as AnisonEra | null) ?? "all";
      const durationSec =
        interaction.options.getInteger("seconds") ?? DEFAULT_DURATION_SEC;

      await interaction.deferReply();

      try {
        const question = await fetchNextIntroQuestion(
          genre,
          artistFilter,
          era,
          [],
        );
        const { choices, correctIndex } = buildShuffledIntroChoices(question);
        const endUnix = Math.floor(Date.now() / 1000) + durationSec;

        const session: IntroSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          genre,
          artistFilter,
          era,
          durationSec,
          round: 1,
          previousSongs: [
            `${question.candidate.songTitle} (${question.candidate.artist})`,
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

        startIntroSession(session);
        const msg = await interaction.editReply({
          embeds: [buildIntroBoardEmbed(session)],
          components: buildIntroButtons(session, false),
          files: [buildIntroAudioAttachment(session)],
        });
        session.boardMessage = msg;

        session.timer = setTimeout(() => {
          void revealIntroAnswer(session);
        }, durationSec * 1000);
      } catch (error) {
        console.error("Intro start error:", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelIntroSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のイントロクイズを中止しました。"
          : "このチャンネルで進行中のイントロクイズはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
