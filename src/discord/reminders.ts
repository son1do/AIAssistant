import type { Client } from "discord.js";
import { getAllReminders, removeReminder } from "../state.js";

const CHECK_INTERVAL_MS = 10_000;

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

async function processDueReminders(client: Client): Promise<void> {
  const now = Date.now();
  const due = getAllReminders().filter((r) => r.remindAt <= now);

  for (const reminder of due) {
    removeReminder(reminder.id);
    try {
      const channel = await client.channels.fetch(reminder.channelId);
      if (channel && channel.isTextBased() && "send" in channel) {
        await channel.send(
          `⏰ <@${reminder.userId}> リマインダーです！\n> ${reminder.message}`,
        );
        console.log(
          `[Reminder] 通知送信: id=${reminder.id} user=${reminder.userId}`,
        );
      }
    } catch (error) {
      console.error(
        `[Reminder] 通知送信に失敗しました (id=${reminder.id}):`,
        error,
      );
    }
  }
}

export function startReminderScheduler(client: Client): void {
  // 起動直後に期限到来済みのリマインダーをチェック
  void processDueReminders(client);
  setInterval(() => {
    void processDueReminders(client);
  }, CHECK_INTERVAL_MS);
}
