import {
  MessageFlags,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  attachSessionPhoto,
  buildOgiriBoardEmbed,
  buildOgiriButtons,
  buildOgiriPhotoFiles,
  cancelOgiriSession,
  finishAndJudgeOgiri,
  getOgiriSession,
  startOgiriSession,
  type OgiriMode,
  type OgiriSession,
} from "../discord/ogiriGame.js";
import { fetchRandomPakutasoPhoto } from "../discord/pakutasoOgiri.js";
import { formatErrorMessage } from "../discord/stream.js";
import { parseRemindTime } from "../discord/time.js";
import { generateOgiriTopic, type OgiriJudgeStyle } from "../gemini.js";
import { getOgiriCareerStats, getOgiriHallOfFame } from "../state.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_TIME_INPUT = "1h";
const MIN_DURATION_MS = 20_000; // 20秒
const MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7日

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
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription(
              "受付時間・締切（例: 60s / 30m / 3h / 24h / 21:00 / 省略時は1時間）",
            )
            .setMaxLength(40)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("mode")
            .setDescription("お題の形式（省略時はテキストお題）")
            .addChoices(
              { name: "テキストお題（標準・AI生成）", value: "text" },
              { name: "写真で一言（ぱくたそ大喜利から自動取得）", value: "photo" },
            )
            .setRequired(false),
        )
        .addAttachmentOption((option) =>
          option
            .setName("image")
            .setDescription("自分で用意した写真で一言をやる場合に添付（任意）")
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("judge")
            .setDescription("AI審査員のタイプ（省略時は標準）")
            .addChoices(
              { name: "標準（愛あるツッコミ）", value: "standard" },
              { name: "超辛口（賞レース審査員風）", value: "strict" },
              { name: "甘々（何でも爆笑＆ベタ褒め）", value: "sweet" },
              { name: "関西弁のお笑い師匠", value: "kansai" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("stats")
        .setDescription(
          "このサーバーの /ogiri 歴代ランキング・殿堂入り神ボケ集を表示します",
        )
        .addUserOption((option) =>
          option
            .setName("user")
            .setDescription("特定のメンバーの詳細戦績を見る場合に指定（任意）")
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
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;
      const timeInput =
        interaction.options.getString("time")?.trim() || DEFAULT_TIME_INPUT;
      const modeOpt = interaction.options.getString("mode");
      const imageAttachment = interaction.options.getAttachment("image");
      const judgeStyle =
        (interaction.options.getString("judge") as OgiriJudgeStyle | null) ??
        "standard";

      if (
        imageAttachment &&
        !imageAttachment.contentType?.startsWith("image/")
      ) {
        await interaction.reply({
          content: "添付ファイルは画像（PNG / JPEG / WebP / GIF）を指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const mode: OgiriMode =
        imageAttachment || modeOpt === "photo" ? "photo" : "text";

      const now = Date.now();
      const endAt = parseRemindTime(timeInput, new Date(now));
      if (!endAt) {
        await interaction.reply({
          content:
            "時間の形式を認識できませんでした。\n例: `60s` / `30m` / `3h` / `24h` / `21:00` / `12/01 21:00`",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const durationMs = endAt - now;
      if (durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
        await interaction.reply({
          content: "受付時間は **20秒〜7日以内** で指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();

      try {
        let topic: string;
        let photoUrl: string | undefined;
        let photoAlt: string | undefined;
        let photoPageUrl: string | undefined;

        if (mode === "photo") {
          if (imageAttachment) {
            photoUrl = imageAttachment.url;
            photoAlt = imageAttachment.name;
            topic = customTopic ?? "この写真で一言！";
          } else {
            const photo = await fetchRandomPakutasoPhoto();
            photoUrl = photo.imageUrl;
            photoAlt = photo.alt;
            photoPageUrl = photo.pageUrl;
            topic = customTopic ?? "この写真で一言！";
          }
        } else {
          topic = customTopic ?? (await generateOgiriTopic(theme));
        }

        const endUnix = Math.floor(endAt / 1000);

        const session: OgiriSession = {
          channelId: interaction.channelId,
          guildId: interaction.guildId ?? undefined,
          hostId: interaction.user.id,
          mode,
          theme,
          judgeStyle,
          durationMs,
          round: 1,
          previousTopics: [topic],
          previousPhotoUrls: photoUrl ? [photoUrl] : [],
          totalScores: new Map(),
          topic,
          photoUrl,
          photoAlt,
          photoPageUrl,
          phase: "collecting",
          endUnix,
          entries: new Map(),
          judging: false,
        };

        if (mode === "photo" && photoUrl) {
          await attachSessionPhoto(session, photoUrl);
        }

        startOgiriSession(session);
        const msg = await interaction.editReply({
          embeds: [buildOgiriBoardEmbed(session)],
          components: [buildOgiriButtons(false)],
          files: buildOgiriPhotoFiles(session),
        });
        session.boardMessage = msg;

        session.timer = setTimeout(() => {
          void finishAndJudgeOgiri(session);
        }, durationMs);
      } catch (error) {
        console.error("Gemini API error (/ogiri start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "stats") {
      const scopeId = interaction.guildId ?? interaction.channelId;
      const allStats = getOgiriCareerStats(scopeId);
      const hallOfFame = getOgiriHallOfFame(scopeId);
      const targetUser = interaction.options.getUser("user");

      if (allStats.length === 0) {
        await interaction.reply({
          content:
            "まだ大喜利の戦績データがありません！`/ogiri start` で遊ぶと自動で記録されます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (targetUser) {
        const idx = allStats.findIndex((s) => s.userId === targetUser.id);
        if (idx === -1) {
          await interaction.reply({
            content: `**${targetUser.displayName || targetUser.username}** さんの大喜利戦績はまだありません。`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const s = allStats[idx];
        const avg =
          s.roundsPlayed > 0
            ? (s.totalScore / s.roundsPlayed).toFixed(1)
            : "-";
        const embed = new EmbedBuilder()
          .setColor(0xff9f43)
          .setTitle(`🎤 ${s.name} さんの /ogiri 通算戦績`)
          .setDescription(
            [
              `📊 **サーバー順位**: **${idx + 1}位** / ${allStats.length}人`,
              `✨ **累計得点**: **${s.totalScore}点**`,
              `📈 **平均得点**: **${avg}点**（全 ${s.roundsPlayed} ボケ）`,
              `🔥 **自己最高点**: **${s.bestScore}点**`,
              `👑 **通算優勝回数**: **${s.wins}回**（参加 ${s.gamesPlayed}大会）`,
              `🥇 **ラウンド MVP**: **${s.mvpCount}回**`,
            ].join("\n"),
          );

        const userHof = hallOfFame
          .filter((e) => e.userId === targetUser.id)
          .slice(0, 3);
        if (userHof.length > 0) {
          const hofLines = userHof.map(
            (e, i) =>
              `**${i + 1}. [${e.score}点]** _${e.topic.slice(0, 30)}_\n> 「${e.answer.slice(0, 80)}」\n💬 ${e.tsukkomi.slice(0, 80)}`,
          );
          embed.addFields({
            name: "🌟 殿堂入りボケ（代表作）",
            value: hofLines.join("\n\n").slice(0, 1020),
          });
        }

        await interaction.reply({ embeds: [embed] });
        return;
      }

      const medals = ["👑", "🥈", "🥉"];
      const top = allStats.slice(0, 10);
      const lines = top.map((s, idx) => {
        const badge = medals[idx] ?? `${idx + 1}位`;
        const avg =
          s.roundsPlayed > 0
            ? (s.totalScore / s.roundsPlayed).toFixed(1)
            : "-";
        return `${badge} **${s.name}** — **${s.totalScore}点**｜優勝 ${s.wins}回｜MVP ${s.mvpCount}回｜平均 ${avg}点（${s.roundsPlayed}本）`;
      });

      const embed = new EmbedBuilder()
        .setColor(0xff9f43)
        .setTitle("🏆 /ogiri サーバー歴代ランキング（Top 10）")
        .setDescription(lines.join("\n"))
        .setFooter({
          text: `集計プレイヤー数: ${allStats.length}人｜個人詳細は /ogiri stats user:@名前`,
        });

      if (hallOfFame.length > 0) {
        const hofLines: string[] = [];
        for (let i = 0; i < Math.min(hallOfFame.length, 5); i++) {
          const e = hallOfFame[i];
          const entryText = `**${i + 1}. [${e.score}点] ${e.author}**（${e.topic.slice(0, 28)}）\n> 「${e.answer.slice(0, 70)}」\n💬 ${e.tsukkomi.slice(0, 70)}`;
          if (hofLines.join("\n\n").length + entryText.length + 2 > 1020) break;
          hofLines.push(entryText);
        }
        if (hofLines.length > 0) {
          embed.addFields({
            name: "🌟 殿堂入り「神ボケ集」",
            value: hofLines.join("\n\n"),
          });
        }
      }

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "cancel") {
      const ended = cancelOgiriSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中の大喜利バトルを中止しました。"
          : "このチャンネルで進行中の大喜利バトルはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
