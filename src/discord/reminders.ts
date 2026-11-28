import type { Client } from "discord.js";
import { getAllReminders, removeReminder } from "../state.js";

export { parseRemindTime } from "./time.js";

const CHECK_INTERVAL_MS = 10_000;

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
