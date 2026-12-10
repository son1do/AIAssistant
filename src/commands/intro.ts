import {
  GuildMember,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { playIntroAudioInVc } from "../discord/audioDecoder.js";
import { fetchNextIntroQuestion } from "../discord/introFetcher.js";
import {
  buildIntroAudioAttachment,
  buildIntroBoardEmbed,
  buildIntroButtons,
  buildShuffledIntroChoices,
  cancelIntroSession,
  formatIntroSettingsSummary,
  getIntroSession,
  revealIntroAnswer,
  startIntroSession,
  updateIntroSessionSettings,
  type IntroSession,
} from "../discord/introGame.js";
import { buildIntroRankingEmbed } from "../discord/introRanking.js";
import { formatErrorMessage } from "../discord/stream.js";
import type { AnisonEra, IntroDifficulty, IntroGenre } from "../gemini.js";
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
        .addStringOption((option) =>
          option
            .setName("difficulty")
            .setDescription("難易度（省略時は中級）")
            .addChoices(
              { name: "🟢 初級（超有名ヒット曲）", value: "easy" },
              { name: "🟡 中級（定番〜人気曲）", value: "normal" },
              { name: "🔴 上級（通好み・隠れた名曲）", value: "hard" },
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
        )
        .addBooleanOption((option) =>
          option
            .setName("vc")
            .setDescription("試聴音源をチャット添付せず VC で直接流す（通話メンバー同時早押し）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("config")
        .setDescription("進行中のイントロクイズの難易度・テーマを次の曲から変更します")
        .addStringOption((option) =>
          option
            .setName("difficulty")
            .setDescription("難易度")
            .addChoices(
              { name: "🟢 初級（超有名ヒット曲）", value: "easy" },
              { name: "🟡 中級（定番〜人気曲）", value: "normal" },
              { name: "🔴 上級（通好み・隠れた名曲）", value: "hard" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("genre")
            .setDescription("テーマ（ジャンル）を変更（アーティスト縛りは自動解除）")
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
            .setDescription("アーティスト縛りを指定（例: YOASOBI, 米津玄師）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("era")
            .setDescription("年代指定")
            .addChoices(
              { name: "全年代", value: "all" },
              { name: "1990年代", value: "1990s" },
              { name: "2000年代", value: "2000s" },
              { name: "2010年代", value: "2010s" },
              { name: "2020年代", value: "2020s" },
            )
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("clear_artist")
            .setDescription("アーティスト縛りを解除してジャンル出題に戻す")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("ranking")
        .setDescription("サーバーのイントロ＆アニソン累計正解数ランキングと解放称号を表示します"),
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
      const difficulty =
        (interaction.options.getString("difficulty") as IntroDifficulty | null) ??
        "normal";
      const durationSec =
        interaction.options.getInteger("seconds") ?? DEFAULT_DURATION_SEC;
      const vcMode = interaction.options.getBoolean("vc") ?? false;

      await interaction.deferReply();

      try {
        const question = await fetchNextIntroQuestion(
          genre,
          artistFilter,
          era,
          [],
          difficulty,
        );
        const { choices, correctIndex } = buildShuffledIntroChoices(question);
        const endUnix = Math.floor(Date.now() / 1000) + durationSec;

        const session: IntroSession = {
          guildId: interaction.guildId ?? undefined,
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          genre,
          difficulty,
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
          vcMode,
        };

        let files = [buildIntroAudioAttachment(session)];
        let vcFallbackNote = "";
        if (vcMode && interaction.guild) {
          const member =
            interaction.member instanceof GuildMember ? interaction.member : null;
          const playRes = await playIntroAudioInVc({
            guild: interaction.guild,
            member,
            audioBuffer: question.audioBuffer,
            ext: "m4a",
          });
          if (playRes.ok) {
            session.vcChannelId = playRes.vcId;
            session.cachedPcm = playRes.pcm ?? null;
            files = [];
          } else {
            session.vcMode = false;
            vcFallbackNote = `⚠️ VC 直接再生できなかったためチャット添付へ切り替えました（${playRes.error ?? "不明なエラー"}）`;
          }
        }

        startIntroSession(session);
        const msg = await interaction.editReply({
          content: vcFallbackNote || undefined,
          embeds: [buildIntroBoardEmbed(session)],
          components: buildIntroButtons(session, false),
          files,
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

    if (sub === "config") {
      const current = getIntroSession(interaction.channelId);
      if (!current) {
        await interaction.reply({
          content: "⚠️ このチャンネルで進行中のイントロクイズはありません。先に `/intro start` で開始してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const difficulty = interaction.options.getString("difficulty") as IntroDifficulty | null;
      const genre = interaction.options.getString("genre") as IntroGenre | null;
      const era = interaction.options.getString("era") as AnisonEra | null;
      const artist = interaction.options.getString("artist");
      const clearArtist = interaction.options.getBoolean("clear_artist") ?? false;

      const updated = updateIntroSessionSettings(interaction.channelId, {
        difficulty: difficulty ?? undefined,
        genre: genre ?? undefined,
        era: era ?? undefined,
        artistFilter: clearArtist ? null : artist !== null ? artist : undefined,
      });

      await interaction.reply({
        content:
          `⚙️ 次の曲からイントロクイズの設定を変更しました！（スコア＆ラウンド引き継ぎ）\n` +
          `${formatIntroSettingsSummary(updated!)}`,
      });
      return;
    }

    if (sub === "ranking") {
      if (!interaction.guildId || !interaction.guild) {
        await interaction.reply({
          content: "このコマンドはサーバー内でのみ利用できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        embeds: [buildIntroRankingEmbed(interaction.guild.name, interaction.guildId)],
      });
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
