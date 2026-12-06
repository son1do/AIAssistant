import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  THINKING_LEVEL_LABELS,
  getChannelThinkingLevelKey,
  setChannelThinkingLevel,
  type ThinkingLevelKey,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const thinkingCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("thinking")
    .setDescription(
      "このチャンネルでの思考レベルを切り替えます（未指定で現在の設定を表示）",
    )
    .addStringOption((option) =>
      option
        .setName("level")
        .setDescription("思考レベルを選択")
        .addChoices(
          { name: "Low（速さ重視・サクサク回答）", value: "low" },
          { name: "Medium（バランス重視）", value: "medium" },
          { name: "High（精度重視・じっくり思考）", value: "high" },
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const level = interaction.options.getString("level") as ThinkingLevelKey | null;

    if (level) {
      const updated = setChannelThinkingLevel(interaction.channelId, level);
      await interaction.reply(
        `🧠 このチャンネルの思考レベルを **${THINKING_LEVEL_LABELS[updated]}** に変更しました。`,
      );
      return;
    }

    const current = getChannelThinkingLevelKey(interaction.channelId);
    await interaction.reply({
      content: `🧠 現在のこのチャンネルの思考レベル: **${THINKING_LEVEL_LABELS[current]}**`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
