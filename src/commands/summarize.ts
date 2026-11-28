import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { summarizeConversationStream } from "../gemini.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

export const summarizeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("summarize")
    .setDescription("このチャンネルの直近の会話を要約します")
    .addIntegerOption((option) =>
      option
        .setName("count")
        .setDescription("読み込む直近メッセージ数（5〜100、デフォルト50）")
        .setMinValue(5)
        .setMaxValue(100)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("focus")
        .setDescription("特に注目したい話題や観点（任意）")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const count = interaction.options.getInteger("count") ?? 50;
    const focus = interaction.options.getString("focus") ?? undefined;

    console.log(
      `[/summarize] 受信: ${interaction.user.tag} (count=${count}${focus ? `, focus="${focus.slice(0, 30)}"` : ""})`,
    );
    await interaction.deferReply();

    if (!interaction.channel || !("messages" in interaction.channel)) {
      await interaction.editReply("このチャンネルのメッセージ履歴を取得できませんでした。");
      return;
    }

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const fetched = await interaction.channel.messages.fetch({ limit: count });
      const lines = [...fetched.values()]
        .reverse()
        .map((msg) => {
          const text = msg.content.trim();
          const attachmentNames = [...msg.attachments.values()].map(
            (a) => a.name || "file",
          );
          const attachmentNote =
            attachmentNames.length > 0
              ? ` [添付: ${attachmentNames.join(", ")}]`
              : "";
          if (!text && !attachmentNote) return null;

          const time = msg.createdAt.toLocaleTimeString("ja-JP", {
            hour: "2-digit",
            minute: "2-digit",
          });
          const author =
            msg.member?.displayName ||
            msg.author.displayName ||
            msg.author.username;
          return `[${time}] ${author}: ${text}${attachmentNote}`;
        })
        .filter((line): line is string => line !== null);

      if (lines.length === 0) {
        await updater.stop();
        await interaction.editReply("要約できるメッセージが見つかりませんでした。");
        return;
      }

      const transcript = lines.join("\n");
      const summary = await summarizeConversationStream(
        transcript,
        focus,
        (text) => updater.push(text),
      );
      await updater.stop();

      const header = `📋 **直近 ${lines.length} 件の会話まとめ**\n\n`;
      const chunks = splitMessage(header + summary);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      console.log(`[/summarize] 返信完了 (${lines.length}件要約 -> ${summary.length}文字)`);
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/summarize):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
