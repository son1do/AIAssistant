import { registerInterval } from "./schedulerRegistry.js";
import crypto from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Client,
} from "discord.js";
import {
  getAllGuildEvents,
  getGuildEvent,
  removeGuildEvent,
  saveGuildEvent,
  type EventRsvpStatus,
  type GuildEventEntry,
} from "../state.js";

const CHECK_INTERVAL_MS = 60_000; // 1分おき
const ONE_HOUR_MS = 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * ONE_HOUR_MS;
const EXPIRE_AFTER_MS = 7 * TWENTY_FOUR_HOURS_MS;

export function createGuildEvent(options: {
  guildId?: string;
  channelId: string;
  creatorId: string;
  title: string;
  eventAt: number;
  description?: string;
  capacity?: number;
  now?: number;
}): GuildEventEntry {
  const now = options.now ?? Date.now();
  const remaining = options.eventAt - now;
  const entry: GuildEventEntry = {
    id: crypto.randomBytes(4).toString("hex"),
    guildId: options.guildId,
    channelId: options.channelId,
    creatorId: options.creatorId,
    title: options.title,
    eventAt: options.eventAt,
    description: options.description,
    capacity: options.capacity,
    rsvps: {},
    // すでに24時間未満・1時間未満のイベント作成時は直後の誤爆通知を防ぐ
    reminded24h: remaining <= TWENTY_FOUR_HOURS_MS,
    reminded1h: remaining <= ONE_HOUR_MS,
    closed: false,
    createdAt: now,
  };
  saveGuildEvent(entry);
  return entry;
}

export function getEventRsvpGroups(event: GuildEventEntry): {
  joined: Array<{ userId: string; name: string }>;
  maybe: Array<{ userId: string; name: string }>;
  declined: Array<{ userId: string; name: string }>;
} {
  const joined: Array<{ userId: string; name: string }> = [];
  const maybe: Array<{ userId: string; name: string }> = [];
  const declined: Array<{ userId: string; name: string }> = [];

  const entries = Object.entries(event.rsvps).sort(
    ([, a], [, b]) => a.updatedAt - b.updatedAt,
  );
  for (const [userId, rec] of entries) {
    if (rec.status === "join") joined.push({ userId, name: rec.name });
    else if (rec.status === "maybe") maybe.push({ userId, name: rec.name });
    else declined.push({ userId, name: rec.name });
  }
  return { joined, maybe, declined };
}

export function applyEventRsvp(
  event: GuildEventEntry,
  userId: string,
  userName: string,
  status: EventRsvpStatus,
  now = Date.now(),
): { ok: true } | { ok: false; reason: string } {
  if (event.closed) {
    return { ok: false, reason: "このイベントの募集はすでに締め切られています。" };
  }

  const prevStatus = event.rsvps[userId]?.status;
  if (status === "join" && event.capacity && prevStatus !== "join") {
    const currentJoinCount = Object.values(event.rsvps).filter(
      (r) => r.status === "join",
    ).length;
    if (currentJoinCount >= event.capacity) {
      return {
        ok: false,
        reason: `定員（${event.capacity}人）に達しているため参加登録できません。`,
      };
    }
  }

  event.rsvps[userId] = { name: userName, status, updatedAt: now };
  return { ok: true };
}

export function evaluateEventReminderDue(
  event: GuildEventEntry,
  nowMs: number,
): "24h" | "1h" | null {
  if (event.closed) return null;
  const remaining = event.eventAt - nowMs;
  if (remaining <= 0) return null;

  if (!event.reminded1h && remaining <= ONE_HOUR_MS) {
    return "1h";
  }
  if (
    !event.reminded24h &&
    remaining <= TWENTY_FOUR_HOURS_MS &&
    remaining > ONE_HOUR_MS
  ) {
    return "24h";
  }
  return null;
}

export function buildEventEmbed(event: GuildEventEntry): EmbedBuilder {
  const { joined, maybe, declined } = getEventRsvpGroups(event);
  const unix = Math.floor(event.eventAt / 1000);
  const capLabel = event.capacity
    ? ` / 定員 ${event.capacity}人${joined.length >= event.capacity ? "（満員）" : ""}`
    : "";

  const descLines = [
    event.closed ? "🏁 **募集は締め切られました**\n" : "",
    `🗓️ **開催日時**: <t:${unix}:F>（<t:${unix}:R>）`,
    event.description ? `\n${event.description}` : "",
  ].filter(Boolean);

  const fmtList = (items: Array<{ name: string }>) =>
    items.length > 0
      ? items
          .map((i) => `• ${i.name}`)
          .join("\n")
          .slice(0, 1000)
      : "_（なし）_";

  return new EmbedBuilder()
    .setColor(event.closed ? 0x9e9e9e : 0x34a853)
    .setTitle(`📅 イベント募集：${event.title}`)
    .setDescription(descLines.join("\n"))
    .addFields(
      {
        name: `✅ 参加 (${joined.length}人${capLabel})`,
        value: fmtList(joined),
        inline: true,
      },
      {
        name: `❓ 未定 (${maybe.length}人)`,
        value: fmtList(maybe),
        inline: true,
      },
      {
        name: `❌ 欠席 (${declined.length}人)`,
        value: fmtList(declined),
        inline: true,
      },
    )
    .setFooter({
      text: event.closed
        ? `ID: ${event.id}｜募集締切済み`
        : `ID: ${event.id}｜前日＆開始1時間前に参加者へ自動リマインドします`,
    })
    .setTimestamp(event.createdAt);
}

export function buildEventComponents(
  event: GuildEventEntry,
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`event_rsvp_join_${event.id}`)
      .setLabel("参加")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success)
      .setDisabled(Boolean(event.closed)),
    new ButtonBuilder()
      .setCustomId(`event_rsvp_maybe_${event.id}`)
      .setLabel("未定")
      .setEmoji("❓")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(Boolean(event.closed)),
    new ButtonBuilder()
      .setCustomId(`event_rsvp_decline_${event.id}`)
      .setLabel("欠席")
      .setEmoji("❌")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(Boolean(event.closed)),
    new ButtonBuilder()
      .setCustomId(`event_close_${event.id}`)
      .setLabel("締切")
      .setEmoji("🏁")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(Boolean(event.closed)),
  );
  return [row];
}

export async function handleEventButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("event_")) return false;

  const rsvpMatch = /^event_rsvp_(join|maybe|decline)_([a-f0-9]+)$/.exec(
    interaction.customId,
  );
  if (rsvpMatch) {
    const status = rsvpMatch[1] as EventRsvpStatus;
    const event = getGuildEvent(rsvpMatch[2]);
    if (!event) {
      await interaction.reply({
        content: "このイベントは見つかりませんでした（キャンセル済みの可能性があります）。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const userName = interaction.user.displayName || interaction.user.username;
    const res = applyEventRsvp(event, interaction.user.id, userName, status);
    if (!res.ok) {
      await interaction.reply({
        content: res.reason,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    saveGuildEvent(event);
    await interaction.update({
      embeds: [buildEventEmbed(event)],
      components: buildEventComponents(event),
    });
    return true;
  }

  const closeMatch = /^event_close_([a-f0-9]+)$/.exec(interaction.customId);
  if (closeMatch) {
    const event = getGuildEvent(closeMatch[1]);
    if (!event) {
      await interaction.reply({
        content: "このイベントは見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const canClose =
      interaction.user.id === event.creatorId ||
      Boolean(
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages),
      );
    if (!canClose) {
      await interaction.reply({
        content: "イベント募集の締切は作成者または管理者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    event.closed = true;
    saveGuildEvent(event);
    await interaction.update({
      embeds: [buildEventEmbed(event)],
      components: buildEventComponents(event),
    });
    return true;
  }

  return false;
}

async function processEventReminders(client: Client): Promise<void> {
  const nowMs = Date.now();
  for (const event of getAllGuildEvents()) {
    // 開催から7日過ぎた古いイベントは自動掃除
    if (nowMs - event.eventAt > EXPIRE_AFTER_MS) {
      removeGuildEvent(event.id);
      continue;
    }

    const dueKind = evaluateEventReminderDue(event, nowMs);
    if (!dueKind) continue;

    if (dueKind === "24h") event.reminded24h = true;
    if (dueKind === "1h") event.reminded1h = true;
    saveGuildEvent(event);

    try {
      const channel = await client.channels.fetch(event.channelId);
      if (!channel || !channel.isTextBased() || !("send" in channel)) continue;

      const { joined, maybe } = getEventRsvpGroups(event);
      const targets = dueKind === "24h" ? [...joined, ...maybe] : joined;
      const mentions =
        targets.length > 0
          ? targets.map((t) => `<@${t.userId}>`).join(" ")
          : `<@${event.creatorId}>`;
      const unix = Math.floor(event.eventAt / 1000);

      const title =
        dueKind === "24h"
          ? `📅 【明日開催リマインド】${event.title}`
          : `⏰ 【まもなく開催（あと約1時間）】${event.title}`;

      await channel.send({
        content: [
          mentions,
          `${title}`,
          `• **日時**: <t:${unix}:F>（<t:${unix}:R>）`,
          `• **参加予定**: ${joined.length}人${maybe.length > 0 ? `（未定 ${maybe.length}人）` : ""}`,
        ].join("\n"),
      });
    } catch (error) {
      console.error(`[Event] リマインド送信エラー (id=${event.id}):`, error);
    }
  }
}

export function startEventReminderScheduler(client: Client): void {
  void processEventReminders(client);
  registerInterval("event-reminder", CHECK_INTERVAL_MS, () => {
    void processEventReminders(client);
  });
}
