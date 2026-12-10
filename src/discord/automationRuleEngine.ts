import type {
  GuildMember,
  Message,
  PartialGuildMember,
  VoiceState,
} from "discord.js";
import {
  getGuildAutomationRules,
  recordAutomationRuleHit,
  type GuildAutomationRule,
} from "../state.js";

const ruleCooldowns = new Map<string, number>();

export function resetAutomationCooldownsForTests(): void {
  ruleCooldowns.clear();
}

function isRuleCoolingDown(rule: GuildAutomationRule, scopeKey: string, now: number): boolean {
  const cdMs = Math.max(0, (rule.cooldownSec ?? 60) * 1000);
  if (cdMs === 0) return false;
  const key = `${rule.id}:${scopeKey}`;
  const last = ruleCooldowns.get(key) ?? 0;
  if (now - last < cdMs) return true;
  ruleCooldowns.set(key, now);
  return false;
}

export interface AutomationTemplateVars {
  user?: string;
  userName?: string;
  role?: string;
  channel?: string;
  count?: number;
  guild?: string;
  date?: string;
}

export function expandAutomationTemplate(
  template: string,
  vars: AutomationTemplateVars,
): string {
  const d = vars.date ?? new Date().toLocaleDateString("ja-JP");
  return String(template || "")
    .replace(/\{user\}/gi, vars.user ?? "")
    .replace(/\{userName\}/gi, vars.userName ?? "")
    .replace(/\{role\}/gi, vars.role ?? "")
    .replace(/\{channel\}/gi, vars.channel ?? "")
    .replace(/\{count\}/gi, vars.count != null ? String(vars.count) : "")
    .replace(/\{guild\}/gi, vars.guild ?? "")
    .replace(/\{date\}/gi, d)
    .trim();
}

export function hasImageAttachment(message: Message): boolean {
  if (!message.attachments || message.attachments.size === 0) return false;
  for (const att of message.attachments.values()) {
    const ct = (att.contentType ?? "").toLowerCase();
    const name = (att.name ?? "").toLowerCase();
    if (
      ct.startsWith("image/") ||
      /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(name)
    ) {
      return true;
    }
  }
  return false;
}

async function sendToChannel(
  guild: { channels: { fetch: (id: string) => Promise<unknown> } },
  channelId: string,
  content: string,
): Promise<boolean> {
  if (!channelId || !content) return false;
  const ch = (await guild.channels.fetch(channelId).catch(() => null)) as
    | { isTextBased?: () => boolean; send?: (msg: string) => Promise<unknown> }
    | null;
  if (!ch?.isTextBased?.() || typeof ch.send !== "function") return false;
  await ch.send(content.slice(0, 1950));
  return true;
}

/**
 * Events.GuildMemberUpdate: 特定ロール付与時の自動化ルールを実行
 */
export async function handleAutomationRoleUpdate(
  oldMember: GuildMember | PartialGuildMember,
  newMember: GuildMember,
  now = Date.now(),
): Promise<number> {
  if (newMember.user?.bot) return 0;
  const guildId = newMember.guild.id;
  const rules = getGuildAutomationRules(guildId).filter(
    (r) => r.enabled && r.triggerType === "role_added" && r.triggerRoleId,
  );
  if (rules.length === 0) return 0;

  const oldRoleIds = new Set(oldMember.roles?.cache?.keys() ?? []);
  const addedRoles = new Map<string, { id: string; name: string }>();
  for (const [id, role] of newMember.roles.cache.entries()) {
    if (!oldRoleIds.has(id)) {
      addedRoles.set(id, { id, name: role.name });
    }
  }
  if (addedRoles.size === 0) return 0;

  let executed = 0;
  for (const rule of rules) {
    const addedRole = rule.triggerRoleId ? addedRoles.get(rule.triggerRoleId) : undefined;
    if (!addedRole) continue;
    if (isRuleCoolingDown(rule, newMember.id, now)) continue;

    if (rule.actionType === "send_message" && rule.actionChannelId) {
      const msg = expandAutomationTemplate(
        rule.actionMessage || "🎉 {user} さんに **{role}** ロールが付与されました！",
        {
          user: `<@${newMember.id}>`,
          userName: newMember.displayName || newMember.user.username,
          role: addedRole.name,
          guild: newMember.guild.name,
        },
      );
      const sent = await sendToChannel(newMember.guild, rule.actionChannelId, msg).catch(
        () => false,
      );
      if (sent) {
        recordAutomationRuleHit(rule.id, now);
        executed++;
      }
    }
  }
  return executed;
}

/**
 * Events.VoiceStateUpdate: VC に指定人数以上集まったときの自動化ルールを実行
 */
export async function handleAutomationVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
  now = Date.now(),
): Promise<number> {
  const guild = newState.guild ?? oldState.guild;
  if (!guild) return 0;
  const nextChId = newState.channelId;
  if (!nextChId || nextChId === oldState.channelId) return 0;
  if (newState.member?.user?.bot) return 0;

  const rules = getGuildAutomationRules(guild.id).filter(
    (r) => r.enabled && r.triggerType === "vc_threshold",
  );
  if (rules.length === 0) return 0;

  const vc = newState.channel ?? guild.channels.cache.get(nextChId);
  if (!vc?.isVoiceBased()) return 0;
  const humanCount = vc.members.filter((m) => !m.user.bot).size;

  let executed = 0;
  for (const rule of rules) {
    if (rule.triggerChannelId && rule.triggerChannelId !== nextChId) continue;
    const threshold = Math.max(2, Math.min(50, rule.triggerCount ?? 3));
    if (humanCount < threshold) continue;
    if (isRuleCoolingDown(rule, nextChId, now)) continue;

    if (rule.actionType === "send_message" && rule.actionChannelId) {
      const msg = expandAutomationTemplate(
        rule.actionMessage ||
          "🎙️ {channel} に **{count}人** 集まりました！よかったら参加しませんか？",
        {
          user: `<@${newState.id}>`,
          userName: newState.member?.displayName || newState.id,
          channel: `<#${nextChId}>`,
          count: humanCount,
          guild: guild.name,
        },
      );
      const sent = await sendToChannel(guild, rule.actionChannelId, msg).catch(
        () => false,
      );
      if (sent) {
        recordAutomationRuleHit(rule.id, now);
        executed++;
      }
    }
  }
  return executed;
}

/**
 * Events.MessageCreate: 画像投稿／キーワード発言時の自動化ルールを実行
 */
export async function handleAutomationMessageCreate(
  message: Message,
  now = Date.now(),
): Promise<number> {
  if (!message.guildId || !message.guild || message.author.bot || message.system) {
    return 0;
  }
  const rules = getGuildAutomationRules(message.guildId).filter(
    (r) =>
      r.enabled &&
      (r.triggerType === "image_posted" || r.triggerType === "keyword_match"),
  );
  if (rules.length === 0) return 0;

  const isImg = hasImageAttachment(message);
  const contentLower = (message.content ?? "").toLowerCase();
  const authorName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;

  let executed = 0;
  for (const rule of rules) {
    if (rule.triggerChannelId && rule.triggerChannelId !== message.channelId) {
      continue;
    }
    if (rule.triggerType === "image_posted" && !isImg) continue;
    if (rule.triggerType === "keyword_match") {
      const kw = (rule.triggerKeyword ?? "").trim().toLowerCase();
      if (!kw || !contentLower.includes(kw)) continue;
    }
    if (isRuleCoolingDown(rule, message.channelId, now)) continue;

    const vars: AutomationTemplateVars = {
      user: `<@${message.author.id}>`,
      userName: authorName,
      channel: `<#${message.channelId}>`,
      guild: message.guild.name,
    };

    try {
      if (rule.actionType === "create_thread" && !message.hasThread) {
        const threadName = expandAutomationTemplate(
          rule.actionThreadName || "{userName} さんの投稿 ({date})",
          vars,
        ).slice(0, 95);
        const thread = await message.startThread({
          name: threadName || "自動スレッド",
        });
        if (rule.actionMessage) {
          const intro = expandAutomationTemplate(rule.actionMessage, vars);
          if (intro) await thread.send(intro.slice(0, 1950)).catch(() => {});
        }
        recordAutomationRuleHit(rule.id, now);
        executed++;
      } else if (rule.actionType === "add_reaction" && rule.actionEmoji) {
        await message.react(rule.actionEmoji.trim());
        recordAutomationRuleHit(rule.id, now);
        executed++;
      } else if (rule.actionType === "send_message" && rule.actionChannelId) {
        const msg = expandAutomationTemplate(
          rule.actionMessage || "🔔 {channel} で {user} さんの投稿を検知しました！",
          vars,
        );
        const sent = await sendToChannel(message.guild, rule.actionChannelId, msg);
        if (sent) {
          recordAutomationRuleHit(rule.id, now);
          executed++;
        }
      }
    } catch {
      // 権限不足等の個別エラーは無視して他ルールを続行
    }
  }
  return executed;
}
