import { registerInterval } from "./schedulerRegistry.js";
import crypto from "node:crypto";
import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllCountdowns,
  removeCountdown,
  saveCountdown,
  type CountdownEntry,
} from "../state.js";

const CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10分おき
export const COUNTDOWN_MILESTONES = new Set([30, 14, 7, 3, 1, 0]);

export function formatCountdownDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return (
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  );
}

export function parseTargetDateInput(
  raw: string,
  now = new Date(),
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD または YYYY/MM/DD
  const fullMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (fullMatch) {
    const year = Number(fullMatch[1]);
    const month = Number(fullMatch[2]);
    const day = Number(fullMatch[3]);
    if (!isValidYmd(year, month, day)) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  // MM/DD または MM-DD（今年で過去なら来年）
  const shortMatch = /^(\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (shortMatch) {
    const month = Number(shortMatch[1]);
    const day = Number(shortMatch[2]);
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    let year = todayStart.getFullYear();
    if (!isValidYmd(year, month, day)) {
      // 2/29 など平年なら次のうるう年ではなく不正扱い
      if (month === 2 && day === 29 && isValidYmd(year + 1, month, day)) {
        year += 1;
      } else {
        return null;
      }
    }
    const candidate = new Date(year, month - 1, day);
    if (candidate.getTime() < todayStart.getTime()) {
      year += 1;
      if (!isValidYmd(year, month, day)) return null;
    }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  return null;
}

export function calculateDaysRemaining(
  targetDate: string,
  now = new Date(),
): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetDate);
  if (!m) return -1;
  const targetStart = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((targetStart.getTime() - todayStart.getTime()) / 86_400_000);
}

export function shouldNotifyCountdown(
  entry: Pick<
    CountdownEntry,
    "targetDate" | "mode" | "hour" | "lastNotifiedDate"
  >,
  now = new Date(),
): { due: boolean; daysLeft: number } {
  const daysLeft = calculateDaysRemaining(entry.targetDate, now);
  if (daysLeft < 0) return { due: false, daysLeft };

  const targetHour =
    typeof entry.hour === "number" && entry.hour >= 0 && entry.hour <= 23
      ? entry.hour
      : 8;
  if (now.getHours() < targetHour) return { due: false, daysLeft };

  const todayKey = formatCountdownDateKey(now);
  if (entry.lastNotifiedDate === todayKey) return { due: false, daysLeft };

  if (entry.mode === "daily") {
    return { due: true, daysLeft };
  }
  return { due: COUNTDOWN_MILESTONES.has(daysLeft), daysLeft };
}

export function buildCountdownEmbed(
  entry: CountdownEntry,
  daysLeft: number,
): EmbedBuilder {
  const color =
    daysLeft === 0
      ? 0x34a853
      : daysLeft === 1
        ? 0xe53935
        : daysLeft <= 7
          ? 0xfbbc04
          : 0x4285f4;

  const badge =
    daysLeft === 0
      ? "🎉 **ついに当日です！**"
      : daysLeft === 1
        ? "🔥 **いよいよ明日（あと 1 日）！**"
        : `⏳ **あと ${daysLeft} 日！**`;

  const descLines = [badge, entry.note ? `\n📝 ${entry.note}` : ""].filter(
    Boolean,
  );

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`📦 カウントダウン：${entry.title}`)
    .setDescription(descLines.join("\n"))
    .addFields(
      { name: "目標日", value: `\`${entry.targetDate}\``, inline: true },
      {
        name: "通知モード",
        value:
          entry.mode === "daily"
            ? `毎日 ${entry.hour}:00 頃`
            : `節目のみ（30/14/7/3/1日前・当日 ${entry.hour}:00 頃）`,
        inline: true,
      },
    )
    .setFooter({ text: `ID: ${entry.id}｜/countdown` })
    .setTimestamp();
}

export function createCountdownId(): string {
  return crypto.randomBytes(4).toString("hex");
}

let isCheckingCountdowns = false;

async function checkCountdowns(client: Client): Promise<void> {
  if (isCheckingCountdowns) return;
  const list = getAllCountdowns();
  if (list.length === 0) return;

  isCheckingCountdowns = true;
  try {
    const now = new Date();
    const todayKey = formatCountdownDateKey(now);

    for (const entry of list) {
      const daysLeft = calculateDaysRemaining(entry.targetDate, now);
      if (daysLeft < 0) {
        // 目標日を過ぎたカウントダウンは自動整理
        removeCountdown(entry.id);
        continue;
      }

      const check = shouldNotifyCountdown(entry, now);
      if (!check.due) continue;

      saveCountdown({
        ...entry,
        lastNotifiedDate: todayKey,
      });

      try {
        const channel = await client.channels.fetch(entry.channelId);
        if (!channel || !channel.isTextBased() || !("send" in channel)) {
          continue;
        }
        const mention = entry.mentionRoleId
          ? `<@&${entry.mentionRoleId}> `
          : `<@${entry.userId}> `;
        const lead =
          daysLeft === 0
            ? `🎉 **${entry.title}** の当日になりました！`
            : daysLeft === 1
              ? `🔥 **${entry.title}** までいよいよ明日です！`
              : `⏳ **${entry.title}** まであと **${daysLeft} 日** です！`;

        await channel.send({
          content: `${mention}${lead}`,
          embeds: [buildCountdownEmbed(entry, daysLeft)],
        });
      } catch (error) {
        console.error(`[Countdown] 通知エラー (${entry.id}):`, error);
      }
    }
  } finally {
    isCheckingCountdowns = false;
  }
}

export function startCountdownScheduler(client: Client): void {
  registerInterval("countdown-notify", CHECK_INTERVAL_MS, () => {
    void checkCountdowns(client);
  });
}
