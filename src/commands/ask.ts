import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { askGeminiStream } from "../gemini.js";
import { extractAttachments, splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

export const askCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ask")
    .setDescription("Geminiに質問します")
    .addStringOption((option) =>
      option
        .setName("prompt")
        .setDescription("Geminiへの質問内容")
        .setRequired(true),
    )
    .addAttachmentOption((option) =>
      option
        .setName("file")
        .setDescription("一緒に送るファイル（画像 / PDF / テキスト / コード、任意）")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const prompt = interaction.options.getString("prompt", true);
    const fileAttachment =
      interaction.options.getAttachment("file") ??
      interaction.options.getAttachment("image");

    console.log(`[/ask] 受信: ${interaction.user.tag} -> "${prompt.slice(0, 50)}"`);
    await interaction.deferReply();

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const attachments = fileAttachment
        ? await extractAttachments([fileAttachment])
        : [];
      const answer = await askGeminiStream(
        interaction.channelId,
        prompt,
        attachments,
        (text) => updater.push(text),
      );
      await updater.stop();

      const chunks = splitMessage(answer);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      console.log(`[/ask] 返信完了 (${answer.length}文字)`);
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/ask):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
