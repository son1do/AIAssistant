import fs from "node:fs";
import path from "node:path";
import {
  EmbedBuilder,
  type Message,
  PermissionFlagsBits,
} from "discord.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { getAnomalyAlertConfig } from "./anomalyNotifier.js";
import { dispatchExternalWebhookEvent } from "./externalWebhookHub.js";

export interface AntiRaidGuildConfig {
  guildId: string;
  enabled: boolean;
  burstMaxMessages: number; // burstWindowSec 内の最大発言数
  burstWindowSec: number; // 連投判定ウィンドウ秒
  maxMentions: number; // 1メッセージ内最大メンション数
  blockPhishingUrls: boolean; // 偽 Nitro / フィッシング URL 検知
  blockCrossChannelSpam: boolean; // 乗っ取り型クロスチャンネル同一連投検知
  timeoutMinutes: number; // 一時タイムアウト分 (0=削除のみ)
  alertChannelId: string | null;
}

export interface AntiRaidEventRecord {
  ts: number;
  guildId: string;
  userId: string;
  userTag: string;
  channelId: string;
  reason: string;
  action: string;
  snippet: string;
}

export interface ThreatDetectionResult {
  threat: boolean;
  kind?: "phishing_url" | "cross_channel_spam" | "burst_spam" | "mention_spam";
  reason?: string;
}

const DEFAULT_GUILD_CONFIG: Omit<AntiRaidGuildConfig, "guildId"> = {
  enabled: false,
  burstMaxMessages: 5,
  burstWindowSec: 8,
  maxMentions: 5,
  blockPhishingUrls: true,
  blockCrossChannelSpam: true,
  timeoutMinutes: 10,
  alertChannelId: null,
};

const MAX_EVENTS = 50;
const PHISHING_HOST_PATTERNS: RegExp[] = [
  /(^|\.)(dlscord|discorcl|disc0rd|discrod|dicsord|discord-nitro|discordnitro|discord-gift|discordgift|discord-app|nitro-discord)\./i,
  /(^|\.)(steamcommunlty|steampowerd|stearncornmunity|steamcommunity-gift|steam-nitro)\./i,
  /^https?:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\//i,
];
const LEGIT_DISCORD_HOSTS = new Set([
  "discord.com",
  "www.discord.com",
  "discord.gg",
  "discordapp.com",
  "cdn.discordapp.com",
  "media.discordapp.net",
  "discord.gift",
  "steamcommunity.com",
  "store.steampowered.com",
]);
const URL_REGEX = /https?:\/\/[^\s<>()]+/gi;

let cachedConfigs: Record<string, AntiRaidGuildConfig> | null = null;
let cachedPath = "";
const userBurstMap = new Map<string, number[]>();
const userCrossChannelMap = new Map<
  string,
  Array<{ ts: number; channelId: string; hash: string }>
>();
let recentEvents: AntiRaidEventRecord[] = [];

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "anti-raid-defense.json");
}

function loadAllConfigs(): Record<string, AntiRaidGuildConfig> {
  const fp = getStorePath();
  if (cachedConfigs && cachedPath === fp) return cachedConfigs;
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        cachedConfigs = parsed as Record<string, AntiRaidGuildConfig>;
        return cachedConfigs;
      }
    }
  } catch {
    // ignore
  }
  cachedConfigs = {};
  return cachedConfigs;
}

function saveAllConfigs(map: Record<string, AntiRaidGuildConfig>): void {
  const fp = getStorePath();
  cachedPath = fp;
  cachedConfigs = map;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(map, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
}

export function getAntiRaidGuildConfig(guildId: string): AntiRaidGuildConfig {
  const all = loadAllConfigs();
  const existing = all[guildId];
  return {
    ...DEFAULT_GUILD_CONFIG,
    ...(existing ?? {}),
    guildId,
  };
}

export function updateAntiRaidGuildConfig(
  guildId: string,
  patch: Partial<Omit<AntiRaidGuildConfig, "guildId">>,
): AntiRaidGuildConfig {
  const cur = getAntiRaidGuildConfig(guildId);
  const clamp = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Math.round(v)));
  const next: AntiRaidGuildConfig = {
    guildId,
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    burstMaxMessages:
      typeof patch.burstMaxMessages === "number" &&
      Number.isFinite(patch.burstMaxMessages)
        ? clamp(patch.burstMaxMessages, 3, 20)
        : cur.burstMaxMessages,
    burstWindowSec:
      typeof patch.burstWindowSec === "number" &&
      Number.isFinite(patch.burstWindowSec)
        ? clamp(patch.burstWindowSec, 3, 60)
        : cur.burstWindowSec,
    maxMentions:
      typeof patch.maxMentions === "number" && Number.isFinite(patch.maxMentions)
        ? clamp(patch.maxMentions, 2, 30)
        : cur.maxMentions,
    blockPhishingUrls:
      typeof patch.blockPhishingUrls === "boolean"
        ? patch.blockPhishingUrls
        : cur.blockPhishingUrls,
    blockCrossChannelSpam:
      typeof patch.blockCrossChannelSpam === "boolean"
        ? patch.blockCrossChannelSpam
        : cur.blockCrossChannelSpam,
    timeoutMinutes:
      typeof patch.timeoutMinutes === "number" &&
      Number.isFinite(patch.timeoutMinutes)
        ? clamp(patch.timeoutMinutes, 0, 1440)
        : cur.timeoutMinutes,
    alertChannelId:
      patch.alertChannelId === undefined
        ? cur.alertChannelId
        : patch.alertChannelId?.trim() || null,
  };
  const all = { ...loadAllConfigs(), [guildId]: next };
  saveAllConfigs(all);
  return { ...next };
}

export function detectPhishingUrlInText(content: string): string | null {
  const urls = content.match(URL_REGEX) ?? [];
  if (urls.length === 0) return null;

  const hasNitroLure =
    /(free\s*nitro|discord\s*nitro|無料\s*nitro|steam\s*gift|airdrop|@everyone)/i.test(
      content,
    );

  for (const rawUrl of urls) {
    let host = "";
    try {
      host = new URL(rawUrl).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (LEGIT_DISCORD_HOSTS.has(host)) continue;

    for (const pat of PHISHING_HOST_PATTERNS) {
      if (pat.test(host) || pat.test(rawUrl)) {
        return `危険/偽装 URL を検知しました (${host})`;
      }
    }
    if (hasNitroLure && !LEGIT_DISCORD_HOSTS.has(host)) {
      return `偽 Nitro / 詐欺誘導の疑いがある外部 URL を検知しました (${host})`;
    }
  }
  return null;
}

export function evaluateAntiRaidThreat(input: {
  guildId: string;
  userId: string;
  channelId: string;
  content: string;
  mentionCount: number;
  nowMs?: number;
  config?: AntiRaidGuildConfig;
}): ThreatDetectionResult {
  const cfg = input.config ?? getAntiRaidGuildConfig(input.guildId);
  if (!cfg.enabled) return { threat: false };
  const now = input.nowMs ?? Date.now();
  const key = `${input.guildId}:${input.userId}`;

  // 1. 危険 URL / 偽 Nitro 検知
  if (cfg.blockPhishingUrls) {
    const phishingReason = detectPhishingUrlInText(input.content);
    if (phishingReason) {
      return { threat: true, kind: "phishing_url", reason: phishingReason };
    }
  }

  // 2. 大量メンションスパム
  if (input.mentionCount >= cfg.maxMentions) {
    return {
      threat: true,
      kind: "mention_spam",
      reason: `1 メッセージ内の大量メンションを検知 (${input.mentionCount}件 / 上限 ${cfg.maxMentions})`,
    };
  }

  // 3. 乗っ取り型クロスチャンネル同一連投（30秒以内に3チャンネル以上へ同一文面）
  if (cfg.blockCrossChannelSpam) {
    const normalized = input.content.trim().toLowerCase().replace(/\s+/g, " ");
    if (normalized.length >= 16) {
      const list = (userCrossChannelMap.get(key) ?? []).filter(
        (e) => now - e.ts <= 30_000,
      );
      list.push({ ts: now, channelId: input.channelId, hash: normalized });
      userCrossChannelMap.set(key, list);
      const uniqueChannels = new Set(
        list.filter((e) => e.hash === normalized).map((e) => e.channelId),
      );
      if (uniqueChannels.size >= 3) {
        return {
          threat: true,
          kind: "cross_channel_spam",
          reason: `アカウント乗っ取り疑い: 30 秒以内に ${uniqueChannels.size} チャンネルへ同一内容を連投`,
        };
      }
    }
  }

  // 4. 短時間大量連投（バーストスパム）
  const windowMs = cfg.burstWindowSec * 1000;
  const times = (userBurstMap.get(key) ?? []).filter((t) => now - t <= windowMs);
  times.push(now);
  userBurstMap.set(key, times);
  if (times.length >= cfg.burstMaxMessages) {
    userBurstMap.set(key, []); // 一度発火したらリセット
    return {
      threat: true,
      kind: "burst_spam",
      reason: `短時間の大量連投を検知 (${cfg.burstWindowSec}秒以内に ${times.length} 件)`,
    };
  }

  return { threat: false };
}

export async function handleAntiRaidMessage(message: Message): Promise<boolean> {
  if (!message.guild || message.author.bot) return false;
  const cfg = getAntiRaidGuildConfig(message.guild.id);
  if (!cfg.enabled) return false;

  // 管理者は誤爆防止のため除外
  if (
    message.member?.permissions.has(PermissionFlagsBits.Administrator) ||
    message.member?.permissions.has(PermissionFlagsBits.ManageGuild)
  ) {
    return false;
  }

  const mentionCount =
    message.mentions.users.size +
    message.mentions.roles.size +
    (message.mentions.everyone ? 3 : 0);

  const result = evaluateAntiRaidThreat({
    guildId: message.guild.id,
    userId: message.author.id,
    channelId: message.channel.id,
    content: message.content || "",
    mentionCount,
    config: cfg,
  });

  if (!result.threat || !result.reason) return false;

  const actions: string[] = [];
  try {
    await message.delete();
    actions.push("メッセージ削除");
  } catch {
    actions.push("削除権限不足");
  }

  if (cfg.timeoutMinutes > 0 && message.member?.moderatable) {
    try {
      await message.member.timeout(
        cfg.timeoutMinutes * 60 * 1000,
        `Anti-Raid 自動防衛: ${result.reason}`,
      );
      actions.push(`${cfg.timeoutMinutes}分タイムアウト`);
    } catch {
      actions.push("タイムアウト権限不足");
    }
  }

  const actionSummary = actions.join(" / ");
  const record: AntiRaidEventRecord = {
    ts: Date.now(),
    guildId: message.guild.id,
    userId: message.author.id,
    userTag: message.author.tag,
    channelId: message.channel.id,
    reason: result.reason,
    action: actionSummary,
    snippet: (message.content || "").slice(0, 120),
  };
  recentEvents.unshift(record);
  if (recentEvents.length > MAX_EVENTS) {
    recentEvents = recentEvents.slice(0, MAX_EVENTS);
  }

  void dispatchExternalWebhookEvent("anomaly", {
    title: `🛡️ スパム・乗っ取り自動防衛発動 (${message.guild.name})`,
    message: `${message.author.tag}: ${result.reason} (${actionSummary})`,
    severity: "warn",
    meta: { guildId: message.guild.id, kind: result.kind },
  });

  const alertChId = cfg.alertChannelId || getAnomalyAlertConfig().channelId;
  if (alertChId) {
    try {
      const ch = await message.client.channels.fetch(alertChId);
      if (ch?.isTextBased() && "send" in ch) {
        const embed = new EmbedBuilder()
          .setColor(0xef4444)
          .setTitle("🛡️ スパム／乗っ取り自動防衛を発動しました")
          .addFields(
            {
              name: "対象ユーザー",
              value: `<@${message.author.id}> (${message.author.tag})`,
              inline: true,
            },
            {
              name: "チャンネル",
              value: `<#${message.channel.id}>`,
              inline: true,
            },
            { name: "対処", value: actionSummary, inline: true },
            { name: "検知理由", value: result.reason },
          )
          .setTimestamp();
        if (record.snippet) {
          embed.addFields({
            name: "内容抜粋（無害化）",
            value: `\`\`\`\n${record.snippet.replace(/`/g, "'")}\n\`\`\``,
          });
        }
        await ch.send({ embeds: [embed] });
      }
    } catch {
      // ignore alert channel error
    }
  }

  return true;
}

export function getAntiRaidDashboardSnapshot(): {
  configs: Record<string, AntiRaidGuildConfig>;
  recentEvents: AntiRaidEventRecord[];
} {
  return {
    configs: { ...loadAllConfigs() },
    recentEvents: recentEvents.slice(0, 20),
  };
}

export function resetAntiRaidForTests(): void {
  cachedConfigs = null;
  cachedPath = "";
  userBurstMap.clear();
  userCrossChannelMap.clear();
  recentEvents = [];
}
