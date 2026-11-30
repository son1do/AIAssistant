import {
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
          ephemeral: true,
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
          ephemeral: true,
        });
        return;
      }

      const durationMs = endAt - now;
      if (durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
        await interaction.reply({
          content: "受付時間は **20秒〜7日以内** で指定してください。",
          ephemeral: true,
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
