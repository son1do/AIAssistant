import type { Client, VoiceState } from "discord.js";
import {
  getGuildVcStatsMonthly,
  recordVcPairDuration,
  recordVcUserDuration,
} from "../state.js";
import { registerInterval } from "./schedulerRegistry.js";

interface ActiveVcMember {
  userId: string;
  name: string;
  joinedAt: number;
  lastFlushedAt: number;
  sessionCounted: boolean;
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
    Math.max(0, Math.floor((nowMs - member.lastFlushedAt) / 1000)),
  );
  // 未カウントかつ合計滞在5秒未満の瞬間入退出のみスキップ
  const totalStaySec = Math.max(0, Math.floor((nowMs - member.joinedAt) / 1000));
  if (!member.sessionCounted && totalStaySec < 5) return;

  const nowDate = new Date(nowMs);
  const month = formatVcMonthKey(nowDate);
  const hourKey = formatVcHourKey(nowDate);
  const displayName = fallbackName || member.name;

  if (durationSec > 0) {
    recordVcUserDuration({
      guildId,
      month,
      userId,
      userName: displayName,
      seconds: durationSec,
      hourKey,
      incrementSession: !member.sessionCounted,
    });
    member.sessionCounted = true;
  }

  // 同席していたメンバーとの未フラッシュペア通話時間を集計
  for (const other of room.values()) {
    const overlapStart = Math.max(member.lastFlushedAt, other.lastFlushedAt);
    const overlapSec = Math.min(
      12 * 3600,
      Math.max(0, Math.floor((nowMs - overlapStart) / 1000)),
    );
    if (overlapSec >= 5 || (member.sessionCounted && overlapSec > 0)) {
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
  if (!room.has(userId)) {
    room.set(userId, {
      userId,
      name,
      joinedAt: nowMs,
      lastFlushedAt: nowMs,
      sessionCounted: false,
    });
  }
}

/**
 * Bot 起動時にすでに VC に参加しているメンバーを activeVcRooms へ初期登録する
 */
export function syncActiveVcRoomsFromClient(
  client: Client,
  nowMs = Date.now(),
): number {
  let registered = 0;
  for (const guild of client.guilds.cache.values()) {
    for (const vs of guild.voiceStates.cache.values()) {
      const chId = vs.channelId;
      if (!chId) continue;
      const member = vs.member ?? guild.members.cache.get(vs.id);
      if (member?.user?.bot) continue;
      const displayName =
        member?.displayName ??
        member?.user?.displayName ??
        member?.user?.username ??
        vs.id;
      joinActiveRoom(guild.id, chId, vs.id, displayName, nowMs);
      registered++;
    }
  }
  return registered;
}

/**
 * 通話中セッションの経過分を重複なく永続化する（定期チェックポイント／終了時フラッシュ用）
 */
export function flushAllActiveVcSessions(nowMs = Date.now()): void {
  const nowDate = new Date(nowMs);
  const month = formatVcMonthKey(nowDate);
  const hourKey = formatVcHourKey(nowDate);

  for (const [roomKey, room] of activeVcRooms.entries()) {
    const sep = roomKey.indexOf(":");
    if (sep <= 0) continue;
    const guildId = roomKey.slice(0, sep);
    const members = [...room.values()];

    // 1. 各メンバーの未フラッシュ個人時間を記録
    for (const m of members) {
      const elapsedSec = Math.min(
        12 * 3600,
        Math.max(0, Math.floor((nowMs - m.lastFlushedAt) / 1000)),
      );
      if (elapsedSec < 5) continue;
      recordVcUserDuration({
        guildId,
        month,
        userId: m.userId,
        userName: m.name,
        seconds: elapsedSec,
        hourKey,
        incrementSession: !m.sessionCounted,
      });
      m.sessionCounted = true;
    }

    // 2. ルーム内の全ペアの未フラッシュ同席時間を重複なく記録
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i];
        const b = members[j];
        const overlapStart = Math.max(a.lastFlushedAt, b.lastFlushedAt);
        const overlapSec = Math.min(
          12 * 3600,
          Math.max(0, Math.floor((nowMs - overlapStart) / 1000)),
        );
        if (overlapSec < 5) continue;
        recordVcPairDuration({
          guildId,
          month,
          userA: a.userId,
          nameA: a.name,
          userB: b.userId,
          nameB: b.name,
          seconds: overlapSec,
        });
      }
    }

    // 3. 全員のチェックポイント時刻を更新
    for (const m of members) {
      const elapsedSec = Math.floor((nowMs - m.lastFlushedAt) / 1000);
      if (elapsedSec >= 5) {
        m.lastFlushedAt = nowMs;
      }
    }
  }
}

export function getGuildActiveVcMemberCount(guildId: string): number {
  const prefix = `${guildId}:`;
  let count = 0;
  for (const [roomKey, room] of activeVcRooms.entries()) {
    if (roomKey.startsWith(prefix)) {
      count += room.size;
    }
  }
  return count;
}

export function handleVcStatsVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
  nowMs = Date.now(),
): void {
  const guild = newState.guild ?? oldState.guild;
  const guildId = guild?.id;
  if (!guildId) return;

  const userId =
    newState.id ||
    oldState.id ||
    newState.member?.user?.id ||
    oldState.member?.user?.id;
  if (!userId) return;

  const memberObj =
    newState.member ??
    oldState.member ??
    guild.members?.cache?.get(userId);
  if (memberObj?.user?.bot) return;

  const oldCh = oldState.channelId;
  const newCh = newState.channelId;
  if (oldCh === newCh) return;

  const displayName =
    memberObj?.displayName ??
    memberObj?.user?.displayName ??
    memberObj?.user?.username ??
    userId;

  if (oldCh) {
    leaveActiveRoom(guildId, oldCh, userId, displayName, nowMs);
  }
  if (newCh) {
    joinActiveRoom(guildId, newCh, userId, displayName, nowMs);
  }
}

export interface VcStatsSummary {
  month: string;
  totalSeconds: number;
  totalSessions: number;
  activeMemberCount: number;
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

/**
 * 永続化済みデータに「現在通話中の未フラッシュ経過分」をマージした月間ビューを返す
 */
function buildMergedMonthlySnapshot(
  guildId: string,
  month: string,
  nowMs = Date.now(),
): {
  users: Record<string, { name: string; seconds: number; sessions: number }>;
  pairs: Record<string, { nameA: string; nameB: string; seconds: number }>;
  byHour: Record<string, number>;
  activeMemberCount: number;
} {
  const bucket = getGuildVcStatsMonthly(guildId, month);
  const users: Record<string, { name: string; seconds: number; sessions: number }> = {};
  const pairs: Record<string, { nameA: string; nameB: string; seconds: number }> = {};
  const byHour: Record<string, number> = { ...(bucket?.byHour ?? {}) };

  if (bucket) {
    for (const [uid, u] of Object.entries(bucket.users)) {
      users[uid] = { ...u };
    }
    for (const [pk, p] of Object.entries(bucket.pairs)) {
      pairs[pk] = { nameA: p.nameA, nameB: p.nameB, seconds: p.seconds };
    }
  }

  let activeMemberCount = 0;
  const curMonth = formatVcMonthKey(new Date(nowMs));
  if (month === curMonth) {
    const curHour = formatVcHourKey(new Date(nowMs));
    const prefix = `${guildId}:`;
    for (const [roomKey, room] of activeVcRooms.entries()) {
      if (!roomKey.startsWith(prefix)) continue;
      const members = [...room.values()];
      activeMemberCount += members.length;

      for (const m of members) {
        const elapsedSec = Math.min(
          12 * 3600,
          Math.max(0, Math.floor((nowMs - m.lastFlushedAt) / 1000)),
        );
        if (elapsedSec < 5) continue;
        const prev = users[m.userId] ?? { name: m.name, seconds: 0, sessions: 0 };
        prev.name = m.name || prev.name;
        prev.seconds += elapsedSec;
        if (!m.sessionCounted) prev.sessions += 1;
        users[m.userId] = prev;
        byHour[curHour] = (byHour[curHour] ?? 0) + elapsedSec;
      }

      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const a = members[i];
          const b = members[j];
          const overlapStart = Math.max(a.lastFlushedAt, b.lastFlushedAt);
          const overlapSec = Math.min(
            12 * 3600,
            Math.max(0, Math.floor((nowMs - overlapStart) / 1000)),
          );
          if (overlapSec < 5) continue;
          const [firstId, firstName, secondId, secondName] =
            a.userId < b.userId
              ? [a.userId, a.name, b.userId, b.name]
              : [b.userId, b.name, a.userId, a.name];
          const pairKey = `${firstId}:${secondId}`;
          const prev = pairs[pairKey] ?? {
            nameA: firstName,
            nameB: secondName,
            seconds: 0,
          };
          prev.nameA = firstName || prev.nameA;
          prev.nameB = secondName || prev.nameB;
          prev.seconds += overlapSec;
          pairs[pairKey] = prev;
        }
      }
    }
  }

  return { users, pairs, byHour, activeMemberCount };
}

export function getGuildVcHourlySeconds(
  guildId: string,
  month = formatVcMonthKey(),
  nowMs = Date.now(),
): number[] {
  const snap = buildMergedMonthlySnapshot(guildId, month, nowMs);
  return Array.from({ length: 24 }, (_, h) => snap.byHour[String(h)] ?? 0);
}

export function buildGuildVcStatsSummary(
  guildId: string,
  month = formatVcMonthKey(),
  nowMs = Date.now(),
): VcStatsSummary {
  const snap = buildMergedMonthlySnapshot(guildId, month, nowMs);
  const topUsers = Object.entries(snap.users)
    .map(([userId, u]) => ({
      userId,
      name: u.name,
      seconds: u.seconds,
      sessions: u.sessions,
    }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5);
  const totalSeconds = Object.values(snap.users).reduce(
    (s, u) => s + u.seconds,
    0,
  );
  const totalSessions = Object.values(snap.users).reduce(
    (s, u) => s + u.sessions,
    0,
  );
  const topPairs = Object.values(snap.pairs)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5)
    .map((p) => ({
      nameA: p.nameA,
      nameB: p.nameB,
      seconds: p.seconds,
    }));
  const peakHours = Object.entries(snap.byHour)
    .map(([h, seconds]) => ({ hour: Number(h), seconds }))
    .filter((x) => Number.isFinite(x.hour) && x.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 3);

  return {
    month,
    totalSeconds,
    totalSessions,
    activeMemberCount: snap.activeMemberCount,
    topUsers,
    topPairs,
    peakHours,
  };
}

export function formatVcStatsReportText(summary: VcStatsSummary): string {
  if (summary.totalSeconds <= 0) {
    const liveNote =
      summary.activeMemberCount > 0
        ? `\n（現在 ${summary.activeMemberCount} 名が通話中・計測を開始しています）`
        : "";
    return `🎙️ **${summary.month} の通話（VC）統計**\nまだ通話記録がありません。ボイスチャンネルで会話すると自動集計されます！${liveNote}`;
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
  const liveBadge =
    summary.activeMemberCount > 0
      ? `（🟢 現在 ${summary.activeMemberCount} 名が通話中）`
      : "";

  return [
    `🎙️ **${summary.month} の通話（VC）統計・MVP レポート** ${liveBadge}`.trim(),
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

export function startVcStatsFlushScheduler(): void {
  registerInterval("vc-stats-flush", 60_000, () => {
    flushAllActiveVcSessions();
  });
}

export function resetActiveVcRoomsForTests(): void {
  activeVcRooms.clear();
}
