import type {
  Client,
  GuildMember,
  Message,
  MessageReaction,
  PartialGuildMember,
  PartialMessageReaction,
  PartialUser,
  User,
  VoiceState,
} from "discord.js";
import { recordActivityEvent } from "./activityFeed.js";
import {
  addGuildCoins,
  getAllAutomationRules,
  getGuildAutomationRules,
  recordAutomationRuleHit,
  upsertAutomationRule,
  type GuildAutomationRule,
} from "../state.js";
import { registerInterval } from "./schedulerRegistry.js";

const ruleCooldowns = new Map<string, number>();

export function resetAutomationCooldownsForTests(): void {
  ruleCooldowns.clear();
}

function isRuleCoolingDown(
  rule: GuildAutomationRule,
  scopeKey: string,
  now: number,
): boolean {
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
  coins?: number;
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
    .replace(/\{coins\}/gi, vars.coins != null ? String(vars.coins) : "")
    .replace(/\{guild\}/gi, vars.guild ?? "")
    .replace(/\{date\}/gi, d)
    .trim();
}

export function formatJstDateAndTime(now = Date.now()): {
  dateJst: string;
  timeJst: string;
} {
  const jst = new Date(now + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mm = String(jst.getUTCMinutes()).padStart(2, "0");
  return { dateJst: `${y}-${m}-${d}`, timeJst: `${hh}:${mm}` };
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

interface ActionExecutionContext {
  guild: {
    id: string;
    name: string;
    channels: { fetch: (id: string) => Promise<unknown> };
  };
  targetUserId?: string;
  targetUserName?: string;
  targetMember?: {
    roles?: { remove?: (roleId: string, reason?: string) => Promise<unknown> };
    user?: { send?: (msg: string) => Promise<unknown> };
    send?: (msg: string) => Promise<unknown>;
  } | null;
  targetUser?: { send?: (msg: string) => Promise<unknown> } | null;
  message?: Message;
  vars: AutomationTemplateVars;
  now: number;
}

async function executeAutomationAction(
  rule: GuildAutomationRule,
  ctx: ActionExecutionContext,
): Promise<boolean> {
  const ok = await executeAutomationActionCore(rule, ctx);
  if (ok) {
    recordActivityEvent({
      ts: ctx.now,
      kind: "ifttt",
      guildName: ctx.guild.name || ctx.guild.id,
      channelName:
        typeof ctx.vars.channel === "string" ? ctx.vars.channel : undefined,
      userName: ctx.targetUserName,
      summary: `IFTTT 発火: 「${rule.name}」 (${rule.triggerType} → ${rule.actionType})`,
    });
  }
  return ok;
}

async function executeAutomationActionCore(
  rule: GuildAutomationRule,
  ctx: ActionExecutionContext,
): Promise<boolean> {
  try {
    if (rule.actionType === "send_message" && rule.actionChannelId) {
      const msg = expandAutomationTemplate(
        rule.actionMessage || "🔔 自動化ルール「" + rule.name + "」が発動しました！",
        ctx.vars,
      );
      return await sendToChannel(ctx.guild, rule.actionChannelId, msg);
    }

    if (rule.actionType === "create_thread" && ctx.message && !ctx.message.hasThread) {
      const threadName = expandAutomationTemplate(
        rule.actionThreadName || "{userName} さんの投稿 ({date})",
        ctx.vars,
      ).slice(0, 95);
      const thread = await ctx.message.startThread({
        name: threadName || "自動スレッド",
      });
      if (rule.actionMessage) {
        const intro = expandAutomationTemplate(rule.actionMessage, ctx.vars);
        if (intro) await thread.send(intro.slice(0, 1950)).catch(() => {});
      }
      return true;
    }

    if (rule.actionType === "add_reaction" && ctx.message && rule.actionEmoji) {
      await ctx.message.react(rule.actionEmoji.trim());
      return true;
    }

    if (
      rule.actionType === "remove_role" &&
      rule.actionRoleId &&
      ctx.targetMember?.roles &&
      typeof ctx.targetMember.roles.remove === "function"
    ) {
      await ctx.targetMember.roles.remove(
        rule.actionRoleId,
        `IFTTT自動化ルール: ${rule.name}`,
      );
      return true;
    }

    if (rule.actionType === "send_dm") {
      const dmText = expandAutomationTemplate(
        rule.actionMessage || "🔔 サーバー「{guild}」からのお知らせです。",
        ctx.vars,
      );
      const sender = ctx.targetUser ?? ctx.targetMember?.user ?? ctx.targetMember;
      if (dmText && sender && typeof sender.send === "function") {
        await sender.send(dmText.slice(0, 1950));
        return true;
      }
      return false;
    }

    if (rule.actionType === "grant_coins" && ctx.targetUserId) {
      const coins = Math.max(
        1,
        Math.min(10_000, Math.floor(rule.actionCoins ?? 50)),
      );
      addGuildCoins(
        ctx.guild.id,
        ctx.targetUserId,
        ctx.targetUserName || ctx.targetUserId,
        coins,
        ctx.now,
      );
      if (rule.actionChannelId) {
        const msg = expandAutomationTemplate(
          rule.actionMessage ||
            "🪙 {user} さんに **+{coins} コイン** が付与されました！（ルール: " +
              rule.name +
              "）",
          { ...ctx.vars, coins },
        );
        await sendToChannel(ctx.guild, rule.actionChannelId, msg).catch(() => {});
      }
      return true;
    }
  } catch {
    return false;
  }
  return false;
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
    const addedRole = rule.triggerRoleId
      ? addedRoles.get(rule.triggerRoleId)
      : undefined;
    if (!addedRole) continue;
    if (isRuleCoolingDown(rule, newMember.id, now)) continue;

    const ok = await executeAutomationAction(rule, {
      guild: newMember.guild,
      targetUserId: newMember.id,
      targetUserName: newMember.displayName || newMember.user.username,
      targetMember: newMember,
      targetUser: newMember.user,
      vars: {
        user: `<@${newMember.id}>`,
        userName: newMember.displayName || newMember.user.username,
        role: addedRole.name,
        guild: newMember.guild.name,
      },
      now,
    });
    if (ok) {
      recordAutomationRuleHit(rule.id, now);
      executed++;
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

    const ok = await executeAutomationAction(rule, {
      guild,
      targetUserId: newState.id,
      targetUserName: newState.member?.displayName || newState.id,
      targetMember: newState.member,
      targetUser: newState.member?.user,
      vars: {
        user: `<@${newState.id}>`,
        userName: newState.member?.displayName || newState.id,
        channel: `<#${nextChId}>`,
        count: humanCount,
        guild: guild.name,
      },
      now,
    });
    if (ok) {
      recordAutomationRuleHit(rule.id, now);
      executed++;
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
  if (
    !message.guildId ||
    !message.guild ||
    message.author.bot ||
    message.system
  ) {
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

    const ok = await executeAutomationAction(rule, {
      guild: message.guild,
      targetUserId: message.author.id,
      targetUserName: authorName,
      targetMember: message.member,
      targetUser: message.author,
      message,
      vars: {
        user: `<@${message.author.id}>`,
        userName: authorName,
        channel: `<#${message.channelId}>`,
        guild: message.guild.name,
      },
      now,
    });
    if (ok) {
      recordAutomationRuleHit(rule.id, now);
      executed++;
    }
  }
  return executed;
}

/**
 * Events.MessageReactionAdd: リアクションが指定件数に到達したときの自動化ルールを実行
 */
export async function handleAutomationReactionAdd(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  now = Date.now(),
): Promise<number> {
  if (user.bot) return 0;
  const fullReaction = reaction.partial
    ? await reaction.fetch().catch(() => null)
    : reaction;
  if (!fullReaction) return 0;

  const msg = fullReaction.message.partial
    ? await fullReaction.message.fetch().catch(() => null)
    : fullReaction.message;
  if (!msg?.guildId || !msg.guild || !msg.author || msg.author.bot) return 0;

  const rules = getGuildAutomationRules(msg.guildId).filter(
    (r) => r.enabled && r.triggerType === "reaction_count",
  );
  if (rules.length === 0) return 0;

  const count = fullReaction.count ?? 0;
  const emojiName = fullReaction.emoji.name ?? "";
  const authorName =
    msg.member?.displayName || msg.author.displayName || msg.author.username;

  let executed = 0;
  for (const rule of rules) {
    if (rule.triggerChannelId && rule.triggerChannelId !== msg.channelId) {
      continue;
    }
    if (rule.triggerEmoji && rule.triggerEmoji.trim() !== emojiName) {
      continue;
    }
    const threshold = Math.max(1, Math.min(100, rule.triggerCount ?? 3));
    if (count < threshold) continue;
    if (isRuleCoolingDown(rule, msg.id, now)) continue;

    const ok = await executeAutomationAction(rule, {
      guild: msg.guild,
      targetUserId: msg.author.id,
      targetUserName: authorName,
      targetMember: msg.member,
      targetUser: msg.author,
      message: msg as Message,
      vars: {
        user: `<@${msg.author.id}>`,
        userName: authorName,
        channel: `<#${msg.channelId}>`,
        count,
        guild: msg.guild.name,
      },
      now,
    });
    if (ok) {
      recordAutomationRuleHit(rule.id, now);
      executed++;
    }
  }
  return executed;
}

/**
 * 特定時刻（JST HH:MM）に定期実行される schedule_time ルールをポーリング実行
 */
export async function pollScheduledAutomationRules(
  client: Client,
  now = Date.now(),
): Promise<number> {
  const { dateJst, timeJst } = formatJstDateAndTime(now);
  const rules = getAllAutomationRules().filter(
    (r) =>
      r.enabled &&
      r.triggerType === "schedule_time" &&
      r.triggerTimeJst === timeJst &&
      r.lastRunDateJst !== dateJst,
  );
  if (rules.length === 0) return 0;

  let executed = 0;
  for (const rule of rules) {
    const guild =
      client.guilds.cache.get(rule.guildId) ??
      (await client.guilds.fetch(rule.guildId).catch(() => null));
    if (!guild) continue;

    const ok = await executeAutomationAction(rule, {
      guild,
      vars: {
        guild: guild.name,
        date: dateJst,
      },
      now,
    });
    if (ok) {
      upsertAutomationRule({
        ...rule,
        hitCount: (rule.hitCount || 0) + 1,
        lastTriggeredAt: now,
        lastRunDateJst: dateJst,
      });
      executed++;
    }
  }
  return executed;
}

export function startAutomationScheduleRunner(client: Client): void {
  registerInterval("ifttt-schedule", 60_000, async () => {
    await pollScheduledAutomationRules(client);
  });
}
