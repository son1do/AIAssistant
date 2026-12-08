import { registerInterval } from "./schedulerRegistry.js";
import { EmbedBuilder, type Client } from "discord.js";
import { generateBirthdayMessage } from "../gemini.js";
import {
  getAllGuildBirthdayConfigs,
  getGuildBirthdays,
  removeGuildBirthday,
  setGuildBirthday,
  type GuildBirthdayEntry,
} from "../state.js";

const CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10分おき

const DAYS_IN_MONTH = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isValidBirthdayDate(month: number, day: number): boolean {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= DAYS_IN_MONTH[month];
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function isBirthdayToday(
  entry: Pick<GuildBirthdayEntry, "month" | "day">,
  now: Date,
): boolean {
  const m = now.getMonth() + 1;
  const d = now.getDate();
  if (entry.month === 2 && entry.day === 29 && !isLeapYear(now.getFullYear())) {
    // うるう年以外は 2/28 にお祝い
    return m === 2 && d === 28;
  }
  return entry.month === m && entry.day === d;
}

export function daysUntilBirthday(
  entry: Pick<GuildBirthdayEntry, "month" | "day">,
  now: Date,
): number {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (isBirthdayToday(entry, todayStart)) return 0;

  let year = todayStart.getFullYear();
  let day = entry.day;
  if (entry.month === 2 && entry.day === 29 && !isLeapYear(year)) {
    day = 28;
  }
  let target = new Date(year, entry.month - 1, day);
  if (target.getTime() < todayStart.getTime()) {
    year += 1;
    day = entry.month === 2 && entry.day === 29 && !isLeapYear(year) ? 28 : entry.day;
    target = new Date(year, entry.month - 1, day);
  }
  return Math.round((target.getTime() - todayStart.getTime()) / 86_400_000);
}

export function buildBirthdayCelebrateEmbed(
  entry: GuildBirthdayEntry,
  aiMessage: string,
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xff6f91)
    .setTitle(`🎂 Happy Birthday, ${entry.userName}！ 🎉`)
    .setDescription(aiMessage)
    .addFields({
      name: "🗓️ 誕生日",
      value: `${entry.month}月${entry.day}日`,
      inline: true,
    })
    .setFooter({ text: "誕生日自動お祝い (/birthday)" })
    .setTimestamp();
}

export function shouldCelebrateBirthday(
  entry: Pick<GuildBirthdayEntry, "month" | "day" | "repeat" | "lastCelebratedYear">,
  now: Date,
): boolean {
  if (entry.repeat === "once" && entry.lastCelebratedYear !== undefined) {
    return false;
  }
  return entry.lastCelebratedYear !== now.getFullYear() && isBirthdayToday(entry, now);
}

export function finalizeBirthdayCelebration(
  guildId: string,
  entry: GuildBirthdayEntry,
  currentYear: number,
): "removed" | "updated" {
  if (entry.repeat === "once") {
    removeGuildBirthday(guildId, entry.userId);
    return "removed";
  }
  setGuildBirthday(guildId, {
    ...entry,
    lastCelebratedYear: currentYear,
    updatedAt: Date.now(),
  });
  return "updated";
}

let isCheckingBirthdays = false;

async function checkAndCelebrateBirthdays(client: Client): Promise<void> {
  if (isCheckingBirthdays) return;
  const configs = getAllGuildBirthdayConfigs();
  if (configs.length === 0) return;

  isCheckingBirthdays = true;
  try {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentHour = now.getHours();

    for (const cfg of configs) {
      if (currentHour < cfg.hour) continue;

      const entries = getGuildBirthdays(cfg.guildId);
      const due = entries.filter((e) => shouldCelebrateBirthday(e, now));
      if (due.length === 0) continue;

      try {
        const channel = await client.channels.fetch(cfg.channelId);
        if (!channel || !channel.isTextBased() || !("send" in channel)) {
          continue;
        }

        const roleMention = cfg.mentionRoleId ? `<@&${cfg.mentionRoleId}> ` : "";
        for (const entry of due) {
          const isDiscordUser = /^\d{15,22}$/.test(entry.userId);
          const mentionLabel = isDiscordUser
            ? `<@${entry.userId}>`
            : `**${entry.userName}**`;
          let aiMessage = `🎉 ${mentionLabel} さん、お誕生日おめでとうございます！素敵な一年になりますように！🎂✨`;
          try {
            aiMessage = await generateBirthdayMessage(entry.userName, entry.note);
          } catch (err) {
            console.error("[Birthday] AI メッセージ生成エラー:", err);
          }

          await channel.send({
            content: `${roleMention}🎂 ${mentionLabel} さん、お誕生日おめでとうございます！🎉`,
            embeds: [buildBirthdayCelebrateEmbed(entry, aiMessage)],
          });

          finalizeBirthdayCelebration(cfg.guildId, entry, currentYear);
        }
      } catch (error) {
        console.error(
          `[Birthday] お祝い送信エラー (guild=${cfg.guildId}):`,
          error,
        );
      }
    }
  } finally {
    isCheckingBirthdays = false;
  }
}

export function startBirthdayScheduler(client: Client): void {
  registerInterval("birthday-celebrate", CHECK_INTERVAL_MS, () => {
    void checkAndCelebrateBirthdays(client);
  });
}
