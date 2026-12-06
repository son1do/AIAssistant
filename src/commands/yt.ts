import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { buildReplyActionComponents } from "../discord/replyActions.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import {
  linkifyYouTubeTimestamps,
  parseYouTubeUrl,
} from "../discord/youtube.js";
import {
  analyzeYouTubeStream,
  type YouTubeSummaryStyle,
} from "../gemini.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

export const ytCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("yt")
    .setDescription(
      "YouTube 動画の URL から要点まとめ・見どころタイムスタンプを自動抽出します",
    )
    .addStringOption((option) =>
      option
        .setName("url")
        .setDescription("YouTube 動画の URL（youtube.com / youtu.be / Shorts 対応）")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("style")
        .setDescription("まとめ方（prompt 未指定時に適用）")
        .addChoices(
          { name: "要点まとめ＋見どころタイムスタンプ（デフォルト）", value: "summary" },
          { name: "タイムスタンプ・チャプター一覧重視", value: "timestamps" },
          { name: "3行で超簡潔に要約", value: "three_lines" },
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("prompt")
        .setDescription("この動画について聞きたいこと・特定の指示（任意）")
        .setMaxLength(300)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const rawUrl = interaction.options.getString("url", true).trim();
    const style =
      (interaction.options.getString("style") as YouTubeSummaryStyle | null) ??
      "summary";
    const prompt = interaction.options.getString("prompt")?.trim() || undefined;

    const yt = parseYouTubeUrl(rawUrl);
    if (!yt) {
      await interaction.reply({
        content:
          "有効な YouTube 動画 URL を指定してください（例: `https://www.youtube.com/watch?v=...` / `https://youtu.be/...` / Shorts URL）。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    console.log(
      `[/yt] 受信: ${interaction.user.tag} -> ${yt.canonicalUrl} (${prompt ? `prompt="${prompt.slice(0, 30)}"` : `style=${style}`})`,
    );
    await interaction.deferReply();

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const answer = await analyzeYouTubeStream(
        interaction.channelId,
        yt.canonicalUrl,
        style,
        prompt,
        (text) => updater.push(text),
      );
      await updater.stop();

      const linked = linkifyYouTubeTimestamps(answer, yt.canonicalUrl);
      const header = `📺 **対象動画**: <${yt.canonicalUrl}>\n\n`;
      const chunks = splitMessage(header + linked);
      const components = buildReplyActionComponents(interaction.user.id);

      await interaction.editReply({
        content: chunks[0],
        components: chunks.length === 1 ? components : [],
      });
      for (let i = 1; i < chunks.length; i++) {
        const isLast = i === chunks.length - 1;
        await interaction.followUp({
          content: chunks[i],
          components: isLast ? components : [],
        });
      }
      console.log(`[/yt] 返信完了 (${answer.length}文字)`);
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/yt):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
