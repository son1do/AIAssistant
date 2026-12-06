import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  getGuildAuditLogConfig,
  removeGuildAuditLogConfig,
  setGuildAuditLogConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const auditCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("audit")
    .setDescription(
      "メッセージ削除・編集履歴を指定チャンネルへ静かに記録する監査ログを設定します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("監査ログの出力先チャンネルを設定します")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("記録先チャンネル（省略時はこのチャンネル）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在のサーバーの監査ログ設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このサーバーの監査ログ記録を停止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const cfg = getGuildAuditLogConfig(interaction.guildId);
      await interaction.reply({
        content: cfg
          ? `📋 **メッセージ監査ログ**: **ON**\n• **記録先チャンネル**: <#${cfg.logChannelId}>\n• **対象イベント**: メッセージ削除・編集（メンション通知なしで静かに記録）`
          : "📋 **メッセージ監査ログ**: **OFF**（`/audit set` で記録先チャンネルを設定できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasManageGuild =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasManageGuild) {
      await interaction.reply({
        content:
          "監査ログの設定変更は **サーバー管理（Manage Server）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const removed = removeGuildAuditLogConfig(interaction.guildId);
      await interaction.reply({
        content: removed
          ? "📋 このサーバーのメッセージ監査ログ記録を停止しました。"
          : "このサーバーには現在、監査ログは設定されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "set"
    const targetChannel =
      interaction.options.getChannel("channel") ?? interaction.channel;
    if (!targetChannel) {
      await interaction.reply({
        content: "出力先チャンネルを特定できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    setGuildAuditLogConfig({
      guildId: interaction.guildId,
      logChannelId: targetChannel.id,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "📋 **メッセージ監査ログを有効にしました！**",
        `• **記録先チャンネル**: <#${targetChannel.id}>`,
        "• **記録対象**: サーバー内のメッセージ削除・編集（Bot 投稿と記録先チャンネル自身は除外）",
        "• **通知**: メンション通知なし（静かに記録）",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
