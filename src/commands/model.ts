import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { config } from "../config.js";
import { getChannelModel, setChannelModel } from "../state.js";
import type { SlashCommand } from "./index.js";

export const modelCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("model")
    .setDescription(
      "このチャンネルで使用するGeminiモデルを切り替えます（未指定で現在の設定を表示）",
    )
    .addStringOption((option) =>
      option
        .setName("preset")
        .setDescription("プリセットから選ぶ")
        .addChoices(
          { name: "デフォルト（.env の設定に戻す）", value: "default" },
          { name: "gemini-4-hydrogen（万能・標準）", value: "gemini-4-hydrogen" },
          { name: "gemini-4-argon（高速・省エネ推論）", value: "gemini-4-argon" },
          { name: "gemini-4-neon（高性能・重めタスク）", value: "gemini-4-neon" },
          { name: "gemini-3.8-flash（高速・安定）", value: "gemini-3.8-flash" },
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("custom")
        .setDescription("任意のモデルIDを直接指定（指定するとpresetより優先）")
        .setMaxLength(100)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const preset = interaction.options.getString("preset");
    const custom = interaction.options.getString("custom")?.trim();

    if (custom) {
      const updated = setChannelModel(interaction.channelId, custom);
      await interaction.reply(
        `🔄 このチャンネルのモデルを \`${updated}\` に変更しました。`,
      );
      return;
    }

    if (preset) {
      const updated = setChannelModel(interaction.channelId, preset);
      const isDefault = updated === config.geminiModel;
      await interaction.reply(
        `🔄 このチャンネルのモデルを \`${updated}\`${isDefault ? "（デフォルト）" : ""} に変更しました。`,
      );
      return;
    }

    const current = getChannelModel(interaction.channelId);
    const fallbacks =
      config.geminiFallbackModels.length > 0
        ? config.geminiFallbackModels.map((m) => `\`${m}\``).join(", ")
        : "なし";

    await interaction.reply({
      content: `🔄 現在のこのチャンネルのモデル: \`${current}\`\n（フォールバック候補: ${fallbacks}）`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
