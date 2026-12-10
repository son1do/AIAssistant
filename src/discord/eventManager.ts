import crypto from "node:crypto";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  type Client,
  ContainerBuilder,
  EmbedBuilder,
  type Guild,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import {
  type EventRsvpStatus,
  type GuildEventEntry,
  getAllGuildEvents,
  getGuildEvent,
  removeGuildEvent,
  saveGuildEvent,
} from "../state.js";
import { registerInterval } from "./schedulerRegistry.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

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

function formatCalendarUtcTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function buildGoogleCalendarUrl(
  event: Pick<GuildEventEntry, "title" | "eventAt" | "description">,
  durationHours = 2,
): string {
  const start = formatCalendarUtcTimestamp(event.eventAt);
  const end = formatCalendarUtcTimestamp(
    event.eventAt + Math.max(1, durationHours) * ONE_HOUR_MS,
  );
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title.slice(0, 120),
    dates: `${start}/${end}`,
  });
  if (event.description?.trim()) {
    params.set("details", event.description.trim().slice(0, 800));
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildEventIcsContent(
  event: Pick<GuildEventEntry, "id" | "title" | "eventAt" | "description">,
  durationHours = 2,
): string {
  const start = formatCalendarUtcTimestamp(event.eventAt);
  const end = formatCalendarUtcTimestamp(
    event.eventAt + Math.max(1, durationHours) * ONE_HOUR_MS,
  );
  const dtstamp = formatCalendarUtcTimestamp(Date.now());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Discord Gemini Bot//Event Calendar//JP",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:discord-event-${event.id}@aiassistant`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
  ];
  if (event.description?.trim()) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.description.trim())}`);
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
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

/**
 * Components V2（Container + Section + 重複なし動的カウントボタン）でイベント募集カードを構築する。
 */
export function buildEventV2Payload(
  event: GuildEventEntry,
  guild?: Pick<Guild, "emojis"> | null,
) {
  const { joined, maybe, declined } = getEventRsvpGroups(event);
  const emojis = resolveGuildUiEmojis(guild);
  const unix = Math.floor(event.eventAt / 1000);
  const isFull = Boolean(event.capacity && joined.length >= event.capacity);
  const capLabel = event.capacity
    ? ` / 定員 ${event.capacity}人${isFull ? "（満員）" : ""}`
    : "";

  const headerLines = [
    `### 📅 ${event.title}${event.closed ? " 【🔒 締切】" : isFull ? " 【✅ 満員】" : ""}`,
    `🗓️ 開催日時: <t:${unix}:F>（<t:${unix}:R>）`,
    event.description ? `📝 ${event.description}` : "",
  ].filter(Boolean);

  // 右上アクセサリ: メインの「参加」ボタン（重複なし）
  const joinAccessory = new ButtonBuilder()
    .setCustomId(`event_rsvp_join_${event.id}`)
    .setLabel(
      event.closed
        ? "締切済"
        : isFull
          ? `満員 (${joined.length}/${event.capacity})`
          : `参加 (${joined.length})`,
    )
    .setEmoji(event.closed ? emojis.lock : emojis.ok)
    .setStyle(event.closed ? ButtonStyle.Secondary : ButtonStyle.Success)
    .setDisabled(Boolean(event.closed) || isFull);

  const fmtList = (items: Array<{ name: string }>) =>
    items.length > 0
      ? items
          .map((i) => i.name)
          .join("、")
          .slice(0, 600)
      : "なし";

  const bodyLines = [
    `**✅ 参加 (${joined.length}人${capLabel})**: ${fmtList(joined)}`,
    `**🕒 未定 (${maybe.length}人)**: ${fmtList(maybe)}`,
    `**✖️ 欠席 (${declined.length}人)**: ${fmtList(declined)}`,
  ];

  const container = new ContainerBuilder()
    .setAccentColor(event.closed ? 0x6b7280 : isFull ? 0x22c55e : 0x5865f2)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(headerLines.join("\n")),
        )
        .setButtonAccessory(joinAccessory),
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(bodyLines.join("\n")),
    );

  // 募集中のみサブ操作ボタンを表示（右上「参加」と重複させない）
  if (!event.closed) {
    container
      .addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(true)
          .setSpacing(SeparatorSpacingSize.Small),
      )
      .addActionRowComponents(
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`event_rsvp_maybe_${event.id}`)
            .setLabel(`未定 (${maybe.length})`)
            .setEmoji(emojis.wait)
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(`event_rsvp_decline_${event.id}`)
            .setLabel(`欠席 (${declined.length})`)
            .setEmoji(emojis.cancel)
            .setStyle(ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId(`event_close_${event.id}`)
            .setLabel("締切")
            .setEmoji(emojis.lock)
            .setStyle(ButtonStyle.Danger),
        ),
      );
  }

  // カレンダー連携ボタン行（Google カレンダーワンタップ追加 + .ics ダウンロード）
  const calendarRow =
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Googleカレンダーに追加")
        .setEmoji("📅")
        .setURL(buildGoogleCalendarUrl(event)),
      new ButtonBuilder()
        .setCustomId(`event_ics_${event.id}`)
        .setLabel(".ics ダウンロード")
        .setEmoji("📥")
        .setStyle(ButtonStyle.Secondary),
    );

  container
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(false)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(calendarRow)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        event.closed
          ? `-# ID: \`${event.id}\` ・ 募集締切済み`
          : `-# ID: \`${event.id}\` ・ 前日＆開始1時間前に参加者へ自動リマインドします`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export async function handleEventButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("event_")) return false;

  const icsMatch = /^event_ics_([a-f0-9]+)$/.exec(interaction.customId);
  if (icsMatch) {
    const event = getGuildEvent(icsMatch[1]);
    if (!event) {
      await interaction.reply({
        content: "このイベントは見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const ics = buildEventIcsContent(event);
    const attachment = new AttachmentBuilder(Buffer.from(ics, "utf8"), {
      name: `event-${event.id}.ics`,
    });
    await interaction.reply({
      content: `📅 **「${event.title}」** のカレンダーファイル（\`.ics\`）を作成しました。タップしてスマホや PC のカレンダーアプリへ取り込めます！`,
      files: [attachment],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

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
    const payload = buildEventV2Payload(event, interaction.guild);
    await interaction.update({
      embeds: [],
      components: payload.components,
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
    const payload = buildEventV2Payload(event, interaction.guild);
    await interaction.update({
      embeds: [],
      components: payload.components,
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
