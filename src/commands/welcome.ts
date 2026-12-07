import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Role,
} from "discord.js";
import {
  hasDangerousRolePermissions,
  validateRoleForPanel,
} from "../discord/rolePanel.js";
import {
  buildWelcomeEmbed,
  DEFAULT_LEAVE_TEMPLATE,
  DEFAULT_WELCOME_TEMPLATE,
  renderWelcomeTemplate,
} from "../discord/welcomeManager.js";
import {
  getGuildWelcomeConfig,
  removeGuildWelcomeConfig,
  setGuildWelcomeConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const welcomeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("welcome")
    .setDescription(
      "新規参加時の自動ウェルカム挨拶・初期ロール自動付与・退出メッセージを設定します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("ウェルカム＆退出メッセージと初期ロールを設定します")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("投稿先チャンネル（省略時はこのチャンネル）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            ),
        )
        .addStringOption((opt) =>
          opt
            .setName("message")
            .setDescription(
              "挨拶テンプレート（{user}, {username}, {server}, {memberCount}, \\n 使用可）",
            )
            .setMaxLength(1500),
        )
        .addRoleOption((opt) =>
          opt
            .setName("auto_role")
            .setDescription("新規参加時に自動付与する初期ロール（任意）"),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("send_leave")
            .setDescription("メンバー退出時にもメッセージを送るか（既定: ON）"),
        )
        .addStringOption((opt) =>
          opt
            .setName("leave_message")
            .setDescription("退出メッセージテンプレート（任意）")
            .setMaxLength(1000),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("test")
        .setDescription("現在の設定でウェルカムカードのプレビューを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在のサーバーのウェルカム設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このサーバーのウェルカム＆退出メッセージを停止します"),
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
      const cfg = getGuildWelcomeConfig(interaction.guildId);
      await interaction.reply({
        content: cfg
          ? [
              "👋 **ウェルカム＆退出メッセージ**: **ON**",
              `• **投稿先チャンネル**: <#${cfg.channelId}>`,
              `• **初期自動付与ロール**: ${cfg.autoRoleId ? `<@&${cfg.autoRoleId}>` : "なし"}`,
              `• **退出メッセージ**: ${cfg.sendLeave ? "ON" : "OFF"}`,
              `• **挨拶文**:\n${(cfg.welcomeMessage || DEFAULT_WELCOME_TEMPLATE).slice(0, 300)}`,
            ].join("\n")
          : "👋 **ウェルカム＆退出メッセージ**: **OFF**（`/welcome set` で設定できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "test") {
      const cfg = getGuildWelcomeConfig(interaction.guildId);
      const username =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;
      const body = renderWelcomeTemplate(
        cfg?.welcomeMessage || DEFAULT_WELCOME_TEMPLATE,
        {
          userMention: `<@${interaction.user.id}>`,
          username,
          serverName: interaction.guild.name,
          memberCount: interaction.guild.memberCount,
        },
      );
      const embed = buildWelcomeEmbed({
        username,
        serverName: interaction.guild.name,
        memberCount: interaction.guild.memberCount,
        body,
        autoRoleId: cfg?.autoRoleId,
        avatarUrl: interaction.user.displayAvatarURL(),
      });
      await interaction.reply({
        content: "👀 ウェルカムメッセージのプレビューです：",
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "ウェルカム設定の変更は **サーバー管理（Manage Server）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const removed = removeGuildWelcomeConfig(interaction.guildId);
      await interaction.reply({
        content: removed
          ? "👋 このサーバーのウェルカム＆退出メッセージを停止しました。"
          : "このサーバーのウェルカム設定はすでに OFF です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "set"
    const channel =
      interaction.options.getChannel("channel") ?? interaction.channel;
    if (!channel) {
      await interaction.reply({
        content: "投稿先チャンネルを特定できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const autoRoleOpt = interaction.options.getRole("auto_role");
    let validatedAutoRoleId: string | undefined;

    if (autoRoleOpt) {
      const me =
        interaction.guild.members.me ??
        (await interaction.guild.members.fetchMe().catch(() => null));
      if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
        await interaction.reply({
          content:
            "⚠️ 初期ロール自動付与を使うには、Bot に **「ロールの管理（Manage Roles）」** 権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const fullRole: Role | null =
        interaction.guild.roles.cache.get(autoRoleOpt.id) ??
        (await interaction.guild.roles.fetch(autoRoleOpt.id).catch(() => null));
      if (!fullRole) {
        await interaction.reply({
          content: "指定されたロールを取得できませんでした。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const actor = (
        interaction.member &&
        "roles" in interaction.member &&
        "highest" in interaction.member.roles
          ? interaction.member
          : await interaction.guild.members
              .fetch(interaction.user.id)
              .catch(() => null)
      ) as GuildMember | null;

      const check = validateRoleForPanel(
        {
          id: fullRole.id,
          name: fullRole.name,
          guildId: interaction.guild.id,
          managed: fullRole.managed,
          position: fullRole.position,
          hasDangerousPermissions: hasDangerousRolePermissions(fullRole),
        },
        me.roles.highest.position,
        actor?.roles.highest.position ?? 0,
        interaction.guild.ownerId === interaction.user.id,
      );
      if (!check.ok) {
        await interaction.reply({
          content: `⚠️ ${check.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      validatedAutoRoleId = fullRole.id;
    }

    const prev = getGuildWelcomeConfig(interaction.guildId);
    const welcomeMessage =
      interaction.options.getString("message")?.trim() ||
      prev?.welcomeMessage ||
      undefined;
    const leaveMessage =
      interaction.options.getString("leave_message")?.trim() ||
      prev?.leaveMessage ||
      undefined;
    const sendLeave =
      interaction.options.getBoolean("send_leave") ?? prev?.sendLeave ?? true;

    setGuildWelcomeConfig({
      guildId: interaction.guildId,
      channelId: channel.id,
      welcomeMessage,
      leaveMessage,
      sendLeave,
      autoRoleId: validatedAutoRoleId ?? prev?.autoRoleId,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "👋 **ウェルカム＆退出メッセージを設定しました！**",
        `• **投稿先チャンネル**: <#${channel.id}>`,
        `• **初期自動付与ロール**: ${validatedAutoRoleId ?? prev?.autoRoleId ? `<@&${validatedAutoRoleId ?? prev?.autoRoleId}>` : "なし"}`,
        `• **退出メッセージ**: ${sendLeave ? "ON" : "OFF"}（既定: \`${DEFAULT_LEAVE_TEMPLATE.slice(0, 40)}…\`）`,
        "• `/welcome test` で今すぐプレビュー確認できます。",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
