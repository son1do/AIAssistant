import {
  GuildMember,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { playIntroAudioInVc } from "../discord/audioDecoder.js";
import { fetchNextAnisonQuestion } from "../discord/anisonFetcher.js";
import {
  buildAnisonAudioAttachment,
  buildAnisonBoardEmbed,
  buildAnisonButtons,
  buildShuffledChoices,
  cancelAnisonSession,
  formatAnisonSettingsSummary,
  getAnisonSession,
  revealAnisonAnswer,
  startAnisonSession,
  updateAnisonSessionSettings,
  type AnisonSession,
} from "../discord/anisonGame.js";
import { buildIntroRankingEmbed } from "../discord/introRanking.js";
import { formatErrorMessage } from "../discord/stream.js";
import type { AnisonEra, IntroDifficulty } from "../gemini.js";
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
        .addStringOption((option) =>
          option
            .setName("difficulty")
            .setDescription("難易度（省略時は中級）")
            .addChoices(
              { name: "🟢 初級（国民的アニメ代表曲）", value: "easy" },
              { name: "🟡 中級（定番〜人気作）", value: "normal" },
              { name: "🔴 上級（通好み・深夜/劇場版/ED）", value: "hard" },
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
        .setDescription("進行中のアニソン当てクイズの難易度・年代・テーマを次の曲から変更します")
        .addStringOption((option) =>
          option
            .setName("difficulty")
            .setDescription("難易度")
            .addChoices(
              { name: "🟢 初級（国民的アニメ代表曲）", value: "easy" },
              { name: "🟡 中級（定番〜人気作）", value: "normal" },
              { name: "🔴 上級（通好み・深夜/劇場版/ED）", value: "hard" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("era")
            .setDescription("出題する年代")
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
            .setDescription("テーマ・縛り（例: ジャンプ, ロボット, 映画）")
            .setMaxLength(40)
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("clear_theme")
            .setDescription("テーマ・縛りを解除する")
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
      const difficulty =
        (interaction.options.getString("difficulty") as IntroDifficulty | null) ??
        "normal";
      const durationSec =
        interaction.options.getInteger("seconds") ?? DEFAULT_DURATION_SEC;
      const vcMode = interaction.options.getBoolean("vc") ?? false;

      await interaction.deferReply();

      try {
        const question = await fetchNextAnisonQuestion(
          era,
          theme,
          [],
          difficulty,
        );
        const { choices, correctIndex } = buildShuffledChoices(question);
        const endUnix = Math.floor(Date.now() / 1000) + durationSec;

        const session: AnisonSession = {
          guildId: interaction.guildId ?? undefined,
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          era,
          difficulty,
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
          vcMode,
        };

        let files = [buildAnisonAudioAttachment(session)];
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

        startAnisonSession(session);
        const msg = await interaction.editReply({
          content: vcFallbackNote || undefined,
          embeds: [buildAnisonBoardEmbed(session)],
          components: buildAnisonButtons(session, false),
          files,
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

    if (sub === "config") {
      const current = getAnisonSession(interaction.channelId);
      if (!current) {
        await interaction.reply({
          content: "⚠️ このチャンネルで進行中のアニソン当てクイズはありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const difficulty = interaction.options.getString("difficulty") as IntroDifficulty | null;
      const era = interaction.options.getString("era") as AnisonEra | null;
      const theme = interaction.options.getString("theme");
      const clearTheme = interaction.options.getBoolean("clear_theme") ?? false;
      const updated = updateAnisonSessionSettings(interaction.channelId, {
        difficulty: difficulty ?? undefined,
        era: era ?? undefined,
        theme: clearTheme ? null : theme !== null ? theme : undefined,
      });
      await interaction.reply({
        content:
          `⚙️ 次の曲からアニソン当てクイズの設定を変更しました！（スコア＆ラウンド引き継ぎ）\n` +
          `${formatAnisonSettingsSummary(updated!)}`,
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
