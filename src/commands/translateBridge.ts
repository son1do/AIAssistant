import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { TRANSLATE_BRIDGE_LABELS } from "../handlers/translateBridge.js";
import {
  getChannelTranslateBridge,
  removeChannelTranslateBridge,
  setChannelTranslateBridge,
  type TranslateBridgePair,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const translateBridgeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("translate-bridge")
    .setDescription(
      "このチャンネルの投稿をリアクション不要で自動翻訳リプライするブリッジを管理します",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub
        .setName("on")
        .setDescription("このチャンネルで自動翻訳ブリッジを ON にします")
        .addStringOption((option) =>
          option
            .setName("pair")
            .setDescription("翻訳ペア（省略時は 🇯🇵 日本語 ⇔ 🇺🇸 英語）")
            .addChoices(
              { name: "🇯🇵 日本語 ⇔ 🇺🇸 英語", value: "ja-en" },
              { name: "🇯🇵 日本語 ⇔ 🇰🇷 韓国語", value: "ja-ko" },
              { name: "🇯🇵 日本語 ⇔ 🇨🇳 中国語", value: "ja-zh" },
              { name: "🇺🇸 英語 ⇔ 🇰🇷 韓国語", value: "en-ko" },
            )
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("webhook")
            .setDescription(
              "元ユーザーのアイコン・表示名風（Webhook）で翻訳投稿する（省略時: ON）",
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このチャンネルの自動翻訳ブリッジを OFF にします"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("このチャンネルの自動翻訳ブリッジ設定を確認します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "on") {
      const pair =
        (interaction.options.getString("pair") as TranslateBridgePair | null) ??
        "ja-en";
      const useWebhook = interaction.options.getBoolean("webhook") ?? true;
      setChannelTranslateBridge(interaction.channelId, pair, useWebhook);
      await interaction.reply({
        content: [
          `🌍 このチャンネルの自動翻訳ブリッジを **ON** にしました！`,
          `• **翻訳ペア**: ${TRANSLATE_BRIDGE_LABELS[pair]}`,
          `• **投稿形式**: ${useWebhook ? "👤 Webhook（元ユーザーのアイコン＆表示名風・権限不足時はリプライへ自動フォールバック）" : "💬 通常リプライ"}`,
          `• 通常投稿を自動で双方向翻訳します（URL・絵文字のみや \`@Bot\` メンション質問は除外）。`,
        ].join("\n"),
      });
      return;
    }

    if (sub === "off") {
      const removed = removeChannelTranslateBridge(interaction.channelId);
      await interaction.reply({
        content: removed
          ? "🛑 このチャンネルの自動翻訳ブリッジを **OFF** にしました。"
          : "このチャンネルでは自動翻訳ブリッジは設定されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const current = getChannelTranslateBridge(interaction.channelId);
    await interaction.reply({
      content: current
        ? `🌍 **自動翻訳ブリッジ**: **ON**（${TRANSLATE_BRIDGE_LABELS[current.pair]} / ${current.useWebhook !== false ? "Webhook アイコン風" : "通常リプライ"}）`
        : "🌍 **自動翻訳ブリッジ**: **OFF**（`/translate-bridge on` で有効化できます）",
      flags: MessageFlags.Ephemeral,
    });
  },
};
