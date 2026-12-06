import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { parseDailyTime } from "../discord/digestTime.js";
import { generateDigestMessage } from "../discord/digests.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  getChannelDigest,
  removeChannelDigest,
  setChannelDigest,
} from "../state.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

export const digestCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("digest")
    .setDescription("毎日決まった時刻に最新ニュースや天気を自動投稿します")
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("このチャンネルの毎日自動投稿を設定します")
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription("投稿時刻（24時間表記 例: 08:00 / 21:30）")
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("まとめる内容（例: 東京の天気と最新IT・AIニュース）")
            .setMaxLength(200)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("このチャンネルの現在のダイジェスト設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("now")
        .setDescription("設定中のダイジェストを今すぐテスト投稿します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このチャンネルの毎日自動投稿を停止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "set") {
      const rawTime = interaction.options.getString("time", true);
      const topic = interaction.options.getString("topic", true).trim();
      const normalizedTime = parseDailyTime(rawTime);

      if (!normalizedTime) {
        await interaction.reply({
          content:
            "時刻は `08:00` や `21:30` のように 24 時間表記（HH:MM）で指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      setChannelDigest({
        channelId: interaction.channelId,
        time: normalizedTime,
        topic,
      });

      await interaction.reply(
        `📰 デイリーダイジェストを設定しました！\n• **毎日投稿時刻**: ${normalizedTime}\n• **内容**: ${topic}\n\n（※ \`/digest now\` で今すぐテスト投稿できます）`,
      );
      return;
    }

    if (sub === "status") {
      const current = getChannelDigest(interaction.channelId);
      if (!current) {
        await interaction.reply({
          content:
            "このチャンネルにはデイリーダイジェストが設定されていません（`/digest set` で設定できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.reply({
        content: `📰 **このチャンネルのデイリーダイジェスト設定**\n• **毎日投稿時刻**: ${current.time}\n• **内容**: ${current.topic}\n• **最終配信日**: ${current.lastSentDate ?? "まだ未配信"}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const removed = removeChannelDigest(interaction.channelId);
      await interaction.reply({
        content: removed
          ? "🛑 このチャンネルのデイリーダイジェストを停止しました。"
          : "このチャンネルには設定中のデイリーダイジェストはありませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "now") {
      const current = getChannelDigest(interaction.channelId);
      if (!current) {
        await interaction.reply({
          content:
            "先に `/digest set` で配信内容を設定してから `/digest now` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();
      try {
        const content = await generateDigestMessage(current);
        const chunks = splitMessage(content);
        await interaction.editReply(chunks[0]);
        for (const chunk of chunks.slice(1)) {
          await interaction.followUp(chunk);
        }
      } catch (error) {
        console.error("Gemini API error (/digest now):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
    }
  },
};
