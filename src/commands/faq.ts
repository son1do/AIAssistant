import crypto from "node:crypto";
import {
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { answerWithGuildFaqRag } from "../discord/faqRag.js";
import {
  getGuildFaqs,
  removeGuildFaq,
  upsertGuildFaq,
} from "../state.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

export const faqCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("faq")
    .setDescription(
      "サーバー専用 FAQ・ルール・名言ナレッジベース（軽量 RAG）を管理・AI 検索します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("ask")
        .setDescription("サーバーの FAQ・ルール・過去の名言をもとに AI が質問へ回答します")
        .addStringOption((opt) =>
          opt
            .setName("question")
            .setDescription("質問内容（例: VC のルールは？ / イベントの参加方法は？）")
            .setMaxLength(300)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("サーバー固有の FAQ・ルール・Wiki テキストを登録します（管理者向け）")
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("項目タイトル（例: サーバールール / VCマナー）")
            .setMaxLength(80)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("content")
            .setDescription("内容テキスト（最大1500文字）")
            .setMaxLength(1500)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("tags")
            .setDescription("検索用タグ（カンマ区切り・任意・例: ルール,初心者,VC）")
            .setMaxLength(120)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーに登録されている FAQ / ナレッジ一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("指定した ID の FAQ / ナレッジを削除します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("削除する FAQ の ID（/faq list で確認）")
            .setMaxLength(32)
            .setRequired(true),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "⚠️ `/faq` はサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "ask") {
      const question = interaction.options.getString("question", true).trim();
      await interaction.deferReply();
      const { answer, hits } = await answerWithGuildFaqRag({
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        question,
      });
      const sources =
        hits.length > 0
          ? `\n\n-# 📚 参照元: ${hits.map((h) => h.title).join(" / ")}`
          : "";
      const chunks = splitMessage(`${answer}${sources}`);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      return;
    }

    if (sub === "list") {
      const list = getGuildFaqs(interaction.guildId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "📭 このサーバーにはまだ FAQ が登録されていません。`/faq add` でルールや Wiki を追加できます！",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const lines = list.slice(0, 20).map(
        (f) =>
          `• \`${f.id}\` **${f.title}**${f.tags.length > 0 ? ` [${f.tags.join(", ")}]` : ""} — ${f.content.replace(/\s+/g, " ").slice(0, 60)}`,
      );
      await interaction.reply({
        content: `📚 **サーバー専用 FAQ / ナレッジ一覧 (${list.length}件)**\n${lines.join("\n")}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const canManage =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!canManage) {
      await interaction.reply({
        content:
          "⚠️ FAQ の追加・削除は「サーバー管理」または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "add") {
      const title = interaction.options.getString("title", true).trim();
      const content = interaction.options.getString("content", true).trim();
      const rawTags = interaction.options.getString("tags") ?? "";
      const tags = rawTags
        .split(/[,、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);
      const id = `faq_${crypto.randomBytes(3).toString("hex")}`;
      upsertGuildFaq({
        id,
        guildId: interaction.guildId,
        title,
        content,
        tags,
        createdBy: interaction.user.id,
        createdAt: Date.now(),
      });
      await interaction.reply({
        content: `✅ サーバーナレッジ **「${title}」** (\`${id}\`) を登録しました！\nメンバーは \`/faq ask\` でいつでも質問できます。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const id = interaction.options.getString("id", true).trim();
    const removed = removeGuildFaq(interaction.guildId, id);
    await interaction.reply({
      content: removed
        ? `🗑️ ナレッジ \`${id}\` を削除しました。`
        : `⚠️ ナレッジ \`${id}\` は見つかりませんでした。`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
