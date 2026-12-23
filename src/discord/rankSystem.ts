import crypto from "node:crypto";
import {
  EmbedBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message,
  type TextBasedChannel,
} from "discord.js";
import {
  addGuildCoins,
  getGuildRankConfig,
  getGuildUserXp,
  setGuildUserXp,
  type GuildUserXpEntry,
} from "../state.js";
import { hasDangerousRolePermissions } from "./rolePanel.js";

const MESSAGE_XP_COOLDOWN_MS = 60_000; // 発言XPは1分クールダウン
const COMMAND_XP_COOLDOWN_MS = 30_000; // コマンド/ゲーム参加XPは30秒クールダウン

const messageXpCooldown = new Map<string, number>();
const commandXpCooldown = new Map<string, number>();

export function pruneRankCooldowns(now = Date.now()): number {
  let removed = 0;
  for (const [key, lastAt] of messageXpCooldown) {
    if (now - lastAt >= MESSAGE_XP_COOLDOWN_MS) {
      messageXpCooldown.delete(key);
      removed++;
    }
  }
  for (const [key, lastAt] of commandXpCooldown) {
    if (now - lastAt >= COMMAND_XP_COOLDOWN_MS) {
      commandXpCooldown.delete(key);
      removed++;
    }
  }
  return removed;
}

export const MAX_RANK_LEVEL = 500;

export const RANK_TITLES: Array<{ minLevel: number; title: string }> = [
  { minLevel: 500, title: "✨ 宇宙の絶対神" },
  { minLevel: 300, title: "☀️ 天界の創造主" },
  { minLevel: 200, title: "🐉 龍神クラス" },
  { minLevel: 150, title: "💎 永遠の超越者" },
  { minLevel: 100, title: "🏆 世紀の英雄" },
  { minLevel: 75, title: "🌠 星界の覇者" },
  { minLevel: 50, title: "🌌 神話級マスター" },
  { minLevel: 30, title: "🌟 レジェンド" },
  { minLevel: 20, title: "👑 サーバーの賢者" },
  { minLevel: 15, title: "⚔️ ベテラン冒険者" },
  { minLevel: 10, title: "🔥 ムードメーカー" },
  { minLevel: 5, title: "⭐ サーバー常連" },
  { minLevel: 3, title: "💬 おしゃべり見習い" },
  { minLevel: 1, title: "🌱 ルーキー" },
];

export function xpRequiredForLevel(level: number): number {
  if (level <= 1) return 0;
  const n = level - 1;
  // Lv.2=100, Lv.3=250, Lv.4=450, Lv.5=700, Lv.10=2700 ...
  return 100 * n + 25 * n * (n - 1);
}

export function calculateLevelFromXp(xp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressRatio: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  let level = 1;
  while (xpRequiredForLevel(level + 1) <= safeXp) {
    level += 1;
  }
  const currentFloor = xpRequiredForLevel(level);
  const nextFloor = xpRequiredForLevel(level + 1);
  const span = Math.max(1, nextFloor - currentFloor);
  const currentLevelXp = safeXp - currentFloor;
  const progressRatio = Math.min(1, Math.max(0, currentLevelXp / span));

  return {
    level,
    currentLevelXp,
    nextLevelXp: span,
    progressRatio,
  };
}

export function getRankTitleForLevel(level: number): string {
  for (const item of RANK_TITLES) {
    if (level >= item.minLevel) return item.title;
  }
  return "🌱 ルーキー";
}

export function buildXpProgressBar(ratio: number, length = 12): string {
  const clamped = Math.min(1, Math.max(0, ratio));
  const filled = Math.round(clamped * length);
  const empty = Math.max(0, length - filled);
  const pct = Math.round(clamped * 100);
  return `\`${"█".repeat(filled)}${"░".repeat(empty)}\` **${pct}%**`;
}

export function buildRankCardEmbed(
  entry: GuildUserXpEntry,
  rankPosition: number,
  totalMembers: number,
  avatarUrl?: string,
): EmbedBuilder {
  const info = calculateLevelFromXp(entry.xp);
  const title = getRankTitleForLevel(info.level);
  const bar = buildXpProgressBar(info.progressRatio);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`📈 ${entry.userName} のランクカード`)
    .setDescription(`称号: **${title}**`)
    .addFields(
      { name: "🏆 順位", value: `**#${rankPosition}** / ${totalMembers}人`, inline: true },
      { name: "⭐ レベル", value: `**Lv.${info.level}**`, inline: true },
      { name: "✨ 累計 XP", value: `**${entry.xp.toLocaleString()} XP**`, inline: true },
      {
        name: "📊 次のレベルまで",
        value: `${bar}（${info.currentLevelXp.toLocaleString()} / ${info.nextLevelXp.toLocaleString()} XP）`,
      },
      {
        name: "💬 アクティビティ",
        value: `発言: **${entry.messages.toLocaleString()}回** ｜ コマンド・ゲーム: **${entry.commands.toLocaleString()}回**`,
      },
    )
    .setFooter({ text: "発言やゲーム参加で XP が貯まります (/rank)" })
    .setTimestamp();

  if (avatarUrl) {
    embed.setThumbnail(avatarUrl);
  }
  return embed;
}

async function grantUnlockedRewardRoles(
  guild: Guild,
  member: GuildMember | null,
  newLevel: number,
  roleRewards: Record<number, string>,
): Promise<string[]> {
  if (!member) return [];
  const entries = Object.entries(roleRewards)
    .map(([lvl, roleId]) => ({ level: Number(lvl), roleId }))
    .filter((r) => r.level <= newLevel && !member.roles.cache.has(r.roleId));
  if (entries.length === 0) return [];

  const me =
    guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) return [];

  const grantedIds: string[] = [];
  for (const r of entries) {
    const role =
      guild.roles.cache.get(r.roleId) ??
      (await guild.roles.fetch(r.roleId).catch(() => null));
    if (!role) continue;
    if (
      role.id === guild.id ||
      role.managed ||
      hasDangerousRolePermissions(role) ||
      role.position >= me.roles.highest.position
    ) {
      continue;
    }
    try {
      await member.roles.add(role, `Rank Lv.${r.level} reward`);
      grantedIds.push(role.id);
    } catch (error) {
      console.error(`[Rank] 報酬ロール付与エラー (${role.id}):`, error);
    }
  }
  return grantedIds;
}

async function applyXpGain(options: {
  guild: Guild;
  member: GuildMember | null;
  userId: string;
  userName: string;
  xpGain: number;
  source: "message" | "command";
  fallbackChannel?: TextBasedChannel | null;
}): Promise<void> {
  const { guild, member, userId, userName, xpGain, source, fallbackChannel } =
    options;
  const prev = getGuildUserXp(guild.id, userId);
  const prevLevel = prev?.level ?? 1;
  const nextXp = (prev?.xp ?? 0) + xpGain;
  const calc = calculateLevelFromXp(nextXp);

  setGuildUserXp(guild.id, {
    userId,
    userName,
    xp: nextXp,
    level: calc.level,
    messages: (prev?.messages ?? 0) + (source === "message" ? 1 : 0),
    commands: (prev?.commands ?? 0) + (source === "command" ? 1 : 0),
    updatedAt: Date.now(),
  });

  if (calc.level <= prevLevel) return;

  const levelUpCoins = calc.level * 25;
  addGuildCoins(guild.id, userId, userName, levelUpCoins);

  const cfg = getGuildRankConfig(guild.id);
  const resolvedMember =
    member ?? (await guild.members.fetch(userId).catch(() => null));
  const grantedRoles = await grantUnlockedRewardRoles(
    guild,
    resolvedMember,
    calc.level,
    cfg.roleRewards,
  );

  if (!cfg.notifyLevelUp) return;

  const prevTitle = getRankTitleForLevel(prevLevel);
  const nextTitle = getRankTitleForLevel(calc.level);
  const titleUnlocked = nextTitle !== prevTitle;

  const lines = [
    `🎉 <@${userId}> さんが **Lv.${calc.level}** にレベルアップしました！（🪙 **+${levelUpCoins.toLocaleString()} コイン**）`,
    titleUnlocked ? `🏅 新しい称号を解放: **${nextTitle}**` : "",
    grantedRoles.length > 0
      ? `🎭 報酬ロールを付与: ${grantedRoles.map((id) => `<@&${id}>`).join(" ")}`
      : "",
  ].filter(Boolean);

  try {
    let targetChannel = fallbackChannel ?? null;
    if (cfg.notifyChannelId) {
      const fetched = await guild.client.channels
        .fetch(cfg.notifyChannelId)
        .catch(() => null);
      if (fetched && fetched.isTextBased()) {
        targetChannel = fetched;
      }
    }
    if (targetChannel && "send" in targetChannel) {
      await targetChannel.send({
        content: lines.join("\n"),
        allowedMentions: { users: [userId] },
      });
    }
  } catch (error) {
    console.error("[Rank] レベルアップ通知エラー:", error);
  }
}

export async function awardMessageXp(message: Message): Promise<void> {
  if (!message.guild || message.author.bot) return;
  if (!message.content.trim() && message.attachments.size === 0) return;

  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const last = messageXpCooldown.get(key) ?? 0;
  if (now - last < MESSAGE_XP_COOLDOWN_MS) return;
  messageXpCooldown.set(key, now);

  const gain = crypto.randomInt(10, 21); // 10〜20 XP
  const userName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;

  await applyXpGain({
    guild: message.guild,
    member: message.member,
    userId: message.author.id,
    userName,
    xpGain: gain,
    source: "message",
    fallbackChannel: message.channel,
  });
}

export async function awardCommandXp(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (!interaction.guild || interaction.user.bot) return;
  // /rank 連打での稼ぎは除外
  if (interaction.commandName === "rank") return;

  const key = `${interaction.guild.id}:${interaction.user.id}`;
  const now = Date.now();
  const last = commandXpCooldown.get(key) ?? 0;
  if (now - last < COMMAND_XP_COOLDOWN_MS) return;
  commandXpCooldown.set(key, now);

  const member =
    interaction.member && "roles" in interaction.member && "displayName" in interaction.member
      ? (interaction.member as GuildMember)
      : null;
  const userName =
    member?.displayName ||
    interaction.user.displayName ||
    interaction.user.username;

  await applyXpGain({
    guild: interaction.guild,
    member,
    userId: interaction.user.id,
    userName,
    xpGain: 25,
    source: "command",
    fallbackChannel: interaction.channel,
  });
}
