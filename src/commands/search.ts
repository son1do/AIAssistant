import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { searchWithGeminiStream } from "../gemini.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

const MAX_DISPLAY_SOURCES = 5;

export const searchCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("search")
    .setDescription("Google検索で最新情報を調べて出典リンク付きで回答します")
    .addStringOption((option) =>
      option
        .setName("query")
        .setDescription("調べたいこと（例: 今日の東京の天気, TypeScript最新バージョン）")
        .setRequired(true),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const query = interaction.options.getString("query", true).trim();

    console.log(`[/search] 受信: ${interaction.user.tag} -> "${query.slice(0, 50)}"`);
    await interaction.deferReply();

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const { answer, sources } = await searchWithGeminiStream(
        interaction.channelId,
        query,
        (text) => updater.push(text),
      );
      await updater.stop();

      let fullOutput = `🔍 **検索**: ${query}\n\n${answer}`;
      if (sources.length > 0) {
        const sourceLines = sources
          .slice(0, MAX_DISPLAY_SOURCES)
          .map((s) => `• [${s.title}](<${s.uri}>)`);
        fullOutput += `\n\n**📚 出典・参考リンク**\n${sourceLines.join("\n")}`;
      }

      const chunks = splitMessage(fullOutput);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      console.log(
        `[/search] 返信完了 (${answer.length}文字, 出典 ${sources.length}件)`,
      );
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/search):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
