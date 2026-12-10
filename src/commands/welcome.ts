import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { config } from "../config.js";
import { resolveManageableRoleForCommand } from "../discord/roleGuard.js";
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
        .setName("onboarding")
        .setDescription(
          "新規メンバー向けの対話式オンボーディング（自己紹介・ロール選択・ルール確認）を設定します",
        )
        .addBooleanOption((opt) =>
          opt
            .setName("enabled")
            .setDescription("オンボーディングガイドを ON / OFF にする")
            .setRequired(true),
        )
        .addChannelOption((opt) =>
          opt
            .setName("intro_channel")
            .setDescription("自己紹介の投稿先チャンネル（省略時は案内スレッド内）")
            .addChannelTypes(ChannelType.GuildText),
        )
        .addStringOption((opt) =>
          opt
            .setName("rule_text")
            .setDescription("カードに表示するサーバールール要点（任意）")
            .setMaxLength(1000),
        )
        .addRoleOption((opt) =>
          opt.setName("role1").setDescription("選択できる興味ロール 1（任意）"),
        )
        .addRoleOption((opt) =>
          opt.setName("role2").setDescription("選択できる興味ロール 2（任意）"),
        )
        .addRoleOption((opt) =>
          opt.setName("role3").setDescription("選択できる興味ロール 3（任意）"),
        ),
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
      const intentNotice = !config.enableGuildMembersIntent
        ? "\n⚠️ 現在 `ENABLE_GUILD_MEMBERS_INTENT` が OFF のため入退出イベントは届きません。Discord Developer Portal で **SERVER MEMBERS INTENT** を ON にし、`.env` に `ENABLE_GUILD_MEMBERS_INTENT=true` を設定して再起動してください。"
        : "";
      await interaction.reply({
        content: cfg
          ? [
              "👋 **ウェルカム＆退出メッセージ**: **ON**",
              `• **投稿先チャンネル**: <#${cfg.channelId}>`,
              `• **初期自動付与ロール**: ${cfg.autoRoleId ? `<@&${cfg.autoRoleId}>` : "なし"}`,
              `• **退出メッセージ**: ${cfg.sendLeave ? "ON" : "OFF"}`,
              `• **挨拶文**:\n${(cfg.welcomeMessage || DEFAULT_WELCOME_TEMPLATE).slice(0, 300)}`,
            ].join("\n") + intentNotice
          : `👋 **ウェルカム＆退出メッセージ**: **OFF**（\`/welcome set\` で設定できます）${intentNotice}`,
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

    if (sub === "onboarding") {
      const enabled = interaction.options.getBoolean("enabled", true);
      const introChannel = interaction.options.getChannel("intro_channel");
      const ruleText = interaction.options.getString("rule_text") ?? undefined;
      const pickedRoles = [
        interaction.options.getRole("role1"),
        interaction.options.getRole("role2"),
        interaction.options.getRole("role3"),
      ]
        .filter((r): r is NonNullable<typeof r> => Boolean(r))
        .map((r) => r.id);

      const existing = getGuildWelcomeConfig(interaction.guildId);
      setGuildWelcomeConfig({
        guildId: interaction.guildId,
        channelId: existing?.channelId ?? interaction.channelId,
        welcomeMessage: existing?.welcomeMessage,
        leaveMessage: existing?.leaveMessage,
        sendLeave: existing?.sendLeave ?? false,
        autoRoleId: existing?.autoRoleId,
        onboardingEnabled: enabled,
        onboardingIntroChannelId:
          introChannel?.id ?? existing?.onboardingIntroChannelId,
        onboardingRuleText: ruleText ?? existing?.onboardingRuleText,
        onboardingRoleIds:
          pickedRoles.length > 0 ? pickedRoles : existing?.onboardingRoleIds,
        updatedAt: Date.now(),
      });
      await interaction.reply({
        content: enabled
          ? [
              "🎉 **新規メンバー向け自動オンボーディング**を **ON** にしました！",
              `• **案内スレッド作成先**: <#${existing?.channelId ?? interaction.channelId}>`,
              `• **自己紹介投稿先**: ${introChannel ? `<#${introChannel.id}>` : existing?.onboardingIntroChannelId ? `<#${existing.onboardingIntroChannelId}>` : "案内スレッド内"}`,
              `• **選択ロール**: ${pickedRoles.length > 0 ? pickedRoles.map((id) => `<@&${id}>`).join(" / ") : "なし"}`,
            ].join("\n")
          : "🛑 新規メンバー向け自動オンボーディングを **OFF** にしました。",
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
      const check = await resolveManageableRoleForCommand(
        interaction,
        autoRoleOpt,
      );
      if (!check.ok) {
        await interaction.reply({
          content: `⚠️ ${check.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      validatedAutoRoleId = check.role.id;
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

    const intentWarning = !config.enableGuildMembersIntent
      ? "\n\n⚠️ **注意**: 入退出イベントを受け取るには Discord Developer Portal で **SERVER MEMBERS INTENT** を ON にし、`.env` に `ENABLE_GUILD_MEMBERS_INTENT=true` を追加して Bot を再起動してください。"
      : "";

    await interaction.reply({
      content:
        [
          "👋 **ウェルカム＆退出メッセージを設定しました！**",
          `• **投稿先チャンネル**: <#${channel.id}>`,
          `• **初期自動付与ロール**: ${validatedAutoRoleId ?? prev?.autoRoleId ? `<@&${validatedAutoRoleId ?? prev?.autoRoleId}>` : "なし"}`,
          `• **退出メッセージ**: ${sendLeave ? "ON" : "OFF"}（既定: \`${DEFAULT_LEAVE_TEMPLATE.slice(0, 40)}…\`）`,
          "• `/welcome test` で今すぐプレビュー確認できます。",
        ].join("\n") + intentWarning,
      flags: MessageFlags.Ephemeral,
    });
  },
};
