import {
  MessageFlags,
  AttachmentBuilder,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { downloadImageBuffer } from "../discord/pakutasoOgiri.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  APPRAISER_LABELS,
  appraiseImage,
  type AppraiserStyle,
} from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const appraiseCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("appraise")
    .setDescription(
      "AIなんでも鑑定団！添付した写真やスクショを100点採点＆査定額つきで鑑定します",
    )
    .addAttachmentOption((option) =>
      option
        .setName("image")
        .setDescription("鑑定してほしい写真・スクショ（料理・デスク・ゲーム画面・ペット等）")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("appraiser")
        .setDescription("鑑定士のタイプ（省略時はなんでも鑑定団風）")
        .addChoices(
          { name: "🏺 なんでも鑑定団風（査定額＆名調子）", value: "antique" },
          { name: "🍽️ ミシュラン審査員風（エレガント辛口）", value: "michelin" },
          { name: "🎨 美術評論家風（芸術性を大真面目に語る）", value: "art" },
          { name: "🎮 熱血オタク鑑定士（愛と解像度が重すぎる）", value: "otaku" },
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("note")
        .setDescription("補足・アピールポイント（任意・例: 初めて作ったオムライス）")
        .setMaxLength(100)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const attachment = interaction.options.getAttachment("image", true);
    if (!attachment.contentType?.startsWith("image/")) {
      await interaction.reply({
        content:
          "画像ファイル（PNG / JPEG / WebP / GIF）を添付して実行してください！",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const appraiser =
      (interaction.options.getString("appraiser") as AppraiserStyle | null) ??
      "antique";
    const note = interaction.options.getString("note")?.trim() || undefined;

    await interaction.deferReply();

    try {
      const downloaded = await downloadImageBuffer(attachment.url);
      if (!downloaded) {
        await interaction.editReply(
          "画像の読み込みに失敗しました（10MB以下の画像でお試しください）。",
        );
        return;
      }

      const result = await appraiseImage(
        {
          mimeType: downloaded.mimeType,
          data: downloaded.buffer.toString("base64"),
        },
        appraiser,
        note,
      );

      const fileName = `appraise_${Date.now()}.${downloaded.ext}`;
      const imageFile = new AttachmentBuilder(downloaded.buffer, {
        name: fileName,
      });
      const requester =
        interaction.user.displayName || interaction.user.username;

      const embed = new EmbedBuilder()
        .setColor(0xf39c12)
        .setTitle(`🏺 鑑定結果：『${result.itemTitle}』`)
        .setDescription(
          [
            `💰 **鑑定額**: **${result.estimatedValue}**`,
            `🏆 **総合評価**: **${result.score} / 100点**（ランク: **${result.rank}**）`,
            "",
            `> 「${result.catchphrase}」`,
          ].join("\n"),
        )
        .setImage(`attachment://${fileName}`)
        .addFields(
          {
            name: "✨ 注目ポイント",
            value: result.goodPoints.map((p) => `• ${p}`).join("\n").slice(0, 1020),
          },
          {
            name: `🎙️ 鑑定コメント（${APPRAISER_LABELS[appraiser]}）`,
            value: result.critique.slice(0, 1020),
          },
        )
        .setFooter({
          text: `依頼人: ${requester}${note ? `｜補足: ${note}` : ""}`,
        });

      await interaction.editReply({
        embeds: [embed],
        files: [imageFile],
      });
    } catch (error) {
      console.error("Gemini API error (/appraise):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
