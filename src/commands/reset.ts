import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { clearHistory } from "../state.js";
import type { SlashCommand } from "./index.js";

export const resetCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("reset")
    .setDescription("このチャンネル / スレッドの会話履歴をリセットします"),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const cleared = clearHistory(interaction.channelId);
    await interaction.reply({
      content: cleared
        ? "このチャンネルの会話履歴をリセットしました。"
        : "リセットする会話履歴はありませんでした。",
      flags: MessageFlags.Ephemeral,
    });
  },
};
