import {
  MessageFlags,
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { handleThanksContextMenu } from "../discord/thanksManager.js";
import {
  runMessageActionStream,
  transcribeAndSummarizeAudioStream,
  type MessageContextAction,
} from "../gemini.js";
import {
  extractAttachments,
  isAudioAttachment,
  splitMessage,
} from "../utils.js";

export interface MessageContextCommand {
  data: Pick<ContextMenuCommandBuilder, "name" | "toJSON">;
  execute(interaction: MessageContextMenuCommandInteraction): Promise<void>;
}

function createMessageActionCommand(
  name: string,
  action: MessageContextAction,
  headerLabel: string,
): MessageContextCommand {
  return {
    data: new ContextMenuCommandBuilder()
      .setName(name)
      .setType(ApplicationCommandType.Message),

    async execute(
      interaction: MessageContextMenuCommandInteraction,
    ): Promise<void> {
      const sourceText = interaction.targetMessage.content?.trim();
      if (!sourceText) {
        await interaction.reply({
          content:
            "このメッセージには処理できるテキストが含まれていません（画像のみのメッセージ等は対象外です）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      console.log(
        `[Context: ${name}] 受信: ${interaction.user.tag} -> "${sourceText.slice(0, 40)}"`,
      );
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const updater = createStreamUpdater((content) =>
        interaction.editReply(content),
      );

      try {
        const result = await runMessageActionStream(
          interaction.channelId,
          action,
          sourceText,
          (text) => updater.push(text),
        );
        await updater.stop();

        const fullOutput = `${headerLabel}\n\n${result}`;
        const chunks = splitMessage(fullOutput);
        await interaction.editReply(chunks[0]);
        for (const chunk of chunks.slice(1)) {
          await interaction.followUp({ content: chunk, flags: MessageFlags.Ephemeral });
        }
        console.log(`[Context: ${name}] 返信完了 (${result.length}文字)`);
      } catch (error) {
        await updater.stop();
        console.error(`Gemini API error (context: ${name}):`, error);
        await interaction.editReply(formatErrorMessage(error));
      }
    },
  };
}

export const messageContextCommands: MessageContextCommand[] = [
  createMessageActionCommand("要約する", "summarize", "📝 **メッセージ要約**"),
  createMessageActionCommand(
    "分かりやすく解説",
    "explain",
    "💡 **分かりやすい解説**",
  ),
  createMessageActionCommand(
    "日英自動翻訳",
    "translate_auto",
    "🌐 **日英自動翻訳**",
  ),
  {
    data: new ContextMenuCommandBuilder()
      .setName("音声を文字起こし＆要約")
      .setType(ApplicationCommandType.Message),

    async execute(
      interaction: MessageContextMenuCommandInteraction,
    ): Promise<void> {
      const audioFiles = [
        ...interaction.targetMessage.attachments.values(),
      ].filter(isAudioAttachment);
      if (audioFiles.length === 0) {
        await interaction.reply({
          content:
            "このメッセージには対応する音声ファイル（ボイスメッセージ / `.mp3` / `.ogg` / `.wav` / `.m4a` 等）が含まれていません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const updater = createStreamUpdater((content) =>
        interaction.editReply(content),
      );

      try {
        const attachments = await extractAttachments(audioFiles);
        if (attachments.length === 0) {
          await updater.stop();
          await interaction.editReply(
            "音声ファイルの読み込みに失敗しました（20MB 上限を超えている可能性があります）。",
          );
          return;
        }
        const result = await transcribeAndSummarizeAudioStream(
          interaction.channelId,
          attachments,
          undefined,
          (text) => updater.push(text),
        );
        await updater.stop();

        const chunks = splitMessage(result);
        await interaction.editReply(chunks[0]);
        for (const chunk of chunks.slice(1)) {
          await interaction.followUp({ content: chunk, flags: MessageFlags.Ephemeral });
        }
      } catch (error) {
        await updater.stop();
        console.error("Gemini API error (context: audio transcribe):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
    },
  },
  {
    data: new ContextMenuCommandBuilder()
      .setName("🙏 ありがとうを送る")
      .setType(ApplicationCommandType.Message),

    async execute(
      interaction: MessageContextMenuCommandInteraction,
    ): Promise<void> {
      await handleThanksContextMenu(interaction);
    },
  },
];
