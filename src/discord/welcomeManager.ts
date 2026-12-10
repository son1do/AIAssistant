import {
  EmbedBuilder,
  PermissionFlagsBits,
  type GuildMember,
  type PartialGuildMember,
} from "discord.js";
import { getGuildWelcomeConfig } from "../state.js";
import { sendMemberOnboardingGuide } from "./onboardingManager.js";
import { hasDangerousRolePermissions } from "./rolePanel.js";

export const DEFAULT_WELCOME_TEMPLATE =
  "ようこそ {user} さん！**{server}** へ参加ありがとうございます！🎉\nまずはルールやロール取得チャンネルをチェックしてね（現在 **{memberCount} 人目** のメンバーです）。";

export const DEFAULT_LEAVE_TEMPLATE =
  "👋 **{username}** さんが **{server}** を退出しました（現在のメンバー数: {memberCount} 人）。";

export interface WelcomeTemplateVars {
  userMention: string;
  username: string;
  serverName: string;
  memberCount: number;
}

export function renderWelcomeTemplate(
  template: string,
  vars: WelcomeTemplateVars,
): string {
  return template
    .replace(/\\n/g, "\n")
    .replace(/\{user\}/gi, vars.userMention)
    .replace(/\{username\}/gi, vars.username)
    .replace(/\{server\}/gi, vars.serverName)
    .replace(/\{memberCount\}/gi, String(vars.memberCount))
    .trim()
    .slice(0, 2000);
}

export function buildWelcomeEmbed(options: {
  username: string;
  serverName: string;
  memberCount: number;
  body: string;
  autoRoleId?: string;
  avatarUrl?: string;
}): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0x34a853)
    .setTitle(`👋 ようこそ、${options.username} さん！`)
    .setDescription(options.body)
    .setFooter({
      text: `${options.serverName}｜メンバー #${options.memberCount}`,
    })
    .setTimestamp();

  if (options.autoRoleId) {
    embed.addFields({
      name: "🎭 初期ロールを付与しました",
      value: `<@&${options.autoRoleId}>`,
      inline: true,
    });
  }
  if (options.avatarUrl) {
    embed.setThumbnail(options.avatarUrl);
  }
  return embed;
}

export function buildLeaveEmbed(options: {
  username: string;
  serverName: string;
  memberCount: number;
  body: string;
  avatarUrl?: string;
}): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0x9e9e9e)
    .setTitle(`👋 メンバー退出`)
    .setDescription(options.body)
    .setFooter({
      text: `${options.serverName}｜残りメンバー ${options.memberCount} 人`,
    })
    .setTimestamp();

  if (options.avatarUrl) {
    embed.setThumbnail(options.avatarUrl);
  }
  return embed;
}

export async function handleGuildMemberAdd(member: GuildMember): Promise<void> {
  if (member.user.bot) return;
  const cfg = getGuildWelcomeConfig(member.guild.id);
  if (!cfg) return;

  let grantedRoleId: string | undefined;
  if (cfg.autoRoleId) {
    try {
      const me =
        member.guild.members.me ??
        (await member.guild.members.fetchMe().catch(() => null));
      if (me && me.permissions.has(PermissionFlagsBits.ManageRoles)) {
        const role =
          member.guild.roles.cache.get(cfg.autoRoleId) ??
          (await member.guild.roles.fetch(cfg.autoRoleId).catch(() => null));
        if (
          role &&
          role.id !== member.guild.id &&
          !role.managed &&
          !hasDangerousRolePermissions(role) &&
          role.position < me.roles.highest.position
        ) {
          await member.roles.add(role, "Welcome auto-role (/welcome)");
          grantedRoleId = role.id;
        }
      }
    } catch (error) {
      console.error("[Welcome] 初期ロール付与エラー:", error);
    }
  }

  try {
    const channel = await member.client.channels.fetch(cfg.channelId);
    if (!channel || !channel.isTextBased() || !("send" in channel)) return;

    const username = member.displayName || member.user.username;
    const body = renderWelcomeTemplate(
      cfg.welcomeMessage || DEFAULT_WELCOME_TEMPLATE,
      {
        userMention: `<@${member.id}>`,
        username,
        serverName: member.guild.name,
        memberCount: member.guild.memberCount,
      },
    );

    const embed = buildWelcomeEmbed({
      username,
      serverName: member.guild.name,
      memberCount: member.guild.memberCount,
      body,
      autoRoleId: grantedRoleId,
      avatarUrl: member.user.displayAvatarURL(),
    });

    await channel.send({
      content: `🎉 <@${member.id}> さんが参加しました！`,
      embeds: [embed],
      allowedMentions: { users: [member.id] },
    });
    if (cfg.onboardingEnabled) {
      await sendMemberOnboardingGuide(member, cfg);
    }
  } catch (error) {
    console.error("[Welcome] ウェルカムメッセージ送信エラー:", error);
  }
}

export async function handleGuildMemberRemove(
  member: GuildMember | PartialGuildMember,
): Promise<void> {
  if (member.user?.bot) return;
  const cfg = getGuildWelcomeConfig(member.guild.id);
  if (!cfg || !cfg.sendLeave) return;

  try {
    const channel = await member.client.channels.fetch(cfg.channelId);
    if (!channel || !channel.isTextBased() || !("send" in channel)) return;

    const username =
      member.displayName || member.user?.username || `ユーザー(${member.id})`;
    const body = renderWelcomeTemplate(
      cfg.leaveMessage || DEFAULT_LEAVE_TEMPLATE,
      {
        userMention: `<@${member.id}>`,
        username,
        serverName: member.guild.name,
        memberCount: member.guild.memberCount,
      },
    );

    const embed = buildLeaveEmbed({
      username,
      serverName: member.guild.name,
      memberCount: member.guild.memberCount,
      body,
      avatarUrl: member.user?.displayAvatarURL(),
    });

    await channel.send({
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error("[Welcome] 退出メッセージ送信エラー:", error);
  }
}
