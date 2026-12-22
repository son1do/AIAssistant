import type { Client, VoiceState } from "discord.js";
import { recordActivityEvent } from "./activityFeed.js";
import {
  getGuildVcStatsMonthly,
  recordGuildVcAccessLog,
  recordVcPairDuration,
  recordVcRoomDuration,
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

interface ActiveVcRoom {
  guildId: string;
  channelId: string;
  /** この VC ルームに 1 人以上滞在している区間の前回フラッシュ時刻 */
  roomLastFlushedAt: number;
  /** このルームが 1 回以上フラッシュ済みか */
  roomFlushedOnce: boolean;
  /** このアクティブ区間のセッション回数を記録済みか */
  roomSessionCounted: boolean;
  members: Map<string, ActiveVcMember>;
}

// key = `${guildId}:${channelId}`
const activeVcRooms = new Map<string, ActiveVcRoom>();

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_VC_CHUNK_MS = 12 * HOUR_MS;

export interface VcHourlySlice {
  month: string;
  hourKey: string;
  /** JST 曜日 (0=日..6=土) */
  dow: number;
  seconds: number;
}

export function formatVcMonthKey(date = new Date()): string {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  return `${jst.getUTCFullYear()}-${String(jst.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatVcHourKey(date = new Date()): string {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  return String(jst.getUTCHours());
}

/**
 * [startMs, endMs] の通話区間を JST の 1 時間スロット（0〜23時）および月境界ごとに分割し、
 * 各時間帯の滞在秒数を返す（合計は Math.floor((clampedEnd - start) / 1000) と一致）。
 */
export function splitVcIntervalByJstHour(
  startMs: number,
  endMs: number,
): VcHourlySlice[] {
  if (endMs <= startMs) return [];
  const effectiveEndMs = Math.min(endMs, startMs + MAX_VC_CHUNK_MS);
  const totalSec = Math.floor((effectiveEndMs - startMs) / 1000);
  if (totalSec <= 0) return [];

  const alignedEndMs = startMs + totalSec * 1000;
  const rawSlices: Array<{
    month: string;
    hourKey: string;
    dow: number;
    ms: number;
  }> = [];

  let cursor = startMs;
  while (cursor < alignedEndMs) {
    const jstCursor = cursor + JST_OFFSET_MS;
    const nextHourJst = (Math.floor(jstCursor / HOUR_MS) + 1) * HOUR_MS;
    const nextBoundaryMs = nextHourJst - JST_OFFSET_MS;
    const segEnd = Math.min(alignedEndMs, nextBoundaryMs);
    const segMs = segEnd - cursor;
    if (segMs > 0) {
      const d = new Date(cursor);
      rawSlices.push({
        month: formatVcMonthKey(d),
        hourKey: formatVcHourKey(d),
        dow: new Date(jstCursor).getUTCDay(),
        ms: segMs,
      });
    }
    cursor = segEnd;
  }

  const result: VcHourlySlice[] = rawSlices.map((s) => ({
    month: s.month,
    hourKey: s.hourKey,
    dow: s.dow,
    seconds: Math.floor(s.ms / 1000),
  }));
  let remainder =
    totalSec - result.reduce((sum, s) => sum + s.seconds, 0);
  if (remainder > 0) {
    const order = rawSlices
      .map((s, idx) => ({ idx, frac: s.ms % 1000 }))
      .sort((a, b) => b.frac - a.frac);
    for (const item of order) {
      if (remainder <= 0) break;
      result[item.idx].seconds += 1;
      remainder -= 1;
    }
  }

  return result.filter((s) => s.seconds > 0);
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
): number | undefined {
  const roomKey = `${guildId}:${channelId}`;
  const room = activeVcRooms.get(roomKey);
  if (!room) return undefined;
  const member = room.members.get(userId);
  room.members.delete(userId);

  const nowDate = new Date(nowMs);
  const month = formatVcMonthKey(nowDate);

  // ルームが空になったら、重複なしの実通話時間（roomSeconds）を時間帯ごとに振り分けて確定・削除
  if (room.members.size === 0) {
    const roomElapsedSec = Math.min(
      12 * 3600,
      Math.max(0, Math.floor((nowMs - room.roomLastFlushedAt) / 1000)),
    );
    if (roomElapsedSec >= 5 || (room.roomFlushedOnce && roomElapsedSec > 0)) {
      const slices = splitVcIntervalByJstHour(room.roomLastFlushedAt, nowMs);
      for (const slice of slices) {
        recordVcRoomDuration({
          guildId,
          month: slice.month,
          seconds: slice.seconds,
          hourKey: slice.hourKey,
          dow: slice.dow,
          incrementSession: !room.roomSessionCounted,
        });
        room.roomSessionCounted = true;
      }
    }
    activeVcRooms.delete(roomKey);
  }

  if (!member) return undefined;

  const durationSec = Math.min(
    12 * 3600,
    Math.max(0, Math.floor((nowMs - member.lastFlushedAt) / 1000)),
  );
  const totalStaySec = Math.max(0, Math.floor((nowMs - member.joinedAt) / 1000));
  if (!member.sessionCounted && totalStaySec < 5) return totalStaySec;

  const displayName = fallbackName || member.name;

  if (durationSec > 0) {
    recordVcUserDuration({
      guildId,
      month,
      userId,
      userName: displayName,
      seconds: durationSec,
      incrementSession: !member.sessionCounted,
    });
    member.sessionCounted = true;
  }

  // 同席していたメンバーとの未フラッシュペア通話時間を集計
  for (const other of room.members.values()) {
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
  return totalStaySec;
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
    room = {
      guildId,
      channelId,
      roomLastFlushedAt: nowMs,
      roomFlushedOnce: false,
      roomSessionCounted: false,
      members: new Map<string, ActiveVcMember>(),
    };
    activeVcRooms.set(roomKey, room);
  }
  if (!room.members.has(userId)) {
    room.members.set(userId, {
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

  for (const room of activeVcRooms.values()) {
    const guildId = room.guildId;
    const members = [...room.members.values()];
    if (members.length === 0) continue;

    // 0. ルーム単位の実通話時間（複数人同時でも 1 倍・JST 時間帯ごとに分割加算）
    const roomElapsedSec = Math.min(
      12 * 3600,
      Math.max(0, Math.floor((nowMs - room.roomLastFlushedAt) / 1000)),
    );
    if (roomElapsedSec >= 5) {
      const slices = splitVcIntervalByJstHour(room.roomLastFlushedAt, nowMs);
      for (const slice of slices) {
        recordVcRoomDuration({
          guildId,
          month: slice.month,
          seconds: slice.seconds,
          hourKey: slice.hourKey,
          dow: slice.dow,
          incrementSession: !room.roomSessionCounted,
        });
        room.roomSessionCounted = true;
      }
      room.roomLastFlushedAt = nowMs;
      room.roomFlushedOnce = true;
    }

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
  let count = 0;
  for (const room of activeVcRooms.values()) {
    if (room.guildId === guildId) {
      count += room.members.size;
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

  let staySec: number | undefined;
  if (oldCh) {
    staySec = leaveActiveRoom(guildId, oldCh, userId, displayName, nowMs);
  }
  if (newCh) {
    joinActiveRoom(guildId, newCh, userId, displayName, nowMs);
  }

  const guildName = guild?.name || guildId;
  const oldChName = oldState.channel?.name || oldCh || "";
  const newChName = newState.channel?.name || newCh || "";
  const vcSummary =
    oldCh && newCh
      ? `VC 移動: #${oldChName} → #${newChName}`
      : newCh
        ? `VC 入室: #${newChName}`
        : `VC 退出: #${oldChName}`;
  recordActivityEvent({
    ts: nowMs,
    kind: "vc",
    guildName,
    channelName: newChName || oldChName || undefined,
    userName: displayName,
    summary: vcSummary,
  });
  recordGuildVcAccessLog({
    ts: nowMs,
    guildId,
    userId,
    userName: displayName,
    action: oldCh && newCh ? "move" : newCh ? "join" : "leave",
    channelId: newCh || oldCh || "",
    channelName: newCh ? newChName : oldChName,
    ...(oldCh && newCh
      ? { fromChannelId: oldCh, fromChannelName: oldChName }
      : {}),
    ...(oldCh && typeof staySec === "number" ? { durationSec: staySec } : {}),
  });
}

export interface VcStatsSummary {
  month: string;
  /** 重複なしの実通話時間（VC に 1 人以上いた合計秒数） */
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
  totalRoomSeconds: number;
  hasRoomSeconds: boolean;
  totalRoomSessions: number;
  hasRoomSessions: boolean;
  users: Record<string, { name: string; seconds: number; sessions: number }>;
  pairs: Record<string, { nameA: string; nameB: string; seconds: number }>;
  byHour: Record<string, number>;
  activeMemberCount: number;
} {
  const bucket = getGuildVcStatsMonthly(guildId, month);
  const users: Record<string, { name: string; seconds: number; sessions: number }> = {};
  const pairs: Record<string, { nameA: string; nameB: string; seconds: number }> = {};
  const byHour: Record<string, number> = { ...(bucket?.byHour ?? {}) };
  let totalRoomSeconds = bucket?.totalRoomSeconds ?? 0;
  let hasRoomSeconds = typeof bucket?.totalRoomSeconds === "number";
  let totalRoomSessions = bucket?.totalRoomSessions ?? 0;
  let hasRoomSessions = typeof bucket?.totalRoomSessions === "number";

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
  for (const room of activeVcRooms.values()) {
    if (room.guildId !== guildId) continue;
    const members = [...room.members.values()];
    if (members.length === 0) continue;

    // ルーム単位の実通話時間を JST 時間帯ごとに分割して対象月分のみ加算（複数人いても 1 倍）
    const roomElapsedSec = Math.min(
      12 * 3600,
      Math.max(0, Math.floor((nowMs - room.roomLastFlushedAt) / 1000)),
    );
    if (roomElapsedSec >= 5) {
      const slices = splitVcIntervalByJstHour(room.roomLastFlushedAt, nowMs);
      for (const slice of slices) {
        if (slice.month !== month) continue;
        totalRoomSeconds += slice.seconds;
        hasRoomSeconds = true;
        byHour[slice.hourKey] = (byHour[slice.hourKey] ?? 0) + slice.seconds;
      }
      if (!room.roomSessionCounted && slices.length > 0 && slices[0].month === month) {
        totalRoomSessions += 1;
        hasRoomSessions = true;
      }
    }

    if (month !== curMonth) continue;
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

  return {
    totalRoomSeconds,
    hasRoomSeconds,
    totalRoomSessions,
    hasRoomSessions,
    users,
    pairs,
    byHour,
    activeMemberCount,
  };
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
  options?: { topUsersLimit?: number },
): VcStatsSummary {
  const snap = buildMergedMonthlySnapshot(guildId, month, nowMs);
  const sortedUsers = Object.entries(snap.users)
    .map(([userId, u]) => ({
      userId,
      name: u.name,
      seconds: u.seconds,
      sessions: u.sessions,
    }))
    .sort((a, b) => b.seconds - a.seconds);
  const topUsersLimit = options?.topUsersLimit ?? 5;
  const topUsers =
    topUsersLimit > 0 ? sortedUsers.slice(0, topUsersLimit) : sortedUsers;
  // 重複なしの実通話時間を優先（旧データ互換のみ最大個人時間へフォールバック）
  const fallbackMaxUserSec = Object.values(snap.users).reduce(
    (mx, u) => Math.max(mx, u.seconds),
    0,
  );
  const totalSeconds = snap.hasRoomSeconds
    ? snap.totalRoomSeconds
    : fallbackMaxUserSec;
  // 重複なしの VC アクティブ回数（0人→1人以上になった回数）を優先
  const fallbackMaxUserSessions = Object.values(snap.users).reduce(
    (mx, u) => Math.max(mx, u.sessions),
    0,
  );
  const totalSessions = snap.hasRoomSessions
    ? snap.totalRoomSessions
    : fallbackMaxUserSessions;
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
