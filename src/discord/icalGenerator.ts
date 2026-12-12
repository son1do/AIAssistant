import {
  getAllCountdowns,
  getAllGuildEvents,
  getGuildBirthdays,
} from "../state.js";
import { getEventRsvpGroups } from "./eventManager.js";

function escapeIcalText(raw: string): string {
  return String(raw ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/**
 * RFC 5545 の 75 オクテット行折り返し（UTF-8 マルチバイト文字の途中で切らない）
 */
export function foldIcalLine(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let limit = 75;
  for (const ch of line) {
    const next = current + ch;
    if (Buffer.byteLength(next, "utf8") > limit) {
      parts.push(current);
      current = ch;
      limit = 74; // 継続行は先頭スペース 1 バイトを消費
    } else {
      current = next;
    }
  }
  if (current) parts.push(current);
  return parts.join("\r\n ");
}

function formatUtcTimestamp(tsMs: number): string {
  const d = new Date(tsMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

function formatDateYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}`;
}

function addOneDayYmd(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day + 1));
  return formatDateYmd(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
  );
}

function parseYmdDate(raw: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(String(raw || "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/**
 * 指定ギルドの統合カレンダー（/event・誕生日・カウントダウン）から
 * RFC 5545 準拠の iCalendar (.ics) 文字列を生成する。
 */
export function buildGuildIcalFeed(input: {
  guildId: string;
  guildName: string;
  guildChannelIds?: Set<string>;
  now?: Date;
}): string {
  const { guildId, guildName, guildChannelIds } = input;
  const now = input.now ?? new Date();
  const dtStamp = formatUtcTimestamp(now.getTime());
  const jstNow = new Date(now.getTime() + 9 * 3600_000);
  const currentYear = jstNow.getUTCFullYear();

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Discord Gemini Bot//Unified Calendar//JA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcalText(`${guildName} — 統合カレンダー`)}`,
    "X-WR-TIMEZONE:Asia/Tokyo",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];

  // 1. /event（日時付きイベント・1時間枠）
  for (const ev of getAllGuildEvents()) {
    if (ev.guildId !== guildId) continue;
    const startMs = Number(ev.eventAt);
    if (!Number.isFinite(startMs) || startMs <= 0) continue;
    const endMs = startMs + 3600_000;
    const rsvpCount = getEventRsvpGroups(ev).joined.length;
    const descParts = [
      ev.description?.trim() || "",
      `状態: ${ev.closed ? "締切済" : "募集中"} / 参加予定: ${rsvpCount}人`,
    ].filter(Boolean);

    lines.push(
      "BEGIN:VEVENT",
      `UID:event-${ev.id}@discord-gemini-bot`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${formatUtcTimestamp(startMs)}`,
      `DTEND:${formatUtcTimestamp(endMs)}`,
      `SUMMARY:${escapeIcalText(`📅 ${ev.title}`)}`,
      `DESCRIPTION:${escapeIcalText(descParts.join("\n"))}`,
      "CATEGORIES:EVENT",
      "END:VEVENT",
    );
  }

  // 2. /birthday（終日イベント・repeat !== "once" は毎年自動繰り返し）
  for (const bd of getGuildBirthdays(guildId)) {
    if (bd.month < 1 || bd.month > 12 || bd.day < 1 || bd.day > 31) continue;
    const startYmd = formatDateYmd(currentYear, bd.month, bd.day);
    const endYmd = addOneDayYmd(currentYear, bd.month, bd.day);
    const descParts = [
      bd.repeat === "once" ? "1回きりのお祝い" : "毎年お祝い",
      bd.note?.trim() ? `メモ: ${bd.note.trim()}` : "",
    ].filter(Boolean);

    lines.push(
      "BEGIN:VEVENT",
      `UID:birthday-${guildId}-${bd.userId}@discord-gemini-bot`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${startYmd}`,
      `DTEND;VALUE=DATE:${endYmd}`,
      ...(bd.repeat === "once" ? [] : ["RRULE:FREQ=YEARLY"]),
      `SUMMARY:${escapeIcalText(`🎂 ${bd.userName} の誕生日`)}`,
      `DESCRIPTION:${escapeIcalText(descParts.join("\n"))}`,
      "CATEGORIES:BIRTHDAY",
      "END:VEVENT",
    );
  }

  // 3. /countdown（終日イベント：対象サーバー所属チャンネルのカウントダウンのみ）
  for (const cd of getAllCountdowns()) {
    if (
      guildChannelIds &&
      guildChannelIds.size > 0 &&
      !guildChannelIds.has(cd.channelId)
    ) {
      continue;
    }
    const parsed = parseYmdDate(cd.targetDate);
    if (!parsed) continue;
    const startYmd = formatDateYmd(parsed.year, parsed.month, parsed.day);
    const endYmd = addOneDayYmd(parsed.year, parsed.month, parsed.day);

    lines.push(
      "BEGIN:VEVENT",
      `UID:countdown-${cd.id}@discord-gemini-bot`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${startYmd}`,
      `DTEND;VALUE=DATE:${endYmd}`,
      `SUMMARY:${escapeIcalText(`⏳ ${cd.title}`)}`,
      `DESCRIPTION:${escapeIcalText(`目標日: ${cd.targetDate}`)}`,
      "CATEGORIES:COUNTDOWN",
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcalLine).join("\r\n")}\r\n`;
}
