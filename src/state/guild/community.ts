import { persistState, registerStateSlice } from "../persistence.js";
import type {
  GuildBirthdayConfig,
  GuildBirthdayEntry,
  GuildDailyActivityBucket,
  GuildEmojiUsageEntry,
  GuildEventEntry,
  GuildKeywordTriggerEntry,
  GuildQaConfig,
  GuildQaEntry,
  GuildQaStatus,
  GuildQuoteConfig,
  GuildQuoteEntry,
  GuildRecapConfig,
  GuildRecruitEntry,
  GuildSuggestConfig,
  GuildSuggestionEntry,
  GuildSuggestStatus,
  GuildTriggerMatchMode,
  SchedulePollEntry,
} from "../types.js";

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

export function getAllSchedulePolls(): SchedulePollEntry[] {
  return [...schedulePollStore.values()];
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

export function removeSchedulePoll(id: string): boolean {
  const deleted = schedulePollStore.delete(id);
  if (deleted) {
    persistState();
  }
  return deleted;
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


// --- サーバー別 日次アクティビティ統計 (/stats) ---
const MAX_ACTIVITY_DAYS_RETAINED = 60;
const guildActivityDailyStore = new Map<
  string,
  Record<string, GuildDailyActivityBucket>
>();

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function formatLocalDateKeyForStats(date: Date): string {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getJstHourKeyForStats(date: Date): string {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  return String(jst.getUTCHours()).padStart(2, "0");
}

function pruneOldGuildActivityDays(
  byDate: Record<string, GuildDailyActivityBucket>,
  now: Date,
): void {
  const cutoff = new Date(
    now.getTime() - (MAX_ACTIVITY_DAYS_RETAINED - 1) * 86_400_000,
  );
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
  const hourKey = getJstHourKeyForStats(now);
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

export function getAllActivityGuildIds(): string[] {
  return [...guildActivityDailyStore.keys()];
}


// --- 意見箱・匿名目安箱 (/suggest) ---
const guildSuggestConfigStore = new Map<string, GuildSuggestConfig>();
const guildSuggestionStore = new Map<string, GuildSuggestionEntry>();
const guildRecruitStore = new Map<string, GuildRecruitEntry>();
const guildEmojiUsageStore = new Map<string, Map<string, GuildEmojiUsageEntry>>();
const guildQaConfigStore = new Map<string, GuildQaConfig>();
const guildQaEntryStore = new Map<string, GuildQaEntry>();
const guildKeywordTriggerStore = new Map<string, GuildKeywordTriggerEntry[]>();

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

function cloneRecruit(e: GuildRecruitEntry): GuildRecruitEntry {
  return {
    ...e,
    members: [...e.members],
    waitlist: [...e.waitlist],
  };
}

export function getGuildRecruit(id: string): GuildRecruitEntry | undefined {
  const e = guildRecruitStore.get(id);
  return e ? cloneRecruit(e) : undefined;
}

export function getGuildRecruitsByGuild(guildId: string): GuildRecruitEntry[] {
  return [...guildRecruitStore.values()]
    .filter((r) => r.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(cloneRecruit);
}

export function upsertGuildRecruit(entry: GuildRecruitEntry): void {
  guildRecruitStore.set(entry.id, cloneRecruit(entry));
  persistState();
}

export function removeGuildRecruit(id: string): boolean {
  const deleted = guildRecruitStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

export function recordGuildEmojiUsage(
  guildId: string,
  items: Array<{
    id: string;
    name: string;
    kind: "emoji" | "sticker";
    animated?: boolean;
    source: "message" | "reaction";
    delta?: number;
  }>,
  now = Date.now(),
): void {
  if (!guildId || items.length === 0) return;
  let guildMap = guildEmojiUsageStore.get(guildId);
  if (!guildMap) {
    guildMap = new Map<string, GuildEmojiUsageEntry>();
    guildEmojiUsageStore.set(guildId, guildMap);
  }
  let changed = false;
  for (const item of items) {
    if (!item.id) continue;
    const delta = Math.max(1, Math.floor(item.delta ?? 1));
    const key = `${item.kind}:${item.id}`;
    const existing = guildMap.get(key);
    if (existing) {
      existing.name = item.name || existing.name;
      if (item.animated !== undefined) existing.animated = item.animated;
      if (item.source === "reaction") existing.reactionCount += delta;
      else existing.messageCount += delta;
      existing.lastUsedAt = Math.max(existing.lastUsedAt, now);
    } else {
      guildMap.set(key, {
        id: item.id,
        name: item.name || item.id,
        kind: item.kind,
        animated: item.animated,
        messageCount: item.source === "message" ? delta : 0,
        reactionCount: item.source === "reaction" ? delta : 0,
        lastUsedAt: now,
      });
    }
    changed = true;
  }
  if (changed) persistState();
}

export function getGuildEmojiUsage(guildId: string): GuildEmojiUsageEntry[] {
  const guildMap = guildEmojiUsageStore.get(guildId);
  if (!guildMap) return [];
  return [...guildMap.values()].map((e) => ({ ...e }));
}

export function clearGuildEmojiUsage(guildId: string): boolean {
  const deleted = guildEmojiUsageStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

export function getGuildQaConfig(guildId: string): GuildQaConfig | undefined {
  const cfg = guildQaConfigStore.get(guildId);
  return cfg ? { ...cfg } : undefined;
}

export function setGuildQaConfig(cfg: GuildQaConfig): void {
  guildQaConfigStore.set(cfg.guildId, { ...cfg });
  persistState();
}

export function nextGuildQaNumber(guildId: string, channelId: string): number {
  const existing = guildQaConfigStore.get(guildId);
  if (existing) {
    const next = existing.counter + 1;
    guildQaConfigStore.set(guildId, {
      ...existing,
      counter: next,
      updatedAt: Date.now(),
    });
    persistState();
    return next;
  }
  let maxNum = 0;
  for (const e of guildQaEntryStore.values()) {
    if (e.guildId === guildId && e.number > maxNum) maxNum = e.number;
  }
  const next = maxNum + 1;
  guildQaConfigStore.set(guildId, {
    guildId,
    channelId,
    counter: next,
    updatedAt: Date.now(),
  });
  persistState();
  return next;
}

export function getGuildQaEntry(id: string): GuildQaEntry | undefined {
  const e = guildQaEntryStore.get(id);
  return e ? { ...e } : undefined;
}

export function getGuildQaEntriesByGuild(guildId: string): GuildQaEntry[] {
  return [...guildQaEntryStore.values()]
    .filter((e) => e.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((e) => ({ ...e }));
}

export function upsertGuildQaEntry(entry: GuildQaEntry): void {
  guildQaEntryStore.set(entry.id, { ...entry });
  persistState();
}

export function removeGuildQaEntry(id: string): boolean {
  const deleted = guildQaEntryStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

export function getGuildKeywordTriggers(
  guildId: string,
): GuildKeywordTriggerEntry[] {
  return (guildKeywordTriggerStore.get(guildId) ?? []).map((t) => ({ ...t }));
}

export function upsertGuildKeywordTrigger(
  entry: GuildKeywordTriggerEntry,
): void {
  const list = guildKeywordTriggerStore.get(entry.guildId) ?? [];
  const idx = list.findIndex((t) => t.id === entry.id);
  if (idx >= 0) list[idx] = { ...entry };
  else list.push({ ...entry });
  guildKeywordTriggerStore.set(entry.guildId, list);
  persistState();
}

export function removeGuildKeywordTrigger(
  guildId: string,
  id: string,
): boolean {
  const list = guildKeywordTriggerStore.get(guildId);
  if (!list) return false;
  const next = list.filter((t) => t.id !== id);
  if (next.length === list.length) return false;
  if (next.length === 0) guildKeywordTriggerStore.delete(guildId);
  else guildKeywordTriggerStore.set(guildId, next);
  persistState();
  return true;
}

export function incrementGuildKeywordTriggerHit(
  guildId: string,
  id: string,
): void {
  const list = guildKeywordTriggerStore.get(guildId);
  if (!list) return;
  const target = list.find((t) => t.id === id);
  if (!target) return;
  target.hitCount += 1;
  persistState();
}

export function getDashboardCommunityPostsSnapshot() {
  return {
    quotes: Object.fromEntries(
      [...guildQuotesStore.entries()].map(([scopeId, list]) => [
        scopeId,
        list.map((q) => ({ ...q })),
      ]),
    ),
    birthdays: Object.fromEntries(
      [...guildBirthdayStore.entries()].map(([gid, map]) => [
        gid,
        Object.values(map).map((b) => ({ ...b })),
      ]),
    ),
    suggestions: [...guildSuggestionStore.values()].map((s) => ({ ...s })),
    recruits: [...guildRecruitStore.values()].map(cloneRecruit),
    qaEntries: [...guildQaEntryStore.values()].map((q) => ({ ...q })),
    keywordTriggers: Object.fromEntries(
      [...guildKeywordTriggerStore.entries()].map(([gid, list]) => [
        gid,
        list.map((t) => ({ ...t })),
      ]),
    ),
    emojiUsage: Object.fromEntries(
      [...guildEmojiUsageStore.entries()].map(([gid, map]) => [
        gid,
        [...map.values()].map((e) => ({ ...e })),
      ]),
    ),
  };
}


registerStateSlice({
  serialize: () => ({
    guildQuotes: Object.fromEntries(guildQuotesStore),
    guildQuoteConfigs: Object.fromEntries(guildQuoteConfigStore),
    schedulePolls: Object.fromEntries(schedulePollStore),
    guildEvents: Object.fromEntries(guildEventStore),
    guildBirthdays: Object.fromEntries(guildBirthdayStore),
    guildBirthdayConfigs: Object.fromEntries(guildBirthdayConfigStore),
    guildRecapConfigs: Object.fromEntries(guildRecapConfigStore),
    guildActivityDaily: Object.fromEntries(guildActivityDailyStore),
    guildSuggestConfigs: Object.fromEntries(guildSuggestConfigStore),
    guildSuggestions: Object.fromEntries(guildSuggestionStore),
    guildRecruits: Object.fromEntries(guildRecruitStore),
    guildEmojiUsage: Object.fromEntries(
      [...guildEmojiUsageStore.entries()].map(([gid, map]) => [
        gid,
        Object.fromEntries(map),
      ]),
    ),
    guildQaConfigs: Object.fromEntries(guildQaConfigStore),
    guildQaEntries: Object.fromEntries(guildQaEntryStore),
    guildKeywordTriggers: Object.fromEntries(guildKeywordTriggerStore),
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
              repeat:
                b.repeat === "once" || b.repeat === "yearly"
                  ? b.repeat
                  : undefined,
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

    if (parsed.guildRecruits && typeof parsed.guildRecruits === "object") {
      for (const [id, r] of Object.entries(parsed.guildRecruits)) {
        if (
          r &&
          typeof r.guildId === "string" &&
          typeof r.channelId === "string" &&
          typeof r.title === "string"
        ) {
          guildRecruitStore.set(id, {
            id,
            guildId: r.guildId,
            channelId: r.channelId,
            messageId: typeof r.messageId === "string" ? r.messageId : undefined,
            title: r.title,
            slots:
              typeof r.slots === "number" && r.slots >= 1
                ? Math.floor(r.slots)
                : 2,
            note: typeof r.note === "string" ? r.note : undefined,
            hostId: typeof r.hostId === "string" ? r.hostId : "unknown",
            hostName: typeof r.hostName === "string" ? r.hostName : "主催者",
            members: Array.isArray(r.members)
              ? r.members.filter((u): u is string => typeof u === "string")
              : [],
            waitlist: Array.isArray(r.waitlist)
              ? r.waitlist.filter((u): u is string => typeof u === "string")
              : [],
            closed: Boolean(r.closed),
            fullNotified: Boolean(r.fullNotified),
            createdAt:
              typeof r.createdAt === "number" ? r.createdAt : Date.now(),
            closedAt: typeof r.closedAt === "number" ? r.closedAt : undefined,
          });
        }
      }
    }

    if (parsed.guildEmojiUsage && typeof parsed.guildEmojiUsage === "object") {
      for (const [gid, entries] of Object.entries(parsed.guildEmojiUsage)) {
        if (!entries || typeof entries !== "object") continue;
        const map = new Map<string, GuildEmojiUsageEntry>();
        for (const [key, e] of Object.entries(entries)) {
          if (
            e &&
            typeof e.id === "string" &&
            typeof e.name === "string" &&
            (e.kind === "emoji" || e.kind === "sticker")
          ) {
            map.set(key, {
              id: e.id,
              name: e.name,
              kind: e.kind,
              animated: Boolean(e.animated),
              messageCount:
                typeof e.messageCount === "number" && e.messageCount >= 0
                  ? Math.floor(e.messageCount)
                  : 0,
              reactionCount:
                typeof e.reactionCount === "number" && e.reactionCount >= 0
                  ? Math.floor(e.reactionCount)
                  : 0,
              lastUsedAt:
                typeof e.lastUsedAt === "number" ? e.lastUsedAt : Date.now(),
            });
          }
        }
        if (map.size > 0) guildEmojiUsageStore.set(gid, map);
      }
    }

    if (parsed.guildQaConfigs && typeof parsed.guildQaConfigs === "object") {
      for (const [gid, cfg] of Object.entries(parsed.guildQaConfigs)) {
        if (cfg && typeof cfg.channelId === "string") {
          guildQaConfigStore.set(gid, {
            guildId: gid,
            channelId: cfg.channelId,
            defaultTargetId:
              typeof cfg.defaultTargetId === "string"
                ? cfg.defaultTargetId
                : undefined,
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

    if (parsed.guildQaEntries && typeof parsed.guildQaEntries === "object") {
      const validQaStatuses = new Set<GuildQaStatus>([
        "open",
        "answered",
        "dismissed",
      ]);
      for (const [id, q] of Object.entries(parsed.guildQaEntries)) {
        if (
          q &&
          typeof q.guildId === "string" &&
          typeof q.channelId === "string" &&
          typeof q.question === "string"
        ) {
          guildQaEntryStore.set(id, {
            id,
            number:
              typeof q.number === "number" && q.number >= 1
                ? Math.floor(q.number)
                : 1,
            guildId: q.guildId,
            channelId: q.channelId,
            messageId: typeof q.messageId === "string" ? q.messageId : undefined,
            question: q.question,
            targetUserId:
              typeof q.targetUserId === "string" ? q.targetUserId : undefined,
            targetUserName:
              typeof q.targetUserName === "string"
                ? q.targetUserName
                : undefined,
            status:
              typeof q.status === "string" &&
              validQaStatuses.has(q.status as GuildQaStatus)
                ? (q.status as GuildQaStatus)
                : "open",
            answer: typeof q.answer === "string" ? q.answer : undefined,
            answeredBy:
              typeof q.answeredBy === "string" ? q.answeredBy : undefined,
            answeredAt:
              typeof q.answeredAt === "number" ? q.answeredAt : undefined,
            createdAt:
              typeof q.createdAt === "number" ? q.createdAt : Date.now(),
          });
        }
      }
    }

    if (
      parsed.guildKeywordTriggers &&
      typeof parsed.guildKeywordTriggers === "object"
    ) {
      const validModes = new Set<GuildTriggerMatchMode>([
        "contains",
        "exact",
        "startsWith",
      ]);
      for (const [gid, list] of Object.entries(parsed.guildKeywordTriggers)) {
        if (!Array.isArray(list)) continue;
        const cleaned: GuildKeywordTriggerEntry[] = [];
        for (const t of list) {
          if (t && typeof t.id === "string" && typeof t.keyword === "string") {
            cleaned.push({
              id: t.id,
              guildId: gid,
              keyword: t.keyword,
              matchMode:
                typeof t.matchMode === "string" &&
                validModes.has(t.matchMode as GuildTriggerMatchMode)
                  ? (t.matchMode as GuildTriggerMatchMode)
                  : "contains",
              reaction: typeof t.reaction === "string" ? t.reaction : undefined,
              reply: typeof t.reply === "string" ? t.reply : undefined,
              cooldownSec:
                typeof t.cooldownSec === "number" && t.cooldownSec >= 0
                  ? Math.min(3600, Math.floor(t.cooldownSec))
                  : 15,
              enabled: typeof t.enabled === "boolean" ? t.enabled : true,
              hitCount:
                typeof t.hitCount === "number" && t.hitCount >= 0
                  ? Math.floor(t.hitCount)
                  : 0,
              createdBy:
                typeof t.createdBy === "string" ? t.createdBy : "admin",
              createdAt:
                typeof t.createdAt === "number" ? t.createdAt : Date.now(),
            });
          }
        }
        if (cleaned.length > 0) guildKeywordTriggerStore.set(gid, cleaned);
      }
    }

  },
});
