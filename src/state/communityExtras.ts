import { persistState, registerStateSlice } from "./persistence.js";
import type {
  BlueskyWatchEntry,
  ExternalWebhookEventKind,
  ExternalWebhookFormat,
  ExternalWebhookTarget,
  GuildAutomationRule,
  GuildBetEvent,
  GuildIntroStatsEntry,
  GuildMusicPlaylistEntry,
  GuildMusicTrackStatEntry,
  GuildRecruitTemplate,
  GuildThanksMonthlyBucket,
  GuildThanksUserEntry,
  GuildThreadKeeperConfig,
  GuildTtsConfig,
  GuildUserVcJingleEntry,
  GuildVcStatsMonthly,
  VcAccessLogEntry,
  WebDiffWatchEntry,
} from "./types.js";

// --- /recruit テンプレート ---
const recruitTemplateStore = new Map<string, GuildRecruitTemplate>();

export function getGuildRecruitTemplates(
  guildId: string,
): GuildRecruitTemplate[] {
  return [...recruitTemplateStore.values()]
    .filter((t) => t.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function findGuildRecruitTemplateByName(
  guildId: string,
  name: string,
): GuildRecruitTemplate | undefined {
  const lower = name.trim().toLowerCase();
  return [...recruitTemplateStore.values()].find(
    (t) => t.guildId === guildId && t.name.toLowerCase() === lower,
  );
}

export function upsertGuildRecruitTemplate(entry: GuildRecruitTemplate): void {
  recruitTemplateStore.set(entry.id, { ...entry });
  persistState();
}

export function removeGuildRecruitTemplate(
  guildId: string,
  nameOrId: string,
): boolean {
  const q = nameOrId.trim().toLowerCase();
  for (const [id, tpl] of recruitTemplateStore.entries()) {
    if (
      tpl.guildId === guildId &&
      (id.toLowerCase() === q || tpl.name.toLowerCase() === q)
    ) {
      recruitTemplateStore.delete(id);
      persistState();
      return true;
    }
  }
  return false;
}

// --- 通話（VC）月間統計 ---
const vcStatsMonthlyStore = new Map<string, GuildVcStatsMonthly>();

function vcStatsKey(guildId: string, month: string): string {
  return `${guildId}:${month}`;
}

export function getGuildVcStatsMonthly(
  guildId: string,
  month: string,
): GuildVcStatsMonthly | undefined {
  return vcStatsMonthlyStore.get(vcStatsKey(guildId, month));
}

export function getGuildVcStatsMonths(guildId: string): string[] {
  const months: string[] = [];
  for (const entry of vcStatsMonthlyStore.values()) {
    if (entry.guildId === guildId) {
      months.push(entry.month);
    }
  }
  return months.sort((a, b) => b.localeCompare(a));
}

export function getOrCreateGuildVcStatsMonthly(
  guildId: string,
  month: string,
): GuildVcStatsMonthly {
  const key = vcStatsKey(guildId, month);
  let bucket = vcStatsMonthlyStore.get(key);
  if (!bucket) {
    bucket = {
      guildId,
      month,
      totalRoomSeconds: 0,
      totalRoomSessions: 0,
      users: {},
      pairs: {},
      byHour: {},
      byDowHour: {},
    };
    vcStatsMonthlyStore.set(key, bucket);
  }
  return bucket;
}

export function recordVcRoomDuration(input: {
  guildId: string;
  month: string;
  seconds: number;
  hourKey: string;
  dow?: number;
  incrementSession?: boolean;
}): void {
  const sec = Math.max(0, Math.round(input.seconds));
  if (sec <= 0 && !input.incrementSession) return;
  const bucket = getOrCreateGuildVcStatsMonthly(input.guildId, input.month);
  if (sec > 0) {
    bucket.totalRoomSeconds = (bucket.totalRoomSeconds ?? 0) + sec;
    bucket.byHour[input.hourKey] = (bucket.byHour[input.hourKey] ?? 0) + sec;
    if (
      typeof input.dow === "number" &&
      Number.isInteger(input.dow) &&
      input.dow >= 0 &&
      input.dow <= 6
    ) {
      if (!bucket.byDowHour) bucket.byDowHour = {};
      const dk = `${input.dow}-${input.hourKey}`;
      bucket.byDowHour[dk] = (bucket.byDowHour[dk] ?? 0) + sec;
    }
  }
  if (input.incrementSession) {
    bucket.totalRoomSessions = (bucket.totalRoomSessions ?? 0) + 1;
  }
  persistState();
}

export function recordVcUserDuration(input: {
  guildId: string;
  month: string;
  userId: string;
  userName: string;
  seconds: number;
  hourKey?: string;
  incrementSession?: boolean;
}): void {
  const sec = Math.max(0, Math.round(input.seconds));
  if (sec <= 0) return;
  const bucket = getOrCreateGuildVcStatsMonthly(input.guildId, input.month);
  const prev = bucket.users[input.userId] ?? {
    name: input.userName,
    seconds: 0,
    sessions: 0,
  };
  prev.name = input.userName || prev.name;
  prev.seconds += sec;
  if (input.incrementSession) prev.sessions += 1;
  bucket.users[input.userId] = prev;
  persistState();
}

export function recordVcPairDuration(input: {
  guildId: string;
  month: string;
  userA: string;
  nameA: string;
  userB: string;
  nameB: string;
  seconds: number;
}): void {
  const sec = Math.max(0, Math.round(input.seconds));
  if (sec <= 0 || input.userA === input.userB) return;
  const [firstId, firstName, secondId, secondName] =
    input.userA < input.userB
      ? [input.userA, input.nameA, input.userB, input.nameB]
      : [input.userB, input.nameB, input.userA, input.nameA];
  const pairKey = `${firstId}:${secondId}`;
  const bucket = getOrCreateGuildVcStatsMonthly(input.guildId, input.month);
  const prev = bucket.pairs[pairKey] ?? {
    userA: firstId,
    userB: secondId,
    nameA: firstName,
    nameB: secondName,
    seconds: 0,
  };
  prev.nameA = firstName || prev.nameA;
  prev.nameB = secondName || prev.nameB;
  prev.seconds += sec;
  bucket.pairs[pairKey] = prev;
  persistState();
}

export function clearGuildVcStats(
  guildId: string,
  options?: { month?: string; clearAccessLogs?: boolean },
): { removedMonths: number; clearedLogs: boolean } {
  const gid = guildId.trim();
  if (!gid) return { removedMonths: 0, clearedLogs: false };

  let removedMonths = 0;
  const targetMonth = options?.month?.trim();
  if (targetMonth) {
    if (vcStatsMonthlyStore.delete(vcStatsKey(gid, targetMonth))) {
      removedMonths = 1;
    }
  } else {
    const prefix = `${gid}:`;
    for (const key of [...vcStatsMonthlyStore.keys()]) {
      if (key.startsWith(prefix)) {
        vcStatsMonthlyStore.delete(key);
        removedMonths += 1;
      }
    }
  }

  let clearedLogs = false;
  if (options?.clearAccessLogs !== false) {
    clearedLogs = guildVcAccessLogsStore.delete(gid);
  }

  if (removedMonths > 0 || clearedLogs) {
    persistState();
  }
  return { removedMonths, clearedLogs };
}

// --- スレッド自動整理・アーカイブ防止 ---
const threadKeeperStore = new Map<string, GuildThreadKeeperConfig>();

export function getGuildThreadKeeperConfig(
  guildId: string,
): GuildThreadKeeperConfig {
  const existing = threadKeeperStore.get(guildId);
  if (existing) {
    return {
      guildId,
      keptThreadIds: [...existing.keptThreadIds],
      autoCloseChannelHours: { ...existing.autoCloseChannelHours },
    };
  }
  return { guildId, keptThreadIds: [], autoCloseChannelHours: {} };
}

export function getAllThreadKeeperConfigs(): GuildThreadKeeperConfig[] {
  return [...threadKeeperStore.values()].map((c) => ({
    guildId: c.guildId,
    keptThreadIds: [...c.keptThreadIds],
    autoCloseChannelHours: { ...c.autoCloseChannelHours },
  }));
}

export function addKeptThread(guildId: string, threadId: string): boolean {
  const cfg = threadKeeperStore.get(guildId) ?? {
    guildId,
    keptThreadIds: [],
    autoCloseChannelHours: {},
  };
  if (cfg.keptThreadIds.includes(threadId)) return false;
  cfg.keptThreadIds.push(threadId);
  if (cfg.keptThreadIds.length > 50) {
    cfg.keptThreadIds.splice(0, cfg.keptThreadIds.length - 50);
  }
  threadKeeperStore.set(guildId, cfg);
  persistState();
  return true;
}

export function removeKeptThread(guildId: string, threadId: string): boolean {
  const cfg = threadKeeperStore.get(guildId);
  if (!cfg) return false;
  const before = cfg.keptThreadIds.length;
  cfg.keptThreadIds = cfg.keptThreadIds.filter((id) => id !== threadId);
  if (cfg.keptThreadIds.length === before) return false;
  threadKeeperStore.set(guildId, cfg);
  persistState();
  return true;
}

export function isThreadKept(guildId: string, threadId: string): boolean {
  return Boolean(threadKeeperStore.get(guildId)?.keptThreadIds.includes(threadId));
}

export function setThreadAutoCloseRule(
  guildId: string,
  parentChannelId: string,
  hours: number,
): void {
  const cfg = threadKeeperStore.get(guildId) ?? {
    guildId,
    keptThreadIds: [],
    autoCloseChannelHours: {},
  };
  cfg.autoCloseChannelHours[parentChannelId] = Math.max(
    1,
    Math.min(720, Math.round(hours)),
  );
  threadKeeperStore.set(guildId, cfg);
  persistState();
}

export function removeThreadAutoCloseRule(
  guildId: string,
  parentChannelId: string,
): boolean {
  const cfg = threadKeeperStore.get(guildId);
  if (!cfg || !(parentChannelId in cfg.autoCloseChannelHours)) return false;
  delete cfg.autoCloseChannelHours[parentChannelId];
  threadKeeperStore.set(guildId, cfg);
  persistState();
  return true;
}

export function resetCommunityExtrasForTests(): void {
  recruitTemplateStore.clear();
  vcStatsMonthlyStore.clear();
  threadKeeperStore.clear();
  ttsConfigStore.clear();
  guildBetStore.clear();
  blueskyWatchStore.clear();
  webDiffWatchStore.clear();
  automationRuleStore.clear();
  guildIntroStatsStore.clear();
  guildThanksMonthlyStore.clear();
  guildUserVcJingleStore.clear();
  guildMusicPlaylistStore.clear();
  guildMusicTrackStatsStore.clear();
  guildDisabledCommandsStore.clear();
  externalWebhookStore.clear();
  guildVcAccessLogsStore.clear();
}

// --- サーバー別 VC 入退室ログ ---
const MAX_VC_ACCESS_LOGS_PER_GUILD = 100;
const guildVcAccessLogsStore = new Map<string, VcAccessLogEntry[]>();

export function recordGuildVcAccessLog(entry: VcAccessLogEntry): void {
  const list = guildVcAccessLogsStore.get(entry.guildId) ?? [];
  list.unshift({ ...entry });
  if (list.length > MAX_VC_ACCESS_LOGS_PER_GUILD) {
    list.length = MAX_VC_ACCESS_LOGS_PER_GUILD;
  }
  guildVcAccessLogsStore.set(entry.guildId, list);
  persistState();
}

export function getGuildVcAccessLogs(
  guildId: string,
  limit = 50,
): VcAccessLogEntry[] {
  const list = guildVcAccessLogsStore.get(guildId) ?? [];
  return list.slice(0, Math.max(1, limit)).map((e) => ({ ...e }));
}

// --- 外部 Webhook 転送ハブ ---
const externalWebhookStore = new Map<string, ExternalWebhookTarget>();

export function getAllExternalWebhooks(): ExternalWebhookTarget[] {
  return [...externalWebhookStore.values()]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((w) => ({ ...w, events: [...w.events] }));
}

export function getExternalWebhook(
  id: string,
): ExternalWebhookTarget | undefined {
  const found = externalWebhookStore.get(id);
  return found ? { ...found, events: [...found.events] } : undefined;
}

export function upsertExternalWebhook(
  entry: ExternalWebhookTarget,
): ExternalWebhookTarget {
  const saved: ExternalWebhookTarget = {
    ...entry,
    events: [...new Set(entry.events)],
  };
  externalWebhookStore.set(saved.id, saved);
  persistState();
  return { ...saved, events: [...saved.events] };
}

export function removeExternalWebhook(id: string): boolean {
  const deleted = externalWebhookStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

export function recordExternalWebhookDelivery(
  id: string,
  result: { ok: boolean; status?: number; error?: string; ts?: number },
): void {
  const cur = externalWebhookStore.get(id);
  if (!cur) return;
  cur.lastSentAt = result.ts ?? Date.now();
  cur.lastStatus = result.status;
  if (result.ok) {
    cur.sentCount = (cur.sentCount ?? 0) + 1;
    cur.lastError = undefined;
  } else {
    cur.errorCount = (cur.errorCount ?? 0) + 1;
    cur.lastError = result.error?.slice(0, 200) || "delivery failed";
  }
  persistState();
}

// --- サーバー別コマンド ON/OFF 管理 ---
const guildDisabledCommandsStore = new Map<string, Set<string>>();

export const PROTECTED_GUILD_COMMANDS = new Set<string>([
  "admin",
  "help",
  "status",
]);

export function getGuildDisabledCommands(guildId: string): string[] {
  const set = guildDisabledCommandsStore.get(guildId);
  return set ? [...set].sort() : [];
}

export function getAllGuildDisabledCommands(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [gid, set] of guildDisabledCommandsStore.entries()) {
    if (set.size > 0) out[gid] = [...set].sort();
  }
  return out;
}

export function isCommandDisabledForGuild(
  guildId: string | null | undefined,
  commandName: string,
): boolean {
  if (!guildId || !commandName) return false;
  if (PROTECTED_GUILD_COMMANDS.has(commandName)) return false;
  return guildDisabledCommandsStore.get(guildId)?.has(commandName) ?? false;
}

export function setGuildCommandDisabled(
  guildId: string,
  commandName: string,
  disabled: boolean,
): string[] {
  return setGuildCommandsDisabledBulk(guildId, [commandName], disabled);
}

export function setGuildCommandsDisabledBulk(
  guildId: string,
  commandNames: string[],
  disabled: boolean,
): string[] {
  let set = guildDisabledCommandsStore.get(guildId);
  if (!set) {
    set = new Set<string>();
    guildDisabledCommandsStore.set(guildId, set);
  }
  for (const raw of commandNames) {
    const name = raw.trim().toLowerCase();
    if (!name || PROTECTED_GUILD_COMMANDS.has(name)) continue;
    if (disabled) set.add(name);
    else set.delete(name);
  }
  if (set.size === 0) {
    guildDisabledCommandsStore.delete(guildId);
  }
  persistState();
  return getGuildDisabledCommands(guildId);
}

// --- サーバー別 よく聴かれる曲 Top 10 & お気に入り ---
const MAX_MUSIC_STATS_PER_GUILD = 200;
const guildMusicTrackStatsStore = new Map<
  string,
  Map<string, GuildMusicTrackStatEntry>
>();

export function buildMusicTrackStatKey(
  title: string,
  artist: string,
  url?: string,
): string {
  const cleanUrl = (url || "").trim();
  if (cleanUrl) return `url:${cleanUrl.slice(0, 180)}`;
  return `t:${title.trim().toLowerCase().slice(0, 80)}|${artist.trim().toLowerCase().slice(0, 60)}`;
}

export function recordGuildMusicPlayStat(
  guildId: string,
  input: {
    title: string;
    artist: string;
    query: string;
    url?: string;
    thumbnail?: string;
    durationSec: number;
  },
): GuildMusicTrackStatEntry {
  let gMap = guildMusicTrackStatsStore.get(guildId);
  if (!gMap) {
    gMap = new Map<string, GuildMusicTrackStatEntry>();
    guildMusicTrackStatsStore.set(guildId, gMap);
  }
  const key = buildMusicTrackStatKey(input.title, input.artist, input.url);
  const existing = gMap.get(key);
  const now = Date.now();
  const next: GuildMusicTrackStatEntry = existing
    ? {
        ...existing,
        title: input.title || existing.title,
        artist: input.artist || existing.artist,
        query: input.query || existing.query,
        url: input.url || existing.url,
        thumbnail: input.thumbnail || existing.thumbnail,
        durationSec: input.durationSec || existing.durationSec,
        playCount: existing.playCount + 1,
        lastPlayedAt: now,
      }
    : {
        key,
        title: input.title,
        artist: input.artist,
        query: input.query,
        url: input.url,
        thumbnail: input.thumbnail,
        durationSec: input.durationSec,
        playCount: 1,
        favorite: false,
        lastPlayedAt: now,
      };
  gMap.set(key, next);
  if (gMap.size > MAX_MUSIC_STATS_PER_GUILD) {
    const removable = [...gMap.values()]
      .filter((x) => !x.favorite)
      .sort((a, b) => a.lastPlayedAt - b.lastPlayedAt);
    while (gMap.size > MAX_MUSIC_STATS_PER_GUILD && removable.length > 0) {
      const oldest = removable.shift();
      if (oldest) gMap.delete(oldest.key);
    }
  }
  persistState();
  return { ...next };
}

export function toggleGuildMusicFavorite(
  guildId: string,
  input: {
    key?: string;
    title?: string;
    artist?: string;
    query?: string;
    url?: string;
    durationSec?: number;
  },
): GuildMusicTrackStatEntry | null {
  let gMap = guildMusicTrackStatsStore.get(guildId);
  if (!gMap) {
    gMap = new Map<string, GuildMusicTrackStatEntry>();
    guildMusicTrackStatsStore.set(guildId, gMap);
  }
  const key =
    input.key?.trim() ||
    (input.title
      ? buildMusicTrackStatKey(input.title, input.artist || "", input.url)
      : "");
  if (!key) return null;
  const existing = gMap.get(key);
  if (existing) {
    existing.favorite = !existing.favorite;
    persistState();
    return { ...existing };
  }
  if (!input.title || !input.query) return null;
  const created: GuildMusicTrackStatEntry = {
    key,
    title: input.title,
    artist: input.artist || "Unknown",
    query: input.query,
    url: input.url,
    durationSec: Number(input.durationSec) || 0,
    playCount: 0,
    favorite: true,
    lastPlayedAt: Date.now(),
  };
  gMap.set(key, created);
  persistState();
  return { ...created };
}

export function getGuildMusicTopTracks(
  guildId: string,
  limit = 10,
): GuildMusicTrackStatEntry[] {
  const gMap = guildMusicTrackStatsStore.get(guildId);
  if (!gMap) return [];
  return [...gMap.values()]
    .filter((x) => x.playCount > 0)
    .sort((a, b) => {
      if (b.playCount !== a.playCount) return b.playCount - a.playCount;
      return b.lastPlayedAt - a.lastPlayedAt;
    })
    .slice(0, Math.max(1, limit))
    .map((x) => ({ ...x }));
}

export function getGuildMusicFavorites(
  guildId: string,
): GuildMusicTrackStatEntry[] {
  const gMap = guildMusicTrackStatsStore.get(guildId);
  if (!gMap) return [];
  return [...gMap.values()]
    .filter((x) => x.favorite)
    .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
    .map((x) => ({ ...x }));
}

// --- サーバー別音楽プレイリスト ---
const guildMusicPlaylistStore = new Map<string, GuildMusicPlaylistEntry>();

export function getGuildMusicPlaylists(
  guildId: string,
): GuildMusicPlaylistEntry[] {
  return [...guildMusicPlaylistStore.values()]
    .filter((p) => p.guildId === guildId)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((p) => ({ ...p, queries: [...p.queries] }));
}

export function getGuildMusicPlaylistById(
  id: string,
): GuildMusicPlaylistEntry | undefined {
  const p = guildMusicPlaylistStore.get(id);
  return p ? { ...p, queries: [...p.queries] } : undefined;
}

export function upsertGuildMusicPlaylist(entry: GuildMusicPlaylistEntry): void {
  guildMusicPlaylistStore.set(entry.id, {
    ...entry,
    queries: [...entry.queries],
  });
  persistState();
}

export function removeGuildMusicPlaylist(id: string): boolean {
  const removed = guildMusicPlaylistStore.delete(id);
  if (removed) persistState();
  return removed;
}

// --- 個人専用 VC 入室ジングル ---
const guildUserVcJingleStore = new Map<string, GuildUserVcJingleEntry>();

function vcJingleKey(guildId: string, userId: string): string {
  return `${guildId}:${userId}`;
}

export function getGuildUserVcJingle(
  guildId: string,
  userId: string,
): GuildUserVcJingleEntry | undefined {
  const entry = guildUserVcJingleStore.get(vcJingleKey(guildId, userId));
  return entry
    ? { ...entry, unlockedSfxIds: [...entry.unlockedSfxIds] }
    : undefined;
}

export function setGuildUserVcJingle(entry: GuildUserVcJingleEntry): void {
  guildUserVcJingleStore.set(vcJingleKey(entry.guildId, entry.userId), {
    ...entry,
    unlockedSfxIds: [...new Set(entry.unlockedSfxIds)],
  });
  persistState();
}

export function removeGuildUserVcJingle(
  guildId: string,
  userId: string,
): boolean {
  const removed = guildUserVcJingleStore.delete(vcJingleKey(guildId, userId));
  if (removed) persistState();
  return removed;
}

export function getAllGuildThanksMonthly(): GuildThanksMonthlyBucket[] {
  return [...guildThanksMonthlyStore.values()].map((b) => ({
    ...b,
    users: Object.fromEntries(
      Object.entries(b.users).map(([k, v]) => [k, { ...v }]),
    ),
  }));
}

export function getAllGuildIntroStats(): Record<
  string,
  Record<string, GuildIntroStatsEntry>
> {
  const out: Record<string, Record<string, GuildIntroStatsEntry>> = {};
  for (const [gid, map] of guildIntroStatsStore.entries()) {
    out[gid] = Object.fromEntries(
      Object.entries(map).map(([uid, e]) => [uid, { ...e }]),
    );
  }
  return out;
}

export function getAllGuildBetEvents(): GuildBetEvent[] {
  return [...guildBetStore.values()].map((e) => ({
    ...e,
    options: [...e.options],
    bets: Object.fromEntries(
      Object.entries(e.bets).map(([k, v]) => [k, { ...v }]),
    ),
  }));
}

export function getAllGuildUserVcJingles(): GuildUserVcJingleEntry[] {
  return [...guildUserVcJingleStore.values()].map((e) => ({
    ...e,
    unlockedSfxIds: [...e.unlockedSfxIds],
  }));
}

// --- メンバー間「ありがとう（サンクス）」チップ ---
const guildThanksMonthlyStore = new Map<string, GuildThanksMonthlyBucket>();

function thanksKey(guildId: string, month: string): string {
  return `${guildId}:${month}`;
}

export function recordGuildThanks(input: {
  guildId: string;
  month: string;
  toUserId: string;
  toUserName: string;
  coinReward: number;
}): GuildThanksUserEntry {
  const key = thanksKey(input.guildId, input.month);
  let bucket = guildThanksMonthlyStore.get(key);
  if (!bucket) {
    bucket = {
      guildId: input.guildId,
      month: input.month,
      totalThanks: 0,
      users: {},
    };
    guildThanksMonthlyStore.set(key, bucket);
  }
  const prev = bucket.users[input.toUserId] ?? {
    userId: input.toUserId,
    userName: input.toUserName,
    count: 0,
    coinsReceived: 0,
  };
  const next: GuildThanksUserEntry = {
    userId: input.toUserId,
    userName: input.toUserName || prev.userName,
    count: prev.count + 1,
    coinsReceived: prev.coinsReceived + Math.max(0, Math.floor(input.coinReward)),
  };
  bucket.users[input.toUserId] = next;
  bucket.totalThanks += 1;
  persistState();
  return { ...next };
}

export function getGuildThanksMonthly(
  guildId: string,
  month: string,
): GuildThanksMonthlyBucket | undefined {
  const b = guildThanksMonthlyStore.get(thanksKey(guildId, month));
  if (!b) return undefined;
  return {
    guildId: b.guildId,
    month: b.month,
    totalThanks: b.totalThanks,
    users: Object.fromEntries(
      Object.entries(b.users).map(([k, v]) => [k, { ...v }]),
    ),
  };
}

export function getGuildThanksTop(
  guildId: string,
  month: string,
  limit = 5,
): GuildThanksUserEntry[] {
  const b = guildThanksMonthlyStore.get(thanksKey(guildId, month));
  if (!b) return [];
  return Object.values(b.users)
    .sort((a, b2) => b2.count - a.count || b2.coinsReceived - a.coinsReceived)
    .slice(0, limit)
    .map((u) => ({ ...u }));
}

// --- サーバー別イントロドン累計正解数ランキング ---
const guildIntroStatsStore = new Map<string, Record<string, GuildIntroStatsEntry>>();

export function recordGuildIntroCorrect(
  guildId: string,
  userId: string,
  userName: string,
  mode: "intro" | "anison",
  now = Date.now(),
): GuildIntroStatsEntry {
  const map = guildIntroStatsStore.get(guildId) ?? {};
  const prev = map[userId] ?? {
    userId,
    userName,
    introCorrect: 0,
    anisonCorrect: 0,
    totalCorrect: 0,
    updatedAt: now,
  };
  const next: GuildIntroStatsEntry = {
    userId,
    userName: userName || prev.userName,
    introCorrect: prev.introCorrect + (mode === "intro" ? 1 : 0),
    anisonCorrect: prev.anisonCorrect + (mode === "anison" ? 1 : 0),
    totalCorrect: prev.totalCorrect + 1,
    updatedAt: now,
  };
  map[userId] = next;
  guildIntroStatsStore.set(guildId, map);
  persistState();
  return { ...next };
}

export function getGuildIntroRanking(
  guildId: string,
  limit = 10,
): GuildIntroStatsEntry[] {
  const map = guildIntroStatsStore.get(guildId);
  if (!map) return [];
  return Object.values(map)
    .sort((a, b) => b.totalCorrect - a.totalCorrect || a.updatedAt - b.updatedAt)
    .slice(0, limit)
    .map((e) => ({ ...e }));
}

// --- ノーコード自動化ルール (簡易 IFTTT) ---
const automationRuleStore = new Map<string, GuildAutomationRule>();

export function getAllAutomationRules(): GuildAutomationRule[] {
  return [...automationRuleStore.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => ({ ...r }));
}

export function getGuildAutomationRules(guildId: string): GuildAutomationRule[] {
  return getAllAutomationRules().filter((r) => r.guildId === guildId);
}

export function getAutomationRuleById(id: string): GuildAutomationRule | undefined {
  const r = automationRuleStore.get(id);
  return r ? { ...r } : undefined;
}

export function upsertAutomationRule(rule: GuildAutomationRule): void {
  automationRuleStore.set(rule.id, { ...rule });
  persistState();
}

export function toggleAutomationRule(id: string, enabled?: boolean): GuildAutomationRule | undefined {
  const existing = automationRuleStore.get(id);
  if (!existing) return undefined;
  const next: GuildAutomationRule = {
    ...existing,
    enabled: typeof enabled === "boolean" ? enabled : !existing.enabled,
  };
  automationRuleStore.set(id, next);
  persistState();
  return { ...next };
}

export function removeAutomationRule(id: string): boolean {
  const ok = automationRuleStore.delete(id);
  if (ok) persistState();
  return ok;
}

export function recordAutomationRuleHit(id: string, now = Date.now()): void {
  const existing = automationRuleStore.get(id);
  if (!existing) return;
  existing.hitCount = (existing.hitCount || 0) + 1;
  existing.lastTriggeredAt = now;
  persistState();
}

// --- Bluesky 投稿監視 (/monitor bluesky) ---
const blueskyWatchStore = new Map<string, BlueskyWatchEntry>();

export function getAllBlueskyWatches(): BlueskyWatchEntry[] {
  return [...blueskyWatchStore.values()].map((e) => ({
    ...e,
    keywords: [...e.keywords],
    seenPostUris: [...e.seenPostUris],
  }));
}

export function getBlueskyWatchesByChannel(channelId: string): BlueskyWatchEntry[] {
  return getAllBlueskyWatches().filter((e) => e.channelId === channelId);
}

export function upsertBlueskyWatch(entry: BlueskyWatchEntry): void {
  blueskyWatchStore.set(entry.id, {
    ...entry,
    keywords: [...entry.keywords],
    seenPostUris: entry.seenPostUris.slice(-30),
  });
  persistState();
}

export function removeBlueskyWatch(id: string): boolean {
  const ok = blueskyWatchStore.delete(id);
  if (ok) persistState();
  return ok;
}

// --- Web ページ差分監視 (/monitor webdiff) ---
const webDiffWatchStore = new Map<string, WebDiffWatchEntry>();

export function getAllWebDiffWatches(): WebDiffWatchEntry[] {
  return [...webDiffWatchStore.values()].map((e) => ({
    ...e,
    keywords: [...e.keywords],
    lastMatchedKeywords: e.lastMatchedKeywords ? [...e.lastMatchedKeywords] : undefined,
  }));
}

export function getWebDiffWatchesByChannel(channelId: string): WebDiffWatchEntry[] {
  return getAllWebDiffWatches().filter((e) => e.channelId === channelId);
}

export function upsertWebDiffWatch(entry: WebDiffWatchEntry): void {
  webDiffWatchStore.set(entry.id, {
    ...entry,
    keywords: [...entry.keywords],
    lastMatchedKeywords: entry.lastMatchedKeywords ? [...entry.lastMatchedKeywords] : undefined,
  });
  persistState();
}

export function removeWebDiffWatch(id: string): boolean {
  const ok = webDiffWatchStore.delete(id);
  if (ok) persistState();
  return ok;
}

// --- イベント勝敗予想 (/bet) ---
const guildBetStore = new Map<string, GuildBetEvent>();

export function getGuildBetEvent(betId: string): GuildBetEvent | undefined {
  const e = guildBetStore.get(betId);
  if (!e) return undefined;
  return {
    ...e,
    options: [...e.options],
    bets: Object.fromEntries(
      Object.entries(e.bets).map(([k, v]) => [k, { ...v }]),
    ),
  };
}

export function getGuildBetEvents(guildId: string): GuildBetEvent[] {
  return [...guildBetStore.values()]
    .filter((e) => e.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((e) => getGuildBetEvent(e.id)!);
}

export function upsertGuildBetEvent(entry: GuildBetEvent): void {
  guildBetStore.set(entry.id, {
    ...entry,
    options: [...entry.options],
    bets: Object.fromEntries(
      Object.entries(entry.bets).map(([k, v]) => [k, { ...v }]),
    ),
  });
  persistState();
}

// --- サーバー別 TTS（VC 読み上げ）設定 ---
const ttsConfigStore = new Map<string, GuildTtsConfig>();

export function getDefaultGuildTtsConfig(guildId: string): GuildTtsConfig {
  return {
    guildId,
    engine: "local",
    voice: "Kore",
    speed: 1.0,
    readJoinLeave: true,
    readAuthorName: false,
    maxLength: 120,
    dictionary: {},
  };
}

export function getGuildTtsConfig(guildId: string): GuildTtsConfig {
  const existing = ttsConfigStore.get(guildId);
  if (!existing) return getDefaultGuildTtsConfig(guildId);
  return {
    ...existing,
    dictionary: { ...existing.dictionary },
  };
}

export function updateGuildTtsConfig(
  guildId: string,
  patch: Partial<Omit<GuildTtsConfig, "guildId" | "dictionary">>,
): GuildTtsConfig {
  const current = getGuildTtsConfig(guildId);
  const next: GuildTtsConfig = {
    ...current,
    ...patch,
    guildId,
    speed: Math.min(2.0, Math.max(0.5, Number(patch.speed ?? current.speed) || 1.0)),
    maxLength: Math.min(300, Math.max(20, Math.round(Number(patch.maxLength ?? current.maxLength) || 120))),
    dictionary: { ...current.dictionary },
  };
  ttsConfigStore.set(guildId, next);
  persistState();
  return getGuildTtsConfig(guildId);
}

export function setGuildTtsDictionaryWord(
  guildId: string,
  word: string,
  reading: string,
): GuildTtsConfig {
  const key = word.trim();
  const val = reading.trim();
  const current = getGuildTtsConfig(guildId);
  if (key && val) {
    current.dictionary[key] = val;
    ttsConfigStore.set(guildId, current);
    persistState();
  }
  return getGuildTtsConfig(guildId);
}

export function removeGuildTtsDictionaryWord(
  guildId: string,
  word: string,
): boolean {
  const key = word.trim();
  const current = ttsConfigStore.get(guildId);
  if (!current || !(key in current.dictionary)) return false;
  delete current.dictionary[key];
  persistState();
  return true;
}

registerStateSlice({
  serialize: () => ({
    recruitTemplates: [...recruitTemplateStore.values()],
    vcStatsMonthly: Object.fromEntries(vcStatsMonthlyStore),
    threadKeeperConfigs: Object.fromEntries(threadKeeperStore),
    ttsConfigs: Object.fromEntries(ttsConfigStore),
    guildBets: Object.fromEntries(guildBetStore),
    blueskyWatches: [...blueskyWatchStore.values()],
    webDiffWatches: [...webDiffWatchStore.values()],
    guildAutomationRules: [...automationRuleStore.values()],
    guildIntroStats: Object.fromEntries(guildIntroStatsStore),
    guildThanksMonthly: Object.fromEntries(guildThanksMonthlyStore),
    guildUserVcJingles: Object.fromEntries(guildUserVcJingleStore),
    guildMusicPlaylists: [...guildMusicPlaylistStore.values()],
    guildMusicTrackStats: Object.fromEntries(
      [...guildMusicTrackStatsStore.entries()].map(([gid, map]) => [
        gid,
        Object.fromEntries(map),
      ]),
    ),
    guildDisabledCommands: getAllGuildDisabledCommands(),
    externalWebhooks: getAllExternalWebhooks(),
    guildVcAccessLogs: Object.fromEntries(guildVcAccessLogsStore),
  }),
  hydrate: (parsed) => {
    if (Array.isArray(parsed.recruitTemplates)) {
      for (const t of parsed.recruitTemplates) {
        if (t && typeof t.id === "string" && typeof t.guildId === "string") {
          recruitTemplateStore.set(t.id, { ...t });
        }
      }
    }
    if (parsed.vcStatsMonthly && typeof parsed.vcStatsMonthly === "object") {
      for (const [k, v] of Object.entries(parsed.vcStatsMonthly)) {
        if (v && typeof v.guildId === "string" && typeof v.month === "string") {
          vcStatsMonthlyStore.set(k, {
            guildId: v.guildId,
            month: v.month,
            totalRoomSeconds:
              typeof v.totalRoomSeconds === "number" && Number.isFinite(v.totalRoomSeconds)
                ? v.totalRoomSeconds
                : undefined,
            totalRoomSessions:
              typeof v.totalRoomSessions === "number" && Number.isFinite(v.totalRoomSessions)
                ? v.totalRoomSessions
                : undefined,
            users: { ...(v.users ?? {}) },
            pairs: { ...(v.pairs ?? {}) },
            byHour: { ...(v.byHour ?? {}) },
            byDowHour: { ...(v.byDowHour ?? {}) },
          });
        }
      }
    }
    if (
      parsed.threadKeeperConfigs &&
      typeof parsed.threadKeeperConfigs === "object"
    ) {
      for (const [gid, cfg] of Object.entries(parsed.threadKeeperConfigs)) {
        if (cfg && typeof cfg.guildId === "string") {
          threadKeeperStore.set(gid, {
            guildId: cfg.guildId,
            keptThreadIds: Array.isArray(cfg.keptThreadIds)
              ? [...cfg.keptThreadIds]
              : [],
            autoCloseChannelHours: { ...(cfg.autoCloseChannelHours ?? {}) },
          });
        }
      }
    }
    if (parsed.ttsConfigs && typeof parsed.ttsConfigs === "object") {
      for (const [gid, cfg] of Object.entries(parsed.ttsConfigs)) {
        if (cfg && typeof cfg.guildId === "string") {
          const base = getDefaultGuildTtsConfig(gid);
          ttsConfigStore.set(gid, {
            ...base,
            engine:
              cfg.engine === "gemini" ||
              cfg.engine === "voicevox" ||
              cfg.engine === "local"
                ? cfg.engine
                : "local",
            voice: typeof cfg.voice === "string" && cfg.voice ? cfg.voice : base.voice,
            speed:
              typeof cfg.speed === "number" && Number.isFinite(cfg.speed)
                ? Math.min(2.0, Math.max(0.5, cfg.speed))
                : base.speed,
            readJoinLeave:
              typeof cfg.readJoinLeave === "boolean"
                ? cfg.readJoinLeave
                : base.readJoinLeave,
            readAuthorName:
              typeof cfg.readAuthorName === "boolean"
                ? cfg.readAuthorName
                : base.readAuthorName,
            maxLength:
              typeof cfg.maxLength === "number" && Number.isFinite(cfg.maxLength)
                ? Math.min(300, Math.max(20, Math.round(cfg.maxLength)))
                : base.maxLength,
            dictionary:
              cfg.dictionary && typeof cfg.dictionary === "object"
                ? { ...cfg.dictionary }
                : {},
          });
        }
      }
    }
    if (parsed.guildBets && typeof parsed.guildBets === "object") {
      for (const [id, b] of Object.entries(parsed.guildBets)) {
        if (b && typeof b.id === "string" && typeof b.guildId === "string" && Array.isArray(b.options)) {
          guildBetStore.set(id, {
            ...b,
            options: [...b.options],
            bets: b.bets && typeof b.bets === "object" ? { ...b.bets } : {},
          });
        }
      }
    }
    if (Array.isArray(parsed.blueskyWatches)) {
      for (const w of parsed.blueskyWatches) {
        if (w && typeof w.id === "string" && typeof w.channelId === "string" && typeof w.handle === "string") {
          blueskyWatchStore.set(w.id, {
            ...w,
            keywords: Array.isArray(w.keywords) ? [...w.keywords] : [],
            excludeReposts: typeof w.excludeReposts === "boolean" ? w.excludeReposts : true,
            seenPostUris: Array.isArray(w.seenPostUris) ? w.seenPostUris.slice(-30) : [],
          });
        }
      }
    }
    if (Array.isArray(parsed.webDiffWatches)) {
      for (const w of parsed.webDiffWatches) {
        if (w && typeof w.id === "string" && typeof w.channelId === "string" && typeof w.url === "string") {
          webDiffWatchStore.set(w.id, {
            ...w,
            keywords: Array.isArray(w.keywords) ? [...w.keywords] : [],
            lastMatchedKeywords: Array.isArray(w.lastMatchedKeywords)
              ? [...w.lastMatchedKeywords]
              : undefined,
          });
        }
      }
    }
    if (Array.isArray(parsed.guildAutomationRules)) {
      for (const r of parsed.guildAutomationRules) {
        if (r && typeof r.id === "string" && typeof r.guildId === "string" && typeof r.name === "string") {
          automationRuleStore.set(r.id, {
            ...r,
            enabled: typeof r.enabled === "boolean" ? r.enabled : true,
            cooldownSec: typeof r.cooldownSec === "number" ? r.cooldownSec : 60,
            hitCount: typeof r.hitCount === "number" ? r.hitCount : 0,
          });
        }
      }
    }
    if (parsed.guildIntroStats && typeof parsed.guildIntroStats === "object") {
      for (const [gid, users] of Object.entries(parsed.guildIntroStats)) {
        if (!users || typeof users !== "object") continue;
        const clean: Record<string, GuildIntroStatsEntry> = {};
        for (const [uid, e] of Object.entries(users)) {
          if (e && typeof e.userId === "string") {
            clean[uid] = {
              userId: e.userId,
              userName: typeof e.userName === "string" ? e.userName : uid,
              introCorrect: Number(e.introCorrect) || 0,
              anisonCorrect: Number(e.anisonCorrect) || 0,
              totalCorrect: Number(e.totalCorrect) || 0,
              updatedAt: Number(e.updatedAt) || Date.now(),
            };
          }
        }
        if (Object.keys(clean).length > 0) {
          guildIntroStatsStore.set(gid, clean);
        }
      }
    }
    if (parsed.guildThanksMonthly && typeof parsed.guildThanksMonthly === "object") {
      for (const [k, b] of Object.entries(parsed.guildThanksMonthly)) {
        if (b && typeof b.guildId === "string" && typeof b.month === "string") {
          guildThanksMonthlyStore.set(k, {
            guildId: b.guildId,
            month: b.month,
            totalThanks: Number(b.totalThanks) || 0,
            users: b.users && typeof b.users === "object" ? { ...b.users } : {},
          });
        }
      }
    }
    if (
      parsed.guildUserVcJingles &&
      typeof parsed.guildUserVcJingles === "object"
    ) {
      for (const [k, j] of Object.entries(parsed.guildUserVcJingles)) {
        if (
          j &&
          typeof j.guildId === "string" &&
          typeof j.userId === "string" &&
          typeof j.sfxId === "string"
        ) {
          guildUserVcJingleStore.set(k, {
            guildId: j.guildId,
            userId: j.userId,
            sfxId: j.sfxId,
            enabled: Boolean(j.enabled),
            unlockedSfxIds: Array.isArray(j.unlockedSfxIds)
              ? j.unlockedSfxIds.filter((x): x is string => typeof x === "string")
              : [],
            updatedAt: Number(j.updatedAt) || Date.now(),
          });
        }
      }
    }
    if (Array.isArray(parsed.guildMusicPlaylists)) {
      for (const p of parsed.guildMusicPlaylists) {
        if (
          p &&
          typeof p.id === "string" &&
          typeof p.guildId === "string" &&
          typeof p.name === "string"
        ) {
          guildMusicPlaylistStore.set(p.id, {
            id: p.id,
            guildId: p.guildId,
            name: p.name,
            queries: Array.isArray(p.queries)
              ? p.queries.filter((q): q is string => typeof q === "string" && q.trim().length > 0)
              : [],
            createdAt: Number(p.createdAt) || Date.now(),
            updatedAt: Number(p.updatedAt) || Date.now(),
          });
        }
      }
    }
    if (
      parsed.guildMusicTrackStats &&
      typeof parsed.guildMusicTrackStats === "object"
    ) {
      for (const [gid, obj] of Object.entries(parsed.guildMusicTrackStats)) {
        if (!obj || typeof obj !== "object") continue;
        const gMap = new Map<string, GuildMusicTrackStatEntry>();
        for (const [k, item] of Object.entries(obj)) {
          if (item && typeof item.title === "string" && typeof item.query === "string") {
            gMap.set(k, {
              key: typeof item.key === "string" ? item.key : k,
              title: item.title,
              artist: typeof item.artist === "string" ? item.artist : "",
              query: item.query,
              url: typeof item.url === "string" ? item.url : undefined,
              thumbnail:
                typeof item.thumbnail === "string" ? item.thumbnail : undefined,
              durationSec: Number(item.durationSec) || 0,
              playCount: Number(item.playCount) || 0,
              favorite: Boolean(item.favorite),
              lastPlayedAt: Number(item.lastPlayedAt) || Date.now(),
            });
          }
        }
        if (gMap.size > 0) guildMusicTrackStatsStore.set(gid, gMap);
      }
    }
    if (
      parsed.guildDisabledCommands &&
      typeof parsed.guildDisabledCommands === "object"
    ) {
      for (const [gid, list] of Object.entries(parsed.guildDisabledCommands)) {
        if (!Array.isArray(list)) continue;
        const clean = list
          .filter((x): x is string => typeof x === "string")
          .map((x) => x.trim().toLowerCase())
          .filter((x) => x && !PROTECTED_GUILD_COMMANDS.has(x));
        if (clean.length > 0) {
          guildDisabledCommandsStore.set(gid, new Set(clean));
        }
      }
    }
    if (Array.isArray(parsed.externalWebhooks)) {
      const validFormats = new Set<ExternalWebhookFormat>([
        "generic",
        "slack",
        "discord",
      ]);
      const validEvents = new Set<ExternalWebhookEventKind>([
        "anomaly",
        "budget",
        "monitor",
        "error",
        "breaker",
        "test",
      ]);
      for (const w of parsed.externalWebhooks) {
        if (
          w &&
          typeof w.id === "string" &&
          typeof w.name === "string" &&
          typeof w.url === "string"
        ) {
          const events = Array.isArray(w.events)
            ? w.events.filter((e): e is ExternalWebhookEventKind =>
                validEvents.has(e as ExternalWebhookEventKind),
              )
            : [];
          externalWebhookStore.set(w.id, {
            id: w.id,
            name: w.name,
            url: w.url,
            format: validFormats.has(w.format) ? w.format : "generic",
            enabled: w.enabled !== false,
            events:
              events.length > 0
                ? events
                : ["anomaly", "budget", "monitor", "error", "breaker"],
            secret:
              typeof w.secret === "string" && w.secret.trim()
                ? w.secret.trim()
                : undefined,
            createdAt: Number(w.createdAt) || Date.now(),
            lastSentAt:
              typeof w.lastSentAt === "number" ? w.lastSentAt : undefined,
            lastStatus:
              typeof w.lastStatus === "number" ? w.lastStatus : undefined,
            lastError:
              typeof w.lastError === "string" ? w.lastError : undefined,
            sentCount: Number(w.sentCount) || 0,
            errorCount: Number(w.errorCount) || 0,
          });
        }
      }
    }
    if (
      parsed.guildVcAccessLogs &&
      typeof parsed.guildVcAccessLogs === "object"
    ) {
      for (const [gid, arr] of Object.entries(parsed.guildVcAccessLogs)) {
        if (!Array.isArray(arr)) continue;
        const clean: VcAccessLogEntry[] = [];
        for (const item of arr) {
          if (
            item &&
            typeof item.userId === "string" &&
            typeof item.channelId === "string" &&
            (item.action === "join" ||
              item.action === "leave" ||
              item.action === "move")
          ) {
            clean.push({
              ts: Number(item.ts) || Date.now(),
              guildId: gid,
              userId: item.userId,
              userName:
                typeof item.userName === "string"
                  ? item.userName
                  : item.userId,
              action: item.action,
              channelId: item.channelId,
              channelName:
                typeof item.channelName === "string"
                  ? item.channelName
                  : item.channelId,
              fromChannelId:
                typeof item.fromChannelId === "string"
                  ? item.fromChannelId
                  : undefined,
              fromChannelName:
                typeof item.fromChannelName === "string"
                  ? item.fromChannelName
                  : undefined,
              durationSec:
                typeof item.durationSec === "number" &&
                Number.isFinite(item.durationSec) &&
                item.durationSec >= 0
                  ? item.durationSec
                  : undefined,
            });
          }
        }
        if (clean.length > 0) {
          guildVcAccessLogsStore.set(
            gid,
            clean.slice(0, MAX_VC_ACCESS_LOGS_PER_GUILD),
          );
        }
      }
    }
  },
});
