import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildReplyActionComponents,
  registerReplyActionContext,
} from "../discord/replyActions.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { askGeminiStream } from "../gemini.js";
import { extractAttachments, splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

export interface DebugPromptInput {
  error?: string;
  language?: string;
  context?: string;
  hasFile: boolean;
}

export function buildDebugPrompt(input: DebugPromptInput): string {
  const details: string[] = [];
  if (input.language?.trim()) {
    details.push(`- 言語 / 環境: ${input.language.trim()}`);
  }
  if (input.context?.trim()) {
    details.push(`- 状況 / 補足: ${input.context.trim()}`);
  }
  if (input.error?.trim()) {
    details.push(`- エラー内容 / コード:\n\`\`\`\n${input.error.trim()}\n\`\`\``);
  }
  if (input.hasFile) {
    details.push(
      "- 添付ファイルあり（スクリーンショット・ログ・ソースコードの内容を読み取って解析すること）",
    );
  }

  return [
    "あなたは熟練のソフトウェアエンジニアです。以下のエラー・不具合を解析し、対症療法ではなく**根本原因**を特定して、日本語で簡潔かつ実践的に回答してください。",
    "",
    "必ず以下の見出し構造で整理して出力してください：",
    "## 🔍 原因の特定",
    "（根本原因を端的に説明。複数候補がある場合は可能性が高い順に箇条書き）",
    "",
    "## 🛠️ 修正コード / 対処手順",
    "（修正すべき箇所が分かるコードブロックや具体的な手順）",
    "",
    "## ✅ 確認コマンド / 検証手順",
    "（修正後に正常動作を確認するためのコマンドや確認ポイント）",
    "",
    "## 💡 再発防止・補足",
    "（必要な場合のみ 1〜2 行で簡潔に）",
    "",
    "---",
    "【解析対象】",
    ...details,
  ].join("\n");
}

export const debugCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("debug")
    .setDescription(
      "エラー文やスクショ・コードを解析し「原因・修正コード・確認コマンド」を構造化して返答します",
    )
    .addStringOption((opt) =>
      opt
        .setName("error")
        .setDescription("エラーメッセージ・スタックトレース・症状（ファイルのみ添付時は省略可）")
        .setMaxLength(1800),
    )
    .addAttachmentOption((opt) =>
      opt
        .setName("file")
        .setDescription("エラー画面のスクショ・ログ・ソースコード（任意）"),
    )
    .addStringOption((opt) =>
      opt
        .setName("language")
        .setDescription("言語・フレームワーク・OS（例: TypeScript / Node.js, Python）")
        .setMaxLength(100),
    )
    .addStringOption((opt) =>
      opt
        .setName("context")
        .setDescription("直前の変更や期待する動作などの補足（任意）")
        .setMaxLength(500),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const errorText = interaction.options.getString("error") ?? undefined;
    const fileAttachment = interaction.options.getAttachment("file");
    const language = interaction.options.getString("language") ?? undefined;
    const context = interaction.options.getString("context") ?? undefined;

    if (!errorText?.trim() && !fileAttachment) {
      await interaction.reply({
        content:
          "🐛 解析する `error`（エラー文・症状）または `file`（スクショ・ログ・コード）の少なくとも一方を指定してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const prompt = buildDebugPrompt({
      error: errorText,
      language,
      context,
      hasFile: Boolean(fileAttachment),
    });

    console.log(
      `[/debug] 受信: ${interaction.user.tag} (lang=${language ?? "-"}, file=${fileAttachment?.name ?? "-"})`,
    );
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
      const components = buildReplyActionComponents(interaction.user.id);
      const firstMsg = await interaction.editReply({
        content: chunks[0],
        components: chunks.length === 1 ? components : [],
      });
      let actionTargetId = firstMsg.id;
      for (let i = 1; i < chunks.length; i++) {
        const isLast = i === chunks.length - 1;
        const sent = await interaction.followUp({
          content: chunks[i],
          components: isLast ? components : [],
        });
        if (isLast) actionTargetId = sent.id;
      }
      registerReplyActionContext(actionTargetId, {
        userId: interaction.user.id,
        channelId: interaction.channelId,
        prompt,
      });
      console.log(`[/debug] 返信完了 (${answer.length}文字)`);
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/debug):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
