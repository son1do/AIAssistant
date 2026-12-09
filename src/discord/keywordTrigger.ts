import crypto from "node:crypto";
import type { Message } from "discord.js";
import {
  type GuildKeywordTriggerEntry,
  type GuildTriggerMatchMode,
  getGuildKeywordTriggers,
  incrementGuildKeywordTriggerHit,
  isChannelMuted,
  upsertGuildKeywordTrigger,
} from "../state.js";

export const MAX_TRIGGERS_PER_GUILD = 50;
export const DEFAULT_TRIGGER_COOLDOWN_SEC = 15;
const MAX_MATCHES_PER_MESSAGE = 2;

const triggerCooldowns = new Map<string, number>();

export function clearKeywordTriggerCooldownsForTest(): void {
  triggerCooldowns.clear();
}

export function matchesKeywordTrigger(
  content: string,
  keyword: string,
  mode: GuildTriggerMatchMode,
): boolean {
  const text = content.trim().toLowerCase();
  const kw = keyword.trim().toLowerCase();
  if (!text || !kw) return false;
  if (mode === "exact") return text === kw;
  if (mode === "startsWith") return text.startsWith(kw);
  return text.includes(kw);
}

export function addGuildKeywordTrigger(params: {
  guildId: string;
  keyword: string;
  matchMode?: GuildTriggerMatchMode;
  reaction?: string;
  reply?: string;
  cooldownSec?: number;
  createdBy: string;
  now?: number;
}):
  | { ok: true; entry: GuildKeywordTriggerEntry }
  | { ok: false; reason: string } {
  const keyword = params.keyword.trim().slice(0, 60);
  const reaction = params.reaction?.trim().slice(0, 80) || undefined;
  const reply = params.reply?.trim().slice(0, 300) || undefined;
  if (!keyword) {
    return { ok: false, reason: "キーワードを入力してください。" };
  }
  if (!reaction && !reply) {
    return {
      ok: false,
      reason:
        "`reaction`（絵文字）または `reply`（一言）のどちらか 1 つ以上を指定してください。",
    };
  }
  const existing = getGuildKeywordTriggers(params.guildId);
  if (existing.length >= MAX_TRIGGERS_PER_GUILD) {
    return {
      ok: false,
      reason: `1サーバーあたりの登録上限（${MAX_TRIGGERS_PER_GUILD}件）に達しています。不要なトリガーを削除してください。`,
    };
  }
  const cooldownSec = Math.min(
    3600,
    Math.max(0, Math.floor(params.cooldownSec ?? DEFAULT_TRIGGER_COOLDOWN_SEC)),
  );
  const entry: GuildKeywordTriggerEntry = {
    id: crypto.randomBytes(4).toString("hex"),
    guildId: params.guildId,
    keyword,
    matchMode: params.matchMode ?? "contains",
    reaction,
    reply,
    cooldownSec,
    enabled: true,
    hitCount: 0,
    createdBy: params.createdBy,
    createdAt: params.now ?? Date.now(),
  };
  upsertGuildKeywordTrigger(entry);
  return { ok: true, entry };
}

export function formatTriggerReplyText(
  template: string,
  userDisplayName: string,
): string {
  return template.replace(/\{user\}/g, userDisplayName);
}

export async function handleKeywordTriggerMessage(
  message: Pick<
    Message,
    | "guildId"
    | "channelId"
    | "author"
    | "member"
    | "content"
    | "react"
    | "reply"
  >,
  now = Date.now(),
): Promise<number> {
  if (!message.guildId || message.author?.bot) return 0;
  const content = message.content?.trim();
  if (!content) return 0;
  if (isChannelMuted(message.channelId)) return 0;

  const triggers = getGuildKeywordTriggers(message.guildId).filter(
    (t) => t.enabled,
  );
  if (triggers.length === 0) return 0;

  const displayName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;

  let fired = 0;
  for (const t of triggers) {
    if (fired >= MAX_MATCHES_PER_MESSAGE) break;
    if (!matchesKeywordTrigger(content, t.keyword, t.matchMode)) continue;

    const cdKey = `${message.guildId}:${message.channelId}:${t.id}`;
    const lastAt = triggerCooldowns.get(cdKey) ?? 0;
    if (t.cooldownSec > 0 && now - lastAt < t.cooldownSec * 1000) {
      continue;
    }

    triggerCooldowns.set(cdKey, now);
    incrementGuildKeywordTriggerHit(message.guildId, t.id);
    fired += 1;

    if (t.reaction) {
      await message.react(t.reaction).catch(() => {});
    }
    if (t.reply) {
      const replyText = formatTriggerReplyText(t.reply, displayName);
      await message
        .reply({
          content: replyText,
          allowedMentions: { repliedUser: false },
        })
        .catch(() => {});
    }
  }
  return fired;
}
