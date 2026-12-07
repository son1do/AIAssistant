import { registerInterval } from "./schedulerRegistry.js";
import type { Client } from "discord.js";
import { addReminder, getAllReminders, removeReminder } from "../state.js";
import { computeNextRemindAt, formatReminderRepeatLabel } from "./time.js";

export {
  computeNextRemindAt,
  formatReminderRepeatLabel,
  parseRemindSchedule,
  parseRemindTime,
} from "./time.js";

const CHECK_INTERVAL_MS = 10_000;

async function processDueReminders(client: Client): Promise<void> {
  const nowDate = new Date();
  const now = nowDate.getTime();
  const due = getAllReminders().filter((r) => r.remindAt <= now);

  for (const reminder of due) {
    const nextRemindAt = computeNextRemindAt(reminder, nowDate);
    if (nextRemindAt !== null) {
      addReminder({ ...reminder, remindAt: nextRemindAt });
    } else {
      removeReminder(reminder.id);
    }

    try {
      const channel = await client.channels.fetch(reminder.channelId);
      if (channel && channel.isTextBased() && "send" in channel) {
        const repeatLabel = formatReminderRepeatLabel(reminder);
        const nextLine =
          nextRemindAt !== null && repeatLabel
            ? `\n_${repeatLabel}｜次回: <t:${Math.floor(nextRemindAt / 1000)}:F>（解除: \`/remind cancel\`）_`
            : "";
        await channel.send(
          `⏰ <@${reminder.userId}> リマインダーです！\n> ${reminder.message}${nextLine}`,
        );
        console.log(
          `[Reminder] 通知送信: id=${reminder.id} user=${reminder.userId}${reminder.repeat ? ` repeat=${reminder.repeat}` : ""}`,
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
  registerInterval("reminder", CHECK_INTERVAL_MS, () => {
    void processDueReminders(client);
  });
}
