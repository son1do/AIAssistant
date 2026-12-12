import {
  AttachmentBuilder,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  type EmojiStudioKind,
  generateEmojiArtWithGemini,
  processImageToDiscordAsset,
  sanitizeEmojiName,
} from "../discord/emojiStudio.js";
import type { SlashCommand } from "./index.js";

export const emojistudioCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("emojistudio")
    .setDescription(
      "AI 生成または手持ち画像から Discord カスタム絵文字(128px)・スタンプ(320px)を作成＆即登録します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("from-image")
        .setDescription("添付画像を 128×128 絵文字 / 320×320 スタンプ用 PNG に変換＆登録")
        .addAttachmentOption((opt) =>
          opt.setName("image").setDescription("元画像ファイル").setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("絵文字/スタンプ名（英数字と_）")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("kind")
            .setDescription("作成サイズ種別")
            .addChoices(
              { name: "カスタム絵文字 (128×128 PNG)", value: "emoji" },
              { name: "スタンプ (320×320 PNG)", value: "sticker" },
            ),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("remove_white_bg")
            .setDescription("白背景を自動透過する（既定: OFF）"),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("round")
            .setDescription("円形に切り抜く（既定: OFF）"),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("register")
            .setDescription("このサーバーへそのまま登録する（要・絵文字管理権限）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("generate")
        .setDescription("テキスト指示から AI が絵文字イラストを生成＆透過リサイズ")
        .addStringOption((opt) =>
          opt
            .setName("prompt")
            .setDescription("作りたい絵文字の内容（例: ラーメンを食べる柴犬）")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("絵文字/スタンプ名（英数字と_）")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("kind")
            .setDescription("作成サイズ種別")
            .addChoices(
              { name: "カスタム絵文字 (128×128 PNG)", value: "emoji" },
              { name: "スタンプ (320×320 PNG)", value: "sticker" },
            ),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("register")
            .setDescription("このサーバーへそのまま登録する（要・絵文字管理権限）"),
        ),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const rawName = interaction.options.getString("name", true);
    const safeName = sanitizeEmojiName(rawName);
    const kind = (interaction.options.getString("kind") || "emoji") as EmojiStudioKind;
    const shouldRegister = Boolean(interaction.options.getBoolean("register"));

    if (shouldRegister) {
      if (!interaction.guild) {
        await interaction.reply({
          content: "サーバー登録オプションはサーバー内チャンネルでのみ利用できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const canManage =
        interaction.memberPermissions?.has(
          PermissionFlagsBits.ManageGuildExpressions,
        ) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
      if (!canManage) {
        await interaction.reply({
          content:
            "サーバーへ直接登録するには「絵文字とスタンプの管理」権限が必要です（`register: false` なら画像生成のみ可能です）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }

    await interaction.deferReply();
    try {
      let sourceBuffer: Buffer;
      let removeWhiteBg = false;
      let roundCrop = false;

      if (sub === "from-image") {
        const attachment = interaction.options.getAttachment("image", true);
        if (
          attachment.contentType &&
          !attachment.contentType.startsWith("image/")
        ) {
          await interaction.editReply("画像ファイルを添付してください。");
          return;
        }
        const res = await fetch(attachment.url, {
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`画像の取得に失敗しました (HTTP ${res.status})`);
        sourceBuffer = Buffer.from(await res.arrayBuffer());
        removeWhiteBg = Boolean(interaction.options.getBoolean("remove_white_bg"));
        roundCrop = Boolean(interaction.options.getBoolean("round"));
      } else {
        const prompt = interaction.options.getString("prompt", true);
        sourceBuffer = await generateEmojiArtWithGemini(prompt);
        removeWhiteBg = true; // AI 生成は白背景を自動透過
      }

      const processed = await processImageToDiscordAsset(sourceBuffer, {
        kind,
        removeWhiteBg,
        roundCrop,
      });
      const fileName = `${safeName}.png`;
      const file = new AttachmentBuilder(processed.buffer, { name: fileName });

      let registeredNote = "画像ファイルとして出力しました（そのままダウンロードして利用できます）。";
      if (shouldRegister && interaction.guild) {
        if (kind === "emoji") {
          const created = await interaction.guild.emojis.create({
            attachment: processed.buffer,
            name: safeName,
            reason: `Emoji Studio by ${interaction.user.tag}`,
          });
          registeredNote = `✅ サーバー絵文字 ${created.toString()} (\`:${created.name}:\`) として登録しました！`;
        } else {
          const created = await interaction.guild.stickers.create({
            file: processed.buffer,
            name: safeName,
            tags: "sparkles",
            description: `Created by Emoji Studio (${interaction.user.tag})`,
          });
          registeredNote = `✅ サーバースタンプ「${created.name}」として登録しました！`;
        }
      }

      const embed = new EmbedBuilder()
        .setColor(0x8b5cf6)
        .setTitle(
          `🎨 絵文字・スタンプ工房 (${kind === "emoji" ? "128×128 絵文字" : "320×320 スタンプ"})`,
        )
        .setDescription(registeredNote)
        .addFields(
          { name: "名前", value: `\`${safeName}\``, inline: true },
          {
            name: "サイズ",
            value: `${processed.width}×${processed.height}px (${processed.sizeKb} KB)`,
            inline: true,
          },
          {
            name: "加工",
            value:
              [
                removeWhiteBg ? "白背景透過" : null,
                roundCrop ? "円形切り抜き" : null,
              ]
                .filter(Boolean)
                .join(" / ") || "透過余白リサイズ",
            inline: true,
          },
        )
        .setImage(`attachment://${fileName}`)
        .setTimestamp();

      await interaction.editReply({ embeds: [embed], files: [file] });
    } catch (err) {
      await interaction.editReply(
        `❌ 絵文字・スタンプ生成エラー: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  },
};
