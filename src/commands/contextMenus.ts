import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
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
          ephemeral: true,
        });
        return;
      }

      console.log(
        `[Context: ${name}] 受信: ${interaction.user.tag} -> "${sourceText.slice(0, 40)}"`,
      );
      await interaction.deferReply({ ephemeral: true });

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
          await interaction.followUp({ content: chunk, ephemeral: true });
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
];
