import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { ApplicationCommandOptionType } from "discord.js";
import { getRegisteredSlashCommands } from "../commands/index.js";
import { config } from "../config.js";
import {
  getRecentActivityEvents,
  recordActivityEvent,
  subscribeActivityFeed,
} from "../discord/activityFeed.js";
import { externalApiBreaker } from "../discord/circuitBreaker.js";
import { GACHA_ITEMS } from "../discord/coinManager.js";
import { runInMemoryCleanup } from "../discord/memoryCleanup.js";
import {
  getModerationHistory,
  getModerationSummaryByGuild,
  subscribeModerationHistory,
} from "../discord/moderationHistory.js";
import {
  applyPetDecay,
  determinePetPersonality,
  getPetLevelFromXp,
  getPetStageInfo,
  PET_PERSONALITY_INFO,
  PET_SPECIES_LABELS,
  PET_WEATHER_INFO,
} from "../discord/petManager.js";
import { renderPetCardGif } from "../discord/petRenderer.js";
import {
  calculateLevelFromXp,
  xpRequiredForLevel,
} from "../discord/rankSystem.js";
import { getRegisteredSchedulers } from "../discord/schedulerRegistry.js";
import {
  buildUsageCsv,
  estimateCounterCostUsd,
  estimateUsageCostUsd,
  formatMonthKey,
  getPreviousMonthKeyFromStr,
  type UsageExportType,
} from "../discord/usage.js";
import { resolveWatchTarget } from "../discord/watchNotifier.js";
import { findWeatherArea, WEATHER_AREAS } from "../discord/weatherAlert.js";
import {
  listLogFiles,
  readRecentLogLines,
  subscribeLogLine,
  summarizeRecentErrors,
  type LogFilterLevel,
} from "../logger.js";
import {
  addChannelMemory,
  addGuildCoins,
  addReminder,
  clearHistory,
  clearUsageBudgetConfig,
  flushPersistStateSync,
  getAllActivityGuildIds,
  getAllCommandUsageDaily,
  getAllCountdowns,
  getAllDailyUsage,
  getAllDigests,
  getAllGitHubWatches,
  getAllGuildEvents,
  getAllGuildPets,
  getAllGuildUserXp,
  getAllMonthlyUsage,
  getAllPriceAlerts,
  getAllProgressionGuildIds,
  getAllQuakeAlerts,
  getAllReminders,
  getAllRssSubscriptions,
  getAllScheduledAnnouncements,
  getAllSteamWatches,
  getAllTrainAlerts,
  getAllWatchSubscriptions,
  getAllWeatherAlerts,
  getBotPresenceConfig,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
  getDashboardChatSettingsSnapshot,
  getDashboardCommunityPostsSnapshot,
  getDashboardGamesSnapshot,
  getDashboardModerationSnapshot,
  getGuildActivityDaily,
  getGuildCoinUser,
  getGuildCoinUsers,
  getGuildEvent,
  getGuildPet,
  getGuildPetHallOfFame,
  getGuildRankConfig,
  getGuildSuggestion,
  getGuildTicketConfig,
  getGuildUserXp,
  getMonthlyUsage,
  getMutedChannels,
  getUsageBudgetConfig,
  muteChannel,
  PERSONA_PRESETS,
  removeChannelDigest,
  removeChannelMemory,
  removeChannelQuakeAlert,
  removeChannelSticky,
  removeChannelTranslateBridge,
  removeChannelWeatherAlert,
  removeCountdown,
  removeGitHubWatch,
  removeGuildAuditLogConfig,
  removeGuildAutoModConfig,
  removeGuildBirthday,
  removeGuildEvent,
  removeGuildQuote,
  removeGuildTempVcConfig,
  removeGuildTicketConfig,
  removeGuildWelcomeConfig,
  removePriceAlert,
  removeReminder,
  removeRssSubscription,
  removeScheduledAnnouncement,
  removeSteamWatch,
  removeTrainAlert,
  removeWatchSubscription,
  saveCountdown,
  saveGitHubWatch,
  saveGuildEvent,
  savePriceAlert,
  saveRssSubscription,
  saveScheduledAnnouncement,
  saveSteamWatch,
  saveTrainAlert,
  saveWatchSubscription,
  setBotPresenceConfig,
  setChannelCustomPersona,
  setChannelDigest,
  setChannelModel,
  setChannelPersonaPreset,
  setChannelQuakeAlert,
  setChannelSticky,
  setChannelThinkingLevel,
  setChannelTranslateBridge,
  setChannelWeatherAlert,
  setGuildAdminGuard,
  setGuildAuditLogConfig,
  setGuildAutoModConfig,
  setGuildBirthday,
  setGuildRankConfig,
  setGuildTempVcConfig,
  setGuildTicketConfig,
  setGuildUserXp,
  setGuildWelcomeConfig,
  setUsageBudgetConfig,
  unmuteChannel,
  updateChannelMemory,
  upsertGuildSuggestion,
} from "../state.js";
import {
  isGuildSplitPersistenceEnabled,
  restoreStateFromParsed,
  STATE_BACKUP_DIR,
  STATE_FILE_PATH,
  subscribeStateChange,
} from "../state/persistence.js";
import type {
  GuildSuggestionEntry,
  GuildSuggestStatus,
  PersistedState,
  PresenceActivityKind,
  ScheduledAnnouncementEmbed,
  ThinkingLevelKey,
  TranslateBridgePair,
} from "../state/types.js";
import { listStateBackups } from "../statePersistence.js";
import { DASHBOARD_HTML } from "./dashboardHtml.js";

const USD_TO_JPY = 150;
const MAX_BODY_BYTES = 64 * 1024;

export interface DashboardOptions {
  port: number;
  host?: string;
  token?: string;
  getClientStats?: () => {
    guilds: number;
    pingMs: number;
    botTag?: string;
    guildNames?: Record<string, string>;
    permissionChecks?: Array<{
      guildId: string;
      guildName: string;
      missing: string[];
    }>;
    textChannels?: Array<{
      id: string;
      name: string;
      guildId: string;
      guildName: string;
    }>;
    voiceChannels?: Array<{
      id: string;
      name: string;
      guildId: string;
      guildName: string;
    }>;
    roles?: Array<{
      id: string;
      name: string;
      guildId: string;
      guildName: string;
    }>;
  };
  onPresenceUpdated?: () => void;
  onTriggerMonitorPoll?: (
    kind: "watch" | "github" | "rss" | "steam",
  ) => Promise<{ checked: number; notified: number; errors: number }>;
  onSendAnnouncement?: (input: {
    channelId: string;
    content?: string;
    embed?: ScheduledAnnouncementEmbed;
  }) => Promise<void>;
  onResyncCommands?: () => Promise<{
    guildCount: number;
    commandCount: number;
  }>;
  onRunPlayground?: (input: {
    prompt: string;
    model?: string;
    systemInstruction?: string;
    thinkingLevel?: ThinkingLevelKey;
  }) => Promise<{ text: string; usedModel: string; latencyMs: number }>;
  resolveWatchTargetFn?: typeof resolveWatchTarget;
  onSuggestionUpdated?: (
    entry: GuildSuggestionEntry,
    options?: { notifyDiscord?: boolean },
  ) => Promise<{ messageUpdated: boolean; notified: boolean }>;
  onPostRolePanel?: (input: {
    channelId: string;
    title: string;
    description?: string;
    roles: Array<{ id: string; label?: string }>;
  }) => Promise<{ messageId: string; roleCount: number }>;
}

export interface RunningDashboardServer {
  server: http.Server;
  url: string;
  port: number;
  close(): Promise<void>;
}

export interface DashboardServerHandle {
  server: http.Server;
  dispose(): void;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function checkAuth(
  req: IncomingMessage,
  url: URL,
  token?: string,
): boolean {
  if (!token) return true;
  const authHeader = req.headers.authorization;
  if (authHeader === `Bearer ${token}`) return true;
  if (url.searchParams.get("token") === token) return true;
  return false;
}

function calcP95(samples: number[] | undefined): number {
  if (!samples || samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx]);
}

function buildUsageResponse(monthParam?: string | null) {
  const currentMonth = formatMonthKey(new Date());
  const monthKey =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonth;
  const bucket = getMonthlyUsage(monthKey);
  const costUsd = estimateUsageCostUsd(bucket);
  const costJpy = Math.round(costUsd * USD_TO_JPY);
  const budget = getUsageBudgetConfig();

  const recentMonths: string[] = [];
  let cursor = monthKey;
  for (let i = 0; i < 6; i++) {
    recentMonths.unshift(cursor);
    cursor = getPreviousMonthKeyFromStr(cursor);
  }
  const trend = recentMonths.map((mk) => {
    const b = getMonthlyUsage(mk);
    const usd = estimateUsageCostUsd(b);
    return {
      month: mk,
      requests: b.requests,
      totalTokens: b.totalTokens,
      costUsd: Number(usd.toFixed(4)),
      costJpy: Math.round(usd * USD_TO_JPY),
    };
  });

  const availableMonths = [
    ...new Set([currentMonth, ...getAllMonthlyUsage().map(([m]) => m)]),
  ].sort((a, b) => b.localeCompare(a));

  const models = Object.entries(bucket.byModel)
    .map(([model, c]) => {
      const usd = estimateCounterCostUsd(model, c);
      return {
        model,
        requests: c.requests,
        totalTokens: c.totalTokens,
        costUsd: Number(usd.toFixed(4)),
        costJpy: Math.round(usd * USD_TO_JPY),
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd);

  const heavyFeatures = Object.entries(bucket.byFeature ?? {})
    .filter(([, c]) => c.requests > 0)
    .map(([feature, c]) => ({
      feature,
      requests: c.requests,
      totalTokens: c.totalTokens,
      avgTokens: Math.round(c.totalTokens / c.requests),
    }))
    .sort((a, b) => b.avgTokens - a.avgTokens)
    .slice(0, 5);

  const ioTotal = bucket.promptTokens + bucket.candidatesTokens;
  const inputPercent =
    ioTotal > 0 ? Math.round((bucket.promptTokens / ioTotal) * 100) : 0;
  const outputPercent = ioTotal > 0 ? 100 - inputPercent : 0;

  // 3時間ごとの時間帯別アクティビティ
  const hourBuckets = [
    "00-03",
    "03-06",
    "06-09",
    "09-12",
    "12-15",
    "15-18",
    "18-21",
    "21-24",
  ].map((label, idx) => {
    let count = 0;
    for (let h = idx * 3; h < idx * 3 + 3; h++) {
      count += bucket.byHour?.[String(h).padStart(2, "0")] ?? 0;
    }
    return { label, count };
  });

  // ヘビーユーザー Top 10
  const topUsers = Object.entries(bucket.byUser ?? {})
    .map(([userId, u]) => ({
      userId,
      name: u.name || userId,
      requests: u.requests,
      totalTokens: u.totalTokens,
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 10);

  // サーバー別内訳
  const byGuild = Object.entries(bucket.byGuild ?? {})
    .map(([guildId, g]) => ({
      guildId,
      name: g.name || guildId,
      requests: g.requests,
      totalTokens: g.totalTokens,
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 10);

  // Flash 系（gemini-2.5-flash 単価）へ寄せた場合の節約試算
  const flashEstUsd = estimateCounterCostUsd("gemini-2.5-flash", {
    requests: bucket.requests,
    promptTokens: bucket.promptTokens,
    candidatesTokens: bucket.candidatesTokens,
    thoughtsTokens: bucket.thoughtsTokens,
    totalTokens: bucket.totalTokens,
  });
  const savedUsd = Math.max(0, costUsd - flashEstUsd);
  const flashSavings = {
    savedUsd: Number(savedUsd.toFixed(4)),
    savedJpy: Math.round(savedUsd * USD_TO_JPY),
    flashEstJpy: Math.round(flashEstUsd * USD_TO_JPY),
  };

  const h = bucket.health;
  const healthSummary = h
    ? (() => {
        const attempts = h.successCount + h.errorCount;
        const successRate =
          attempts > 0 ? Math.round((h.successCount / attempts) * 100) : 100;
        const avgLatencyMs =
          h.successCount > 0
            ? Math.round(h.totalLatencyMs / h.successCount)
            : 0;
        const topFb = Object.entries(h.fallbackTransitions ?? {}).sort(
          (a, b) => b[1] - a[1],
        )[0];
        return {
          successCount: h.successCount,
          errorCount: h.errorCount,
          successRate,
          avgLatencyMs,
          p95LatencyMs: calcP95(h.latencySamples),
          maxLatencyMs: Math.round(h.maxLatencyMs ?? 0),
          maxLatencyFeature: h.maxLatencyFeature ?? null,
          fallbackCount: h.fallbackCount,
          topFallbackRoute: topFb ? `${topFb[0]} (${topFb[1]}回)` : null,
          errorsByType: {
            rate_limit: h.errorsByType?.rate_limit ?? 0,
            overloaded: h.errorsByType?.overloaded ?? 0,
            timeout: h.errorsByType?.timeout ?? 0,
            other: h.errorsByType?.other ?? 0,
          },
        };
      })()
    : null;

  // 選択月の日別コストカレンダー（1日〜末日のヒートマップ）
  const [hmYearStr, hmMonthStr] = monthKey.split("-");
  const hmYear = Number(hmYearStr);
  const hmMonth = Number(hmMonthStr);
  const daysInMonth =
    Number.isFinite(hmYear) && Number.isFinite(hmMonth)
      ? new Date(hmYear, hmMonth, 0).getDate()
      : 31;
  const dailyMap = new Map(getAllDailyUsage());
  const rawHeatmapDays = Array.from({ length: daysInMonth }, (_, idx) => {
    const day = idx + 1;
    const date = `${monthKey}-${String(day).padStart(2, "0")}`;
    const weekday = new Date(hmYear, hmMonth - 1, day).getDay();
    const d = dailyMap.get(date);
    const dCostUsd = d ? estimateUsageCostUsd(d) : 0;
    return {
      date,
      day,
      weekday,
      requests: d?.requests ?? 0,
      totalTokens: d?.totalTokens ?? 0,
      costUsd: Number(dCostUsd.toFixed(4)),
      costJpy: Math.round(dCostUsd * USD_TO_JPY),
    };
  });
  const maxHeatmapTokens = rawHeatmapDays.reduce(
    (max, item) => Math.max(max, item.totalTokens),
    0,
  );
  const dailyHeatmap = rawHeatmapDays.map((item) => {
    let intensity = 0;
    if (item.totalTokens > 0 && maxHeatmapTokens > 0) {
      const ratio = item.totalTokens / maxHeatmapTokens;
      intensity = ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
    }
    return { ...item, intensity };
  });

  return {
    monthKey,
    availableMonths,
    total: {
      requests: bucket.requests,
      promptTokens: bucket.promptTokens,
      candidatesTokens: bucket.candidatesTokens,
      totalTokens: bucket.totalTokens,
    },
    ioRatio: { inputPercent, outputPercent },
    costUsd: Number(costUsd.toFixed(4)),
    costJpy,
    budgetJpy: budget?.monthlyBudgetJpy ?? null,
    budgetPercent:
      budget && budget.monthlyBudgetJpy > 0
        ? Math.round((costJpy / budget.monthlyBudgetJpy) * 100)
        : null,
    models,
    heavyFeatures,
    hourBuckets,
    topUsers,
    byGuild,
    flashSavings,
    healthSummary,
    trend,
    dailyHeatmap,
  };
}

function buildPetsResponse(guildNames: Record<string, string>) {
  const now = Date.now();
  const active = getAllGuildPets().map((raw) => {
    const pet = applyPetDecay(raw, now);
    const level = getPetLevelFromXp(pet.xp);
    const stage = getPetStageInfo(pet.species, level, pet.evolutionRoute);
    const personality = determinePetPersonality(pet);
    const personalityMeta = PET_PERSONALITY_INFO[personality];
    const weatherMeta = pet.weatherCondition
      ? PET_WEATHER_INFO[pet.weatherCondition]
      : null;
    return {
      guildId: pet.guildId,
      guildName: guildNames[pet.guildId] ?? null,
      name: pet.name,
      species: pet.species,
      speciesLabel: PET_SPECIES_LABELS[pet.species],
      shiny: Boolean(pet.isShiny),
      level,
      xp: pet.xp,
      stageTitle: `${stage.emoji} ${stage.title}`,
      hunger: pet.hunger,
      happiness: pet.happiness,
      cleanliness: pet.cleanliness,
      isSick: Boolean(pet.isSick),
      personality: `${personalityMeta.emoji} ${personalityMeta.name}`,
      weather: weatherMeta ? `${weatherMeta.emoji} ${weatherMeta.label}` : "未設定",
      inAdventure: Boolean(pet.activeAdventure),
      adventureEndsAt: pet.activeAdventure?.endsAt ?? null,
    };
  });

  const guildIds = getAllProgressionGuildIds();
  const hallOfFame = guildIds
    .flatMap((gid) =>
      getGuildPetHallOfFame(gid).map((h) => ({
        guildId: gid,
        guildName: guildNames[gid] ?? null,
        generation: h.generation,
        name: h.name,
        species: h.species,
        speciesLabel: PET_SPECIES_LABELS[h.species],
        isShiny: Boolean(h.isShiny),
        finalLevel: h.level,
        graduatedAt: h.graduatedAt,
      })),
    )
    .sort((a, b) => b.graduatedAt - a.graduatedAt);

  return { active, hallOfFame };
}

function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildCommunityResponse(
  guildIdParam: string | null,
  guildNames: Record<string, string>,
) {
  const allGuildIds = [
    ...new Set([
      ...Object.keys(guildNames),
      ...getAllProgressionGuildIds(),
      ...getAllActivityGuildIds(),
    ]),
  ];
  const guilds = allGuildIds.map((gid) => ({
    guildId: gid,
    guildName: guildNames[gid] ?? gid,
  }));

  const selectedGuildId =
    guildIdParam && allGuildIds.includes(guildIdParam)
      ? guildIdParam
      : (allGuildIds[0] ?? null);

  if (!selectedGuildId) {
    return {
      guilds: [],
      selectedGuildId: null,
      topCoins: [],
      topXp: [],
      knownUsers: [],
      rankConfig: null,
      activity14d: [],
      activityHeatmap: { maxCount: 0, peak: null, rows: [] },
      totalMessages14d: 0,
    };
  }

  const allCoinUsers = getGuildCoinUsers(selectedGuildId);
  const allXpUsers = getAllGuildUserXp(selectedGuildId);

  const topCoins = [...allCoinUsers]
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 10)
    .map((u) => ({
      userId: u.userId,
      userName: u.userName,
      balance: u.balance,
      totalEarned: u.totalEarned,
    }));

  const topXp = [...allXpUsers]
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 10)
    .map((u) => ({
      userId: u.userId,
      userName: u.userName,
      xp: u.xp,
      level: calculateLevelFromXp(u.xp).level,
    }));

  const knownUserMap = new Map<
    string,
    { userId: string; userName: string; balance: number; xp: number; level: number }
  >();
  for (const u of allCoinUsers) {
    knownUserMap.set(u.userId, {
      userId: u.userId,
      userName: u.userName || u.userId,
      balance: u.balance,
      xp: 0,
      level: 1,
    });
  }
  for (const u of allXpUsers) {
    const existing = knownUserMap.get(u.userId);
    const level = calculateLevelFromXp(u.xp).level;
    if (existing) {
      existing.xp = u.xp;
      existing.level = level;
      if (u.userName && existing.userName === u.userId) {
        existing.userName = u.userName;
      }
    } else {
      knownUserMap.set(u.userId, {
        userId: u.userId,
        userName: u.userName || u.userId,
        balance: 0,
        xp: u.xp,
        level,
      });
    }
  }
  const knownUsers = [...knownUserMap.values()].sort((a, b) =>
    a.userName.localeCompare(b.userName),
  );

  const dailyMap = getGuildActivityDaily(selectedGuildId);
  const activity14d: Array<{ date: string; count: number }> = [];
  const today = new Date();
  let totalMessages14d = 0;
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = formatLocalDateKey(d);
    const count = dailyMap[key]?.messages ?? 0;
    totalMessages14d += count;
    activity14d.push({ date: key, count });
  }

  const rawRankCfg = getGuildRankConfig(selectedGuildId);
  const rankConfig = {
    notifyLevelUp: rawRankCfg.notifyLevelUp,
    notifyChannelId: rawRankCfg.notifyChannelId ?? null,
    roleRewards: Object.entries(rawRankCfg.roleRewards ?? {})
      .map(([lv, roleId]) => ({ level: Number(lv), roleId }))
      .filter((r) => Number.isFinite(r.level) && r.roleId)
      .sort((a, b) => a.level - b.level),
  };

  // 曜日 (0=日..6=土) × 時間帯 (0..23) の 7×24 活性度ヒートマップ集計
  const weekdayLabels = ["日", "月", "火", "水", "木", "金", "土"];
  const matrix: number[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => 0),
  );
  for (const [dateKey, bucket] of Object.entries(dailyMap)) {
    const m = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) continue;
    const wd = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
    for (const [hKey, cnt] of Object.entries(bucket.byHour ?? {})) {
      const h = Number(hKey);
      if (Number.isInteger(h) && h >= 0 && h <= 23 && cnt > 0) {
        matrix[wd][h] += cnt;
      }
    }
  }
  let hmMaxCount = 0;
  let peak: {
    weekday: number;
    weekdayLabel: string;
    hour: number;
    count: number;
  } | null = null;
  for (let wd = 0; wd < 7; wd++) {
    for (let h = 0; h < 24; h++) {
      const c = matrix[wd][h];
      if (c > hmMaxCount) {
        hmMaxCount = c;
        peak = {
          weekday: wd,
          weekdayLabel: weekdayLabels[wd],
          hour: h,
          count: c,
        };
      }
    }
  }
  const activityHeatmap = {
    maxCount: hmMaxCount,
    peak,
    rows: weekdayLabels.map((label, wd) => ({
      weekday: wd,
      label,
      cells: Array.from({ length: 24 }, (_, h) => {
        const count = matrix[wd][h];
        let intensity = 0;
        if (count > 0 && hmMaxCount > 0) {
          const ratio = count / hmMaxCount;
          intensity = ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
        }
        return { hour: h, count, intensity };
      }),
    })),
  };

  return {
    guilds,
    selectedGuildId,
    topCoins,
    topXp,
    knownUsers,
    rankConfig,
    activity14d,
    activityHeatmap,
    totalMessages14d,
  };
}

function buildMonitorsResponse() {
  return {
    watch: getAllWatchSubscriptions().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      platform: s.platform,
      targetId: s.targetId,
      displayName: s.displayName,
      url: s.url,
      lastItemId: s.lastItemId ?? null,
      isLive: Boolean(s.isLive),
      includeShorts: s.includeShorts !== false,
      includeLive: s.includeLive !== false,
      mentionRoleId: s.mentionRoleId ?? null,
      createdAt: s.createdAt,
      label: `[${s.platform}] ${s.displayName} (${s.targetId})`,
      detail:
        s.platform === "youtube"
          ? `Shorts: ${s.includeShorts === false ? "除外" : "含む"} / 配信: ${s.includeLive === false ? "除外" : "含む"}${s.mentionRoleId ? " / ロール通知あり" : ""}`
          : `${s.isLive ? "🔴 配信中" : "⚪ オフライン"}${s.mentionRoleId ? " / ロール通知あり" : ""}`,
    })),
    github: getAllGitHubWatches().map((g) => ({
      id: g.id,
      channelId: g.channelId,
      label: `${g.repo} (${g.mode})`,
      detail: g.lastItemId ?? "未同期",
    })),
    rss: getAllRssSubscriptions().map((r) => ({
      id: r.id,
      channelId: r.channelId,
      label: r.title || r.feedUrl,
      detail: r.feedUrl,
    })),
    steam: getAllSteamWatches().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      label: `${s.name} (AppID: ${s.appId})`,
      detail:
        s.lastDiscountPercent !== undefined
          ? `-${s.lastDiscountPercent}%`
          : "監視中",
    })),
    weather: getAllWeatherAlerts().map((w) => ({
      id: w.channelId,
      channelId: w.channelId,
      label: w.areaName,
      detail: `朝予報: ${w.morningReportHour ?? 7}時`,
    })),
    quake: getAllQuakeAlerts().map((q) => ({
      id: q.channelId,
      channelId: q.channelId,
      label: `震度${q.minScale / 10}以上`,
      detail: q.prefectureFilter || "全国",
    })),
    train: getAllTrainAlerts().map((t) => ({
      id: t.id,
      channelId: t.channelId,
      label: t.lineName,
      detail: t.commuteOnly ? "朝のみ(6-10時)" : "終日",
    })),
    price: getAllPriceAlerts().map((p) => ({
      id: p.id,
      channelId: p.channelId,
      label: `${p.displayName} (${p.symbol})`,
      detail: `${p.targetPrice} ${p.currency} ${p.direction === "above" ? "以上" : "以下"}`,
    })),
    weatherAreas: WEATHER_AREAS.map((a) => ({ key: a.key, name: a.name })),
  };
}

function buildTasksResponse() {
  return {
    reminders: getAllReminders()
      .sort((a, b) => a.remindAt - b.remindAt)
      .map((r) => ({
        id: r.id,
        channelId: r.channelId,
        message: r.message,
        fireAt: r.remindAt,
        repeatLabel: r.repeat ?? null,
      })),
    digests: getAllDigests().map((d) => ({
      channelId: d.channelId,
      time: d.time,
      topic: d.topic,
      location: d.lastSentDate ? `最終送信: ${d.lastSentDate}` : null,
    })),
    scheduledAnnouncements: getAllScheduledAnnouncements().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      sendAt: s.sendAt,
      title: s.embed?.title || null,
      content: s.content || s.embed?.description || "",
      rawContent: s.content || "",
      embedTitle: s.embed?.title || "",
      embedDescription: s.embed?.description || "",
      hasEmbed: Boolean(s.embed),
    })),
    mutedChannels: getMutedChannels(),
  };
}

function buildAiSettingsResponse() {
  const chat = getDashboardChatSettingsSnapshot();
  const mod = getDashboardModerationSnapshot();
  const channelIds = [
    ...new Set([
      ...Object.keys(chat.models),
      ...Object.keys(chat.personas),
      ...Object.keys(chat.thinkingLevels),
      ...Object.keys(chat.translateBridges),
      ...Object.keys(mod.stickies),
    ]),
  ].sort();

  const channels = channelIds.map((channelId) => {
    const chPersona = chat.personas[channelId];
    const matchedPresetKey = chPersona
      ? Object.entries(PERSONA_PRESETS).find(
          ([, p]) => p.instruction === chPersona.instruction,
        )?.[0] ?? "custom"
      : null;
    return {
      channelId,
      model: chat.models[channelId] ?? null,
      persona: chPersona?.label ?? null,
      personaPreset: matchedPresetKey,
      personaInstruction: chPersona?.instruction ?? null,
      thinkingLevel: chat.thinkingLevels[channelId] ?? null,
      translateBridge: chat.translateBridges[channelId]?.pair ?? null,
      stickyTitle:
        mod.stickies[channelId]?.title ??
        (mod.stickies[channelId] ? "固定案内" : null),
    };
  });

  const personaPresets = Object.entries(PERSONA_PRESETS).map(([key, p]) => ({
    key,
    label: p.label,
    instruction: p.instruction,
  }));

  const memories = Object.entries(chat.memories).flatMap(([channelId, list]) =>
    list.map((m) => ({
      channelId,
      id: m.id,
      text: m.text,
      addedBy: m.addedBy,
      createdAt: m.createdAt,
    })),
  );

  const conversations = chat.conversations.sort(
    (a, b) => b.messageCount - a.messageCount,
  );

  return {
    channels,
    memories,
    conversations,
    personaPresets,
    defaultModel: config.geminiModel,
  };
}

function buildGamesResponse(guildNames: Record<string, string>) {
  const games = getDashboardGamesSnapshot();
  const todayKey = formatLocalDateKey(new Date());

  // 戦績リーダーボード横断集計
  const playerMap = new Map<
    string,
    {
      userId: string;
      name: string;
      ogiriPlays: number;
      ogiriAvg: number;
      rankingPlays: number;
      rankingBest: number;
      synchroPlays: number;
      synchroMatches: number;
    }
  >();

  const ensurePlayer = (userId: string, name: string) => {
    const existing = playerMap.get(userId);
    if (existing) {
      if (name && existing.name === userId) existing.name = name;
      return existing;
    }
    const created = {
      userId,
      name: name || userId,
      ogiriPlays: 0,
      ogiriAvg: 0,
      rankingPlays: 0,
      rankingBest: 0,
      synchroPlays: 0,
      synchroMatches: 0,
    };
    playerMap.set(userId, created);
    return created;
  };

  for (const guildMap of Object.values(games.ogiriStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const p = ensurePlayer(uid, s.name);
      p.ogiriPlays += s.roundsPlayed;
      if (s.roundsPlayed > 0) {
        p.ogiriAvg = Math.round((s.totalScore / s.roundsPlayed) * 10) / 10;
      }
    }
  }
  for (const guildMap of Object.values(games.rankingStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const p = ensurePlayer(uid, s.name);
      p.rankingPlays += s.gamesPlayed;
      p.rankingBest = Math.max(p.rankingBest, s.totalPoints);
    }
  }
  for (const srv of Object.values(games.synchroStats)) {
    for (const [uid, s] of Object.entries(srv.users ?? {})) {
      const p = ensurePlayer(uid, s.name);
      p.synchroPlays += s.rounds;
      p.synchroMatches += s.majorityHits;
    }
  }

  const leaderboard = [...playerMap.values()]
    .sort(
      (a, b) =>
        b.ogiriPlays +
        b.rankingPlays +
        b.synchroPlays -
        (a.ogiriPlays + a.rankingPlays + a.synchroPlays),
    )
    .slice(0, 15);

  // ガチャコレクション & UR 所持状況
  const totalGachaItems = GACHA_ITEMS.length;
  const urIds = new Set(
    GACHA_ITEMS.filter((i) => i.rarity === "UR").map((i) => i.id),
  );
  const gachaCollections = getAllProgressionGuildIds()
    .flatMap((gid) =>
      getGuildCoinUsers(gid)
        .filter(
          (u) =>
            Object.keys(u.collection ?? {}).length > 0 ||
            (u.ownedTitles?.length ?? 0) > 0,
        )
        .map((u) => {
          const ownedIds = Object.keys(u.collection ?? {});
          const urCount = ownedIds.filter((id) => urIds.has(id)).length;
          return {
            guildId: gid,
            guildName: guildNames[gid] ?? gid,
            userId: u.userId,
            userName: u.userName,
            uniqueCount: ownedIds.length,
            totalItems: totalGachaItems,
            completionPercent:
              totalGachaItems > 0
                ? Math.round((ownedIds.length / totalGachaItems) * 100)
                : 0,
            urCount,
            titles: u.ownedTitles ?? [],
            equippedTitle: u.equippedTitle ?? null,
          };
        }),
    )
    .sort((a, b) => b.uniqueCount - a.uniqueCount)
    .slice(0, 20);

  // 本日の AI おみくじ結果
  const todayFortunes = games.dailyFortunes
    .filter((f) => f.dateKey === todayKey)
    .map((f) => ({
      userId: f.userId,
      rank: f.rank,
      summary: f.headline,
      luckyItem: f.luckyItem,
      luckyColor: f.luckyColor,
    }));

  return { leaderboard, gachaCollections, todayFortunes, todayKey };
}

function buildGuildAdminResponse(guildNames: Record<string, string>) {
  const chat = getDashboardChatSettingsSnapshot();
  const mod = getDashboardModerationSnapshot();
  const posts = getDashboardCommunityPostsSnapshot();
  const guardSet = new Set(chat.adminGuardGuildIds);

  const guildIds = [
    ...new Set([
      ...Object.keys(guildNames),
      ...chat.adminGuardGuildIds,
      ...Object.keys(mod.auditLogs),
      ...Object.keys(mod.autoMods),
      ...Object.keys(mod.tempVcs),
      ...Object.keys(mod.ticketConfigs),
      ...Object.keys(mod.welcomes),
    ]),
  ];

  const guilds = guildIds.map((guildId) => ({
    guildId,
    guildName: guildNames[guildId] ?? guildId,
    adminGuard: guardSet.has(guildId),
    auditLogChannelId: mod.auditLogs[guildId]?.logChannelId ?? null,
    autoModEnabled: Boolean(mod.autoMods[guildId]),
    tempVcLobbyId: mod.tempVcs[guildId]?.lobbyChannelId ?? null,
    tempVcNameTemplate: mod.tempVcs[guildId]?.nameTemplate ?? null,
    tempVcUserLimit: mod.tempVcs[guildId]?.userLimit ?? null,
    ticketEnabled: Boolean(mod.ticketConfigs[guildId]),
    ticketSupportRoleId: mod.ticketConfigs[guildId]?.supportRoleId ?? null,
    ticketLogChannelId: mod.ticketConfigs[guildId]?.logChannelId ?? null,
    ticketCounter: mod.ticketConfigs[guildId]?.counter ?? 0,
    welcomeChannelId: mod.welcomes[guildId]?.channelId ?? null,
  }));

  const suggestions = posts.suggestions
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => ({
      id: s.id,
      guildId: s.guildId,
      guildName: guildNames[s.guildId] ?? s.guildId,
      number: s.number,
      content: s.title ? `${s.title}: ${s.body}` : s.body,
      authorName: s.anonymous ? "匿名" : s.authorName,
      status: s.status,
      reviewNote: s.reviewNote ?? null,
      reviewedBy: s.reviewedBy ?? null,
      upvotes: s.upvotes.length,
      downvotes: s.downvotes.length,
      createdAt: s.createdAt,
    }));

  const quotes = Object.entries(posts.quotes)
    .flatMap(([scopeId, list]) =>
      list.map((q) => ({
        scopeId,
        guildName: guildNames[scopeId] ?? scopeId,
        id: q.id,
        authorName: q.authorName,
        content: q.content,
        stars: q.stars,
        savedAt: q.savedAt,
      })),
    )
    .sort((a, b) => b.savedAt - a.savedAt);

  const events = getAllGuildEvents()
    .sort((a, b) => a.eventAt - b.eventAt)
    .map((e) => ({
      id: e.id,
      guildId: e.guildId ?? "",
      guildName: (e.guildId && guildNames[e.guildId]) || e.guildId || "-",
      channelId: e.channelId,
      title: e.title,
      description: e.description ?? null,
      capacity: e.capacity ?? null,
      startsAt: e.eventAt,
      closed: Boolean(e.closed),
      goingCount: Object.values(e.rsvps).filter((r) => r.status === "join").length,
    }));

  const birthdays = Object.entries(posts.birthdays).flatMap(([gid, list]) =>
    list.map((b) => ({
      guildId: gid,
      guildName: guildNames[gid] ?? gid,
      userId: b.userId,
      userName: b.userName,
      month: b.month,
      day: b.day,
      note: b.note ?? null,
    })),
  );

  const countdowns = getAllCountdowns().map((c) => ({
    id: c.id,
    channelId: c.channelId,
    title: c.title,
    targetDate: c.targetDate,
    notifyMode: c.mode,
    hour: c.hour,
    note: c.note ?? null,
  }));

  const moderationHistory = getModerationHistory(50);
  const moderationSummary = getModerationSummaryByGuild(guildNames);

  return {
    guilds,
    suggestions,
    quotes,
    events,
    birthdays,
    countdowns,
    moderationHistory,
    moderationSummary,
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function buildMonthlyReportPayload(
  monthParam: string | null,
  guildNames: Record<string, string>,
) {
  const usage = buildUsageResponse(monthParam);
  const bucket = getMonthlyUsage(usage.monthKey);
  const topFeatures = Object.entries(bucket.byFeature ?? {})
    .map(([feature, c]) => ({
      feature,
      requests: c.requests,
      totalTokens: c.totalTokens,
    }))
    .sort((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens)
    .slice(0, 10);

  const guildIds = [
    ...new Set([
      ...Object.keys(guildNames),
      ...getAllActivityGuildIds(),
      ...usage.byGuild.map((g) => g.guildId),
    ]),
  ];
  const today = new Date();
  const serverActivity = guildIds
    .map((gid) => {
      const daily = getGuildActivityDaily(gid);
      let messages14d = 0;
      for (let i = 0; i < 14; i++) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        messages14d += daily[formatLocalDateKey(d)]?.messages ?? 0;
      }
      const apiRow = usage.byGuild.find((g) => g.guildId === gid);
      return {
        guildId: gid,
        guildName: guildNames[gid] ?? apiRow?.name ?? gid,
        messages14d,
        apiRequests: apiRow?.requests ?? 0,
        apiTokens: apiRow?.totalTokens ?? 0,
      };
    })
    .sort((a, b) => b.messages14d - a.messages14d || b.apiRequests - a.apiRequests);

  const errorSummary = summarizeRecentErrors({ maxFiles: 7, topN: 5 });
  const moderationSummary = getModerationSummaryByGuild(guildNames);

  return {
    generatedAt: new Date().toISOString(),
    monthKey: usage.monthKey,
    usage,
    topFeatures,
    serverActivity,
    errorSummary,
    moderationSummary,
  };
}

function renderMonthlyReportMarkdown(
  data: ReturnType<typeof buildMonthlyReportPayload>,
): string {
  const { usage, topFeatures, serverActivity, errorSummary, moderationSummary } =
    data;
  const lines: string[] = [
    `# Discord Gemini Bot 月次運用レポート (${data.monthKey})`,
    "",
    `- 生成日時: ${data.generatedAt}`,
    "",
    "## 1. API 使用量・コストサマリー",
    "",
    "| 項目 | 値 |",
    "| --- | --- |",
    `| 総リクエスト数 | ${usage.total.requests.toLocaleString()} 回 |`,
    `| 総トークン数 | ${usage.total.totalTokens.toLocaleString()} (入力 ${usage.ioRatio.inputPercent}% / 出力 ${usage.ioRatio.outputPercent}%) |`,
    `| 概算コスト | ¥${usage.costJpy.toLocaleString()} ($${usage.costUsd.toFixed(4)}) |`,
    `| 月間予算進捗 | ${usage.budgetJpy ? `¥${usage.costJpy.toLocaleString()} / ¥${usage.budgetJpy.toLocaleString()} (${usage.budgetPercent}%)` : "未設定"} |`,
    `| Flash 統一時の節約試算 | ¥${usage.flashSavings.savedJpy.toLocaleString()} |`,
    "",
  ];

  if (usage.healthSummary) {
    const h = usage.healthSummary;
    lines.push(
      "## 2. API 健全性",
      "",
      `- 成功率: **${h.successRate}%** (成功 ${h.successCount} / エラー ${h.errorCount})`,
      `- 応答時間: 平均 ${h.avgLatencyMs} ms / P95 ${h.p95LatencyMs} ms / 最遅 ${h.maxLatencyMs} ms`,
      `- フォールバック回数: ${h.fallbackCount} 回 (${h.topFallbackRoute ?? "切替なし"})`,
      `- エラー種別: 429=${h.errorsByType.rate_limit}, 503=${h.errorsByType.overloaded}, Timeout=${h.errorsByType.timeout}, その他=${h.errorsByType.other}`,
      "",
    );
  }

  lines.push("## 3. 人気コマンド・機能 Top 10", "");
  if (topFeatures.length === 0) {
    lines.push("_データなし_", "");
  } else {
    lines.push("| 順位 | コマンド / 機能 | 実行回数 | 総トークン |", "| --- | --- | ---: | ---: |");
    topFeatures.forEach((f, idx) => {
      lines.push(
        `| #${idx + 1} | ${f.feature} | ${f.requests.toLocaleString()} | ${f.totalTokens.toLocaleString()} |`,
      );
    });
    lines.push("");
  }

  lines.push("## 4. サーバー活性度＆利用状況", "");
  if (serverActivity.length === 0) {
    lines.push("_データなし_", "");
  } else {
    lines.push(
      "| サーバー | 直近14日発言数 | 月間API回数 | 月間トークン |",
      "| --- | ---: | ---: | ---: |",
    );
    for (const s of serverActivity) {
      lines.push(
        `| ${s.guildName} | ${s.messages14d.toLocaleString()} | ${s.apiRequests.toLocaleString()} | ${s.apiTokens.toLocaleString()} |`,
      );
    }
    lines.push("");
  }

  lines.push(
    `## 5. エラー履歴サマリー（直近 ${errorSummary.scannedFiles} 日間 / 合計 ${errorSummary.totalErrors} 件）`,
    "",
  );
  if (errorSummary.topErrors.length === 0) {
    lines.push("直近のログにエラーはありません。", "");
  } else {
    lines.push("| 回数 | 最終発生 | エラー概要 |", "| ---: | --- | --- |");
    for (const e of errorSummary.topErrors) {
      lines.push(
        `| ${e.count} | ${e.lastSeen} | \`${e.sample.replace(/\|/g, "\\|")}\` |`,
      );
    }
    lines.push("");
  }

  if (moderationSummary.length > 0) {
    lines.push("## 6. AutoMod・監査ログ集計", "");
    lines.push(
      "| サーバー | 招待遮断 | 連投遮断 | 削除監査 | 編集監査 | 合計 |",
      "| --- | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const m of moderationSummary) {
      lines.push(
        `| ${m.guildName} | ${m.inviteBlocks} | ${m.spamBlocks} | ${m.auditDeletes} | ${m.auditEdits} | ${m.total} |`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

function renderMonthlyReportHtml(
  data: ReturnType<typeof buildMonthlyReportPayload>,
): string {
  const { usage, topFeatures, serverActivity, errorSummary, moderationSummary } =
    data;
  const featRows =
    topFeatures.length === 0
      ? '<tr><td colspan="4">データなし</td></tr>'
      : topFeatures
          .map(
            (f, i) =>
              `<tr><td>#${i + 1}</td><td>${escapeHtml(f.feature)}</td><td>${f.requests.toLocaleString()}</td><td>${f.totalTokens.toLocaleString()}</td></tr>`,
          )
          .join("");
  const srvRows =
    serverActivity.length === 0
      ? '<tr><td colspan="4">データなし</td></tr>'
      : serverActivity
          .map(
            (s) =>
              `<tr><td>${escapeHtml(s.guildName)}</td><td>${s.messages14d.toLocaleString()}</td><td>${s.apiRequests.toLocaleString()}</td><td>${s.apiTokens.toLocaleString()}</td></tr>`,
          )
          .join("");
  const errRows =
    errorSummary.topErrors.length === 0
      ? '<tr><td colspan="3">エラーなし</td></tr>'
      : errorSummary.topErrors
          .map(
            (e) =>
              `<tr><td>${e.count}回</td><td>${escapeHtml(e.lastSeen)}</td><td><code>${escapeHtml(e.sample)}</code></td></tr>`,
          )
          .join("");
  const modRows =
    moderationSummary.length === 0
      ? '<tr><td colspan="6">記録なし</td></tr>'
      : moderationSummary
          .map(
            (m) =>
              `<tr><td>${escapeHtml(m.guildName)}</td><td>${m.inviteBlocks}</td><td>${m.spamBlocks}</td><td>${m.auditDeletes}</td><td>${m.auditEdits}</td><td>${m.total}</td></tr>`,
          )
          .join("");

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<title>Discord Gemini Bot 月次運用レポート (${escapeHtml(data.monthKey)})</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 960px; margin: 24px auto; padding: 0 16px; color: #1f2328; line-height: 1.5; }
  h1 { border-bottom: 2px solid #0969da; padding-bottom: 8px; }
  h2 { margin-top: 24px; font-size: 1.1rem; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 16px 0; }
  .kpi { border: 1px solid #d0d7de; border-radius: 8px; padding: 12px; background: #f6f8fa; }
  .kpi-lbl { font-size: 0.8rem; color: #59636e; }
  .kpi-val { font-size: 1.3rem; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 0.9rem; }
  th, td { border: 1px solid #d0d7de; padding: 6px 10px; text-align: left; }
  th { background: #f6f8fa; }
  code { font-family: ui-monospace, Consolas, monospace; font-size: 0.82rem; }
</style>
</head>
<body>
<h1>🤖 Discord Gemini Bot 月次運用レポート (${escapeHtml(data.monthKey)})</h1>
<p>生成日時: ${escapeHtml(data.generatedAt)}</p>
<div class="kpi-grid">
  <div class="kpi"><div class="kpi-lbl">総リクエスト数</div><div class="kpi-val">${usage.total.requests.toLocaleString()} 回</div></div>
  <div class="kpi"><div class="kpi-lbl">総トークン</div><div class="kpi-val">${usage.total.totalTokens.toLocaleString()}</div></div>
  <div class="kpi"><div class="kpi-lbl">概算コスト</div><div class="kpi-val">¥${usage.costJpy.toLocaleString()} ($${usage.costUsd.toFixed(4)})</div></div>
  <div class="kpi"><div class="kpi-lbl">直近7日エラー</div><div class="kpi-val">${errorSummary.totalErrors} 件</div></div>
</div>
<h2>🔥 人気コマンド・機能 Top 10</h2>
<table><thead><tr><th>順位</th><th>コマンド / 機能</th><th>実行回数</th><th>総トークン</th></tr></thead><tbody>${featRows}</tbody></table>
<h2>🏠 サーバー活性度＆利用状況</h2>
<table><thead><tr><th>サーバー</th><th>直近14日発言数</th><th>月間API回数</th><th>月間トークン</th></tr></thead><tbody>${srvRows}</tbody></table>
<h2>⚠️ 頻出エラー Top 5（直近 ${errorSummary.scannedFiles} 日間）</h2>
<table><thead><tr><th>回数</th><th>最終発生</th><th>エラー概要</th></tr></thead><tbody>${errRows}</tbody></table>
<h2>🛡️ AutoMod・監査ログ集計</h2>
<table><thead><tr><th>サーバー</th><th>招待遮断</th><th>連投遮断</th><th>削除監査</th><th>編集監査</th><th>合計</th></tr></thead><tbody>${modRows}</tbody></table>
</body>
</html>`;
}

function computeStateDiff(
  currentObj: Record<string, unknown>,
  backupObj: Record<string, unknown>,
) {
  const keys = [
    ...new Set([...Object.keys(currentObj), ...Object.keys(backupObj)]),
  ].sort();
  const changes: Array<{
    section: string;
    kind: "array" | "object" | "scalar";
    currentCount: number;
    backupCount: number;
    delta: number;
    addedKeys: string[];
    removedKeys: string[];
    changedKeys: string[];
  }> = [];
  let unchangedCount = 0;

  for (const key of keys) {
    const curVal = currentObj[key];
    const bkVal = backupObj[key];
    if (JSON.stringify(curVal) === JSON.stringify(bkVal)) {
      unchangedCount += 1;
      continue;
    }
    if (Array.isArray(curVal) || Array.isArray(bkVal)) {
      const curArr = Array.isArray(curVal) ? curVal : [];
      const bkArr = Array.isArray(bkVal) ? bkVal : [];
      changes.push({
        section: key,
        kind: "array",
        currentCount: curArr.length,
        backupCount: bkArr.length,
        delta: bkArr.length - curArr.length,
        addedKeys: [],
        removedKeys: [],
        changedKeys: [],
      });
    } else if (
      (curVal && typeof curVal === "object") ||
      (bkVal && typeof bkVal === "object")
    ) {
      const curRec =
        curVal && typeof curVal === "object"
          ? (curVal as Record<string, unknown>)
          : {};
      const bkRec =
        bkVal && typeof bkVal === "object"
          ? (bkVal as Record<string, unknown>)
          : {};
      const curKeys = Object.keys(curRec);
      const bkKeys = Object.keys(bkRec);
      const curSet = new Set(curKeys);
      const bkSet = new Set(bkKeys);
      const addedKeys = bkKeys.filter((k) => !curSet.has(k)).slice(0, 10);
      const removedKeys = curKeys.filter((k) => !bkSet.has(k)).slice(0, 10);
      const changedKeys = curKeys
        .filter(
          (k) =>
            bkSet.has(k) &&
            JSON.stringify(curRec[k]) !== JSON.stringify(bkRec[k]),
        )
        .slice(0, 10);
      changes.push({
        section: key,
        kind: "object",
        currentCount: curKeys.length,
        backupCount: bkKeys.length,
        delta: bkKeys.length - curKeys.length,
        addedKeys,
        removedKeys,
        changedKeys,
      });
    } else {
      changes.push({
        section: key,
        kind: "scalar",
        currentCount: curVal !== undefined ? 1 : 0,
        backupCount: bkVal !== undefined ? 1 : 0,
        delta: (bkVal !== undefined ? 1 : 0) - (curVal !== undefined ? 1 : 0),
        addedKeys: [],
        removedKeys: [],
        changedKeys: [key],
      });
    }
  }

  return {
    totalChangedSections: changes.length,
    unchangedCount,
    changes,
  };
}

function buildEnvChecklist() {
  const maskSecret = (present: boolean) => (present ? "••••••••" : "未設定");
  return [
    {
      key: "DISCORD_TOKEN",
      label: "Discord Bot トークン",
      required: true,
      secret: true,
      configured: Boolean(config.discordToken),
      displayValue: maskSecret(Boolean(config.discordToken)),
      hint: "Discord Bot のログインに必須",
    },
    {
      key: "GEMINI_API_KEY",
      label: "Gemini API キー",
      required: true,
      secret: true,
      configured: Boolean(config.geminiApiKey),
      displayValue: maskSecret(Boolean(config.geminiApiKey)),
      hint: "Gemini AI 応答・要約・画像生成に必須",
    },
    {
      key: "GEMINI_MODEL",
      label: "メイン Gemini モデル",
      required: false,
      secret: false,
      configured: Boolean(process.env.GEMINI_MODEL?.trim()),
      displayValue: config.geminiModel,
      hint: "既定モデル ID",
    },
    {
      key: "GEMINI_FALLBACK_MODELS",
      label: "フォールバックモデル",
      required: false,
      secret: false,
      configured: config.geminiFallbackModels.length > 0,
      displayValue: config.geminiFallbackModels.join(", ") || "なし",
      hint: "429 / 503 発生時の自動切替先",
    },
    {
      key: "DASHBOARD_TOKEN",
      label: "ダッシュボード認証トークン",
      required: false,
      secret: true,
      configured: Boolean(config.dashboardToken),
      displayValue: maskSecret(Boolean(config.dashboardToken)),
      hint: "設定すると管理画面 API に Bearer / クエリ認証を要求",
    },
    {
      key: "DASHBOARD_PORT",
      label: "ダッシュボード待受設定",
      required: false,
      secret: false,
      configured: Boolean(config.dashboardPort),
      displayValue: config.dashboardPort
        ? `${config.dashboardHost}:${config.dashboardPort}`
        : "未設定",
      hint: "ローカル Web 管理画面のホスト・ポート",
    },
    {
      key: "GITHUB_TOKEN",
      label: "GitHub API トークン",
      required: false,
      secret: true,
      configured: Boolean(config.githubToken),
      displayValue: maskSecret(Boolean(config.githubToken)),
      hint: "設定すると /monitor github のレート上限が 60→5000回/時 に拡張",
    },
    {
      key: "BOT_OWNER_ID",
      label: "Bot オーナー ID",
      required: false,
      secret: false,
      configured: Boolean(config.botOwnerId),
      displayValue: config.botOwnerId ? "設定済み" : "未設定",
      hint: "/admin 等のオーナー限定操作に利用",
    },
    {
      key: "DISCORD_GUILD_ID",
      label: "コマンド登録対象サーバー",
      required: false,
      secret: false,
      configured: config.discordGuildIds.length > 0,
      displayValue:
        config.discordGuildIds.length > 0
          ? `指定 ${config.discordGuildIds.length} サーバー`
          : "全参加サーバーへ自動登録",
      hint: "未指定時は参加中の全サーバーへ自動同期",
    },
    {
      key: "ENABLE_GUILD_MEMBERS_INTENT",
      label: "GuildMembers Intent",
      required: false,
      secret: false,
      configured: config.enableGuildMembersIntent,
      displayValue: config.enableGuildMembersIntent ? "ON" : "OFF",
      hint: "ウェルカム＆退出通知 (/welcome) を動かす場合は ON 推奨",
    },
    {
      key: "STATE_SPLIT_BY_GUILD",
      label: "ギルド別ステート分離保存",
      required: false,
      secret: false,
      configured: isGuildSplitPersistenceEnabled(),
      displayValue: isGuildSplitPersistenceEnabled()
        ? "ON (data/guilds/*.json)"
        : "OFF (単一 state.json)",
      hint: "大規模運用時のファイル分離永続化モード",
    },
    {
      key: "SYSTEM_INSTRUCTION",
      label: "既定システムプロンプト",
      required: false,
      secret: false,
      configured: Boolean(process.env.SYSTEM_INSTRUCTION?.trim()),
      displayValue: process.env.SYSTEM_INSTRUCTION?.trim()
        ? "カスタム設定"
        : "デフォルト",
      hint: "チャンネル別ペルソナ未設定時のベース人格",
    },
  ];
}

function describeDashboardAuditAction(
  method: string,
  pathname: string,
): { category: string; label: string } {
  if (pathname === "/api/ops/backup/restore") {
    return { category: "復元", label: "バックアップから復元" };
  }
  if (pathname === "/api/ops/backup") {
    return { category: "バックアップ", label: "手動バックアップ作成" };
  }
  if (pathname === "/api/ops/announce") {
    return { category: "アナウンス", label: "アナウンス送信 / 予約投稿" };
  }
  if (pathname === "/api/ops/role-panel") {
    return { category: "Discord投稿", label: "ロールパネル投稿" };
  }
  if (pathname === "/api/ops/resync-commands") {
    return { category: "運用", label: "スラッシュコマンド再同期" };
  }
  if (pathname === "/api/ops/presence") {
    return { category: "運用", label: "Bot プレゼンス変更" };
  }
  if (pathname === "/api/ops/poll") {
    return { category: "監視", label: "監視手動チェック実行" };
  }
  if (pathname === "/api/ops/cleanup") {
    return { category: "運用", label: "インメモリ掃除実行" };
  }
  if (pathname === "/api/circuit-breaker/reset") {
    return { category: "障害対応", label: "サーキットブレーカーリセット" };
  }
  if (pathname === "/api/usage/budget") {
    return { category: "コスト", label: "月間予算設定変更" };
  }
  if (pathname.startsWith("/api/ai/playground")) {
    return { category: "AI試運転", label: pathname.endsWith("/compare") ? "AI プレイグラウンド A/B 比較" : "AI プレイグラウンド実行" };
  }
  if (pathname.startsWith("/api/ai-settings/")) {
    return { category: "AI設定", label: `AI・チャンネル設定変更 (${pathname.slice("/api/ai-settings/".length)})` };
  }
  if (pathname.startsWith("/api/guild-admin/")) {
    return { category: "サーバー設定", label: `サーバー管理変更 (${pathname.slice("/api/guild-admin/".length)})` };
  }
  if (pathname.startsWith("/api/community/")) {
    return { category: "コミュニティ", label: pathname.includes("adjust") ? "コイン・XP・レベル手動調整" : "ロール報酬設定変更" };
  }
  if (pathname.startsWith("/api/monitors")) {
    return {
      category: "監視",
      label: method === "DELETE" ? "監視登録を削除" : pathname.includes("options") ? "監視詳細設定を更新" : "監視を新規登録",
    };
  }
  if (pathname.startsWith("/api/tasks")) {
    return {
      category: "タスク",
      label: method === "DELETE"
        ? "タスク / 予約 / ミュート削除"
        : pathname.endsWith("/send-now")
          ? "予約投稿を即時送信"
          : "タスク / 予約投稿を登録・編集",
    };
  }
  if (pathname.startsWith("/api/memories")) {
    return {
      category: "記憶メモ",
      label: method === "DELETE" ? "記憶メモを削除" : "記憶メモを追加・更新・インポート",
    };
  }
  if (pathname.startsWith("/api/suggestions/")) {
    return { category: "意見箱", label: "意見箱ステータス・コメント更新" };
  }
  if (pathname.startsWith("/api/quotes/")) {
    return { category: "削除", label: "名言を削除" };
  }
  if (pathname.startsWith("/api/history/")) {
    return { category: "削除", label: "チャンネル会話履歴リセット" };
  }
  return { category: method === "DELETE" ? "削除" : "設定変更", label: `${method} ${pathname}` };
}

function buildCommandAnalyticsResponse() {
  const windowDays = 30;
  const today = new Date();
  const validDateKeys = new Set<string>();
  for (let i = 0; i < windowDays; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    validDateKeys.add(formatLocalDateKey(d));
  }

  // 日別コマンド実行記録と Gemini 使用量 byFeature をマージ（同日同コマンドは max で二重計上防止）
  const perDayMerged = new Map<string, Map<string, number>>();
  for (const [dateKey, counts] of getAllCommandUsageDaily()) {
    if (!validDateKeys.has(dateKey)) continue;
    const dayMap = perDayMerged.get(dateKey) ?? new Map<string, number>();
    for (const [feat, cnt] of Object.entries(counts)) {
      dayMap.set(feat, Math.max(dayMap.get(feat) ?? 0, cnt));
    }
    perDayMerged.set(dateKey, dayMap);
  }
  for (const [dateKey, bucket] of getAllDailyUsage()) {
    if (!validDateKeys.has(dateKey)) continue;
    const dayMap = perDayMerged.get(dateKey) ?? new Map<string, number>();
    for (const [feat, counter] of Object.entries(bucket.byFeature ?? {})) {
      dayMap.set(feat, Math.max(dayMap.get(feat) ?? 0, counter.requests));
    }
    perDayMerged.set(dateKey, dayMap);
  }

  const agg = new Map<string, { count: number; lastUsedDate: string }>();
  let totalExecutions30d = 0;
  for (const [dateKey, dayMap] of perDayMerged.entries()) {
    for (const [feat, cnt] of dayMap.entries()) {
      if (cnt <= 0) continue;
      totalExecutions30d += cnt;
      const existing = agg.get(feat);
      if (existing) {
        existing.count += cnt;
        if (dateKey > existing.lastUsedDate) existing.lastUsedDate = dateKey;
      } else {
        agg.set(feat, { count: cnt, lastUsedDate: dateKey });
      }
    }
  }

  const ranking = [...agg.entries()]
    .map(([feature, v]) => ({
      feature,
      count: v.count,
      sharePercent:
        totalExecutions30d > 0
          ? Math.round((v.count / totalExecutions30d) * 100)
          : 0,
      lastUsedDate: v.lastUsedDate,
    }))
    .sort((a, b) => b.count - a.count || b.lastUsedDate.localeCompare(a.lastUsedDate))
    .slice(0, 30);

  const registered = buildCommandsResponse();
  const usedSlashSet = new Set(
    [...agg.keys()]
      .filter((k) => k.startsWith("/"))
      .map((k) => k.slice(1).toLowerCase()),
  );
  const unused30d = registered
    .filter((c) => !usedSlashSet.has(c.name.toLowerCase()))
    .map((c) => ({
      name: c.name,
      description: c.description,
      subcommandCount: c.subcommands.length,
    }));

  return {
    windowDays,
    totalExecutions30d,
    totalRegisteredCommands: registered.length,
    activeCommandCount: registered.length - unused30d.length,
    ranking,
    unused30d,
  };
}

function buildCommandsResponse() {
  return getRegisteredSlashCommands()
    .map((cmd) => {
      const json = cmd.data.toJSON() as {
        name: string;
        description: string;
        options?: Array<{
          name: string;
          description?: string;
          type: number;
          options?: Array<{ name: string; description?: string; type: number }>;
        }>;
      };
      const subcommands: Array<{ path: string; description: string }> = [];
      for (const opt of json.options ?? []) {
        if (opt.type === ApplicationCommandOptionType.SubcommandGroup) {
          for (const sub of opt.options ?? []) {
            if (sub.type === ApplicationCommandOptionType.Subcommand) {
              subcommands.push({
                path: `/${json.name} ${opt.name} ${sub.name}`,
                description: sub.description ?? "",
              });
            }
          }
        } else if (opt.type === ApplicationCommandOptionType.Subcommand) {
          subcommands.push({
            path: `/${json.name} ${opt.name}`,
            description: opt.description ?? "",
          });
        }
      }
      return {
        name: json.name,
        description: json.description,
        subcommands,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function buildOpsResponse() {
  const backupPaths = listStateBackups(STATE_BACKUP_DIR);
  const backups = backupPaths.map((fp) => {
    let sizeKb = 0;
    let mtimeMs = 0;
    try {
      const st = fs.statSync(fp);
      sizeKb = Number((st.size / 1024).toFixed(1));
      mtimeMs = st.mtimeMs;
    } catch {
      // ignore
    }
    return {
      fileName: path.basename(fp),
      sizeKb,
      mtimeMs,
    };
  });
  const stateSizeKb = fs.existsSync(STATE_FILE_PATH)
    ? Number((fs.statSync(STATE_FILE_PATH).size / 1024).toFixed(1))
    : 0;

  return {
    stateSizeKb,
    backups,
    presence: getBotPresenceConfig(),
  };
}

function isSafeBackupFileName(fileName: string): boolean {
  return (
    /^[A-Za-z0-9._-]+\.json$/.test(fileName) &&
    path.basename(fileName) === fileName &&
    !fileName.includes("..")
  );
}

function createManualBackupNow(prefix = "state-manual"): {
  fileName: string;
  sizeKb: number;
} {
  flushPersistStateSync(true);
  fs.mkdirSync(STATE_BACKUP_DIR, { recursive: true });
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
  const fileName = `${prefix}-${stamp}.json`;
  const dest = path.join(STATE_BACKUP_DIR, fileName);
  if (fs.existsSync(STATE_FILE_PATH)) {
    fs.copyFileSync(STATE_FILE_PATH, dest);
  } else {
    fs.writeFileSync(dest, "{}", "utf8");
  }
  const sizeKb = Number((fs.statSync(dest).size / 1024).toFixed(1));
  return { fileName, sizeKb };
}

function deleteMonitorEntry(kind: string, id: string): boolean {
  switch (kind) {
    case "watch":
      return Boolean(removeWatchSubscription(id));
    case "github":
      return Boolean(removeGitHubWatch(id));
    case "rss":
      return Boolean(removeRssSubscription(id));
    case "steam":
      return Boolean(removeSteamWatch(id));
    case "weather":
      return removeChannelWeatherAlert(id);
    case "quake":
      return removeChannelQuakeAlert(id);
    case "train":
      return Boolean(removeTrainAlert(id));
    case "price":
      return Boolean(removePriceAlert(id));
    default:
      return false;
  }
}

function deleteTaskEntry(kind: string, id: string): boolean {
  switch (kind) {
    case "reminder":
      return removeReminder(id);
    case "digest":
      return removeChannelDigest(id);
    case "mute":
      return unmuteChannel(id);
    case "scheduled":
      return Boolean(removeScheduledAnnouncement(id));
    default:
      return false;
  }
}

export function createDashboardServer(
  options: Omit<DashboardOptions, "port" | "host">,
): DashboardServerHandle {
  const sseClients = new Set<ServerResponse>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingReason = "state";

  const broadcastUpdate = (reason: string) => {
    pendingReason = reason;
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      const payload = `event: update\ndata: ${JSON.stringify({ reason: pendingReason, ts: Date.now() })}\n\n`;
      for (const clientRes of [...sseClients]) {
        try {
          clientRes.write(payload);
        } catch {
          sseClients.delete(clientRes);
        }
      }
    }, 200);
    debounceTimer.unref();
  };

  const unsubState = subscribeStateChange(() => broadcastUpdate("state"));
  const unsubBreaker = externalApiBreaker.subscribe(() =>
    broadcastUpdate("circuit-breaker"),
  );
  const unsubActivity = subscribeActivityFeed(() =>
    broadcastUpdate("activity"),
  );
  const unsubModeration = subscribeModerationHistory(() =>
    broadcastUpdate("moderation"),
  );
  const unsubLog = subscribeLogLine((ev) => {
    const payload = `event: log\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(payload);
      } catch {
        sseClients.delete(clientRes);
      }
    }
  });
  const keepAliveTimer = setInterval(() => {
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(": keepalive\n\n");
      } catch {
        sseClients.delete(clientRes);
      }
    }
  }, 25_000);
  keepAliveTimer.unref();

  const metricsHistory: Array<{
    ts: number;
    rssMb: number;
    heapMb: number;
    pingMs: number;
  }> = [];
  const adjustmentLogs: Array<{
    ts: number;
    guildId: string;
    guildName: string;
    userId: string;
    userName: string;
    coinDelta: number;
    xpDelta: number;
    setLevel: number | null;
    beforeBalance: number;
    afterBalance: number;
    beforeXp: number;
    afterXp: number;
    beforeLevel: number;
    afterLevel: number;
    memo: string;
  }> = [];
  const dashboardAuditLogs: Array<{
    ts: number;
    method: string;
    path: string;
    category: string;
    label: string;
    statusCode: number;
    ok: boolean;
  }> = [];
  const sampleMetrics = () => {
    const mem = process.memoryUsage();
    const cs = options.getClientStats?.();
    metricsHistory.push({
      ts: Date.now(),
      rssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
      heapMb: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
      pingMs: Math.max(0, Math.round(cs?.pingMs ?? 0)),
    });
    if (metricsHistory.length > 60) {
      metricsHistory.splice(0, metricsHistory.length - 60);
    }
  };
  sampleMetrics();
  const metricsTimer = setInterval(sampleMetrics, 30_000);
  metricsTimer.unref();

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (url.pathname.startsWith("/api/") && !checkAuth(req, url, options.token)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }

      if (
        (method === "POST" || method === "DELETE") &&
        url.pathname.startsWith("/api/") &&
        url.pathname !== "/api/audit-log"
      ) {
        const meta = describeDashboardAuditAction(method, url.pathname);
        res.on("finish", () => {
          dashboardAuditLogs.unshift({
            ts: Date.now(),
            method,
            path: url.pathname,
            category: meta.category,
            label: meta.label,
            statusCode: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 400,
          });
          if (dashboardAuditLogs.length > 200) {
            dashboardAuditLogs.length = 200;
          }
        });
      }

      if (method === "GET" && url.pathname === "/api/audit-log") {
        sendJson(res, 200, {
          total: dashboardAuditLogs.length,
          items: dashboardAuditLogs,
        });
        return;
      }

      if (method === "DELETE" && url.pathname === "/api/audit-log") {
        dashboardAuditLogs.length = 0;
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === "GET" && url.pathname === "/api/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      if (method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(DASHBOARD_HTML);
        return;
      }

      const clientStats = options.getClientStats?.() ?? {
        guilds: 0,
        pingMs: -1,
        guildNames: {},
      };
      const guildNames = clientStats.guildNames ?? {};

      if (method === "GET" && url.pathname === "/api/overview") {
        const mem = process.memoryUsage();
        sendJson(res, 200, {
          pid: process.pid,
          nodeVersion: process.version,
          uptimeSec: Math.floor(process.uptime()),
          memoryMb: {
            rss: Number((mem.rss / 1024 / 1024).toFixed(1)),
            heapUsed: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
          },
          client: {
            guilds: clientStats.guilds,
            pingMs: clientStats.pingMs,
            botTag: clientStats.botTag,
          },
          environment: {
            geminiModel: config.geminiModel,
            fallbackModels: [...config.geminiFallbackModels],
            splitByGuild: isGuildSplitPersistenceEnabled(),
            checklist: buildEnvChecklist(),
          },
          permissionChecks: clientStats.permissionChecks ?? [],
          textChannels: clientStats.textChannels ?? [],
          voiceChannels: clientStats.voiceChannels ?? [],
          roles: clientStats.roles ?? [],
          recentActivities: getRecentActivityEvents(50),
          metricsHistory,
          schedulers: getRegisteredSchedulers(),
          circuitBreakers: externalApiBreaker.getAllStatuses(),
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/commands/analytics") {
        sendJson(res, 200, buildCommandAnalyticsResponse());
        return;
      }

      if (method === "GET" && url.pathname === "/api/commands") {
        sendJson(res, 200, buildCommandsResponse());
        return;
      }

      if (method === "GET" && url.pathname === "/api/usage") {
        sendJson(res, 200, buildUsageResponse(url.searchParams.get("month")));
        return;
      }

      if (method === "POST" && url.pathname === "/api/usage/budget") {
        const body = (await readJsonBody(req)) as {
          monthlyBudgetJpy?: number | null;
        };
        if (
          body.monthlyBudgetJpy === null ||
          body.monthlyBudgetJpy === undefined ||
          body.monthlyBudgetJpy <= 0
        ) {
          clearUsageBudgetConfig();
          sendJson(res, 200, { ok: true, budgetJpy: null });
          return;
        }
        const saved = setUsageBudgetConfig(Math.round(body.monthlyBudgetJpy));
        sendJson(res, 200, { ok: true, budgetJpy: saved.monthlyBudgetJpy });
        return;
      }

      if (method === "GET" && url.pathname === "/api/pets") {
        sendJson(res, 200, buildPetsResponse(guildNames));
        return;
      }

      if (
        method === "GET" &&
        url.pathname.startsWith("/api/pets/") &&
        url.pathname.endsWith("/gif")
      ) {
        const rawGuildId = url.pathname
          .slice("/api/pets/".length, -"/gif".length);
        const guildId = decodeURIComponent(rawGuildId);
        const pet = getGuildPet(guildId);
        if (!pet) {
          sendJson(res, 404, { error: "Pet not found" });
          return;
        }
        const decayed = applyPetDecay(pet, Date.now());
        const gif = renderPetCardGif(decayed);
        res.writeHead(200, {
          "Content-Type": "image/gif",
          "Cache-Control": "no-store",
        });
        res.end(gif);
        return;
      }

      if (method === "GET" && url.pathname === "/api/community") {
        const comm = buildCommunityResponse(
          url.searchParams.get("guildId"),
          guildNames,
        );
        sendJson(res, 200, {
          ...comm,
          adjustmentLogs,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/community/adjust") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          userId?: string;
          userName?: string;
          coinDelta?: number;
          xpDelta?: number;
          setLevel?: number | null;
          memo?: string;
        };
        const guildId = body.guildId?.trim();
        const userId = body.userId?.trim();
        if (!guildId || !userId) {
          sendJson(res, 400, { error: "guildId and userId are required" });
          return;
        }
        const coinDelta =
          body.coinDelta !== undefined && Number.isFinite(Number(body.coinDelta))
            ? Math.trunc(Number(body.coinDelta))
            : 0;
        const xpDelta =
          body.xpDelta !== undefined && Number.isFinite(Number(body.xpDelta))
            ? Math.trunc(Number(body.xpDelta))
            : 0;
        const rawSetLevel =
          body.setLevel !== undefined &&
          body.setLevel !== null &&
          String(body.setLevel).trim() !== ""
            ? Math.trunc(Number(body.setLevel))
            : null;
        if (
          rawSetLevel !== null &&
          (!Number.isFinite(rawSetLevel) || rawSetLevel < 1 || rawSetLevel > 200)
        ) {
          sendJson(res, 400, { error: "setLevel must be an integer between 1 and 200" });
          return;
        }
        if (coinDelta === 0 && xpDelta === 0 && rawSetLevel === null) {
          sendJson(res, 400, {
            error: "coinDelta, xpDelta, or setLevel is required",
          });
          return;
        }
        const memo = (body.memo?.trim() || "手動調整").slice(0, 200);
        const now = Date.now();
        const existingCoin = getGuildCoinUser(guildId, userId);
        const existingXp = getGuildUserXp(guildId, userId);
        const resolvedName =
          body.userName?.trim() ||
          existingCoin?.userName ||
          existingXp?.userName ||
          userId;

        const beforeBalance = existingCoin?.balance ?? 0;
        let afterBalance = beforeBalance;
        if (coinDelta !== 0) {
          const updatedCoin = addGuildCoins(
            guildId,
            userId,
            resolvedName,
            coinDelta,
            now,
          );
          afterBalance = updatedCoin.balance;
        }

        const beforeXp = existingXp?.xp ?? 0;
        const beforeLevel = calculateLevelFromXp(beforeXp).level;
        let afterXp = beforeXp;
        let afterLevel = beforeLevel;
        if (rawSetLevel !== null || xpDelta !== 0) {
          afterXp =
            rawSetLevel !== null
              ? xpRequiredForLevel(rawSetLevel)
              : Math.max(0, beforeXp + xpDelta);
          afterLevel = calculateLevelFromXp(afterXp).level;
          setGuildUserXp(guildId, {
            userId,
            userName: resolvedName,
            xp: afterXp,
            level: afterLevel,
            messages: existingXp?.messages ?? 0,
            commands: existingXp?.commands ?? 0,
            updatedAt: now,
          });
        }

        const guildName = guildNames[guildId] ?? guildId;
        const logEntry = {
          ts: now,
          guildId,
          guildName,
          userId,
          userName: resolvedName,
          coinDelta,
          xpDelta: afterXp - beforeXp,
          setLevel: rawSetLevel,
          beforeBalance,
          afterBalance,
          beforeXp,
          afterXp,
          beforeLevel,
          afterLevel,
          memo,
        };
        adjustmentLogs.unshift(logEntry);
        if (adjustmentLogs.length > 30) {
          adjustmentLogs.splice(30);
        }

        const summaryParts: string[] = [];
        if (coinDelta !== 0) {
          summaryParts.push(
            `Coin ${coinDelta > 0 ? "+" : ""}${coinDelta} (${beforeBalance}→${afterBalance})`,
          );
        }
        if (afterXp !== beforeXp || rawSetLevel !== null) {
          summaryParts.push(
            `XP ${afterXp - beforeXp >= 0 ? "+" : ""}${afterXp - beforeXp} (Lv.${beforeLevel}→Lv.${afterLevel})`,
          );
        }
        const summary = `[手動調整] ${summaryParts.join(" / ")} — ${memo}`;
        recordActivityEvent({
          kind: "system",
          guildName,
          userName: resolvedName,
          summary,
        });
        console.log(`[Dashboard:Adjust] (${guildName}) ${resolvedName}: ${summary}`);

        sendJson(res, 200, { ok: true, entry: logEntry });
        return;
      }

      if (method === "POST" && url.pathname === "/api/community/rank-rewards") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          action?: "upsert" | "remove" | "notify";
          level?: number;
          roleId?: string;
          notifyLevelUp?: boolean;
          notifyChannelId?: string | null;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        const current = getGuildRankConfig(guildId);
        const nextRewards: Record<number, string> = {
          ...(current.roleRewards ?? {}),
        };
        let notifyLevelUp = current.notifyLevelUp;
        let notifyChannelId = current.notifyChannelId;

        if (body.action === "remove") {
          const level = Math.trunc(Number(body.level));
          if (!Number.isFinite(level) || level < 1 || level > 200) {
            sendJson(res, 400, { error: "valid level (1-200) is required" });
            return;
          }
          delete nextRewards[level];
        } else if (body.action === "notify") {
          if (typeof body.notifyLevelUp === "boolean") {
            notifyLevelUp = body.notifyLevelUp;
          }
          if (body.notifyChannelId === null || body.notifyChannelId === "") {
            notifyChannelId = undefined;
          } else if (typeof body.notifyChannelId === "string") {
            notifyChannelId = body.notifyChannelId.trim();
          }
        } else {
          // upsert
          const level = Math.trunc(Number(body.level));
          const roleId = body.roleId?.trim();
          if (!Number.isFinite(level) || level < 1 || level > 200 || !roleId) {
            sendJson(res, 400, {
              error: "level (1-200) and roleId are required",
            });
            return;
          }
          nextRewards[level] = roleId;
        }

        setGuildRankConfig({
          guildId,
          notifyLevelUp,
          notifyChannelId,
          roleRewards: nextRewards,
          updatedAt: Date.now(),
        });
        const sortedRewards = Object.entries(nextRewards)
          .map(([lv, roleId]) => ({ level: Number(lv), roleId }))
          .sort((a, b) => a.level - b.level);
        sendJson(res, 200, {
          ok: true,
          guildId,
          rankConfig: {
            notifyLevelUp,
            notifyChannelId: notifyChannelId ?? null,
            roleRewards: sortedRewards,
          },
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/monitors") {
        sendJson(res, 200, buildMonitorsResponse());
        return;
      }

      if (method === "POST" && url.pathname === "/api/monitors") {
        const body = (await readJsonBody(req)) as {
          kind?: string;
          channelId?: string;
          repo?: string;
          mode?: "releases" | "prs";
          feedUrl?: string;
          title?: string;
          lineName?: string;
          commuteOnly?: boolean;
          areaKey?: string;
          platform?: "youtube" | "twitch";
          target?: string;
          targetId?: string;
          displayName?: string;
          url?: string;
          mentionRoleId?: string;
          includeShorts?: boolean;
          includeLive?: boolean;
          appId?: string;
          name?: string;
          symbol?: string;
          direction?: "above" | "below";
          targetPrice?: number;
          currency?: string;
          minScale?: number;
          prefectureFilter?: string;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const id = crypto.randomBytes(4).toString("hex");
        if (body.kind === "github") {
          const repo = body.repo?.trim();
          if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
            sendJson(res, 400, { error: "repo must be owner/repo" });
            return;
          }
          const mode = body.mode === "prs" ? "prs" : "releases";
          saveGitHubWatch({ id, channelId, repo, mode, createdAt: Date.now() });
          sendJson(res, 200, { ok: true, kind: "github", id });
          return;
        }
        if (body.kind === "rss") {
          const feedUrl = body.feedUrl?.trim();
          if (!feedUrl || !/^https?:\/\//i.test(feedUrl)) {
            sendJson(res, 400, { error: "valid http(s) feedUrl is required" });
            return;
          }
          saveRssSubscription({
            id,
            channelId,
            feedUrl,
            title: body.title?.trim() || feedUrl,
            summarize: true,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "rss", id });
          return;
        }
        if (body.kind === "train") {
          const lineName = body.lineName?.trim();
          if (!lineName) {
            sendJson(res, 400, { error: "lineName is required" });
            return;
          }
          saveTrainAlert({
            id,
            channelId,
            userId: "dashboard",
            lineName,
            commuteOnly: body.commuteOnly !== false,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "train", id });
          return;
        }
        if (body.kind === "weather") {
          const area = findWeatherArea(body.areaKey?.trim() ?? "");
          if (!area) {
            sendJson(res, 400, { error: "valid areaKey is required" });
            return;
          }
          setChannelWeatherAlert({
            channelId,
            areaKey: area.key,
            areaName: area.name,
            morningReportEnabled: true,
            morningReportHour: 7,
          });
          sendJson(res, 200, { ok: true, kind: "weather", id: channelId });
          return;
        }
        if (body.kind === "watch") {
          const platform = body.platform === "twitch" ? "twitch" : "youtube";
          const rawTarget = (body.target ?? body.targetId ?? "").trim();
          if (!rawTarget) {
            sendJson(res, 400, { error: "target (URL / @handle / ID) is required" });
            return;
          }
          const resolver = options.resolveWatchTargetFn ?? resolveWatchTarget;
          let resolved: Awaited<ReturnType<typeof resolveWatchTarget>>;
          try {
            resolved = await resolver(platform, rawTarget);
          } catch (err) {
            sendJson(res, 400, {
              error: err instanceof Error ? err.message : String(err),
            });
            return;
          }
          const dup = getAllWatchSubscriptions().find(
            (w) =>
              w.channelId === channelId &&
              w.platform === platform &&
              w.targetId === resolved.targetId,
          );
          if (dup) {
            sendJson(res, 409, {
              error: `すでにこのチャンネルで監視中です (${dup.displayName} / ID: ${dup.id})`,
            });
            return;
          }
          const entry = {
            id,
            channelId,
            platform,
            targetId: resolved.targetId,
            displayName: body.displayName?.trim() || resolved.displayName,
            url: body.url?.trim() || resolved.url,
            lastItemId: resolved.lastItemId,
            isLive: resolved.isLive,
            includeShorts:
              platform === "youtube" ? body.includeShorts === true : undefined,
            includeLive:
              platform === "youtube" ? body.includeLive !== false : undefined,
            mentionRoleId: body.mentionRoleId?.trim() || undefined,
            createdAt: Date.now(),
          } as const;
          saveWatchSubscription({ ...entry });
          sendJson(res, 200, { ok: true, kind: "watch", id, entry });
          return;
        }
        if (body.kind === "steam") {
          const appId = body.appId?.trim();
          if (!appId || !/^\d+$/.test(appId)) {
            sendJson(res, 400, { error: "numeric appId is required" });
            return;
          }
          saveSteamWatch({
            id,
            channelId,
            userId: "dashboard",
            appId,
            name: body.name?.trim() || `Steam App ${appId}`,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "steam", id });
          return;
        }
        if (body.kind === "price") {
          const symbol = body.symbol?.trim();
          const targetPrice = Number(body.targetPrice);
          if (!symbol || !Number.isFinite(targetPrice) || targetPrice <= 0) {
            sendJson(res, 400, {
              error: "symbol and positive targetPrice are required",
            });
            return;
          }
          const direction = body.direction === "below" ? "below" : "above";
          savePriceAlert({
            id,
            channelId,
            userId: "dashboard",
            symbol: symbol.toUpperCase(),
            displayName: body.displayName?.trim() || symbol.toUpperCase(),
            direction,
            targetPrice,
            currency: body.currency?.trim().toUpperCase() || "JPY",
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "price", id });
          return;
        }
        if (body.kind === "quake") {
          const validScales = new Set([10, 20, 30, 40, 45, 50, 55, 60, 70]);
          const minScale = Number(body.minScale ?? 30);
          if (!validScales.has(minScale)) {
            sendJson(res, 400, { error: "invalid minScale" });
            return;
          }
          setChannelQuakeAlert({
            channelId,
            minScale,
            prefectureFilter: body.prefectureFilter?.trim() || undefined,
            updatedAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "quake", id: channelId });
          return;
        }
        sendJson(res, 400, { error: "Unsupported monitor kind" });
        return;
      }

      if (method === "POST" && url.pathname === "/api/monitors/watch/options") {
        const body = (await readJsonBody(req)) as {
          id?: string;
          channelId?: string;
          displayName?: string;
          mentionRoleId?: string | null;
          includeShorts?: boolean;
          includeLive?: boolean;
        };
        const id = body.id?.trim();
        if (!id) {
          sendJson(res, 400, { error: "id is required" });
          return;
        }
        const existing = getAllWatchSubscriptions().find((w) => w.id === id);
        if (!existing) {
          sendJson(res, 404, { error: "Watch subscription not found" });
          return;
        }
        const nextChannelId = body.channelId?.trim() || existing.channelId;
        const nextDisplayName =
          body.displayName !== undefined && body.displayName.trim().length > 0
            ? body.displayName.trim().slice(0, 100)
            : existing.displayName;
        const nextMentionRoleId =
          body.mentionRoleId === null || body.mentionRoleId === ""
            ? undefined
            : typeof body.mentionRoleId === "string"
              ? body.mentionRoleId.trim()
              : existing.mentionRoleId;
        const updated = {
          ...existing,
          channelId: nextChannelId,
          displayName: nextDisplayName,
          mentionRoleId: nextMentionRoleId,
          includeShorts:
            existing.platform === "youtube" &&
            typeof body.includeShorts === "boolean"
              ? body.includeShorts
              : existing.includeShorts,
          includeLive:
            existing.platform === "youtube" &&
            typeof body.includeLive === "boolean"
              ? body.includeLive
              : existing.includeLive,
        };
        saveWatchSubscription(updated);
        sendJson(res, 200, {
          ok: true,
          id: updated.id,
          channelId: updated.channelId,
          displayName: updated.displayName,
          mentionRoleId: updated.mentionRoleId ?? null,
          includeShorts: updated.includeShorts !== false,
          includeLive: updated.includeLive !== false,
        });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/monitors/")) {
        const parts = url.pathname
          .slice("/api/monitors/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [kind, id] = parts;
        if (!kind || !id) {
          sendJson(res, 400, { error: "Invalid monitor target" });
          return;
        }
        const removed = deleteMonitorEntry(kind, id);
        sendJson(res, removed ? 200 : 404, { ok: removed, kind, id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/tasks") {
        sendJson(res, 200, buildTasksResponse());
        return;
      }

      if (method === "POST" && url.pathname === "/api/tasks/reminders") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          message?: string;
          remindAt?: string | number;
          repeat?: string;
        };
        const channelId = body.channelId?.trim();
        const message = body.message?.trim();
        const ts =
          typeof body.remindAt === "number"
            ? body.remindAt
            : Date.parse(String(body.remindAt ?? ""));
        if (!channelId || !message || !Number.isFinite(ts) || ts <= Date.now()) {
          sendJson(res, 400, {
            error: "channelId, message, and future remindAt are required",
          });
          return;
        }
        const repeat =
          body.repeat === "daily" ||
          body.repeat === "weekly" ||
          body.repeat === "monthly"
            ? body.repeat
            : undefined;
        const id = crypto.randomBytes(4).toString("hex");
        addReminder({
          id,
          channelId,
          userId: "dashboard",
          message: message.slice(0, 500),
          remindAt: ts,
          repeat,
          repeatDayOfMonth:
            repeat === "monthly" ? new Date(ts).getDate() : undefined,
        });
        sendJson(res, 200, { ok: true, id, remindAt: ts, repeat: repeat ?? null });
        return;
      }

      if (method === "POST" && url.pathname === "/api/tasks/digests") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          time?: string;
          topic?: string;
        };
        const channelId = body.channelId?.trim();
        const time = body.time?.trim();
        const topic = body.topic?.trim();
        if (
          !channelId ||
          !time ||
          !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
          !topic
        ) {
          sendJson(res, 400, {
            error: "channelId, valid time (HH:MM), and topic are required",
          });
          return;
        }
        setChannelDigest({
          channelId,
          time,
          topic: topic.slice(0, 200),
        });
        sendJson(res, 200, { ok: true, channelId, time, topic: topic.slice(0, 200) });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/tasks/scheduled/") &&
        url.pathname.endsWith("/send-now")
      ) {
        if (!options.onSendAnnouncement) {
          sendJson(res, 501, { error: "Announcement sender not configured" });
          return;
        }
        const id = decodeURIComponent(
          url.pathname.slice(
            "/api/tasks/scheduled/".length,
            -"/send-now".length,
          ),
        );
        const existing = getAllScheduledAnnouncements().find((s) => s.id === id);
        if (!existing) {
          sendJson(res, 404, { error: "Scheduled announcement not found" });
          return;
        }
        await options.onSendAnnouncement({
          channelId: existing.channelId,
          content: existing.content,
          embed: existing.embed,
        });
        removeScheduledAnnouncement(id);
        sendJson(res, 200, { ok: true, id, sent: true });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/tasks/scheduled/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/tasks/scheduled/".length),
        );
        const existing = getAllScheduledAnnouncements().find((s) => s.id === id);
        if (!existing) {
          sendJson(res, 404, { error: "Scheduled announcement not found" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          content?: string;
          sendAt?: string | number;
          embedTitle?: string;
          embedDescription?: string;
        };
        let nextSendAt = existing.sendAt;
        if (body.sendAt !== undefined && String(body.sendAt).trim() !== "") {
          const ts =
            typeof body.sendAt === "number"
              ? body.sendAt
              : Date.parse(String(body.sendAt));
          if (!Number.isFinite(ts) || ts <= Date.now()) {
            sendJson(res, 400, {
              error: "sendAt must be a valid future date/time",
            });
            return;
          }
          nextSendAt = ts;
        }
        const nextContent =
          body.content !== undefined
            ? body.content.trim().slice(0, 1900) || undefined
            : existing.content;
        let nextEmbed = existing.embed ? { ...existing.embed } : undefined;
        if (
          body.embedTitle !== undefined ||
          body.embedDescription !== undefined
        ) {
          const t =
            body.embedTitle !== undefined
              ? body.embedTitle.trim().slice(0, 250) || undefined
              : nextEmbed?.title;
          const d =
            body.embedDescription !== undefined
              ? body.embedDescription.trim().slice(0, 2000) || undefined
              : nextEmbed?.description;
          if (t || d || nextEmbed?.footer || nextEmbed?.imageUrl) {
            nextEmbed = { ...nextEmbed, title: t, description: d };
          } else {
            nextEmbed = undefined;
          }
        }
        if (!nextContent && !nextEmbed) {
          sendJson(res, 400, {
            error: "content or embed content is required",
          });
          return;
        }
        saveScheduledAnnouncement({
          ...existing,
          sendAt: nextSendAt,
          content: nextContent,
          embed: nextEmbed,
        });
        sendJson(res, 200, { ok: true, id, sendAt: nextSendAt });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/tasks/")) {
        const parts = url.pathname
          .slice("/api/tasks/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [kind, id] = parts;
        if (!kind || !id) {
          sendJson(res, 400, { error: "Invalid task target" });
          return;
        }
        const removed = deleteTaskEntry(kind, id);
        sendJson(res, removed ? 200 : 404, { ok: removed, kind, id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/logs") {
        const rawLevel = (url.searchParams.get("level") ?? "WARN").toUpperCase();
        const level: LogFilterLevel =
          rawLevel === "ERROR" || rawLevel === "WARN" || rawLevel === "ALL"
            ? rawLevel
            : "WARN";
        const rawLines = Number(url.searchParams.get("lines") ?? "50");
        const limit = Math.min(
          100,
          Math.max(5, Number.isFinite(rawLines) ? Math.floor(rawLines) : 50),
        );
        const rawDate = url.searchParams.get("date")?.trim();
        const dateKey =
          rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;

        const files = listLogFiles();
        const result = readRecentLogLines({ dateKey, level, limit });
        const errorSummary = summarizeRecentErrors({ maxFiles: 7, topN: 5 });
        sendJson(res, 200, {
          files,
          ...result,
          errorSummary,
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/usage/csv") {
        const rawType = url.searchParams.get("type") ?? "daily";
        const exportType: UsageExportType =
          rawType === "monthly" || rawType === "feature" ? rawType : "daily";
        const rawMonth = url.searchParams.get("month");
        const monthKey =
          rawMonth && /^\d{4}-\d{2}$/.test(rawMonth)
            ? rawMonth
            : formatMonthKey(new Date());
        const { filename, csv } = buildUsageCsv(exportType, {
          daily: getAllDailyUsage(),
          monthly: getAllMonthlyUsage(),
          monthKey,
          monthBucket: getMonthlyUsage(monthKey),
        });
        res.writeHead(200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        });
        res.end(`\uFEFF${csv}`);
        return;
      }

      if (method === "GET" && url.pathname === "/api/usage/report") {
        const format = url.searchParams.get("format") === "html" ? "html" : "md";
        const data = buildMonthlyReportPayload(
          url.searchParams.get("month"),
          guildNames,
        );
        if (format === "html") {
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Disposition": `attachment; filename="bot-report-${data.monthKey}.html"`,
            "Cache-Control": "no-store",
          });
          res.end(renderMonthlyReportHtml(data));
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="bot-report-${data.monthKey}.md"`,
          "Cache-Control": "no-store",
        });
        res.end(renderMonthlyReportMarkdown(data));
        return;
      }

      if (method === "GET" && url.pathname === "/api/ai-settings") {
        sendJson(res, 200, buildAiSettingsResponse());
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/channel") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          model?: string | null;
          thinkingLevel?: ThinkingLevelKey | "default" | null;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        let appliedModel: string | undefined;
        let appliedThinking: ThinkingLevelKey | undefined;
        if (body.model !== undefined) {
          appliedModel = setChannelModel(channelId, body.model ?? "default");
        }
        if (body.thinkingLevel !== undefined) {
          const level: ThinkingLevelKey =
            body.thinkingLevel === "low" || body.thinkingLevel === "medium"
              ? body.thinkingLevel
              : "high";
          appliedThinking = setChannelThinkingLevel(channelId, level);
        }
        sendJson(res, 200, {
          ok: true,
          channelId,
          model: appliedModel,
          thinkingLevel: appliedThinking,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/persona") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          presetKey?: string;
          customInstruction?: string;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const custom = body.customInstruction?.trim();
        if (custom) {
          const persona = setChannelCustomPersona(
            channelId,
            custom.slice(0, 2000),
          );
          sendJson(res, 200, { ok: true, channelId, persona });
          return;
        }
        const presetKey = body.presetKey?.trim() || "default";
        const persona = setChannelPersonaPreset(channelId, presetKey);
        if (!persona) {
          sendJson(res, 400, { error: `Unknown preset: ${presetKey}` });
          return;
        }
        sendJson(res, 200, { ok: true, channelId, persona });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai/playground") {
        if (!options.onRunPlayground) {
          sendJson(res, 501, { error: "AI playground is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          prompt?: string;
          channelId?: string;
          model?: string;
          presetKey?: string;
          customInstruction?: string;
          thinkingLevel?: ThinkingLevelKey | "default" | "";
        };
        const prompt = body.prompt?.trim();
        if (!prompt) {
          sendJson(res, 400, { error: "prompt is required" });
          return;
        }
        const channelId = body.channelId?.trim();
        const chModel = channelId ? getChannelModel(channelId) : undefined;
        const chThinking = channelId
          ? getChannelThinkingLevelKey(channelId)
          : undefined;
        const chPersona = channelId ? getChannelPersona(channelId) : undefined;

        const appliedModel =
          body.model?.trim() || chModel || config.geminiModel;
        const appliedThinkingLevel: ThinkingLevelKey =
          body.thinkingLevel === "low" ||
          body.thinkingLevel === "medium" ||
          body.thinkingLevel === "high"
            ? body.thinkingLevel
            : chThinking ?? "high";

        let systemInstruction: string | undefined;
        let appliedPersonaLabel = "標準";
        const customInstruction = body.customInstruction?.trim();
        if (customInstruction) {
          systemInstruction = customInstruction.slice(0, 2000);
          appliedPersonaLabel = "カスタム";
        } else if (body.presetKey?.trim()) {
          const preset = PERSONA_PRESETS[body.presetKey.trim()];
          if (preset) {
            systemInstruction = preset.instruction || undefined;
            appliedPersonaLabel = preset.label;
          }
        } else if (chPersona) {
          systemInstruction = chPersona.instruction || undefined;
          appliedPersonaLabel = chPersona.label;
        }

        const result = await options.onRunPlayground({
          prompt: prompt.slice(0, 4000),
          model: appliedModel,
          systemInstruction,
          thinkingLevel: appliedThinkingLevel,
        });
        sendJson(res, 200, {
          ok: true,
          text: result.text,
          usedModel: result.usedModel,
          latencyMs: result.latencyMs,
          appliedModel,
          appliedThinkingLevel,
          appliedPersonaLabel,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai/playground/compare") {
        if (!options.onRunPlayground) {
          sendJson(res, 501, { error: "AI playground is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          prompt?: string;
          channelId?: string;
          presetKey?: string;
          customInstruction?: string;
          thinkingLevel?: ThinkingLevelKey | "default" | "";
          modelA?: string;
          modelB?: string;
        };
        const prompt = body.prompt?.trim();
        const modelA = body.modelA?.trim() || "gemini-2.5-flash";
        const modelB = body.modelB?.trim() || "gemini-2.5-pro";
        if (!prompt) {
          sendJson(res, 400, { error: "prompt is required" });
          return;
        }
        const channelId = body.channelId?.trim();
        const chThinking = channelId
          ? getChannelThinkingLevelKey(channelId)
          : undefined;
        const chPersona = channelId ? getChannelPersona(channelId) : undefined;
        const appliedThinkingLevel: ThinkingLevelKey =
          body.thinkingLevel === "low" ||
          body.thinkingLevel === "medium" ||
          body.thinkingLevel === "high"
            ? body.thinkingLevel
            : chThinking ?? "high";

        let systemInstruction: string | undefined;
        let appliedPersonaLabel = "標準";
        const customInstruction = body.customInstruction?.trim();
        if (customInstruction) {
          systemInstruction = customInstruction.slice(0, 2000);
          appliedPersonaLabel = "カスタム";
        } else if (body.presetKey?.trim()) {
          const preset = PERSONA_PRESETS[body.presetKey.trim()];
          if (preset) {
            systemInstruction = preset.instruction || undefined;
            appliedPersonaLabel = preset.label;
          }
        } else if (chPersona) {
          systemInstruction = chPersona.instruction || undefined;
          appliedPersonaLabel = chPersona.label;
        }

        const safePrompt = prompt.slice(0, 4000);
        const [settledA, settledB] = await Promise.allSettled([
          options.onRunPlayground({
            prompt: safePrompt,
            model: modelA,
            systemInstruction,
            thinkingLevel: appliedThinkingLevel,
          }),
          options.onRunPlayground({
            prompt: safePrompt,
            model: modelB,
            systemInstruction,
            thinkingLevel: appliedThinkingLevel,
          }),
        ]);
        const mapSettled = (
          settled: PromiseSettledResult<{
            text: string;
            usedModel: string;
            latencyMs: number;
          }>,
          requestedModel: string,
        ) =>
          settled.status === "fulfilled"
            ? {
                ok: true,
                requestedModel,
                text: settled.value.text,
                usedModel: settled.value.usedModel,
                latencyMs: settled.value.latencyMs,
              }
            : {
                ok: false,
                requestedModel,
                error:
                  settled.reason instanceof Error
                    ? settled.reason.message
                    : String(settled.reason),
              };

        sendJson(res, 200, {
          ok: true,
          appliedThinkingLevel,
          appliedPersonaLabel,
          resultA: mapSettled(settledA, modelA),
          resultB: mapSettled(settledB, modelB),
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/memories/export") {
        const filterCh = url.searchParams.get("channelId")?.trim();
        const chat = getDashboardChatSettingsSnapshot();
        const items = Object.entries(chat.memories)
          .filter(([ch]) => !filterCh || ch === filterCh)
          .flatMap(([channelId, list]) =>
            list.map((m) => ({
              channelId,
              id: m.id,
              text: m.text,
              addedBy: m.addedBy,
              createdAt: m.createdAt,
            })),
          );
        const dateTag = formatLocalDateKey(new Date());
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="memories-${dateTag}.json"`,
          "Cache-Control": "no-store",
        });
        res.end(
          JSON.stringify(
            { exportedAt: new Date().toISOString(), count: items.length, items },
            null,
            2,
          ),
        );
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories/update") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          id?: string;
          text?: string;
        };
        const channelId = body.channelId?.trim();
        const id = body.id?.trim();
        const text = body.text?.trim();
        if (!channelId || !id || !text) {
          sendJson(res, 400, { error: "channelId, id, and text are required" });
          return;
        }
        const updated = updateChannelMemory(channelId, id, text.slice(0, 500));
        if (!updated) {
          sendJson(res, 404, { error: "Memory entry not found" });
          return;
        }
        sendJson(res, 200, { ok: true, entry: updated });
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories/copy") {
        const body = (await readJsonBody(req)) as {
          fromChannelId?: string;
          id?: string;
          toChannelId?: string;
        };
        const fromChannelId = body.fromChannelId?.trim();
        const id = body.id?.trim();
        const toChannelId = body.toChannelId?.trim();
        if (!fromChannelId || !id || !toChannelId) {
          sendJson(res, 400, {
            error: "fromChannelId, id, and toChannelId are required",
          });
          return;
        }
        const chat = getDashboardChatSettingsSnapshot();
        const source = (chat.memories[fromChannelId] ?? []).find(
          (m) => m.id === id,
        );
        if (!source) {
          sendJson(res, 404, { error: "Source memory not found" });
          return;
        }
        const copied = {
          id: crypto.randomBytes(4).toString("hex"),
          text: source.text,
          addedBy: source.addedBy || "Dashboard",
          createdAt: Date.now(),
        };
        addChannelMemory(toChannelId, copied);
        sendJson(res, 200, { ok: true, toChannelId, entry: copied });
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories/import") {
        const body = (await readJsonBody(req)) as {
          items?: Array<{
            channelId?: string;
            text?: string;
            addedBy?: string;
          }>;
          targetChannelId?: string;
        };
        const rawItems = Array.isArray(body.items) ? body.items : [];
        if (rawItems.length === 0) {
          sendJson(res, 400, { error: "items array is required" });
          return;
        }
        const overrideCh = body.targetChannelId?.trim();
        const chat = getDashboardChatSettingsSnapshot();
        const existingByCh = new Map<string, Set<string>>();
        for (const [ch, list] of Object.entries(chat.memories)) {
          existingByCh.set(ch, new Set(list.map((m) => m.text.trim())));
        }
        let imported = 0;
        let skipped = 0;
        for (const raw of rawItems.slice(0, 500)) {
          const ch = overrideCh || raw?.channelId?.trim() || "";
          const text = raw?.text?.trim().slice(0, 500) || "";
          if (!ch || !text) {
            skipped += 1;
            continue;
          }
          let seen = existingByCh.get(ch);
          if (!seen) {
            seen = new Set<string>();
            existingByCh.set(ch, seen);
          }
          if (seen.has(text)) {
            skipped += 1;
            continue;
          }
          seen.add(text);
          addChannelMemory(ch, {
            id: crypto.randomBytes(4).toString("hex"),
            text,
            addedBy: raw.addedBy?.trim().slice(0, 60) || "Dashboard(Import)",
            createdAt: Date.now(),
          });
          imported += 1;
        }
        sendJson(res, 200, { ok: true, imported, skipped });
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          text?: string;
        };
        const channelId = body.channelId?.trim();
        const text = body.text?.trim();
        if (!channelId || !text) {
          sendJson(res, 400, { error: "channelId and text are required" });
          return;
        }
        const entry = {
          id: crypto.randomBytes(4).toString("hex"),
          text: text.slice(0, 500),
          addedBy: "Dashboard",
          createdAt: Date.now(),
        };
        addChannelMemory(channelId, entry);
        sendJson(res, 200, { ok: true, entry });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/memories/")) {
        const parts = url.pathname
          .slice("/api/memories/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [channelId, id] = parts;
        if (!channelId || !id) {
          sendJson(res, 400, { error: "Invalid memory target" });
          return;
        }
        const removed = Boolean(removeChannelMemory(channelId, id));
        sendJson(res, removed ? 200 : 404, { ok: removed });
        return;
      }

      if (method === "GET" && url.pathname === "/api/guild-admin") {
        sendJson(res, 200, buildGuildAdminResponse(guildNames));
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/guard") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
        };
        const guildId = body.guildId?.trim();
        if (!guildId || typeof body.enabled !== "boolean") {
          sendJson(res, 400, { error: "guildId and boolean enabled are required" });
          return;
        }
        setGuildAdminGuard(guildId, body.enabled);
        sendJson(res, 200, { ok: true, guildId, enabled: body.enabled });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/ticket") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          supportRoleId?: string | null;
          logChannelId?: string | null;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildTicketConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        const prev = getGuildTicketConfig(guildId);
        const supportRoleId =
          body.supportRoleId === null || body.supportRoleId === ""
            ? undefined
            : typeof body.supportRoleId === "string"
              ? body.supportRoleId.trim()
              : prev?.supportRoleId;
        const logChannelId =
          body.logChannelId === null || body.logChannelId === ""
            ? undefined
            : typeof body.logChannelId === "string"
              ? body.logChannelId.trim()
              : prev?.logChannelId;
        setGuildTicketConfig({
          guildId,
          supportRoleId,
          logChannelId,
          counter: prev?.counter ?? 0,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, {
          ok: true,
          guildId,
          enabled: true,
          supportRoleId: supportRoleId ?? null,
          logChannelId: logChannelId ?? null,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/tempvc") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          lobbyChannelId?: string;
          nameTemplate?: string;
          userLimit?: number | null;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildTempVcConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        const lobbyChannelId = body.lobbyChannelId?.trim();
        if (!lobbyChannelId) {
          sendJson(res, 400, { error: "lobbyChannelId is required" });
          return;
        }
        const nameTemplate =
          body.nameTemplate?.trim().slice(0, 80) || "🔊 {user} の部屋";
        const limitNum = Number(body.userLimit ?? 0);
        const userLimit =
          Number.isFinite(limitNum) && limitNum >= 1 && limitNum <= 99
            ? Math.floor(limitNum)
            : undefined;
        setGuildTempVcConfig({
          guildId,
          lobbyChannelId,
          nameTemplate,
          userLimit,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, {
          ok: true,
          guildId,
          enabled: true,
          lobbyChannelId,
          nameTemplate,
          userLimit: userLimit ?? null,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/matrix-toggle") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          feature?: string;
          enabled?: boolean;
          channelId?: string;
        };
        const guildId = body.guildId?.trim();
        const feature = body.feature?.trim();
        if (!guildId || !feature || typeof body.enabled !== "boolean") {
          sendJson(res, 400, {
            error: "guildId, feature, and boolean enabled are required",
          });
          return;
        }
        const channelId = body.channelId?.trim();
        if (feature === "guard") {
          setGuildAdminGuard(guildId, body.enabled);
        } else if (feature === "automod") {
          if (body.enabled) {
            setGuildAutoModConfig({
              guildId,
              blockInvites: true,
              blockSpam: true,
              spamMaxMessages: 5,
              spamWindowSec: 8,
              deleteOffending: true,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildAutoModConfig(guildId);
          }
        } else if (feature === "ticket") {
          if (body.enabled) {
            const prev = getGuildTicketConfig(guildId);
            setGuildTicketConfig({
              guildId,
              supportRoleId: prev?.supportRoleId,
              logChannelId: prev?.logChannelId,
              counter: prev?.counter ?? 0,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildTicketConfig(guildId);
          }
        } else if (feature === "audit") {
          if (body.enabled) {
            if (!channelId) {
              sendJson(res, 400, { error: "監査ログの送信先チャンネルを指定してください" });
              return;
            }
            setGuildAuditLogConfig({
              guildId,
              logChannelId: channelId,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildAuditLogConfig(guildId);
          }
        } else if (feature === "welcome") {
          if (body.enabled) {
            if (!channelId) {
              sendJson(res, 400, { error: "ウェルカム通知先チャンネルを指定してください" });
              return;
            }
            setGuildWelcomeConfig({
              guildId,
              channelId,
              welcomeMessage:
                "ようこそ {user} さん！ **{server}** へ！（現在 {memberCount} 人）",
              sendLeave: false,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildWelcomeConfig(guildId);
          }
        } else if (feature === "tempvc") {
          if (body.enabled) {
            if (!channelId) {
              sendJson(res, 400, { error: "TempVC のロビーボイスチャンネルIDを指定してください" });
              return;
            }
            setGuildTempVcConfig({
              guildId,
              lobbyChannelId: channelId,
              nameTemplate: "🔊 {user} の部屋",
              updatedAt: Date.now(),
            });
          } else {
            removeGuildTempVcConfig(guildId);
          }
        } else {
          sendJson(res, 400, { error: `Unsupported feature: ${feature}` });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          guildId,
          feature,
          enabled: body.enabled,
        });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/suggestions/") &&
        url.pathname.endsWith("/status")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/suggestions/".length, -"/status".length),
        );
        const body = (await readJsonBody(req)) as {
          status?: string;
          reviewNote?: string;
          notifyDiscord?: boolean;
        };
        const validStatuses: GuildSuggestStatus[] = [
          "open",
          "reviewing",
          "accepted",
          "declined",
        ];
        if (!body.status || !validStatuses.includes(body.status as GuildSuggestStatus)) {
          sendJson(res, 400, { error: "Invalid status" });
          return;
        }
        const existing = getGuildSuggestion(id);
        if (!existing) {
          sendJson(res, 404, { error: "Suggestion not found" });
          return;
        }
        const nextReviewNote =
          body.reviewNote !== undefined
            ? body.reviewNote.trim().slice(0, 500) || undefined
            : existing.reviewNote;
        const updatedEntry: GuildSuggestionEntry = {
          ...existing,
          status: body.status as GuildSuggestStatus,
          reviewNote: nextReviewNote,
          reviewedBy: "Dashboard",
          reviewedAt: Date.now(),
        };
        upsertGuildSuggestion(updatedEntry);
        let discordSync = { messageUpdated: false, notified: false };
        if (options.onSuggestionUpdated) {
          try {
            discordSync = await options.onSuggestionUpdated(updatedEntry, {
              notifyDiscord: body.notifyDiscord !== false,
            });
          } catch (syncErr) {
            console.error("[Dashboard:Suggest] Discord 同期エラー:", syncErr);
          }
        }
        sendJson(res, 200, {
          ok: true,
          id,
          status: updatedEntry.status,
          reviewNote: updatedEntry.reviewNote ?? null,
          discordSync,
        });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/quotes/")) {
        const parts = url.pathname
          .slice("/api/quotes/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [scopeId, id] = parts;
        if (!scopeId || !id) {
          sendJson(res, 400, { error: "Invalid quote target" });
          return;
        }
        const removed = Boolean(removeGuildQuote(scopeId, id));
        sendJson(res, removed ? 200 : 404, { ok: removed });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/events") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          channelId?: string;
          title?: string;
          eventAt?: string | number;
          description?: string;
          capacity?: number | null;
        };
        const channelId = body.channelId?.trim();
        const title = body.title?.trim();
        const ts =
          typeof body.eventAt === "number"
            ? body.eventAt
            : Date.parse(String(body.eventAt ?? ""));
        if (!channelId || !title || !Number.isFinite(ts)) {
          sendJson(res, 400, {
            error: "channelId, title, and valid eventAt are required",
          });
          return;
        }
        const matchedCh = (clientStats.textChannels ?? []).find(
          (c) => c.id === channelId,
        );
        const cap =
          body.capacity !== undefined &&
          body.capacity !== null &&
          Number(body.capacity) > 0
            ? Math.min(500, Math.floor(Number(body.capacity)))
            : undefined;
        const id = crypto.randomBytes(4).toString("hex");
        saveGuildEvent({
          id,
          guildId: body.guildId?.trim() || matchedCh?.guildId || undefined,
          channelId,
          creatorId: "dashboard",
          title: title.slice(0, 100),
          eventAt: ts,
          description: body.description?.trim().slice(0, 500) || undefined,
          capacity: cap,
          rsvps: {},
          closed: false,
          createdAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, id });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/guild-admin/events/") &&
        url.pathname.endsWith("/toggle")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice(
            "/api/guild-admin/events/".length,
            -"/toggle".length,
          ),
        );
        const existing = getGuildEvent(id);
        if (!existing) {
          sendJson(res, 404, { error: "Event not found" });
          return;
        }
        const body = (await readJsonBody(req)) as { closed?: boolean };
        const nextClosed =
          typeof body.closed === "boolean" ? body.closed : !existing.closed;
        saveGuildEvent({ ...existing, closed: nextClosed });
        sendJson(res, 200, { ok: true, id, closed: nextClosed });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/events/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/events/".length),
        );
        const removed = Boolean(removeGuildEvent(id));
        sendJson(res, removed ? 200 : 404, { ok: removed, id });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/birthdays") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          userId?: string;
          userName?: string;
          month?: number;
          day?: number;
          note?: string;
        };
        const guildId = body.guildId?.trim();
        const userId = body.userId?.trim();
        const userName = body.userName?.trim() || userId;
        const month = Math.trunc(Number(body.month));
        const day = Math.trunc(Number(body.day));
        if (
          !guildId ||
          !userId ||
          !Number.isFinite(month) ||
          month < 1 ||
          month > 12 ||
          !Number.isFinite(day) ||
          day < 1 ||
          day > 31
        ) {
          sendJson(res, 400, {
            error: "guildId, userId, month (1-12), and day (1-31) are required",
          });
          return;
        }
        setGuildBirthday(guildId, {
          userId,
          userName: (userName ?? userId).slice(0, 80),
          month,
          day,
          note: body.note?.trim().slice(0, 120) || undefined,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, guildId, userId, month, day });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/birthdays/")
      ) {
        const parts = url.pathname
          .slice("/api/guild-admin/birthdays/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [guildId, userId] = parts;
        if (!guildId || !userId) {
          sendJson(res, 400, { error: "Invalid birthday target" });
          return;
        }
        const removed = removeGuildBirthday(guildId, userId);
        sendJson(res, removed ? 200 : 404, { ok: removed, guildId, userId });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/countdowns") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          title?: string;
          targetDate?: string;
          mode?: "milestones" | "daily";
          hour?: number;
          note?: string;
        };
        const channelId = body.channelId?.trim();
        const title = body.title?.trim();
        const targetDate = body.targetDate?.trim();
        if (
          !channelId ||
          !title ||
          !targetDate ||
          !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)
        ) {
          sendJson(res, 400, {
            error: "channelId, title, and targetDate (YYYY-MM-DD) are required",
          });
          return;
        }
        const mode = body.mode === "daily" ? "daily" : "milestones";
        const hourRaw = Number(body.hour ?? 8);
        const hour =
          Number.isFinite(hourRaw) && hourRaw >= 0 && hourRaw <= 23
            ? Math.floor(hourRaw)
            : 8;
        const id = crypto.randomBytes(4).toString("hex");
        saveCountdown({
          id,
          channelId,
          userId: "dashboard",
          title: title.slice(0, 100),
          targetDate,
          mode,
          hour,
          note: body.note?.trim().slice(0, 200) || undefined,
          createdAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, id });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/countdowns/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/countdowns/".length),
        );
        const removed = Boolean(removeCountdown(id));
        sendJson(res, removed ? 200 : 404, { ok: removed, id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/ops") {
        sendJson(res, 200, buildOpsResponse());
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/backup") {
        const created = createManualBackupNow();
        sendJson(res, 200, { ok: true, ...created });
        return;
      }

      if (method === "GET" && url.pathname === "/api/ops/backup/download") {
        const rawFile = url.searchParams.get("file")?.trim() || "state.json";
        let targetPath: string;
        let downloadName: string;
        if (rawFile === "state.json") {
          flushPersistStateSync(true);
          targetPath = STATE_FILE_PATH;
          downloadName = "state.json";
        } else {
          if (!isSafeBackupFileName(rawFile)) {
            sendJson(res, 400, { error: "Invalid backup filename" });
            return;
          }
          targetPath = path.join(STATE_BACKUP_DIR, rawFile);
          downloadName = rawFile;
        }
        if (!fs.existsSync(targetPath)) {
          sendJson(res, 404, { error: "Backup file not found" });
          return;
        }
        const content = fs.readFileSync(targetPath, "utf8");
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${downloadName}"`,
          "Cache-Control": "no-store",
        });
        res.end(content);
        return;
      }

      if (method === "GET" && url.pathname === "/api/ops/backup/diff") {
        const fileName = url.searchParams.get("file")?.trim() ?? "";
        if (!isSafeBackupFileName(fileName)) {
          sendJson(res, 400, { error: "Invalid backup filename" });
          return;
        }
        const backupPath = path.join(STATE_BACKUP_DIR, fileName);
        if (!fs.existsSync(backupPath)) {
          sendJson(res, 404, { error: "Backup file not found" });
          return;
        }
        flushPersistStateSync(true);
        const currentRaw = fs.existsSync(STATE_FILE_PATH)
          ? fs.readFileSync(STATE_FILE_PATH, "utf8")
          : "{}";
        const backupRaw = fs.readFileSync(backupPath, "utf8");
        const currentObj = JSON.parse(currentRaw) as Record<string, unknown>;
        const backupObj = JSON.parse(backupRaw) as Record<string, unknown>;
        const diff = computeStateDiff(currentObj, backupObj);
        sendJson(res, 200, {
          ok: true,
          fileName,
          currentSizeKb: Number((Buffer.byteLength(currentRaw, "utf8") / 1024).toFixed(1)),
          backupSizeKb: Number((Buffer.byteLength(backupRaw, "utf8") / 1024).toFixed(1)),
          ...diff,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/backup/restore") {
        const body = (await readJsonBody(req)) as { fileName?: string };
        const fileName = body.fileName?.trim() ?? "";
        if (!isSafeBackupFileName(fileName)) {
          sendJson(res, 400, { error: "Invalid backup filename" });
          return;
        }
        const targetPath = path.join(STATE_BACKUP_DIR, fileName);
        if (!fs.existsSync(targetPath)) {
          sendJson(res, 404, { error: "Backup file not found" });
          return;
        }
        const raw = fs.readFileSync(targetPath, "utf8");
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          sendJson(res, 400, { error: "Invalid JSON state object" });
          return;
        }
        const preBackup = createManualBackupNow("state-pre-restore");
        restoreStateFromParsed(parsed as PersistedState);
        sendJson(res, 200, {
          ok: true,
          restoredFrom: fileName,
          preRestoreBackup: preBackup.fileName,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/presence") {
        const body = (await readJsonBody(req)) as {
          mode?: "auto" | "manual";
          kind?: PresenceActivityKind;
          text?: string;
        };
        if (body.mode === "manual") {
          const text = body.text?.trim();
          if (!text) {
            sendJson(res, 400, { error: "text is required in manual mode" });
            return;
          }
          setBotPresenceConfig({
            mode: "manual",
            kind: body.kind ?? "playing",
            text: text.slice(0, 100),
            updatedAt: Date.now(),
          });
        } else {
          setBotPresenceConfig({ mode: "auto", updatedAt: Date.now() });
        }
        options.onPresenceUpdated?.();
        sendJson(res, 200, { ok: true, presence: getBotPresenceConfig() });
        return;
      }

      if (method === "GET" && url.pathname === "/api/games") {
        sendJson(res, 200, buildGamesResponse(guildNames));
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/history/")) {
        const channelId = decodeURIComponent(
          url.pathname.slice("/api/history/".length),
        );
        if (!channelId) {
          sendJson(res, 400, { error: "Invalid channelId" });
          return;
        }
        const cleared = clearHistory(channelId);
        sendJson(res, cleared ? 200 : 404, { ok: cleared, channelId });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/cleanup") {
        const summary = runInMemoryCleanup();
        sendJson(res, 200, { ok: true, ...summary });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/poll") {
        const body = (await readJsonBody(req)) as { kind?: string };
        const kind = body.kind;
        if (
          kind !== "watch" &&
          kind !== "github" &&
          kind !== "rss" &&
          kind !== "steam"
        ) {
          sendJson(res, 400, { error: "Invalid poll kind" });
          return;
        }
        if (!options.onTriggerMonitorPoll) {
          sendJson(res, 501, { error: "Monitor poll trigger not configured" });
          return;
        }
        const result = await options.onTriggerMonitorPoll(kind);
        sendJson(res, 200, { ok: true, kind, ...result });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/mute") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          muted?: boolean;
        };
        const channelId = body.channelId?.trim();
        if (!channelId || typeof body.muted !== "boolean") {
          sendJson(res, 400, { error: "channelId and boolean muted are required" });
          return;
        }
        if (body.muted) {
          muteChannel(channelId);
        } else {
          unmuteChannel(channelId);
        }
        sendJson(res, 200, { ok: true, channelId, muted: body.muted });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/translate-bridge") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          pair?: string | null;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const validPairs: TranslateBridgePair[] = ["ja-en", "ja-ko", "ja-zh", "en-ko"];
        if (!body.pair || body.pair === "off") {
          removeChannelTranslateBridge(channelId);
          sendJson(res, 200, { ok: true, channelId, pair: null });
          return;
        }
        if (!validPairs.includes(body.pair as TranslateBridgePair)) {
          sendJson(res, 400, { error: "Invalid translate pair" });
          return;
        }
        setChannelTranslateBridge(channelId, body.pair as TranslateBridgePair);
        sendJson(res, 200, { ok: true, channelId, pair: body.pair });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/sticky") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          enabled?: boolean;
          title?: string;
          content?: string;
          cooldownSec?: number;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        if (body.enabled === false) {
          removeChannelSticky(channelId);
          sendJson(res, 200, { ok: true, channelId, enabled: false });
          return;
        }
        const content = body.content?.trim();
        if (!content) {
          sendJson(res, 400, { error: "content is required" });
          return;
        }
        setChannelSticky({
          channelId,
          title: body.title?.trim() || undefined,
          content: content.slice(0, 2000),
          cooldownSec: Math.min(300, Math.max(3, Number(body.cooldownSec) || 10)),
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, channelId, enabled: true });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/automod") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          blockInvites?: boolean;
          blockSpam?: boolean;
          deleteOffending?: boolean;
          spamMaxMessages?: number;
          spamWindowSec?: number;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildAutoModConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        setGuildAutoModConfig({
          guildId,
          blockInvites: body.blockInvites !== false,
          blockSpam: body.blockSpam !== false,
          deleteOffending: body.deleteOffending !== false,
          spamMaxMessages: Math.min(20, Math.max(3, Number(body.spamMaxMessages) || 5)),
          spamWindowSec: Math.min(60, Math.max(3, Number(body.spamWindowSec) || 8)),
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, guildId, enabled: true });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/welcome") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          channelId?: string;
          welcomeMessage?: string;
          leaveMessage?: string;
          sendLeave?: boolean;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildWelcomeConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        setGuildWelcomeConfig({
          guildId,
          channelId,
          welcomeMessage: body.welcomeMessage?.trim() || undefined,
          leaveMessage: body.leaveMessage?.trim() || undefined,
          sendLeave: Boolean(body.sendLeave),
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, guildId, enabled: true });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/resync-commands") {
        if (!options.onResyncCommands) {
          sendJson(res, 501, { error: "Command resync not configured" });
          return;
        }
        const result = await options.onResyncCommands();
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/announce") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          message?: string;
          embed?: ScheduledAnnouncementEmbed;
          sendAt?: string | number | null;
        };
        const channelId = body.channelId?.trim();
        const content = body.message?.trim() || undefined;
        const embed = body.embed;
        const hasEmbed = Boolean(
          embed &&
            (embed.title?.trim() ||
              embed.description?.trim() ||
              embed.footer?.trim() ||
              embed.imageUrl?.trim()),
        );
        if (!channelId || (!content && !hasEmbed)) {
          sendJson(res, 400, { error: "channelId and message or embed are required" });
          return;
        }

        if (body.sendAt) {
          const ts =
            typeof body.sendAt === "number"
              ? body.sendAt
              : Date.parse(String(body.sendAt));
          if (!Number.isFinite(ts) || ts <= Date.now()) {
            sendJson(res, 400, { error: "sendAt must be a valid future date/time" });
            return;
          }
          const id = crypto.randomBytes(4).toString("hex");
          saveScheduledAnnouncement({
            id,
            channelId,
            sendAt: ts,
            content: content?.slice(0, 1900),
            embed: hasEmbed ? embed : undefined,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, scheduled: true, id, sendAt: ts });
          return;
        }

        if (!options.onSendAnnouncement) {
          sendJson(res, 501, { error: "Announcement sender not configured" });
          return;
        }
        await options.onSendAnnouncement({
          channelId,
          content: content?.slice(0, 1900),
          embed: hasEmbed ? embed : undefined,
        });
        sendJson(res, 200, { ok: true, scheduled: false, channelId });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/role-panel") {
        if (!options.onPostRolePanel) {
          sendJson(res, 501, { error: "Role panel poster is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          title?: string;
          description?: string;
          roles?: Array<{ id?: string; label?: string }>;
        };
        const channelId = body.channelId?.trim();
        const title = body.title?.trim();
        const rawRoles = Array.isArray(body.roles) ? body.roles : [];
        const roles = rawRoles
          .map((r) => ({
            id: r?.id?.trim() ?? "",
            label: r?.label?.trim().slice(0, 80) || undefined,
          }))
          .filter((r) => r.id.length > 0)
          .slice(0, 5);
        if (!channelId || !title || roles.length === 0) {
          sendJson(res, 400, {
            error: "channelId, title, and at least one role are required",
          });
          return;
        }
        const result = await options.onPostRolePanel({
          channelId,
          title: title.slice(0, 100),
          description: body.description?.trim().slice(0, 1000) || undefined,
          roles,
        });
        sendJson(res, 200, {
          ok: true,
          channelId,
          messageId: result.messageId,
          roleCount: result.roleCount,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/circuit-breaker/reset") {
        const body = (await readJsonBody(req)) as { key?: string };
        externalApiBreaker.reset(body.key?.trim() || undefined);
        sendJson(res, 200, {
          ok: true,
          resetKey: body.key?.trim() || "all",
        });
        return;
      }

      sendJson(res, 404, { error: "Not Found" });
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  const dispose = () => {
    unsubState();
    unsubBreaker();
    unsubActivity();
    unsubModeration();
    unsubLog();
    clearInterval(keepAliveTimer);
    clearInterval(metricsTimer);
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  };

  return { server, dispose };
}

export async function startDashboardServer(
  options: DashboardOptions,
): Promise<RunningDashboardServer> {
  const host = options.host ?? "127.0.0.1";
  const { server, dispose } = createDashboardServer({
    token: options.token,
    getClientStats: options.getClientStats,
    onPresenceUpdated: options.onPresenceUpdated,
    onTriggerMonitorPoll: options.onTriggerMonitorPoll,
    onSendAnnouncement: options.onSendAnnouncement,
    onResyncCommands: options.onResyncCommands,
    onRunPlayground: options.onRunPlayground,
    resolveWatchTargetFn: options.resolveWatchTargetFn,
    onSuggestionUpdated: options.onSuggestionUpdated,
    onPostRolePanel: options.onPostRolePanel,
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const boundPort =
    addr && typeof addr === "object" ? addr.port : options.port;
  const url = `http://${host}:${boundPort}`;

  return {
    server,
    url,
    port: boundPort,
    close: () =>
      new Promise<void>((resolve) => {
        dispose();
        server.close(() => resolve());
      }),
  };
}
