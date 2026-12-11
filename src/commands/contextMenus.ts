import {
  MessageFlags,
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import {
  appraiseImageFromUrl,
  extractImageUrlFromMessage,
} from "./appraise.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { handleThanksContextMenu } from "../discord/thanksManager.js";
import {
  runMessageActionStream,
  type MessageContextAction,
} from "../gemini.js";
import { splitMessage } from "../utils.js";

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
      .setName("🏺 画像を鑑定する")
      .setType(ApplicationCommandType.Message),

    async execute(
      interaction: MessageContextMenuCommandInteraction,
    ): Promise<void> {
      const targetMsg = interaction.targetMessage;
      const imageUrl = extractImageUrlFromMessage(targetMsg);
      if (!imageUrl) {
        await interaction.reply({
          content:
            "このメッセージには鑑定できる画像（添付画像 / Embed 画像）が含まれていません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();

      try {
        const requester =
          interaction.user.displayName || interaction.user.username;
        const sourceAuthorName =
          targetMsg.member?.displayName ||
          targetMsg.author.displayName ||
          targetMsg.author.username;
        const note = targetMsg.content?.trim().slice(0, 100) || undefined;

        const appraised = await appraiseImageFromUrl({
          imageUrl,
          requester,
          appraiser: "antique",
          note,
          sourceAuthorName,
          sourceMessageUrl: targetMsg.url,
        });
        if (!appraised) {
          await interaction.editReply(
            "画像の読み込みに失敗しました（10MB以下の画像でお試しください）。",
          );
          return;
        }

        await interaction.editReply({
          embeds: [appraised.embed],
          files: appraised.files,
        });
      } catch (error) {
        console.error("Gemini API error (context: appraise image):", error);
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
