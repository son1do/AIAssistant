import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import {
  linkifyYouTubeTimestamps,
  parseYouTubeUrl,
} from "../discord/youtube.js";
import {
  analyzeUrlStream,
  analyzeYouTubeStream,
  type UrlSummaryStyle,
} from "../gemini.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

function isValidHttpUrl(input: string): boolean {
  try {
    const parsed = new URL(input);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const urlCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("url")
    .setDescription("Webページや記事のURLを読み込んで要約・質問に答えます")
    .addStringOption((option) =>
      option
        .setName("url")
        .setDescription("読み込むWebページのURL（https://...）")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("prompt")
        .setDescription("このページについて聞きたいこと・指示（任意）")
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("style")
        .setDescription("要約スタイル（prompt未指定時に適用）")
        .addChoices(
          { name: "要点まとめ（デフォルト）", value: "summary" },
          { name: "3行で簡潔に要約", value: "three_lines" },
          { name: "初心者向けに解説", value: "beginner" },
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const url = interaction.options.getString("url", true).trim();
    const prompt = interaction.options.getString("prompt")?.trim() || undefined;
    const style =
      (interaction.options.getString("style") as UrlSummaryStyle | null) ??
      "summary";

    if (!isValidHttpUrl(url)) {
      await interaction.reply({
        content:
          "有効な URL（`http://` または `https://` で始まる形式）を指定してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    console.log(
      `[/url] 受信: ${interaction.user.tag} -> ${url} (${prompt ? `prompt="${prompt.slice(0, 30)}"` : `style=${style}`})`,
    );
    await interaction.deferReply();

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const yt = parseYouTubeUrl(url);
      const answer = yt
        ? await analyzeYouTubeStream(
            interaction.channelId,
            yt.canonicalUrl,
            style === "three_lines" ? "three_lines" : "summary",
            prompt,
            (text) => updater.push(text),
          )
        : await analyzeUrlStream(
            interaction.channelId,
            url,
            style,
            prompt,
            (text) => updater.push(text),
          );
      await updater.stop();

      const body = yt
        ? linkifyYouTubeTimestamps(answer, yt.canonicalUrl)
        : answer;
      const header = yt
        ? `📺 **対象動画**: <${yt.canonicalUrl}>\n\n`
        : `🔗 **対象ページ**: <${url}>\n\n`;
      const chunks = splitMessage(header + body);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      console.log(`[/url] 返信完了 (${answer.length}文字)`);
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/url):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
