import {
  AttachmentBuilder,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Message,
} from "discord.js";
import { downloadImageBuffer } from "../discord/pakutasoOgiri.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  APPRAISER_LABELS,
  appraiseImage,
  type AppraiserStyle,
} from "../gemini.js";
import type { SlashCommand } from "./index.js";

const MESSAGE_LINK_RE =
  /^https?:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/channels\/(\d+|@me)\/(\d{17,22})\/(\d{17,22})(?:\/)?$/i;
const MESSAGE_ID_RE = /^\d{17,22}$/;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)(?:\?.*)?$/i;

export function parseDiscordMessageReference(
  raw: string,
  fallbackChannelId: string,
): { channelId: string; messageId: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const linkMatch = MESSAGE_LINK_RE.exec(trimmed);
  if (linkMatch) {
    return { channelId: linkMatch[2], messageId: linkMatch[3] };
  }
  if (MESSAGE_ID_RE.test(trimmed)) {
    return { channelId: fallbackChannelId, messageId: trimmed };
  }
  return null;
}

export function extractImageUrlFromMessage(
  message: Pick<Message, "attachments" | "embeds">,
): string | null {
  for (const att of message.attachments.values()) {
    if (
      att.contentType?.startsWith("image/") ||
      IMAGE_EXT_RE.test(att.name ?? "") ||
      IMAGE_EXT_RE.test(att.url ?? "")
    ) {
      return att.url;
    }
  }
  for (const emb of message.embeds ?? []) {
    if (emb.image?.url) return emb.image.url;
    if (emb.thumbnail?.url) return emb.thumbnail.url;
  }
  return null;
}

export async function appraiseImageFromUrl(params: {
  imageUrl: string;
  requester: string;
  appraiser?: AppraiserStyle;
  note?: string;
  sourceAuthorName?: string;
  sourceMessageUrl?: string;
}): Promise<{ embed: EmbedBuilder; files: AttachmentBuilder[] } | null> {
  const appraiser = params.appraiser ?? "antique";
  const downloaded = await downloadImageBuffer(params.imageUrl);
  if (!downloaded) return null;

  const result = await appraiseImage(
    {
      mimeType: downloaded.mimeType,
      data: downloaded.buffer.toString("base64"),
    },
    appraiser,
    params.note,
  );

  const fileName = `appraise_${Date.now()}.${downloaded.ext}`;
  const imageFile = new AttachmentBuilder(downloaded.buffer, {
    name: fileName,
  });

  const descLines = [
    `💰 **鑑定額**: **${result.estimatedValue}**`,
    `🏆 **総合評価**: **${result.score} / 100点**（ランク: **${result.rank}**）`,
    "",
    `> 「${result.catchphrase}」`,
  ];
  if (params.sourceAuthorName && params.sourceMessageUrl) {
    descLines.push(
      "",
      `📌 **対象投稿**: ${params.sourceAuthorName} さんの画像（[元メッセージを見る](${params.sourceMessageUrl})）`,
    );
  }

  const embed = new EmbedBuilder()
    .setColor(0xf39c12)
    .setTitle(`🏺 鑑定結果：『${result.itemTitle}』`)
    .setDescription(descLines.join("\n"))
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
      text: `依頼人: ${params.requester}${params.sourceAuthorName ? `｜投稿者: ${params.sourceAuthorName}` : ""}${params.note ? `｜補足: ${params.note}` : ""}`,
    });

  return { embed, files: [imageFile] };
}

export const appraiseCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("appraise")
    .setDescription(
      "AIなんでも鑑定団！添付画像・過去投稿（リンク/ID）・直近の投稿画像を100点採点＆査定額つきで鑑定します",
    )
    .addAttachmentOption((option) =>
      option
        .setName("image")
        .setDescription(
          "鑑定してほしい写真・スクショ（省略時は message 指定または直近の投稿画像を自動鑑定）",
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("message")
        .setDescription(
          "すでに投稿された画像のメッセージリンク または メッセージID（省略時は直近の画像を自動取得）",
        )
        .setMaxLength(160)
        .setRequired(false),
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
    const attachment = interaction.options.getAttachment("image");
    const messageRefRaw = interaction.options.getString("message")?.trim() || "";
    const appraiser =
      (interaction.options.getString("appraiser") as AppraiserStyle | null) ??
      "antique";
    const note = interaction.options.getString("note")?.trim() || undefined;

    if (attachment && !attachment.contentType?.startsWith("image/")) {
      await interaction.reply({
        content:
          "画像ファイル（PNG / JPEG / WebP / GIF）を添付して実行してください！",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    try {
      let targetImageUrl: string | null = attachment?.url ?? null;
      let sourceAuthorName: string | undefined;
      let sourceMessageUrl: string | undefined;

      if (!targetImageUrl && messageRefRaw) {
        const ref = parseDiscordMessageReference(
          messageRefRaw,
          interaction.channelId,
        );
        if (!ref) {
          await interaction.editReply(
            "⚠️ `message` には Discord のメッセージリンク（右クリック→「メッセージリンクをコピー」）またはメッセージ ID を指定してください。",
          );
          return;
        }
        const targetCh =
          ref.channelId === interaction.channelId
            ? interaction.channel
            : await interaction.client.channels
                .fetch(ref.channelId)
                .catch(() => null);
        if (
          !targetCh?.isTextBased() ||
          !("messages" in targetCh) ||
          ("guildId" in targetCh &&
            interaction.guildId &&
            targetCh.guildId !== interaction.guildId)
        ) {
          await interaction.editReply(
            "⚠️ 指定されたチャンネルのメッセージを取得できませんでした（同じサーバー内の閲覧可能なチャンネルを指定してください）。",
          );
          return;
        }
        const targetMsg = await targetCh.messages
          .fetch(ref.messageId)
          .catch(() => null);
        if (!targetMsg) {
          await interaction.editReply(
            "⚠️ 指定されたメッセージが見つかりませんでした。",
          );
          return;
        }
        targetImageUrl = extractImageUrlFromMessage(targetMsg);
        if (!targetImageUrl) {
          await interaction.editReply(
            "⚠️ 指定されたメッセージに鑑定できる画像が含まれていません。",
          );
          return;
        }
        sourceAuthorName =
          targetMsg.member?.displayName ||
          targetMsg.author.displayName ||
          targetMsg.author.username;
        sourceMessageUrl = targetMsg.url;
      }

      if (!targetImageUrl) {
        const ch = interaction.channel;
        if (!ch?.isTextBased() || !("messages" in ch)) {
          await interaction.editReply(
            "⚠️ 画像を添付するか、`message` オプションでメッセージリンクを指定してください。",
          );
          return;
        }
        const recent = await ch.messages.fetch({ limit: 20 }).catch(() => null);
        if (recent) {
          for (const msg of recent.values()) {
            if (msg.author.bot) continue;
            const imgUrl = extractImageUrlFromMessage(msg);
            if (imgUrl) {
              targetImageUrl = imgUrl;
              sourceAuthorName =
                msg.member?.displayName ||
                msg.author.displayName ||
                msg.author.username;
              sourceMessageUrl = msg.url;
              break;
            }
          }
        }
        if (!targetImageUrl) {
          await interaction.editReply(
            "⚠️ 直近 20 件のメッセージに画像が見つかりませんでした。画像を直接添付するか、`message` にメッセージリンクを指定してください。",
          );
          return;
        }
      }

      const requester =
        interaction.user.displayName || interaction.user.username;
      const appraised = await appraiseImageFromUrl({
        imageUrl: targetImageUrl,
        requester,
        appraiser,
        note,
        sourceAuthorName,
        sourceMessageUrl,
      });
      if (!appraised) {
        await interaction.editReply(
          "画像の読み込みに失敗しました（10MB以下の画像でお試しください）。",
        );
        return;
      }

      await interaction.editReply({
        embeds: [appraised.embed],
        files: appraised.files,
      });
    } catch (error) {
      console.error("Gemini API error (/appraise):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
