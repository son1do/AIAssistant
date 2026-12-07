import { persistState, registerStateSlice } from "./persistence.js";
import type {
  BotPresenceConfig,
  ChannelStickyConfig,
  GuildAuditLogConfig,
  GuildAutoModConfig,
  GuildBirthdayConfig,
  GuildBirthdayEntry,
  GuildCoinUserEntry,
  GuildDailyActivityBucket,
  GuildEventEntry,
  GuildPetAccessory,
  GuildPetAdventureCourse,
  GuildPetAdventureState,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetFrame,
  GuildPetHallOfFameEntry,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
  GuildPetState,
  GuildQuoteConfig,
  GuildQuoteEntry,
  GuildRankConfig,
  GuildRecapConfig,
  GuildSuggestConfig,
  GuildSuggestionEntry,
  GuildSuggestStatus,
  GuildTempVcConfig,
  GuildTicketConfig,
  GuildUserXpEntry,
  GuildWelcomeConfig,
  SchedulePollEntry,
} from "./types.js";

// --- サーバー名言集（⭐ リアクションクリップ） ---
const guildQuotesStore = new Map<string, GuildQuoteEntry[]>();
const guildQuoteConfigStore = new Map<string, GuildQuoteConfig>();
const DEFAULT_QUOTE_THRESHOLD = 2;
const MAX_QUOTES_PER_GUILD = 100;

export function getGuildQuoteThreshold(scopeId: string): number {
  return guildQuoteConfigStore.get(scopeId)?.threshold ?? DEFAULT_QUOTE_THRESHOLD;
}

export function setGuildQuoteThreshold(scopeId: string, threshold: number): void {
  const clamped = Math.max(1, Math.min(20, Math.floor(threshold)));
  guildQuoteConfigStore.set(scopeId, { threshold: clamped });
  persistState();
}

export function getGuildQuotes(scopeId: string): GuildQuoteEntry[] {
  return [...(guildQuotesStore.get(scopeId) ?? [])];
}

export function upsertGuildQuote(
  scopeId: string,
  entry: GuildQuoteEntry,
): { added: boolean; entry: GuildQuoteEntry } {
  const list = [...(guildQuotesStore.get(scopeId) ?? [])];
  const existingIdx = list.findIndex((q) => q.messageId === entry.messageId);
  if (existingIdx >= 0) {
    const updated: GuildQuoteEntry = {
      ...list[existingIdx],
      stars: Math.max(list[existingIdx].stars, entry.stars),
    };
    list[existingIdx] = updated;
    guildQuotesStore.set(scopeId, list);
    persistState();
    return { added: false, entry: updated };
  }

  list.unshift(entry);
  if (list.length > MAX_QUOTES_PER_GUILD) {
    list.length = MAX_QUOTES_PER_GUILD;
  }
  guildQuotesStore.set(scopeId, list);
  persistState();
  return { added: true, entry };
}

export function removeGuildQuote(
  scopeId: string,
  id: string,
): GuildQuoteEntry | null {
  const list = guildQuotesStore.get(scopeId);
  if (!list) return null;
  const idx = list.findIndex((q) => q.id === id);
  if (idx === -1) return null;
  const [removed] = list.splice(idx, 1);
  if (list.length === 0) {
    guildQuotesStore.delete(scopeId);
  } else {
    guildQuotesStore.set(scopeId, list);
  }
  persistState();
  return removed;
}

export function clearGuildQuotesForTest(scopeId: string): void {
  const changed =
    guildQuotesStore.delete(scopeId) || guildQuoteConfigStore.delete(scopeId);
  if (changed) persistState();
}


// --- 調整さん風・日程調整 ---
const schedulePollStore = new Map<string, SchedulePollEntry>();
const MAX_SCHEDULE_POLLS = 50;

export function getSchedulePoll(id: string): SchedulePollEntry | undefined {
  return schedulePollStore.get(id);
}

export function saveSchedulePoll(entry: SchedulePollEntry): void {
  schedulePollStore.set(entry.id, entry);
  while (schedulePollStore.size > MAX_SCHEDULE_POLLS) {
    const oldestKey = schedulePollStore.keys().next().value;
    if (!oldestKey) break;
    schedulePollStore.delete(oldestKey);
  }
  persistState();
}

export function deleteSchedulePollForTest(id: string): void {
  if (schedulePollStore.delete(id)) {
    persistState();
  }
}


// --- イベント出欠管理＆前日リマインド ---
const guildEventStore = new Map<string, GuildEventEntry>();
const MAX_GUILD_EVENTS = 50;

export function getAllGuildEvents(): GuildEventEntry[] {
  return [...guildEventStore.values()].sort((a, b) => a.eventAt - b.eventAt);
}

export function getGuildEvent(id: string): GuildEventEntry | undefined {
  return guildEventStore.get(id);
}

export function saveGuildEvent(entry: GuildEventEntry): void {
  guildEventStore.set(entry.id, entry);
  while (guildEventStore.size > MAX_GUILD_EVENTS) {
    const oldestKey = guildEventStore.keys().next().value;
    if (!oldestKey) break;
    guildEventStore.delete(oldestKey);
  }
  persistState();
}

export function removeGuildEvent(id: string): GuildEventEntry | null {
  const existing = guildEventStore.get(id);
  if (!existing) return null;
  guildEventStore.delete(id);
  persistState();
  return existing;
}


// --- サーバー別メッセージ監査ログ (/audit) ---
const guildAuditLogStore = new Map<string, GuildAuditLogConfig>();

export function getGuildAuditLogConfig(
  guildId: string,
): GuildAuditLogConfig | undefined {
  return guildAuditLogStore.get(guildId);
}

export function setGuildAuditLogConfig(cfg: GuildAuditLogConfig): void {
  guildAuditLogStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildAuditLogConfig(guildId: string): boolean {
  const deleted = guildAuditLogStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

// --- サーバー別 簡易 AutoMod (/automod) ---
const guildAutoModStore = new Map<string, GuildAutoModConfig>();

export function getGuildAutoModConfig(
  guildId: string,
): GuildAutoModConfig | undefined {
  return guildAutoModStore.get(guildId);
}

export function setGuildAutoModConfig(cfg: GuildAutoModConfig): void {
  guildAutoModStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildAutoModConfig(guildId: string): boolean {
  const deleted = guildAutoModStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

// --- サーバー別 一時ボイスチャンネル自動作成 (/tempvc) ---
const guildTempVcStore = new Map<string, GuildTempVcConfig>();
const trackedTempVcChannels = new Set<string>();

export function getGuildTempVcConfig(
  guildId: string,
): GuildTempVcConfig | undefined {
  return guildTempVcStore.get(guildId);
}

export function setGuildTempVcConfig(cfg: GuildTempVcConfig): void {
  guildTempVcStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildTempVcConfig(guildId: string): boolean {
  const deleted = guildTempVcStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

export function addTrackedTempVc(channelId: string): void {
  if (!trackedTempVcChannels.has(channelId)) {
    trackedTempVcChannels.add(channelId);
    persistState();
  }
}

export function removeTrackedTempVc(channelId: string): boolean {
  const deleted = trackedTempVcChannels.delete(channelId);
  if (deleted) persistState();
  return deleted;
}

export function isTrackedTempVc(channelId: string): boolean {
  return trackedTempVcChannels.has(channelId);
}

export function getAllTrackedTempVcs(): string[] {
  return [...trackedTempVcChannels];
}


// --- サーバー別 誕生日登録＆当日お祝い (/birthday) ---
const guildBirthdayStore = new Map<string, Record<string, GuildBirthdayEntry>>();
const guildBirthdayConfigStore = new Map<string, GuildBirthdayConfig>();

export function getGuildBirthdays(guildId: string): GuildBirthdayEntry[] {
  const map = guildBirthdayStore.get(guildId);
  if (!map) return [];
  return Object.values(map);
}

export function setGuildBirthday(
  guildId: string,
  entry: GuildBirthdayEntry,
): void {
  const map = { ...(guildBirthdayStore.get(guildId) ?? {}) };
  map[entry.userId] = entry;
  guildBirthdayStore.set(guildId, map);
  persistState();
}

export function removeGuildBirthday(guildId: string, userId: string): boolean {
  const map = guildBirthdayStore.get(guildId);
  if (!map || !map[userId]) return false;
  const next = { ...map };
  delete next[userId];
  if (Object.keys(next).length === 0) {
    guildBirthdayStore.delete(guildId);
  } else {
    guildBirthdayStore.set(guildId, next);
  }
  persistState();
  return true;
}

export function getGuildBirthdayConfig(
  guildId: string,
): GuildBirthdayConfig | undefined {
  return guildBirthdayConfigStore.get(guildId);
}

export function setGuildBirthdayConfig(cfg: GuildBirthdayConfig): void {
  guildBirthdayConfigStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildBirthdayConfig(guildId: string): boolean {
  const deleted = guildBirthdayConfigStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

export function getAllGuildBirthdayConfigs(): GuildBirthdayConfig[] {
  return [...guildBirthdayConfigStore.values()];
}

// --- サーバー別 問い合わせ・目安箱チケット (/ticket) ---
const guildTicketConfigStore = new Map<string, GuildTicketConfig>();

export function getGuildTicketConfig(
  guildId: string,
): GuildTicketConfig | undefined {
  return guildTicketConfigStore.get(guildId);
}

export function setGuildTicketConfig(cfg: GuildTicketConfig): void {
  guildTicketConfigStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildTicketConfig(guildId: string): boolean {
  const deleted = guildTicketConfigStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

export function incrementGuildTicketCounter(guildId: string): number {
  const prev = guildTicketConfigStore.get(guildId);
  const nextCounter = (prev?.counter ?? 0) + 1;
  guildTicketConfigStore.set(guildId, {
    guildId,
    supportRoleId: prev?.supportRoleId,
    logChannelId: prev?.logChannelId,
    counter: nextCounter,
    updatedAt: Date.now(),
  });
  persistState();
  return nextCounter;
}


// --- サーバー別 月間ハイライト新聞 (/recap) ---
const guildRecapConfigStore = new Map<string, GuildRecapConfig>();

export function getGuildRecapConfig(
  guildId: string,
): GuildRecapConfig | undefined {
  return guildRecapConfigStore.get(guildId);
}

export function setGuildRecapConfig(cfg: GuildRecapConfig): void {
  guildRecapConfigStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildRecapConfig(guildId: string): boolean {
  const deleted = guildRecapConfigStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

export function getAllGuildRecapConfigs(): GuildRecapConfig[] {
  return [...guildRecapConfigStore.values()];
}

// --- サーバー内レベル・XP＆称号 (/rank) ---
const guildUserXpStore = new Map<string, Record<string, GuildUserXpEntry>>();
const guildRankConfigStore = new Map<string, GuildRankConfig>();

export function getGuildUserXp(
  guildId: string,
  userId: string,
): GuildUserXpEntry | undefined {
  return guildUserXpStore.get(guildId)?.[userId];
}

export function getAllGuildUserXp(guildId: string): GuildUserXpEntry[] {
  const map = guildUserXpStore.get(guildId);
  if (!map) return [];
  return Object.values(map).sort(
    (a, b) => b.xp - a.xp || b.updatedAt - a.updatedAt,
  );
}

export function setGuildUserXp(guildId: string, entry: GuildUserXpEntry): void {
  const map = { ...(guildUserXpStore.get(guildId) ?? {}) };
  map[entry.userId] = entry;
  guildUserXpStore.set(guildId, map);
  persistState();
}

export function clearGuildUserXpForTest(guildId: string): void {
  if (guildUserXpStore.delete(guildId)) {
    persistState();
  }
}

export function getGuildRankConfig(guildId: string): GuildRankConfig {
  return (
    guildRankConfigStore.get(guildId) ?? {
      guildId,
      notifyLevelUp: false,
      roleRewards: {},
      updatedAt: 0,
    }
  );
}

export function setGuildRankConfig(cfg: GuildRankConfig): void {
  guildRankConfigStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildRankConfig(guildId: string): boolean {
  const deleted = guildRankConfigStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}


// --- チャンネル別 スティッキーメッセージ (/sticky) ---
const stickyMessageStore = new Map<string, ChannelStickyConfig>();

export function getChannelSticky(
  channelId: string,
): ChannelStickyConfig | undefined {
  return stickyMessageStore.get(channelId);
}

export function setChannelSticky(cfg: ChannelStickyConfig): void {
  stickyMessageStore.set(cfg.channelId, cfg);
  persistState();
}

export function removeChannelSticky(channelId: string): ChannelStickyConfig | undefined {
  const existing = stickyMessageStore.get(channelId);
  if (!existing) return undefined;
  stickyMessageStore.delete(channelId);
  persistState();
  return existing;
}

// --- サーバー別 ウェルカム＆退出メッセージ (/welcome) ---
const guildWelcomeStore = new Map<string, GuildWelcomeConfig>();

export function getGuildWelcomeConfig(
  guildId: string,
): GuildWelcomeConfig | undefined {
  return guildWelcomeStore.get(guildId);
}

export function setGuildWelcomeConfig(cfg: GuildWelcomeConfig): void {
  guildWelcomeStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildWelcomeConfig(guildId: string): boolean {
  const deleted = guildWelcomeStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

// --- Bot プレゼンス（プレイ中・ステータス表示）設定 (/admin presence) ---
let botPresenceConfig: BotPresenceConfig = {
  mode: "auto",
  updatedAt: 0,
};

export function getBotPresenceConfig(): BotPresenceConfig {
  return { ...botPresenceConfig };
}

export function setBotPresenceConfig(cfg: BotPresenceConfig): void {
  botPresenceConfig = { ...cfg };
  persistState();
}

// --- サーバー別 日次アクティビティ統計 (/stats) ---
const MAX_ACTIVITY_DAYS_RETAINED = 60;
const guildActivityDailyStore = new Map<
  string,
  Record<string, GuildDailyActivityBucket>
>();

function formatLocalDateKeyForStats(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function pruneOldGuildActivityDays(
  byDate: Record<string, GuildDailyActivityBucket>,
  now: Date,
): void {
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - (MAX_ACTIVITY_DAYS_RETAINED - 1));
  const cutoffKey = formatLocalDateKeyForStats(cutoff);
  for (const dateKey of Object.keys(byDate)) {
    if (dateKey < cutoffKey) {
      delete byDate[dateKey];
    }
  }
}

export function recordGuildMessageActivity(
  guildId: string,
  channelId: string,
  userId: string,
  userName: string,
  now: Date = new Date(),
): void {
  const dateKey = formatLocalDateKeyForStats(now);
  const hourKey = String(now.getHours()).padStart(2, "0");
  const byDate = guildActivityDailyStore.get(guildId) ?? {};
  const bucket: GuildDailyActivityBucket = byDate[dateKey] ?? {
    messages: 0,
    byChannel: {},
    byHour: {},
    byUser: {},
  };

  bucket.messages += 1;
  bucket.byChannel[channelId] = (bucket.byChannel[channelId] ?? 0) + 1;
  bucket.byHour[hourKey] = (bucket.byHour[hourKey] ?? 0) + 1;
  const prevUser = bucket.byUser[userId];
  bucket.byUser[userId] = {
    name: userName || prevUser?.name || userId,
    count: (prevUser?.count ?? 0) + 1,
  };

  byDate[dateKey] = bucket;
  pruneOldGuildActivityDays(byDate, now);
  guildActivityDailyStore.set(guildId, byDate);
  persistState();
}

export function getGuildActivityDaily(
  guildId: string,
): Record<string, GuildDailyActivityBucket> {
  const byDate = guildActivityDailyStore.get(guildId);
  if (!byDate) return {};
  const copy: Record<string, GuildDailyActivityBucket> = {};
  for (const [dateKey, b] of Object.entries(byDate)) {
    copy[dateKey] = {
      messages: b.messages,
      byChannel: { ...b.byChannel },
      byHour: { ...b.byHour },
      byUser: Object.fromEntries(
        Object.entries(b.byUser).map(([uid, u]) => [uid, { ...u }]),
      ),
    };
  }
  return copy;
}

export function clearGuildActivityDaily(guildId: string): void {
  if (guildActivityDailyStore.delete(guildId)) {
    persistState();
  }
}

// --- サーバー共有ペット (/pet) ---
const guildPetStore = new Map<string, GuildPetState>();

export function getGuildPet(guildId: string): GuildPetState | undefined {
  const pet = guildPetStore.get(guildId);
  if (!pet) return undefined;
  return {
    ...pet,
    activeAdventure: pet.activeAdventure ? { ...pet.activeAdventure } : undefined,
    souvenirs: pet.souvenirs ? { ...pet.souvenirs } : {},
    unlockedRooms: pet.unlockedRooms ? [...pet.unlockedRooms] : [],
    unlockedAccessories: pet.unlockedAccessories
      ? [...pet.unlockedAccessories]
      : [],
    lastGiftDateByUser: pet.lastGiftDateByUser
      ? { ...pet.lastGiftDateByUser }
      : {},
    celebratedMilestones: pet.celebratedMilestones
      ? [...pet.celebratedMilestones]
      : [],
    careCounts: Object.fromEntries(
      Object.entries(pet.careCounts).map(([uid, entry]) => [uid, { ...entry }]),
    ),
  };
}

export function setGuildPet(pet: GuildPetState): void {
  guildPetStore.set(pet.guildId, {
    ...pet,
    activeAdventure: pet.activeAdventure ? { ...pet.activeAdventure } : undefined,
    souvenirs: pet.souvenirs ? { ...pet.souvenirs } : {},
    unlockedRooms: pet.unlockedRooms ? [...pet.unlockedRooms] : [],
    unlockedAccessories: pet.unlockedAccessories
      ? [...pet.unlockedAccessories]
      : [],
    lastGiftDateByUser: pet.lastGiftDateByUser
      ? { ...pet.lastGiftDateByUser }
      : {},
    celebratedMilestones: pet.celebratedMilestones
      ? [...pet.celebratedMilestones]
      : [],
    careCounts: Object.fromEntries(
      Object.entries(pet.careCounts).map(([uid, entry]) => [uid, { ...entry }]),
    ),
  });
  persistState();
}

export function removeGuildPet(guildId: string): boolean {
  const deleted = guildPetStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

// --- サーバー共有ペット 殿堂入りギャラリー (/pet gallery) ---
const guildPetHallOfFameStore = new Map<string, GuildPetHallOfFameEntry[]>();

export function getGuildPetHallOfFame(
  guildId: string,
): GuildPetHallOfFameEntry[] {
  return (guildPetHallOfFameStore.get(guildId) ?? []).map((e) => ({ ...e }));
}

export function addGuildPetHallOfFame(
  guildId: string,
  entry: GuildPetHallOfFameEntry,
): void {
  const list = [...(guildPetHallOfFameStore.get(guildId) ?? []), { ...entry }];
  guildPetHallOfFameStore.set(guildId, list);
  persistState();
}

export function clearGuildPetHallOfFame(guildId: string): void {
  if (guildPetHallOfFameStore.delete(guildId)) {
    persistState();
  }
}

// --- サーバー内通貨＆ガチャ (/coin / /gacha) ---
const guildCoinStore = new Map<string, Record<string, GuildCoinUserEntry>>();

function cloneCoinEntry(e: GuildCoinUserEntry): GuildCoinUserEntry {
  return {
    ...e,
    balance: Number.isFinite(e.balance) ? e.balance : 0,
    totalEarned: Number.isFinite(e.totalEarned) ? e.totalEarned : 0,
    dailyStreak: Number.isFinite(e.dailyStreak) ? e.dailyStreak : 0,
    ownedTitles: Array.isArray(e.ownedTitles) ? [...e.ownedTitles] : [],
    gachaPulls: Number.isFinite(e.gachaPulls) ? e.gachaPulls : 0,
    collection:
      e.collection && typeof e.collection === "object"
        ? { ...e.collection }
        : {},
  };
}

export function getGuildCoinUser(
  guildId: string,
  userId: string,
): GuildCoinUserEntry | undefined {
  const entry = guildCoinStore.get(guildId)?.[userId];
  return entry ? cloneCoinEntry(entry) : undefined;
}

export function getGuildCoinUsers(guildId: string): GuildCoinUserEntry[] {
  const map = guildCoinStore.get(guildId);
  if (!map) return [];
  return Object.values(map).map(cloneCoinEntry);
}

export function upsertGuildCoinUser(
  guildId: string,
  entry: GuildCoinUserEntry,
): void {
  const map = guildCoinStore.get(guildId) ?? {};
  map[entry.userId] = cloneCoinEntry(entry);
  guildCoinStore.set(guildId, map);
  persistState();
}

export function addGuildCoins(
  guildId: string,
  userId: string,
  userName: string,
  delta: number,
  now = Date.now(),
): GuildCoinUserEntry {
  const existing = getGuildCoinUser(guildId, userId) ?? {
    userId,
    userName,
    balance: 0,
    totalEarned: 0,
    dailyStreak: 0,
    ownedTitles: [],
    gachaPulls: 0,
    collection: {},
    updatedAt: now,
  };
  const nextBalance = Math.max(0, existing.balance + Math.floor(delta));
  const nextEarned =
    delta > 0 ? existing.totalEarned + Math.floor(delta) : existing.totalEarned;
  const updated: GuildCoinUserEntry = {
    ...existing,
    userName: userName || existing.userName,
    balance: nextBalance,
    totalEarned: nextEarned,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);
  return updated;
}

export function clearGuildCoins(guildId: string): void {
  if (guildCoinStore.delete(guildId)) {
    persistState();
  }
}

// --- 意見箱・匿名目安箱 (/suggest) ---
const guildSuggestConfigStore = new Map<string, GuildSuggestConfig>();
const guildSuggestionStore = new Map<string, GuildSuggestionEntry>();

export function getGuildSuggestConfig(
  guildId: string,
): GuildSuggestConfig | undefined {
  const cfg = guildSuggestConfigStore.get(guildId);
  return cfg ? { ...cfg } : undefined;
}

export function setGuildSuggestConfig(cfg: GuildSuggestConfig): void {
  guildSuggestConfigStore.set(cfg.guildId, { ...cfg });
  persistState();
}

export function removeGuildSuggestConfig(guildId: string): boolean {
  const deleted = guildSuggestConfigStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

export function nextGuildSuggestionNumber(guildId: string, channelId: string): number {
  const existing = guildSuggestConfigStore.get(guildId);
  const next = (existing?.counter ?? 0) + 1;
  if (existing) {
    guildSuggestConfigStore.set(guildId, {
      ...existing,
      counter: next,
      updatedAt: Date.now(),
    });
  } else {
    // 既存提案の最大番号から採番
    let maxNum = 0;
    for (const s of guildSuggestionStore.values()) {
      if (s.guildId === guildId && s.number > maxNum) {
        maxNum = s.number;
      }
    }
    return Math.max(next, maxNum + 1);
  }
  persistState();
  return next;
}

function cloneSuggestion(e: GuildSuggestionEntry): GuildSuggestionEntry {
  return {
    ...e,
    upvotes: [...e.upvotes],
    downvotes: [...e.downvotes],
  };
}

export function getGuildSuggestion(id: string): GuildSuggestionEntry | undefined {
  const e = guildSuggestionStore.get(id);
  return e ? cloneSuggestion(e) : undefined;
}

export function getGuildSuggestionsByGuild(
  guildId: string,
): GuildSuggestionEntry[] {
  return [...guildSuggestionStore.values()]
    .filter((s) => s.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(cloneSuggestion);
}

export function upsertGuildSuggestion(entry: GuildSuggestionEntry): void {
  guildSuggestionStore.set(entry.id, cloneSuggestion(entry));
  persistState();
}

export function removeGuildSuggestion(id: string): boolean {
  const deleted = guildSuggestionStore.delete(id);
  if (deleted) persistState();
  return deleted;
}


registerStateSlice({
  serialize: () => ({
    guildQuotes: Object.fromEntries(guildQuotesStore),
    guildQuoteConfigs: Object.fromEntries(guildQuoteConfigStore),
    schedulePolls: Object.fromEntries(schedulePollStore),
    guildEvents: Object.fromEntries(guildEventStore),
    guildAuditLogs: Object.fromEntries(guildAuditLogStore),
    guildAutoMods: Object.fromEntries(guildAutoModStore),
    guildTempVcs: Object.fromEntries(guildTempVcStore),
    tempVcChannels: [...trackedTempVcChannels],
    guildBirthdays: Object.fromEntries(guildBirthdayStore),
    guildBirthdayConfigs: Object.fromEntries(guildBirthdayConfigStore),
    guildTicketConfigs: Object.fromEntries(guildTicketConfigStore),
    guildRecapConfigs: Object.fromEntries(guildRecapConfigStore),
    guildUserXp: Object.fromEntries(guildUserXpStore),
    guildRankConfigs: Object.fromEntries(guildRankConfigStore),
    stickyMessages: Object.fromEntries(stickyMessageStore),
    guildWelcomes: Object.fromEntries(guildWelcomeStore),
    botPresence: botPresenceConfig,
    guildActivityDaily: Object.fromEntries(guildActivityDailyStore),
    guildPets: Object.fromEntries(guildPetStore),
    guildPetHallOfFame: Object.fromEntries(guildPetHallOfFameStore),
    guildCoins: Object.fromEntries(guildCoinStore),
    guildSuggestConfigs: Object.fromEntries(guildSuggestConfigStore),
    guildSuggestions: Object.fromEntries(guildSuggestionStore),
  }),
  hydrate: (parsed) => {
    if (parsed.guildQuotes && typeof parsed.guildQuotes === "object") {
      for (const [scopeId, list] of Object.entries(parsed.guildQuotes)) {
        if (!Array.isArray(list)) continue;
        const valid = list.filter(
          (q): q is GuildQuoteEntry =>
            Boolean(q) &&
            typeof q.id === "string" &&
            typeof q.messageId === "string" &&
            typeof q.channelId === "string" &&
            typeof q.authorId === "string" &&
            typeof q.authorName === "string" &&
            typeof q.content === "string" &&
            typeof q.messageUrl === "string" &&
            typeof q.stars === "number" &&
            typeof q.savedAt === "number",
        );
        if (valid.length > 0) guildQuotesStore.set(scopeId, valid);
      }
    }

    if (
      parsed.guildQuoteConfigs &&
      typeof parsed.guildQuoteConfigs === "object"
    ) {
      for (const [scopeId, c] of Object.entries(parsed.guildQuoteConfigs)) {
        if (c && typeof c.threshold === "number" && c.threshold >= 1) {
          guildQuoteConfigStore.set(scopeId, { threshold: c.threshold });
        }
      }
    }


    if (parsed.schedulePolls && typeof parsed.schedulePolls === "object") {
      for (const [id, p] of Object.entries(parsed.schedulePolls)) {
        if (
          p &&
          typeof p.id === "string" &&
          typeof p.channelId === "string" &&
          typeof p.creatorId === "string" &&
          typeof p.title === "string" &&
          Array.isArray(p.candidates)
        ) {
          schedulePollStore.set(id, {
            ...p,
            responses:
              p.responses && typeof p.responses === "object"
                ? p.responses
                : {},
            closed: Boolean(p.closed),
            createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
          });
        }
      }
    }


    if (parsed.guildEvents && typeof parsed.guildEvents === "object") {
      for (const [id, ev] of Object.entries(parsed.guildEvents)) {
        if (
          ev &&
          typeof ev.id === "string" &&
          typeof ev.channelId === "string" &&
          typeof ev.creatorId === "string" &&
          typeof ev.title === "string" &&
          typeof ev.eventAt === "number"
        ) {
          guildEventStore.set(id, {
            ...ev,
            rsvps: ev.rsvps && typeof ev.rsvps === "object" ? ev.rsvps : {},
            createdAt:
              typeof ev.createdAt === "number" ? ev.createdAt : Date.now(),
          });
        }
      }
    }

    if (parsed.guildAuditLogs && typeof parsed.guildAuditLogs === "object") {
      for (const [guildId, cfg] of Object.entries(parsed.guildAuditLogs)) {
        if (cfg && typeof cfg.logChannelId === "string") {
          guildAuditLogStore.set(guildId, {
            guildId,
            logChannelId: cfg.logChannelId,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (parsed.guildAutoMods && typeof parsed.guildAutoMods === "object") {
      for (const [guildId, cfg] of Object.entries(parsed.guildAutoMods)) {
        if (cfg && typeof cfg.blockInvites === "boolean") {
          guildAutoModStore.set(guildId, {
            guildId,
            blockInvites: cfg.blockInvites,
            blockSpam:
              typeof cfg.blockSpam === "boolean" ? cfg.blockSpam : true,
            spamMaxMessages:
              typeof cfg.spamMaxMessages === "number" &&
              cfg.spamMaxMessages >= 2
                ? cfg.spamMaxMessages
                : 5,
            spamWindowSec:
              typeof cfg.spamWindowSec === "number" && cfg.spamWindowSec >= 2
                ? cfg.spamWindowSec
                : 7,
            deleteOffending:
              typeof cfg.deleteOffending === "boolean"
                ? cfg.deleteOffending
                : true,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (parsed.guildTempVcs && typeof parsed.guildTempVcs === "object") {
      for (const [guildId, cfg] of Object.entries(parsed.guildTempVcs)) {
        if (cfg && typeof cfg.lobbyChannelId === "string") {
          guildTempVcStore.set(guildId, {
            guildId,
            lobbyChannelId: cfg.lobbyChannelId,
            categoryId:
              typeof cfg.categoryId === "string" ? cfg.categoryId : undefined,
            nameTemplate:
              typeof cfg.nameTemplate === "string" && cfg.nameTemplate.trim()
                ? cfg.nameTemplate
                : "{user}の部屋",
            userLimit:
              typeof cfg.userLimit === "number" && cfg.userLimit >= 0
                ? cfg.userLimit
                : undefined,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (Array.isArray(parsed.tempVcChannels)) {
      for (const chId of parsed.tempVcChannels) {
        if (typeof chId === "string" && chId) {
          trackedTempVcChannels.add(chId);
        }
      }
    }


    if (parsed.guildBirthdays && typeof parsed.guildBirthdays === "object") {
      for (const [guildId, users] of Object.entries(parsed.guildBirthdays)) {
        if (!users || typeof users !== "object") continue;
        const validMap: Record<string, GuildBirthdayEntry> = {};
        for (const [userId, b] of Object.entries(users)) {
          if (
            b &&
            typeof b.userName === "string" &&
            typeof b.month === "number" &&
            typeof b.day === "number"
          ) {
            validMap[userId] = {
              userId,
              userName: b.userName,
              month: b.month,
              day: b.day,
              note: typeof b.note === "string" ? b.note : undefined,
              lastCelebratedYear:
                typeof b.lastCelebratedYear === "number"
                  ? b.lastCelebratedYear
                  : undefined,
              updatedAt:
                typeof b.updatedAt === "number" ? b.updatedAt : Date.now(),
            };
          }
        }
        if (Object.keys(validMap).length > 0) {
          guildBirthdayStore.set(guildId, validMap);
        }
      }
    }

    if (
      parsed.guildBirthdayConfigs &&
      typeof parsed.guildBirthdayConfigs === "object"
    ) {
      for (const [guildId, cfg] of Object.entries(
        parsed.guildBirthdayConfigs,
      )) {
        if (cfg && typeof cfg.channelId === "string") {
          guildBirthdayConfigStore.set(guildId, {
            guildId,
            channelId: cfg.channelId,
            hour:
              typeof cfg.hour === "number" && cfg.hour >= 0 && cfg.hour <= 23
                ? cfg.hour
                : 8,
            mentionRoleId:
              typeof cfg.mentionRoleId === "string"
                ? cfg.mentionRoleId
                : undefined,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (
      parsed.guildTicketConfigs &&
      typeof parsed.guildTicketConfigs === "object"
    ) {
      for (const [guildId, cfg] of Object.entries(parsed.guildTicketConfigs)) {
        if (cfg && typeof cfg === "object") {
          guildTicketConfigStore.set(guildId, {
            guildId,
            supportRoleId:
              typeof cfg.supportRoleId === "string"
                ? cfg.supportRoleId
                : undefined,
            logChannelId:
              typeof cfg.logChannelId === "string"
                ? cfg.logChannelId
                : undefined,
            counter:
              typeof cfg.counter === "number" && cfg.counter >= 0
                ? cfg.counter
                : 0,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }


    if (
      parsed.guildRecapConfigs &&
      typeof parsed.guildRecapConfigs === "object"
    ) {
      for (const [guildId, cfg] of Object.entries(parsed.guildRecapConfigs)) {
        if (cfg && typeof cfg.channelId === "string") {
          guildRecapConfigStore.set(guildId, {
            guildId,
            channelId: cfg.channelId,
            hour:
              typeof cfg.hour === "number" && cfg.hour >= 0 && cfg.hour <= 23
                ? cfg.hour
                : 9,
            lastSentMonth:
              typeof cfg.lastSentMonth === "string"
                ? cfg.lastSentMonth
                : undefined,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (parsed.guildUserXp && typeof parsed.guildUserXp === "object") {
      for (const [guildId, users] of Object.entries(parsed.guildUserXp)) {
        if (!users || typeof users !== "object") continue;
        const validMap: Record<string, GuildUserXpEntry> = {};
        for (const [userId, u] of Object.entries(users)) {
          if (
            u &&
            typeof u.xp === "number" &&
            typeof u.level === "number"
          ) {
            validMap[userId] = {
              userId,
              userName: typeof u.userName === "string" ? u.userName : userId,
              xp: u.xp,
              level: u.level,
              messages: typeof u.messages === "number" ? u.messages : 0,
              commands: typeof u.commands === "number" ? u.commands : 0,
              updatedAt:
                typeof u.updatedAt === "number" ? u.updatedAt : Date.now(),
            };
          }
        }
        if (Object.keys(validMap).length > 0) {
          guildUserXpStore.set(guildId, validMap);
        }
      }
    }

    if (
      parsed.guildRankConfigs &&
      typeof parsed.guildRankConfigs === "object"
    ) {
      for (const [guildId, cfg] of Object.entries(parsed.guildRankConfigs)) {
        if (cfg && typeof cfg === "object") {
          const rewards: Record<number, string> = {};
          if (cfg.roleRewards && typeof cfg.roleRewards === "object") {
            for (const [lvl, roleId] of Object.entries(cfg.roleRewards)) {
              const n = Number(lvl);
              if (Number.isInteger(n) && n >= 2 && typeof roleId === "string") {
                rewards[n] = roleId;
              }
            }
          }
          guildRankConfigStore.set(guildId, {
            guildId,
            notifyLevelUp: Boolean(cfg.notifyLevelUp),
            notifyChannelId:
              typeof cfg.notifyChannelId === "string"
                ? cfg.notifyChannelId
                : undefined,
            roleRewards: rewards,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }


    if (parsed.stickyMessages && typeof parsed.stickyMessages === "object") {
      for (const [channelId, cfg] of Object.entries(parsed.stickyMessages)) {
        if (cfg && typeof cfg.content === "string" && cfg.content.trim()) {
          stickyMessageStore.set(channelId, {
            channelId,
            title: typeof cfg.title === "string" ? cfg.title : undefined,
            content: cfg.content,
            lastMessageId:
              typeof cfg.lastMessageId === "string"
                ? cfg.lastMessageId
                : undefined,
            cooldownSec:
              typeof cfg.cooldownSec === "number" && cfg.cooldownSec >= 3
                ? cfg.cooldownSec
                : 10,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (parsed.guildWelcomes && typeof parsed.guildWelcomes === "object") {
      for (const [guildId, cfg] of Object.entries(parsed.guildWelcomes)) {
        if (cfg && typeof cfg.channelId === "string") {
          guildWelcomeStore.set(guildId, {
            guildId,
            channelId: cfg.channelId,
            welcomeMessage:
              typeof cfg.welcomeMessage === "string"
                ? cfg.welcomeMessage
                : undefined,
            leaveMessage:
              typeof cfg.leaveMessage === "string"
                ? cfg.leaveMessage
                : undefined,
            sendLeave:
              typeof cfg.sendLeave === "boolean" ? cfg.sendLeave : true,
            autoRoleId:
              typeof cfg.autoRoleId === "string" ? cfg.autoRoleId : undefined,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (parsed.botPresence && typeof parsed.botPresence === "object") {
      const bp = parsed.botPresence;
      const mode = bp.mode === "manual" ? "manual" : "auto";
      const validKinds = new Set([
        "playing",
        "watching",
        "listening",
        "competing",
        "custom",
      ]);
      botPresenceConfig = {
        mode,
        kind:
          typeof bp.kind === "string" && validKinds.has(bp.kind)
            ? bp.kind
            : undefined,
        text: typeof bp.text === "string" ? bp.text : undefined,
        updatedAt: typeof bp.updatedAt === "number" ? bp.updatedAt : Date.now(),
      };
    }

    if (
      parsed.guildActivityDaily &&
      typeof parsed.guildActivityDaily === "object"
    ) {
      for (const [guildId, byDate] of Object.entries(
        parsed.guildActivityDaily,
      )) {
        if (!byDate || typeof byDate !== "object") continue;
        const validByDate: Record<string, GuildDailyActivityBucket> = {};
        for (const [dateKey, rawBucket] of Object.entries(byDate)) {
          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
            !rawBucket ||
            typeof rawBucket !== "object" ||
            typeof rawBucket.messages !== "number"
          ) {
            continue;
          }
          const byChannel: Record<string, number> = {};
          if (rawBucket.byChannel && typeof rawBucket.byChannel === "object") {
            for (const [chId, cnt] of Object.entries(rawBucket.byChannel)) {
              if (typeof cnt === "number" && cnt > 0) byChannel[chId] = cnt;
            }
          }
          const byHour: Record<string, number> = {};
          if (rawBucket.byHour && typeof rawBucket.byHour === "object") {
            for (const [h, cnt] of Object.entries(rawBucket.byHour)) {
              if (typeof cnt === "number" && cnt > 0) byHour[h] = cnt;
            }
          }
          const byUser: Record<string, { name: string; count: number }> = {};
          if (rawBucket.byUser && typeof rawBucket.byUser === "object") {
            for (const [uid, u] of Object.entries(rawBucket.byUser)) {
              if (
                u &&
                typeof u === "object" &&
                typeof u.count === "number" &&
                u.count > 0
              ) {
                byUser[uid] = {
                  name: typeof u.name === "string" && u.name ? u.name : uid,
                  count: u.count,
                };
              }
            }
          }
          validByDate[dateKey] = {
            messages: rawBucket.messages,
            byChannel,
            byHour,
            byUser,
          };
        }
        if (Object.keys(validByDate).length > 0) {
          guildActivityDailyStore.set(guildId, validByDate);
        }
      }
    }

    if (parsed.guildPets && typeof parsed.guildPets === "object") {
      const validSpecies = new Set<GuildPetSpecies>([
        "cat",
        "dog",
        "dragon",
        "slime",
        "penguin",
        "rabbit",
        "fox",
        "panda",
        "owl",
        "robot",
      ]);
      const validThemes = new Set<GuildPetRoomTheme>([
        "default",
        "tatami",
        "beach",
        "camp",
        "cyber",
        "space",
        "library",
        "onsen",
        "sky",
        "amusement",
      ]);
      const validBuddies = new Set<GuildPetBuddy>([
        "none",
        "chick",
        "fairy",
        "ghost",
        "drone",
        "butterfly",
      ]);
      const validCourses = new Set<GuildPetAdventureCourse>([
        "park",
        "forest",
        "ruins",
      ]);
      const validColors = new Set<GuildPetColorVariant>([
        "default",
        "sakura",
        "mint",
        "midnight",
        "lemon",
        "lavender",
        "crimson",
        "snow",
      ]);
      const validFrames = new Set<GuildPetFrame>([
        "none",
        "handheld",
        "polaroid",
        "gold",
        "neon",
      ]);
      const validAccessories = new Set<GuildPetAccessory>([
        "none",
        "ribbon",
        "tophat",
        "sunglasses",
        "scarf",
        "flower",
        "halo",
        "horns",
        "headphones",
        "wizard",
        "glasses",
        "cape",
        "crown",
      ]);
      const validDecors = new Set<GuildPetDecor>([
        "none",
        "arcade",
        "aquarium",
        "bookshelf",
        "plushie",
        "cake",
      ]);
      const validSeasons = new Set<GuildPetSeason>([
        "auto",
        "none",
        "sakura",
        "rain",
        "autumn",
        "snow",
        "halloween",
        "christmas",
      ]);
      for (const [guildId, p] of Object.entries(parsed.guildPets)) {
        if (
          p &&
          typeof p === "object" &&
          typeof p.name === "string" &&
          typeof p.species === "string" &&
          validSpecies.has(p.species as GuildPetSpecies)
        ) {
          const careCounts: Record<string, { name: string; count: number }> = {};
          if (p.careCounts && typeof p.careCounts === "object") {
            for (const [uid, entry] of Object.entries(p.careCounts)) {
              if (
                entry &&
                typeof entry === "object" &&
                typeof entry.count === "number" &&
                entry.count > 0
              ) {
                careCounts[uid] = {
                  name: typeof entry.name === "string" && entry.name ? entry.name : uid,
                  count: entry.count,
                };
              }
            }
          }
          guildPetStore.set(guildId, {
            guildId,
            name: p.name,
            species: p.species as GuildPetSpecies,
            xp: typeof p.xp === "number" && p.xp >= 0 ? p.xp : 0,
            level: typeof p.level === "number" && p.level >= 1 ? p.level : 1,
            hunger:
              typeof p.hunger === "number"
                ? Math.max(0, Math.min(100, p.hunger))
                : 80,
            happiness:
              typeof p.happiness === "number"
                ? Math.max(0, Math.min(100, p.happiness))
                : 80,
            cleanliness:
              typeof p.cleanliness === "number"
                ? Math.max(0, Math.min(100, p.cleanliness))
                : 80,
            lastDecayAt:
              typeof p.lastDecayAt === "number" ? p.lastDecayAt : Date.now(),
            roomTheme:
              typeof p.roomTheme === "string" &&
              validThemes.has(p.roomTheme as GuildPetRoomTheme)
                ? (p.roomTheme as GuildPetRoomTheme)
                : "default",
            accessory:
              typeof p.accessory === "string" &&
              validAccessories.has(p.accessory as GuildPetAccessory)
                ? (p.accessory as GuildPetAccessory)
                : "none",
            decor:
              typeof p.decor === "string" &&
              validDecors.has(p.decor as GuildPetDecor)
                ? (p.decor as GuildPetDecor)
                : "none",
            season:
              typeof p.season === "string" &&
              validSeasons.has(p.season as GuildPetSeason)
                ? (p.season as GuildPetSeason)
                : "auto",
            buddy:
              typeof p.buddy === "string" &&
              validBuddies.has(p.buddy as GuildPetBuddy)
                ? (p.buddy as GuildPetBuddy)
                : "none",
            colorVariant:
              typeof p.colorVariant === "string" &&
              validColors.has(p.colorVariant as GuildPetColorVariant)
                ? (p.colorVariant as GuildPetColorVariant)
                : "default",
            frame:
              typeof p.frame === "string" &&
              validFrames.has(p.frame as GuildPetFrame)
                ? (p.frame as GuildPetFrame)
                : "none",
            isShiny: Boolean(p.isShiny),
            isSick: Boolean(p.isSick),
            activeAdventure:
              p.activeAdventure &&
              typeof p.activeAdventure === "object" &&
              typeof p.activeAdventure.course === "string" &&
              validCourses.has(p.activeAdventure.course as GuildPetAdventureCourse) &&
              typeof p.activeAdventure.startedAt === "number" &&
              typeof p.activeAdventure.endsAt === "number"
                ? ({
                    course: p.activeAdventure.course as GuildPetAdventureCourse,
                    startedById:
                      typeof p.activeAdventure.startedById === "string"
                        ? p.activeAdventure.startedById
                        : "unknown",
                    startedByName:
                      typeof p.activeAdventure.startedByName === "string"
                        ? p.activeAdventure.startedByName
                        : "メンバー",
                    startedAt: p.activeAdventure.startedAt,
                    endsAt: p.activeAdventure.endsAt,
                  } satisfies GuildPetAdventureState)
                : undefined,
            souvenirs:
              p.souvenirs && typeof p.souvenirs === "object"
                ? Object.fromEntries(
                    Object.entries(p.souvenirs).filter(
                      ([, cnt]) => typeof cnt === "number" && cnt > 0,
                    ),
                  )
                : {},
            adventureCount:
              typeof p.adventureCount === "number" && p.adventureCount >= 0
                ? Math.floor(p.adventureCount)
                : 0,
            treatCount:
              typeof p.treatCount === "number" && p.treatCount >= 0
                ? Math.floor(p.treatCount)
                : 0,
            unlockedRooms: Array.isArray(p.unlockedRooms)
              ? p.unlockedRooms.filter(
                  (r): r is GuildPetRoomTheme =>
                    typeof r === "string" && validThemes.has(r as GuildPetRoomTheme),
                )
              : [],
            unlockedAccessories: Array.isArray(p.unlockedAccessories)
              ? p.unlockedAccessories.filter(
                  (a): a is GuildPetAccessory =>
                    typeof a === "string" &&
                    validAccessories.has(a as GuildPetAccessory),
                )
              : [],
            lastGiftDateByUser:
              p.lastGiftDateByUser && typeof p.lastGiftDateByUser === "object"
                ? Object.fromEntries(
                    Object.entries(p.lastGiftDateByUser).filter(
                      ([, d]) => typeof d === "string",
                    ),
                  )
                : {},
            celebratedMilestones: Array.isArray(p.celebratedMilestones)
              ? p.celebratedMilestones.filter(
                  (n): n is number => typeof n === "number" && n > 0,
                )
              : [],
            lastActionBy:
              typeof p.lastActionBy === "string" ? p.lastActionBy : undefined,
            lastActionText:
              typeof p.lastActionText === "string" ? p.lastActionText : undefined,
            lastActionAt:
              typeof p.lastActionAt === "number" ? p.lastActionAt : undefined,
            careCounts,
            createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
          });
        }
      }
    }

    if (
      parsed.guildPetHallOfFame &&
      typeof parsed.guildPetHallOfFame === "object"
    ) {
      const validSpecies = new Set<GuildPetSpecies>([
        "cat",
        "dog",
        "dragon",
        "slime",
        "penguin",
        "rabbit",
        "fox",
        "panda",
        "owl",
        "robot",
      ]);
      for (const [guildId, list] of Object.entries(parsed.guildPetHallOfFame)) {
        if (!Array.isArray(list)) continue;
        const valid: GuildPetHallOfFameEntry[] = [];
        for (const e of list) {
          if (
            e &&
            typeof e === "object" &&
            typeof e.name === "string" &&
            typeof e.species === "string" &&
            validSpecies.has(e.species as GuildPetSpecies)
          ) {
            valid.push({
              generation:
                typeof e.generation === "number" && e.generation >= 1
                  ? Math.floor(e.generation)
                  : valid.length + 1,
              name: e.name,
              species: e.species as GuildPetSpecies,
              stageTitle:
                typeof e.stageTitle === "string" ? e.stageTitle : "最終進化",
              stageEmoji:
                typeof e.stageEmoji === "string" ? e.stageEmoji : "👑",
              level:
                typeof e.level === "number" && e.level >= 1
                  ? Math.floor(e.level)
                  : 15,
              xp: typeof e.xp === "number" && e.xp >= 0 ? Math.floor(e.xp) : 0,
              isShiny: Boolean(e.isShiny),
              daysTogether:
                typeof e.daysTogether === "number" && e.daysTogether >= 1
                  ? Math.floor(e.daysTogether)
                  : 1,
              totalCare:
                typeof e.totalCare === "number" && e.totalCare >= 0
                  ? Math.floor(e.totalCare)
                  : 0,
              adventureCount:
                typeof e.adventureCount === "number" && e.adventureCount >= 0
                  ? Math.floor(e.adventureCount)
                  : 0,
              mvpCarerName:
                typeof e.mvpCarerName === "string" ? e.mvpCarerName : undefined,
              mvpCarerCount:
                typeof e.mvpCarerCount === "number"
                  ? Math.floor(e.mvpCarerCount)
                  : undefined,
              adoptedAt:
                typeof e.adoptedAt === "number" ? e.adoptedAt : Date.now(),
              graduatedAt:
                typeof e.graduatedAt === "number" ? e.graduatedAt : Date.now(),
            });
          }
        }
        if (valid.length > 0) {
          guildPetHallOfFameStore.set(guildId, valid);
        }
      }
    }

    if (parsed.guildCoins && typeof parsed.guildCoins === "object") {
      for (const [guildId, users] of Object.entries(parsed.guildCoins)) {
        if (!users || typeof users !== "object") continue;
        const validMap: Record<string, GuildCoinUserEntry> = {};
        for (const [userId, u] of Object.entries(users)) {
          if (
            u &&
            typeof u === "object" &&
            typeof u.balance === "number" &&
            u.balance >= 0
          ) {
            const collection: Record<string, number> = {};
            if (u.collection && typeof u.collection === "object") {
              for (const [itemId, cnt] of Object.entries(u.collection)) {
                if (typeof cnt === "number" && cnt > 0) {
                  collection[itemId] = cnt;
                }
              }
            }
            validMap[userId] = {
              userId,
              userName:
                typeof u.userName === "string" && u.userName
                  ? u.userName
                  : userId,
              balance: Math.floor(u.balance),
              totalEarned:
                typeof u.totalEarned === "number" && u.totalEarned >= 0
                  ? Math.floor(u.totalEarned)
                  : Math.floor(u.balance),
              lastDailyDate:
                typeof u.lastDailyDate === "string"
                  ? u.lastDailyDate
                  : undefined,
              dailyStreak:
                typeof u.dailyStreak === "number" && u.dailyStreak >= 0
                  ? Math.floor(u.dailyStreak)
                  : 0,
              equippedTitle:
                typeof u.equippedTitle === "string"
                  ? u.equippedTitle
                  : undefined,
              ownedTitles: Array.isArray(u.ownedTitles)
                ? u.ownedTitles.filter((t): t is string => typeof t === "string")
                : [],
              gachaPulls:
                typeof u.gachaPulls === "number" && u.gachaPulls >= 0
                  ? Math.floor(u.gachaPulls)
                  : 0,
              collection,
              updatedAt:
                typeof u.updatedAt === "number" ? u.updatedAt : Date.now(),
            };
          }
        }
        if (Object.keys(validMap).length > 0) {
          guildCoinStore.set(guildId, validMap);
        }
      }
    }

    if (
      parsed.guildSuggestConfigs &&
      typeof parsed.guildSuggestConfigs === "object"
    ) {
      for (const [guildId, cfg] of Object.entries(parsed.guildSuggestConfigs)) {
        if (cfg && typeof cfg.channelId === "string") {
          guildSuggestConfigStore.set(guildId, {
            guildId,
            channelId: cfg.channelId,
            counter:
              typeof cfg.counter === "number" && cfg.counter >= 0
                ? Math.floor(cfg.counter)
                : 0,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (parsed.guildSuggestions && typeof parsed.guildSuggestions === "object") {
      const validStatuses = new Set<GuildSuggestStatus>([
        "open",
        "reviewing",
        "accepted",
        "declined",
      ]);
      for (const [id, s] of Object.entries(parsed.guildSuggestions)) {
        if (
          s &&
          typeof s === "object" &&
          typeof s.guildId === "string" &&
          typeof s.channelId === "string" &&
          typeof s.title === "string" &&
          typeof s.body === "string"
        ) {
          guildSuggestionStore.set(id, {
            id,
            number:
              typeof s.number === "number" && s.number >= 1
                ? Math.floor(s.number)
                : 1,
            guildId: s.guildId,
            channelId: s.channelId,
            messageId:
              typeof s.messageId === "string" ? s.messageId : undefined,
            authorId: typeof s.authorId === "string" ? s.authorId : "unknown",
            authorName:
              typeof s.authorName === "string" ? s.authorName : "メンバー",
            anonymous: Boolean(s.anonymous),
            title: s.title,
            body: s.body,
            status:
              typeof s.status === "string" &&
              validStatuses.has(s.status as GuildSuggestStatus)
                ? (s.status as GuildSuggestStatus)
                : "open",
            upvotes: Array.isArray(s.upvotes)
              ? s.upvotes.filter((u): u is string => typeof u === "string")
              : [],
            downvotes: Array.isArray(s.downvotes)
              ? s.downvotes.filter((u): u is string => typeof u === "string")
              : [],
            reviewedBy:
              typeof s.reviewedBy === "string" ? s.reviewedBy : undefined,
            reviewedAt:
              typeof s.reviewedAt === "number" ? s.reviewedAt : undefined,
            createdAt:
              typeof s.createdAt === "number" ? s.createdAt : Date.now(),
          });
        }
      }
    }

  },
});
