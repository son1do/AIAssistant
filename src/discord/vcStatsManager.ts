import type { VoiceState } from "discord.js";
import {
  getGuildVcStatsMonthly,
  recordVcPairDuration,
  recordVcUserDuration,
} from "../state.js";

interface ActiveVcMember {
  userId: string;
  name: string;
  joinedAt: number;
}

// key = `${guildId}:${channelId}`
const activeVcRooms = new Map<string, Map<string, ActiveVcMember>>();

export function formatVcMonthKey(date = new Date()): string {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCFullYear()}-${String(jst.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatVcHourKey(date = new Date()): string {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return String(jst.getUTCHours());
}

export function formatVcDurationJp(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (hrs > 0) return `${hrs}時間${mins}分`;
  if (mins > 0) return `${mins}分`;
  return `${sec}秒`;
}

function leaveActiveRoom(
  guildId: string,
  channelId: string,
  userId: string,
  fallbackName: string,
  nowMs: number,
): void {
  const roomKey = `${guildId}:${channelId}`;
  const room = activeVcRooms.get(roomKey);
  if (!room) return;
  const member = room.get(userId);
  room.delete(userId);
  if (room.size === 0) activeVcRooms.delete(roomKey);
  if (!member) return;

  const durationSec = Math.min(
    12 * 3600,
    Math.max(0, Math.floor((nowMs - member.joinedAt) / 1000)),
  );
  if (durationSec < 5) return;

  const nowDate = new Date(nowMs);
  const month = formatVcMonthKey(nowDate);
  const hourKey = formatVcHourKey(nowDate);
  const displayName = fallbackName || member.name;

  recordVcUserDuration({
    guildId,
    month,
    userId,
    userName: displayName,
    seconds: durationSec,
    hourKey,
    incrementSession: true,
  });

  // 同席していたメンバーとのペア通話時間を集計
  for (const other of room.values()) {
    const overlapStart = Math.max(member.joinedAt, other.joinedAt);
    const overlapSec = Math.min(
      12 * 3600,
      Math.max(0, Math.floor((nowMs - overlapStart) / 1000)),
    );
    if (overlapSec >= 5) {
      recordVcPairDuration({
        guildId,
        month,
        userA: userId,
        nameA: displayName,
        userB: other.userId,
        nameB: other.name,
        seconds: overlapSec,
      });
    }
  }
}

function joinActiveRoom(
  guildId: string,
  channelId: string,
  userId: string,
  name: string,
  nowMs: number,
): void {
  const roomKey = `${guildId}:${channelId}`;
  let room = activeVcRooms.get(roomKey);
  if (!room) {
    room = new Map<string, ActiveVcMember>();
    activeVcRooms.set(roomKey, room);
  }
  room.set(userId, { userId, name, joinedAt: nowMs });
}

export function handleVcStatsVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
  nowMs = Date.now(),
): void {
  const user = newState.member?.user ?? oldState.member?.user;
  if (!user || user.bot) return;
  const guildId = newState.guild?.id ?? oldState.guild?.id;
  if (!guildId) return;

  const oldCh = oldState.channelId;
  const newCh = newState.channelId;
  if (oldCh === newCh) return;

  const displayName =
    newState.member?.displayName ??
    oldState.member?.displayName ??
    user.displayName ??
    user.username;

  if (oldCh) {
    leaveActiveRoom(guildId, oldCh, user.id, displayName, nowMs);
  }
  if (newCh) {
    joinActiveRoom(guildId, newCh, user.id, displayName, nowMs);
  }
}

export interface VcStatsSummary {
  month: string;
  totalSeconds: number;
  totalSessions: number;
  topUsers: Array<{
    userId: string;
    name: string;
    seconds: number;
    sessions: number;
  }>;
  topPairs: Array<{
    nameA: string;
    nameB: string;
    seconds: number;
  }>;
  peakHours: Array<{ hour: number; seconds: number }>;
}

export function buildGuildVcStatsSummary(
  guildId: string,
  month = formatVcMonthKey(),
): VcStatsSummary {
  const bucket = getGuildVcStatsMonthly(guildId, month);
  if (!bucket) {
    return {
      month,
      totalSeconds: 0,
      totalSessions: 0,
      topUsers: [],
      topPairs: [],
      peakHours: [],
    };
  }
  const topUsers = Object.entries(bucket.users)
    .map(([userId, u]) => ({
      userId,
      name: u.name,
      seconds: u.seconds,
      sessions: u.sessions,
    }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5);
  const totalSeconds = Object.values(bucket.users).reduce(
    (s, u) => s + u.seconds,
    0,
  );
  const totalSessions = Object.values(bucket.users).reduce(
    (s, u) => s + u.sessions,
    0,
  );
  const topPairs = Object.values(bucket.pairs)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5)
    .map((p) => ({
      nameA: p.nameA,
      nameB: p.nameB,
      seconds: p.seconds,
    }));
  const peakHours = Object.entries(bucket.byHour)
    .map(([h, seconds]) => ({ hour: Number(h), seconds }))
    .filter((x) => Number.isFinite(x.hour) && x.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 3);

  return {
    month,
    totalSeconds,
    totalSessions,
    topUsers,
    topPairs,
    peakHours,
  };
}

export function formatVcStatsReportText(summary: VcStatsSummary): string {
  if (summary.totalSeconds <= 0) {
    return `🎙️ **${summary.month} の通話（VC）統計**\nまだ通話記録がありません。ボイスチャンネルで会話すると自動集計されます！`;
  }
  const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
  const userLines = summary.topUsers
    .map(
      (u, i) =>
        `${medals[i] ?? "•"} **${u.name}** — ${formatVcDurationJp(u.seconds)}（${u.sessions}回）`,
    )
    .join("\n");
  const pairLines =
    summary.topPairs.length > 0
      ? summary.topPairs
          .map(
            (p, i) =>
              `${medals[i] ?? "•"} **${p.nameA}** × **${p.nameB}** — ${formatVcDurationJp(p.seconds)}`,
          )
          .join("\n")
      : "まだ2人以上の同席記録はありません";
  const peakText =
    summary.peakHours.length > 0
      ? summary.peakHours
          .map((h) => `${h.hour}時台 (${formatVcDurationJp(h.seconds)})`)
          .join(" / ")
      : "-";

  return [
    `🎙️ **${summary.month} の通話（VC）統計・MVP レポート**`,
    `合計通話時間: **${formatVcDurationJp(summary.totalSeconds)}**（延べ ${summary.totalSessions} セッション）`,
    "",
    "**🏆 通話時間 MVP Top 5**",
    userLines,
    "",
    "**🤝 よく一緒に話すペア Top 5**",
    pairLines,
    "",
    `**🕒 盛り上がる時間帯**: ${peakText}`,
  ].join("\n");
}

export function resetActiveVcRoomsForTests(): void {
  activeVcRooms.clear();
}
