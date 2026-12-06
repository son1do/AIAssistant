import type { ReminderEntry, ReminderRepeatType } from "../state.js";

const WEEKDAY_NAMES = ["日", "月", "火", "水", "木", "金", "土"] as const;
const WEEKDAY_CHAR_TO_INDEX: Record<string, number> = {
  日: 0,
  月: 1,
  火: 2,
  水: 3,
  木: 4,
  金: 5,
  土: 6,
};

function buildMonthlyDate(
  year: number,
  month: number,
  dayOfMonth: number,
  hour: number,
  minute: number,
): Date {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const clampedDay = Math.min(dayOfMonth, daysInMonth);
  return new Date(year, month, clampedDay, hour, minute, 0, 0);
}

/**
 * 時刻指定文字列を UNIX ミリ秒にパースする
 * 対応形式:
 * - 相対: 30s / 10m / 2h / 1d / 1h30m / 10分 / 1時間30分後
 * - 時刻: 21:00 / 9:30（過去なら翌日）
 * - 日時: 12/01 21:00 / 2026-12-01 21:00
 */
export function parseRemindTime(
  rawInput: string,
  now = new Date(),
): number | null {
  const input = rawInput.trim().replace(/後$/, "").trim();
  if (!input) return null;

  // 1. 相対指定（例: 30m, 1h30m, 10分, 2時間15分, 1d）
  const relativeRegex =
    /^(?:(\d+)\s*(?:d|日))?\s*(?:(\d+)\s*(?:h|時間))?\s*(?:(\d+)\s*(?:m|分))?\s*(?:(\d+)\s*(?:s|秒))?$/i;
  const relMatch = input.match(relativeRegex);
  if (
    relMatch &&
    (relMatch[1] || relMatch[2] || relMatch[3] || relMatch[4])
  ) {
    const days = Number(relMatch[1] || 0);
    const hours = Number(relMatch[2] || 0);
    const minutes = Number(relMatch[3] || 0);
    const seconds = Number(relMatch[4] || 0);
    const totalMs =
      (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
    if (totalMs > 0) {
      return now.getTime() + totalMs;
    }
  }

  // 2. 時刻指定（例: 21:00, 9:30）
  const timeMatch = input.match(/^(\d{1,2}):(\d{2})$/);
  if (timeMatch) {
    const hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const target = new Date(now);
      target.setHours(hour, minute, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target.setDate(target.getDate() + 1);
      }
      return target.getTime();
    }
  }

  // 3. 日時指定（例: 12/01 21:00, 2026-12-01 21:00, 2026/12/01 21:00）
  const dateTimeMatch = input.match(
    /^(?:(\d{4})[/-])?(\d{1,2})[/-](\d{1,2})\s+(\d{1,2}):(\d{2})$/,
  );
  if (dateTimeMatch) {
    const year = dateTimeMatch[1]
      ? Number(dateTimeMatch[1])
      : now.getFullYear();
    const month = Number(dateTimeMatch[2]) - 1;
    const day = Number(dateTimeMatch[3]);
    const hour = Number(dateTimeMatch[4]);
    const minute = Number(dateTimeMatch[5]);

    const target = new Date(year, month, day, hour, minute, 0, 0);
    if (
      !Number.isNaN(target.getTime()) &&
      target.getMonth() === month &&
      target.getDate() === day &&
      target.getTime() > now.getTime()
    ) {
      return target.getTime();
    }
  }

  return null;
}

export interface ParsedRemindSchedule {
  remindAt: number;
  repeat?: ReminderRepeatType;
  repeatDayOfMonth?: number;
}

/**
 * 単発・繰り返しリマインダーの日時指定をパースする
 * 追加対応形式:
 * - 毎日 22:00
 * - 毎週月曜 09:00 / 毎週金曜日 21:30 / 毎週水 12:00
 * - 毎月25日 10:00 / 毎月 1 日（時刻省略時は 09:00）
 */
export function parseRemindSchedule(
  rawInput: string,
  repeatOption?: ReminderRepeatType,
  now = new Date(),
): ParsedRemindSchedule | null {
  const input = rawInput.trim();
  if (!input) return null;

  // 毎日 HH:MM
  const dailyMatch = input.match(/^毎日\s*(\d{1,2}):(\d{2})$/);
  if (dailyMatch) {
    const hour = Number(dailyMatch[1]);
    const minute = Number(dailyMatch[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const target = new Date(now);
      target.setHours(hour, minute, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target.setDate(target.getDate() + 1);
      }
      return { remindAt: target.getTime(), repeat: "daily" };
    }
    return null;
  }

  // 毎週○曜(日) HH:MM
  const weeklyMatch = input.match(
    /^毎週\s*([日月火水木金土])(?:曜日|曜)?\s*(\d{1,2}):(\d{2})$/,
  );
  if (weeklyMatch) {
    const targetDay = WEEKDAY_CHAR_TO_INDEX[weeklyMatch[1]];
    const hour = Number(weeklyMatch[2]);
    const minute = Number(weeklyMatch[3]);
    if (
      targetDay !== undefined &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      const target = new Date(now);
      let diff = (targetDay - now.getDay() + 7) % 7;
      target.setDate(now.getDate() + diff);
      target.setHours(hour, minute, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target.setDate(target.getDate() + 7);
      }
      return { remindAt: target.getTime(), repeat: "weekly" };
    }
    return null;
  }

  // 毎月 DD日 [HH:MM]
  const monthlyMatch = input.match(
    /^毎月\s*(\d{1,2})日(?:\s*(\d{1,2}):(\d{2}))?$/,
  );
  if (monthlyMatch) {
    const dayOfMonth = Number(monthlyMatch[1]);
    const hour = monthlyMatch[2] !== undefined ? Number(monthlyMatch[2]) : 9;
    const minute = monthlyMatch[3] !== undefined ? Number(monthlyMatch[3]) : 0;
    if (
      dayOfMonth >= 1 &&
      dayOfMonth <= 31 &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      let year = now.getFullYear();
      let month = now.getMonth();
      let target = buildMonthlyDate(year, month, dayOfMonth, hour, minute);
      if (target.getTime() <= now.getTime()) {
        month += 1;
        target = buildMonthlyDate(year, month, dayOfMonth, hour, minute);
      }
      return {
        remindAt: target.getTime(),
        repeat: "monthly",
        repeatDayOfMonth: dayOfMonth,
      };
    }
    return null;
  }

  // 従来の単発パース + 任意の repeatOption
  const remindAt = parseRemindTime(input, now);
  if (!remindAt) return null;
  if (!repeatOption) {
    return { remindAt };
  }
  return {
    remindAt,
    repeat: repeatOption,
    repeatDayOfMonth:
      repeatOption === "monthly" ? new Date(remindAt).getDate() : undefined,
  };
}

export function computeNextRemindAt(
  entry: Pick<ReminderEntry, "remindAt" | "repeat" | "repeatDayOfMonth">,
  now = new Date(),
): number | null {
  if (!entry.repeat) return null;

  const base = new Date(entry.remindAt);
  const hour = base.getHours();
  const minute = base.getMinutes();

  if (entry.repeat === "daily") {
    const next = new Date(base);
    do {
      next.setDate(next.getDate() + 1);
      next.setHours(hour, minute, 0, 0);
    } while (next.getTime() <= now.getTime());
    return next.getTime();
  }

  if (entry.repeat === "weekly") {
    const next = new Date(base);
    do {
      next.setDate(next.getDate() + 7);
      next.setHours(hour, minute, 0, 0);
    } while (next.getTime() <= now.getTime());
    return next.getTime();
  }

  // monthly
  const dayOfMonth = entry.repeatDayOfMonth ?? base.getDate();
  let year = base.getFullYear();
  let month = base.getMonth();
  let next: Date;
  do {
    month += 1;
    next = buildMonthlyDate(year, month, dayOfMonth, hour, minute);
  } while (next.getTime() <= now.getTime());
  return next.getTime();
}

export function formatReminderRepeatLabel(
  entry: Pick<ReminderEntry, "remindAt" | "repeat" | "repeatDayOfMonth">,
): string | null {
  if (!entry.repeat) return null;
  const d = new Date(entry.remindAt);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (entry.repeat === "daily") {
    return `🔁 毎日 ${hh}:${mm}`;
  }
  if (entry.repeat === "weekly") {
    return `🔁 毎週${WEEKDAY_NAMES[d.getDay()]}曜 ${hh}:${mm}`;
  }
  const day = entry.repeatDayOfMonth ?? d.getDate();
  return `🔁 毎月${day}日 ${hh}:${mm}`;
}
