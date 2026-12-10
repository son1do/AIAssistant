import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { config } from "../config.js";
import {
  getChannelModel,
  isAutoModelRoutingEnabled,
  setAutoModelRouting,
  setChannelModel,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const modelCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("model")
    .setDescription(
      "このチャンネルで使用するGeminiモデル・コスト最適化自動ルーティングを切り替えます",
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
    )
    .addBooleanOption((option) =>
      option
        .setName("auto_routing")
        .setDescription(
          "短文は軽量モデル・長文/複雑な相談は上位モデルへ自動振分してコスト最適化（ON/OFF）",
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const preset = interaction.options.getString("preset");
    const custom = interaction.options.getString("custom")?.trim();
    const autoRouting = interaction.options.getBoolean("auto_routing");

    if (autoRouting !== null) {
      setAutoModelRouting(interaction.channelId, autoRouting);
      await interaction.reply(
        autoRouting
          ? "⚡ このチャンネルの **AI コスト自動最適化（モデル自動ルーティング）** を **ON** にしました！\n（短文・単純な質問は軽量モデル、長文・コード解析・添付ありは上位モデルへ自動振り分けします）"
          : "🛑 このチャンネルの **モデル自動ルーティング** を **OFF** にしました（指定モデル固定）。",
      );
      return;
    }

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
    const autoOn = isAutoModelRoutingEnabled(interaction.channelId);
    const fallbacks =
      config.geminiFallbackModels.length > 0
        ? config.geminiFallbackModels.map((m) => `\`${m}\``).join(", ")
        : "なし";

    await interaction.reply({
      content: [
        `🔄 現在のこのチャンネルのモデル: \`${current}\``,
        `⚡ コスト最適化（モデル自動ルーティング）: **${autoOn ? "ON" : "OFF"}**`,
        `（フォールバック候補: ${fallbacks}）`,
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
