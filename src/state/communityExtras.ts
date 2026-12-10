import { persistState, registerStateSlice } from "./persistence.js";
import type {
  GuildRecruitTemplate,
  GuildThreadKeeperConfig,
  GuildVcStatsMonthly,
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
      users: {},
      pairs: {},
      byHour: {},
    };
    vcStatsMonthlyStore.set(key, bucket);
  }
  return bucket;
}

export function recordVcUserDuration(input: {
  guildId: string;
  month: string;
  userId: string;
  userName: string;
  seconds: number;
  hourKey: string;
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
  bucket.byHour[input.hourKey] = (bucket.byHour[input.hourKey] ?? 0) + sec;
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
}

registerStateSlice({
  serialize: () => ({
    recruitTemplates: [...recruitTemplateStore.values()],
    vcStatsMonthly: Object.fromEntries(vcStatsMonthlyStore),
    threadKeeperConfigs: Object.fromEntries(threadKeeperStore),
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
            users: { ...(v.users ?? {}) },
            pairs: { ...(v.pairs ?? {}) },
            byHour: { ...(v.byHour ?? {}) },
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
  },
});
