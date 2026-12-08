import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { hasAdminOrOwnerPermission } from "../discord/adminGuard.js";
import {
  getGeminiBillingConfig,
  setGeminiBillingConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

function formatUpdatedAt(timestamp?: number): string {
  if (!timestamp) return "未変更（初期設定）";
  const unixSec = Math.floor(timestamp / 1000);
  return `<t:${unixSec}:f>（<t:${unixSec}:R>）`;
}

export const geminiCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("gemini")
    .setDescription(
      "Gemini API（課金が発生するAI機能）の有効化・無効化・状態確認を行います",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("on")
        .setDescription("Gemini API を使用する機能を有効化（再開）します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription(
          "Gemini API を使用する機能を無効化（課金停止モード）します",
        )
        .addStringOption((option) =>
          option
            .setName("reason")
            .setDescription("停止理由のメモ（任意・最大120文字）")
            .setMaxLength(120)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("Gemini API 課金機能の現在の有効／無効状態を確認します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const cfg = getGeminiBillingConfig();
      const embed = new EmbedBuilder()
        .setColor(cfg.enabled ? 0x34a853 : 0xea4335)
        .setTitle(
          cfg.enabled
            ? "🟢 Gemini API 課金機能：有効"
            : "⏸️ Gemini API 課金機能：停止中（課金防止モード）",
        )
        .addFields(
          {
            name: "📌 現在の状態",
            value: cfg.enabled
              ? "有効（すべての AI 会話・検索・要約・翻訳・AI ゲームが利用可能）"
              : "無効（Gemini API へのリクエストを遮断し、課金が発生する全 AI 機能を停止中）",
          },
          ...(cfg.reason
            ? [
                {
                  name: "📝 理由メモ",
                  value: cfg.reason,
                },
              ]
            : []),
          {
            name: "🕒 最終更新",
            value: cfg.updatedBy
              ? `${formatUpdatedAt(cfg.updatedAt)} / 操作者: ${cfg.updatedBy}`
              : formatUpdatedAt(cfg.updatedAt),
          },
          {
            name: "💡 停止時の挙動",
            value: [
              "• **停止対象**: `@メンション`会話・`/ask`・`/search`・`/summarize`・`/url`・`/yt`・`/debug`・AIゲーム・翻訳・要約/解説コンテキストメニュー・ダイジェスト等",
              "• **継続稼働**: `/birthday`・`/remind`・`/event`・`/countdown`・`/coin`・`/gacha`・`/dice`・`/ticket`・`/tempvc`・`/mod`・`/monitor`・`/usage`・`/status` 等の非 API 機能",
            ].join("\n"),
          },
        );

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!hasAdminOrOwnerPermission(interaction)) {
      await interaction.reply({
        content:
          "🔐 `/gemini on` および `/gemini off` は Bot オーナーまたはサーバー管理者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const actor = `${interaction.user.tag} (${interaction.user.id})`;

    if (sub === "on") {
      const prev = getGeminiBillingConfig();
      setGeminiBillingConfig({
        enabled: true,
        updatedAt: Date.now(),
        updatedBy: actor,
      });

      const note = prev.enabled
        ? "（すでに有効でしたが設定を更新しました）"
        : "";
      await interaction.reply({
        content: `🟢 **Gemini API（課金対象 AI 機能）を有効化しました**${note}。\nすべての AI 会話・検索・要約・翻訳・AI ゲームが利用可能です（再起動後も維持されます）。`,
      });
      return;
    }

    const reason = interaction.options.getString("reason")?.trim() || undefined;
    setGeminiBillingConfig({
      enabled: false,
      reason,
      updatedAt: Date.now(),
      updatedBy: actor,
    });

    const reasonLine = reason ? `\n• 理由: ${reason}` : "";
    await interaction.reply({
      content: `⏸️ **Gemini API（課金対象 AI 機能）を無効化しました（課金停止モード）**。${reasonLine}\n• Gemini API を呼び出す機能はすべてブロックされ、新たな API 課金は発生しません。\n• リマインダー・誕生日・コイン・モデレーション等の非 API 機能は引き続き動作します。\n• 再開するには \`/gemini on\` を実行してください（再起動後も維持されます）。`,
    });
  },
};
