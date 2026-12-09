import {
  ChannelType,
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { buildTicketPanelV2Payload } from "../discord/ticketManager.js";
import {
  getGuildAuditLogConfig,
  getGuildTicketConfig,
  setGuildTicketConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const ticketCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ticket")
    .setDescription(
      "管理者と本人だけが見える問い合わせ・目安箱プライベートスレッド作成パネルを設置します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("panel")
        .setDescription("このチャンネルにチケット作成パネルを設置します")
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("パネルのタイトル（既定: 問い合わせ・目安箱）")
            .setMaxLength(100),
        )
        .addStringOption((opt) =>
          opt
            .setName("description")
            .setDescription("パネルの説明文（任意）")
            .setMaxLength(600),
        )
        .addRoleOption((opt) =>
          opt
            .setName("support_role")
            .setDescription("チケット作成時に呼び出す担当ロール（任意）"),
        )
        .addChannelOption((opt) =>
          opt
            .setName("log_channel")
            .setDescription(
              "クローズ時の会話ログ(.txt)を保存する管理チャンネル（任意）",
            )
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在のサーバーのチケット設定と累計発行数を確認します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const cfg = getGuildTicketConfig(interaction.guildId);
      const fallbackAudit = getGuildAuditLogConfig(interaction.guildId);
      const effectiveLogId = cfg?.logChannelId ?? fallbackAudit?.logChannelId;
      await interaction.reply({
        content: [
          "🎫 **問い合わせ・目安箱チケット設定**",
          `• **担当ロール**: ${cfg?.supportRoleId ? `<@&${cfg.supportRoleId}>` : "未指定（管理者対応）"}`,
          `• **ログ保存先**: ${effectiveLogId ? `<#${effectiveLogId}>${!cfg?.logChannelId && fallbackAudit ? "（/audit と共通）" : ""}` : "未設定（スレッド内添付のみ）"}`,
          `• **累計発行チケット数**: ${cfg?.counter ?? 0} 件`,
        ].join("\n"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "panel"
    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "チケットパネルの設置は **チャンネルの管理（Manage Channels）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.channel?.type !== ChannelType.GuildText) {
      await interaction.reply({
        content: "チケットパネルは通常のテキストチャンネルに設置してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const prev = getGuildTicketConfig(interaction.guildId);
    const supportRole = interaction.options.getRole("support_role");
    const logChannel = interaction.options.getChannel("log_channel");

    setGuildTicketConfig({
      guildId: interaction.guildId,
      supportRoleId: supportRole?.id ?? prev?.supportRoleId,
      logChannelId: logChannel?.id ?? prev?.logChannelId,
      counter: prev?.counter ?? 0,
      updatedAt: Date.now(),
    });

    const title =
      interaction.options.getString("title")?.trim() || "問い合わせ・目安箱";
    const description =
      interaction.options.getString("description")?.trim() || undefined;

    const payload = buildTicketPanelV2Payload(
      title,
      description,
      interaction.guild,
    );
    await interaction.reply({
      flags: payload.flags,
      components: payload.components,
    });
  },
};
