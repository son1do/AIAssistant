import { config } from "../../config.js";
import {
  getRecentActivityEvents,
  recordActivityEvent,
} from "../../discord/activityFeed.js";
import {
  getOgiriSession,
  type OgiriMode,
} from "../../discord/ogiriGame.js";
import {
  downloadImageBuffer,
  fetchRandomPakutasoPhoto,
} from "../../discord/pakutasoOgiri.js";
import { parseRemindTime } from "../../discord/time.js";
import {
  generateOgiriTopic,
  type OgiriJudgeStyle,
} from "../../gemini.js";
import { GACHA_ITEMS } from "../../discord/coinManager.js";
import {
  applyPetDecay,
  determinePetPersonality,
  getNextEvolutionLevel,
  getPetLevelFromXp,
  getPetStageInfo,
  getXpForPetLevel,
  PET_PERSONALITY_INFO,
  PET_SPECIES_LABELS,
  PET_WEATHER_INFO,
} from "../../discord/petManager.js";
import { renderPetCardGif } from "../../discord/petRenderer.js";
import {
  calculateLevelFromXp,
  getRankTitleForLevel,
  MAX_RANK_LEVEL,
  xpRequiredForLevel,
} from "../../discord/rankSystem.js";
import { estimateCounterCostUsd, formatMonthKey } from "../../discord/usage.js";
import {
  buildGuildVcStatsSummary,
  formatVcMonthKey,
  getGuildVcHourlySeconds,
} from "../../discord/vcStatsManager.js";
import {
  addGuildCoins,
  getAllActivityGuildIds,
  getAllGuildBetEvents,
  getAllGuildIntroStats,
  getAllGuildPets,
  getAllGuildThanksMonthly,
  getAllGuildUserXp,
  getAllMonthlyUsage,
  getAllProgressionGuildIds,
  getAllReminders,
  getAllUsageTokenAlerts,
  getDailyUsage,
  getDashboardCommunityPostsSnapshot,
  getDashboardGamesSnapshot,
  getGuildActivityDaily,
  getGuildCoinUser,
  getGuildCoinUsers,
  getGuildPet,
  getGuildPetHallOfFame,
  getGuildRankConfig,
  getGuildUserXp,
  clearGuildVcStats,
  getGuildVcAccessLogs,
  getGuildVcStatsMonthly,
  getGuildVcStatsMonths,
  getMonthlyUsage,
  removeOgiriHallOfFameEntry,
  setGuildRankConfig,
  setGuildUserXp,
} from "../../state.js";
import {
  formatLocalDateKey,
  readJsonBody,
  sendJson,
  USD_TO_JPY,
} from "./http.js";
import type { AdjustmentLogEntry, DashboardRouteContext } from "./types.js";
import { evaluateUsageTokenAlerts } from "./usage.js";

export function buildPetsResponse(guildNames: Record<string, string>) {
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
    const caregiverEntries = Object.entries(pet.careCounts ?? {})
      .filter(([, v]) => (v?.count ?? 0) > 0)
      .sort((a, b) => b[1].count - a[1].count);
    const totalCareCount = caregiverEntries.reduce(
      (sum, [, v]) => sum + v.count,
      0,
    );
    const caregivers = caregiverEntries.map(([userId, v]) => ({
      userId,
      name: v.name || userId,
      count: v.count,
      sharePercent:
        totalCareCount > 0
          ? Math.round((v.count / totalCareCount) * 1000) / 10
          : 0,
    }));
    const st = pet.actionStats ?? {};
    const curLevelXpFloor = getXpForPetLevel(level);
    const nextLevelXpFloor = getXpForPetLevel(level + 1);
    const levelSpan = Math.max(1, nextLevelXpFloor - curLevelXpFloor);
    const xpInLevel = Math.max(0, pet.xp - curLevelXpFloor);
    const xpProgressPercent = Math.min(
      100,
      Math.round((xpInLevel / levelSpan) * 100),
    );
    return {
      guildId: pet.guildId,
      guildName: guildNames[pet.guildId] ?? null,
      name: pet.name,
      species: pet.species,
      speciesLabel: PET_SPECIES_LABELS[pet.species],
      shiny: Boolean(pet.isShiny),
      level,
      xp: pet.xp,
      xpInLevel,
      xpNeededForNext: levelSpan,
      xpProgressPercent,
      stage: stage.stage,
      nextEvoLevel: getNextEvolutionLevel(pet.species, level),
      stageTitle: `${stage.emoji} ${stage.title}`,
      hunger: pet.hunger,
      happiness: pet.happiness,
      cleanliness: pet.cleanliness,
      isSick: Boolean(pet.isSick),
      personality: `${personalityMeta.emoji} ${personalityMeta.name}`,
      weather: weatherMeta
        ? `${weatherMeta.emoji} ${weatherMeta.label}`
        : "未設定",
      inAdventure: Boolean(pet.activeAdventure),
      adventureEndsAt: pet.activeAdventure?.endsAt ?? null,
      totalCareCount,
      caregivers,
      actionStats: {
        feed: st.feed ?? 0,
        play: st.play ?? 0,
        clean: st.clean ?? 0,
        treat: pet.treatCount ?? 0,
        heal: st.heal ?? 0,
        gift: st.gift ?? 0,
      },
      lastActionBy: pet.lastActionBy ?? null,
      lastActionText: pet.lastActionText ?? null,
      lastActionAt: pet.lastActionAt ?? null,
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
        totalCare: h.totalCare ?? 0,
        mvpCarerName: h.mvpCarerName ?? null,
        mvpCarerCount: h.mvpCarerCount ?? 0,
        graduatedAt: h.graduatedAt,
      })),
    )
    .sort((a, b) => b.graduatedAt - a.graduatedAt);

  return { active, hallOfFame };
}

export interface RankCurvePoint {
  level: number;
  requiredXp: number;
  stepXp: number;
  title: string;
  roleId: string | null;
  achievedUsers: number;
  exactUsers: number;
}

export interface RankRewardMilestone {
  level: number;
  roleId: string;
  requiredXp: number;
  title: string;
  achievedUsers: number;
  estimatedMessages: number;
}

export interface RankCurveSummary {
  maxLevel: number;
  totalXpMembers: number;
  highestMemberLevel: number;
  points: RankCurvePoint[];
  rewardMilestones: RankRewardMilestone[];
}

const AVG_MESSAGE_XP_ESTIMATE = 20;

export function buildRankCurveSummary(
  roleRewards: Array<{ level: number; roleId: string }>,
  allXpUsers: Array<{ xp: number }>,
  explicitMaxLevel?: number,
): RankCurveSummary {
  const userLevels = allXpUsers.map((u) => calculateLevelFromXp(u.xp).level);
  const highestMemberLevel =
    userLevels.length > 0 ? Math.max(...userLevels) : 0;
  const highestRewardLevel =
    roleRewards.length > 0 ? Math.max(...roleRewards.map((r) => r.level)) : 0;
  const maxLevel = Math.min(
    MAX_RANK_LEVEL,
    Math.max(
      10,
      explicitMaxLevel ??
        Math.max(20, highestRewardLevel + 2, highestMemberLevel + 2),
    ),
  );

  const rewardMap = new Map<number, string>();
  for (const r of roleRewards) {
    if (r.level >= 1 && r.roleId) rewardMap.set(r.level, r.roleId);
  }

  const points: RankCurvePoint[] = [];
  for (let lv = 1; lv <= maxLevel; lv += 1) {
    const requiredXp = xpRequiredForLevel(lv);
    const prevXp = lv > 1 ? xpRequiredForLevel(lv - 1) : 0;
    let achievedUsers = 0;
    let exactUsers = 0;
    for (const ul of userLevels) {
      if (ul >= lv) achievedUsers += 1;
      if (ul === lv) exactUsers += 1;
    }
    points.push({
      level: lv,
      requiredXp,
      stepXp: lv > 1 ? requiredXp - prevXp : 0,
      title: getRankTitleForLevel(lv),
      roleId: rewardMap.get(lv) ?? null,
      achievedUsers,
      exactUsers,
    });
  }

  const rewardMilestones: RankRewardMilestone[] = [...roleRewards]
    .sort((a, b) => a.level - b.level)
    .map((r) => {
      const requiredXp = xpRequiredForLevel(r.level);
      const achievedUsers = userLevels.filter((ul) => ul >= r.level).length;
      return {
        level: r.level,
        roleId: r.roleId,
        requiredXp,
        title: getRankTitleForLevel(r.level),
        achievedUsers,
        estimatedMessages: Math.ceil(requiredXp / AVG_MESSAGE_XP_ESTIMATE),
      };
    });

  return {
    maxLevel,
    totalXpMembers: allXpUsers.length,
    highestMemberLevel,
    points,
    rewardMilestones,
  };
}

const GOLDEN_TIME_DOW_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const;

export interface GoldenTimeCell {
  hour: number;
  messages: number;
  vcMinutes: number;
  score: number;
}

export interface GoldenTimeRecommendation {
  dow: number;
  dowLabel: string;
  hour: number;
  score: number;
  messages: number;
  vcMinutes: number;
  nextIso: string;
  nextLabel: string;
}

export interface GoldenTimeHeatmapResult {
  guildId: string;
  daysAnalyzed: number;
  totalMessages: number;
  totalVcMinutes: number;
  dowLabels: readonly string[];
  matrix: Array<{ dow: number; dowLabel: string; hours: GoldenTimeCell[] }>;
  maxMessages: number;
  maxVcMinutes: number;
  recommendations: GoldenTimeRecommendation[];
}

function computeNextJstSlot(
  dow: number,
  hour: number,
  nowMs: number,
): { nextIso: string; nextLabel: string } {
  const jstOffset = 9 * 60 * 60 * 1000;
  const nowJst = new Date(nowMs + jstOffset);
  const curDow = nowJst.getUTCDay();
  const curHour = nowJst.getUTCHours();
  let addDays = (dow - curDow + 7) % 7;
  if (addDays === 0 && curHour >= hour) {
    addDays = 7;
  }
  const targetJst = new Date(
    Date.UTC(
      nowJst.getUTCFullYear(),
      nowJst.getUTCMonth(),
      nowJst.getUTCDate() + addDays,
      hour,
      0,
      0,
    ),
  );
  const y = targetJst.getUTCFullYear();
  const m = String(targetJst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(targetJst.getUTCDate()).padStart(2, "0");
  const h = String(targetJst.getUTCHours()).padStart(2, "0");
  return {
    nextIso: `${y}-${m}-${d}T${h}:00`,
    nextLabel: `${Number(m)}/${Number(d)} (${GOLDEN_TIME_DOW_LABELS[dow]}) ${h}:00`,
  };
}

export function buildGoldenTimeHeatmap(
  guildId: string,
  nowMs = Date.now(),
): GoldenTimeHeatmapResult {
  const msgMatrix: number[][] = Array.from({ length: 7 }, () =>
    Array<number>(24).fill(0),
  );
  const vcSecMatrix: number[][] = Array.from({ length: 7 }, () =>
    Array<number>(24).fill(0),
  );

  // 1. 発言ログ（日別バケット）から曜日×時間帯を集計
  const dailyMap = getGuildActivityDaily(guildId);
  const dateKeys = Object.keys(dailyMap);
  let totalMessages = 0;
  const dowMsgTotals = Array<number>(7).fill(0);

  for (const dateKey of dateKeys) {
    const parsedMs = Date.parse(`${dateKey}T00:00:00+09:00`);
    if (!Number.isFinite(parsedMs)) continue;
    const dow = new Date(parsedMs + 9 * 60 * 60 * 1000).getUTCDay();
    const bucket = dailyMap[dateKey];
    if (!bucket?.byHour) continue;
    for (const [hKey, rawCnt] of Object.entries(bucket.byHour)) {
      const h = Number(hKey);
      const cnt = Number(rawCnt) || 0;
      if (Number.isInteger(h) && h >= 0 && h < 24 && cnt > 0) {
        msgMatrix[dow][h] += cnt;
        dowMsgTotals[dow] += cnt;
        totalMessages += cnt;
      }
    }
  }

  // 2. VC 統計（全月）から曜日×時間帯を集計（旧データ月は発言曜日比率で按分）
  const curMonth = formatVcMonthKey(new Date(nowMs));
  const months = [...new Set([curMonth, ...getGuildVcStatsMonths(guildId)])];
  let totalVcSec = 0;

  for (const month of months) {
    const bucket = getGuildVcStatsMonthly(guildId, month);
    if (!bucket) continue;
    const dowHourEntries = Object.entries(bucket.byDowHour ?? {}).filter(
      ([, v]) => Number(v) > 0,
    );
    if (dowHourEntries.length > 0) {
      for (const [key, rawSec] of dowHourEntries) {
        const [rawDow, rawH] = key.split("-");
        const dow = Number(rawDow);
        const h = Number(rawH);
        const sec = Number(rawSec) || 0;
        if (
          Number.isInteger(dow) &&
          dow >= 0 &&
          dow <= 6 &&
          Number.isInteger(h) &&
          h >= 0 &&
          h < 24 &&
          sec > 0
        ) {
          vcSecMatrix[dow][h] += sec;
          totalVcSec += sec;
        }
      }
    } else {
      for (const [hKey, rawSec] of Object.entries(bucket.byHour ?? {})) {
        const h = Number(hKey);
        const sec = Number(rawSec) || 0;
        if (!Number.isInteger(h) || h < 0 || h >= 24 || sec <= 0) continue;
        totalVcSec += sec;
        for (let dow = 0; dow < 7; dow++) {
          const weight =
            totalMessages > 0 ? dowMsgTotals[dow] / totalMessages : 1 / 7;
          vcSecMatrix[dow][h] += sec * weight;
        }
      }
    }
  }

  let maxMessages = 0;
  let maxVcMinutes = 0;
  const vcMinMatrix: number[][] = Array.from({ length: 7 }, (_, dow) =>
    Array.from({ length: 24 }, (__, h) => {
      const m = msgMatrix[dow][h];
      const vMin = Math.round(vcSecMatrix[dow][h] / 60);
      if (m > maxMessages) maxMessages = m;
      if (vMin > maxVcMinutes) maxVcMinutes = vMin;
      return vMin;
    }),
  );

  const hasMsg = maxMessages > 0;
  const hasVc = maxVcMinutes > 0;
  const flatCandidates: Array<{
    dow: number;
    hour: number;
    messages: number;
    vcMinutes: number;
    score: number;
  }> = [];

  const matrix = Array.from({ length: 7 }, (_, dow) => {
    const hours: GoldenTimeCell[] = Array.from({ length: 24 }, (__, h) => {
      const messages = msgMatrix[dow][h];
      const vcMinutes = vcMinMatrix[dow][h];
      let score = 0;
      if (hasMsg && hasVc) {
        score = Math.round(
          ((messages / maxMessages) * 0.55 + (vcMinutes / maxVcMinutes) * 0.45) *
            100,
        );
      } else if (hasMsg) {
        score = Math.round((messages / maxMessages) * 100);
      } else if (hasVc) {
        score = Math.round((vcMinutes / maxVcMinutes) * 100);
      }
      if (score > 0) {
        flatCandidates.push({ dow, hour: h, messages, vcMinutes, score });
      }
      return { hour: h, messages, vcMinutes, score };
    });
    return {
      dow,
      dowLabel: GOLDEN_TIME_DOW_LABELS[dow],
      hours,
    };
  });

  const recommendations: GoldenTimeRecommendation[] = flatCandidates
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.messages + b.vcMinutes - (a.messages + a.vcMinutes);
    })
    .slice(0, 5)
    .map((c) => {
      const next = computeNextJstSlot(c.dow, c.hour, nowMs);
      return {
        dow: c.dow,
        dowLabel: GOLDEN_TIME_DOW_LABELS[c.dow],
        hour: c.hour,
        score: c.score,
        messages: c.messages,
        vcMinutes: c.vcMinutes,
        nextIso: next.nextIso,
        nextLabel: next.nextLabel,
      };
    });

  return {
    guildId,
    daysAnalyzed: dateKeys.length,
    totalMessages,
    totalVcMinutes: Math.round(totalVcSec / 60),
    dowLabels: GOLDEN_TIME_DOW_LABELS,
    matrix,
    maxMessages,
    maxVcMinutes,
    recommendations,
  };
}

function buildCommunityResponse(
  guildIdParam: string | null,
  guildNames: Record<string, string>,
  vcMonthParam?: string | null,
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
      rankCurve: null,
      activity14d: [],
      totalMessages14d: 0,
      vcStats: null,
      goldenTime: null,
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
    {
      userId: string;
      userName: string;
      balance: number;
      xp: number;
      level: number;
    }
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

  const rankCurve = buildRankCurveSummary(rankConfig.roleRewards, allXpUsers);

  const curVcMonth = formatVcMonthKey();
  const storedVcMonths = getGuildVcStatsMonths(selectedGuildId);
  const availableVcMonths = [
    ...new Set([curVcMonth, ...storedVcMonths]),
  ].sort((a, b) => b.localeCompare(a));
  const targetVcMonth =
    vcMonthParam && /^\d{4}-\d{2}$/.test(vcMonthParam)
      ? vcMonthParam
      : availableVcMonths[0];
  const vcSummary = buildGuildVcStatsSummary(
    selectedGuildId,
    targetVcMonth,
    Date.now(),
    { topUsersLimit: 0 },
  );
  const hourlySeconds = getGuildVcHourlySeconds(selectedGuildId, targetVcMonth);
  const vcStats = {
    ...vcSummary,
    availableMonths: availableVcMonths,
    hourlySeconds,
    accessLogs: getGuildVcAccessLogs(selectedGuildId, 50),
  };

  const goldenTime = buildGoldenTimeHeatmap(selectedGuildId);

  return {
    guilds,
    selectedGuildId,
    topCoins,
    topXp,
    knownUsers,
    rankConfig,
    rankCurve,
    activity14d,
    totalMessages14d,
    vcStats,
    goldenTime,
  };
}

export function buildMemberProfilesResponse(
  rawQuery: string | null,
  guildNames: Record<string, string>,
  rawGuildId?: string | null,
) {
  const query = (rawQuery ?? "").trim().toLowerCase();
  const filterGuildId = (rawGuildId ?? "").trim();
  const totalGachaItems = GACHA_ITEMS.length;
  const urIds = new Set(
    GACHA_ITEMS.filter((i) => i.rarity === "UR").map((i) => i.id),
  );

  interface AggMember {
    userId: string;
    name: string;
    guildSet: Set<string>;
    guildIdSet: Set<string>;
    totalCoins: number;
    totalEarnedCoins: number;
    gachaItemSet: Set<string>;
    gachaUrSet: Set<string>;
    titleSet: Set<string>;
    maxLevel: number;
    totalXp: number;
    totalMessages: number;
    birthdays: Array<{
      guildName: string;
      month: number;
      day: number;
      repeat: "yearly" | "once";
      note: string | null;
    }>;
    aiRequests: number;
    aiTokens: number;
    aiRequestsThisMonth: number;
    ogiriPlays: number;
    ogiriWins: number;
    ogiriBestScore: number;
    rankingPlays: number;
    rankingWins: number;
    rankingBestPoints: number;
    synchroPlays: number;
    synchroMatches: number;
  }

  const map = new Map<string, AggMember>();
  const ensure = (
    userId: string,
    name?: string,
    guildId?: string,
  ): AggMember => {
    let m = map.get(userId);
    if (!m) {
      m = {
        userId,
        name: name?.trim() || userId,
        guildSet: new Set(),
        guildIdSet: new Set(),
        totalCoins: 0,
        totalEarnedCoins: 0,
        gachaItemSet: new Set(),
        gachaUrSet: new Set(),
        titleSet: new Set(),
        maxLevel: 0,
        totalXp: 0,
        totalMessages: 0,
        birthdays: [],
        aiRequests: 0,
        aiTokens: 0,
        aiRequestsThisMonth: 0,
        ogiriPlays: 0,
        ogiriWins: 0,
        ogiriBestScore: 0,
        rankingPlays: 0,
        rankingWins: 0,
        rankingBestPoints: 0,
        synchroPlays: 0,
        synchroMatches: 0,
      };
      map.set(userId, m);
    } else if (name?.trim() && m.name === m.userId) {
      m.name = name.trim();
    }
    if (guildId) {
      m.guildSet.add(guildNames[guildId] ?? guildId);
      m.guildIdSet.add(guildId);
    }
    return m;
  };

  for (const gid of getAllProgressionGuildIds()) {
    for (const u of getGuildCoinUsers(gid)) {
      const m = ensure(u.userId, u.userName, gid);
      m.totalCoins += u.balance;
      m.totalEarnedCoins += u.totalEarned;
      for (const [itemId, cnt] of Object.entries(u.collection ?? {})) {
        if (cnt > 0) {
          m.gachaItemSet.add(itemId);
          if (urIds.has(itemId)) m.gachaUrSet.add(itemId);
        }
      }
      for (const title of u.ownedTitles ?? []) {
        m.titleSet.add(title);
      }
    }
    for (const u of getAllGuildUserXp(gid)) {
      const m = ensure(u.userId, u.userName, gid);
      const lv = calculateLevelFromXp(u.xp).level;
      if (lv > m.maxLevel) m.maxLevel = lv;
      m.totalXp += u.xp;
      m.totalMessages += u.messages;
    }
  }

  const posts = getDashboardCommunityPostsSnapshot();
  for (const [gid, list] of Object.entries(posts.birthdays)) {
    const gName = guildNames[gid] ?? gid;
    for (const b of list) {
      const m = ensure(b.userId, b.userName, gid);
      m.birthdays.push({
        guildName: gName,
        month: b.month,
        day: b.day,
        repeat: b.repeat === "once" ? "once" : "yearly",
        note: b.note ?? null,
      });
    }
  }

  const currentMonthKey = formatMonthKey(new Date());
  for (const [monthKey, bucket] of getAllMonthlyUsage()) {
    for (const [uid, uc] of Object.entries(bucket.byUser ?? {})) {
      const m = ensure(uid, uc.name);
      m.aiRequests += uc.requests;
      m.aiTokens += uc.totalTokens;
      if (monthKey === currentMonthKey) {
        m.aiRequestsThisMonth += uc.requests;
      }
    }
  }

  const games = getDashboardGamesSnapshot();
  for (const [gid, guildMap] of Object.entries(games.ogiriStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const m = ensure(uid, s.name, gid);
      m.ogiriPlays += s.roundsPlayed;
      m.ogiriWins += s.wins;
      m.ogiriBestScore = Math.max(m.ogiriBestScore, s.bestScore);
    }
  }
  for (const [gid, guildMap] of Object.entries(games.rankingStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const m = ensure(uid, s.name, gid);
      m.rankingPlays += s.gamesPlayed;
      m.rankingWins += s.wins;
      m.rankingBestPoints = Math.max(m.rankingBestPoints, s.totalPoints);
    }
  }
  for (const [gid, srv] of Object.entries(games.synchroStats)) {
    for (const [uid, s] of Object.entries(srv.users ?? {})) {
      const m = ensure(uid, s.name, gid);
      m.synchroPlays += s.rounds;
      m.synchroMatches += s.majorityHits;
    }
  }

  const allProfiles = [...map.values()].map((m) => {
    const gachaUnique = m.gachaItemSet.size;
    const gachaPercent =
      totalGachaItems > 0
        ? Math.round((gachaUnique / totalGachaItems) * 100)
        : 0;
    const gamePlays = m.ogiriPlays + m.rankingPlays + m.synchroPlays;
    const activityScore =
      m.totalXp + m.aiRequests * 30 + gamePlays * 40 + m.totalCoins * 0.2;
    return {
      userId: m.userId,
      name: m.name,
      guilds: [...m.guildSet],
      guildIds: [...m.guildIdSet],
      totalCoins: m.totalCoins,
      totalEarnedCoins: m.totalEarnedCoins,
      gachaUnique,
      gachaTotal: totalGachaItems,
      gachaPercent,
      gachaUrCount: m.gachaUrSet.size,
      titleCount: m.titleSet.size,
      maxLevel: m.maxLevel,
      totalXp: m.totalXp,
      totalMessages: m.totalMessages,
      birthdays: m.birthdays,
      aiRequests: m.aiRequests,
      aiTokens: m.aiTokens,
      aiRequestsThisMonth: m.aiRequestsThisMonth,
      games: {
        totalPlays: gamePlays,
        ogiriPlays: m.ogiriPlays,
        ogiriWins: m.ogiriWins,
        ogiriBestScore: m.ogiriBestScore,
        rankingPlays: m.rankingPlays,
        rankingWins: m.rankingWins,
        rankingBestPoints: m.rankingBestPoints,
        synchroPlays: m.synchroPlays,
        synchroMatches: m.synchroMatches,
      },
      activityScore,
    };
  });

  const guildScoped = filterGuildId
    ? allProfiles.filter((p) => p.guildIds.includes(filterGuildId))
    : allProfiles;

  const filtered = query
    ? guildScoped.filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          p.userId.toLowerCase().includes(query) ||
          p.guilds.some((g) => g.toLowerCase().includes(query)),
      )
    : guildScoped;

  filtered.sort(
    (a, b) => b.activityScore - a.activityScore || a.name.localeCompare(b.name),
  );

  return {
    query: rawQuery?.trim() ?? "",
    guildId: filterGuildId || null,
    totalMembers: guildScoped.length,
    matchedCount: filtered.length,
    members: filtered
      .slice(0, 50)
      .map(({ activityScore: _score, ...rest }) => rest),
  };
}

export interface UserDetailGuildStat {
  guildId: string;
  guildName: string;
  level: number;
  title: string;
  xp: number;
  messages: number;
  balance: number;
  totalEarned: number;
  streak: number;
  gachaUnique: number;
  gachaTotal: number;
  gachaPercent: number;
  gachaUrCount: number;
  equippedTitle: string | null;
}

export interface UserDetailResponse {
  userId: string;
  name: string;
  found: boolean;
  guilds: Array<{ guildId: string; guildName: string }>;
  summary: {
    maxLevel: number;
    maxLevelTitle: string;
    totalXp: number;
    totalMessages: number;
    totalCoins: number;
    totalEarnedCoins: number;
    gachaUnique: number;
    gachaTotal: number;
    gachaPercent: number;
    gachaUrCount: number;
    gachaUrTotal: number;
    titleCount: number;
  };
  guildStats: UserDetailGuildStat[];
  usage: {
    currentMonth: string;
    monthRequests: number;
    monthTotalTokens: number;
    monthEstUsd: number;
    monthEstJpy: number;
    allTimeRequests: number;
    allTimeTotalTokens: number;
    allTimeEstUsd: number;
    allTimeEstJpy: number;
    tokenAlerts: Array<{
      id: string;
      period: "daily" | "monthly";
      usedTokens: number;
      limitTokens: number;
      usagePercent: number;
      status: "ok" | "warning" | "exceeded";
    }>;
  };
  pets: Array<{
    guildId: string;
    guildName: string;
    name: string;
    speciesLabel: string;
    stageTitle: string;
    level: number;
    hunger: number;
    happiness: number;
    cleanliness: number;
    isSick: boolean;
    shiny: boolean;
  }>;
  games: {
    totalPlays: number;
    ogiriPlays: number;
    ogiriWins: number;
    ogiriBestScore: number;
    rankingPlays: number;
    rankingWins: number;
    rankingBestPoints: number;
    synchroPlays: number;
    synchroMatches: number;
  };
  birthdays: Array<{
    guildId: string;
    guildName: string;
    month: number;
    day: number;
    repeat: "yearly" | "once";
    note: string | null;
  }>;
  suggestions: Array<{
    id: string;
    guildName: string;
    status: string;
    content: string;
    upvotes: number;
    downvotes: number;
    createdAt: number;
  }>;
  quotes: Array<{
    id: string;
    guildName: string;
    content: string;
    starCount: number;
    createdAt: number;
  }>;
  reminders: Array<{
    id: string;
    channelId: string;
    message: string;
    remindAt: number;
  }>;
  adjustments: AdjustmentLogEntry[];
  recentActivities: Array<{
    ts: number;
    kind: string;
    guildName: string;
    channelName: string | null;
    summary: string;
  }>;
}

export function buildUserDetailResponse(
  rawUserId: string,
  guildNames: Record<string, string>,
  adjustmentLogs: AdjustmentLogEntry[] = [],
): UserDetailResponse {
  const userId = rawUserId.trim();
  const totalGachaItems = GACHA_ITEMS.length;
  const urIds = new Set(
    GACHA_ITEMS.filter((i) => i.rarity === "UR").map((i) => i.id),
  );

  let resolvedName = userId;
  const setName = (candidate?: string | null) => {
    const trimmed = candidate?.trim();
    if (trimmed && resolvedName === userId) {
      resolvedName = trimmed;
    }
  };

  const guildIdSet = new Set<string>();
  const gachaItemSet = new Set<string>();
  const gachaUrSet = new Set<string>();
  const titleSet = new Set<string>();

  let maxLevel = 0;
  let totalXp = 0;
  let totalMessages = 0;
  let totalCoins = 0;
  let totalEarnedCoins = 0;

  const guildStats: UserDetailGuildStat[] = [];
  for (const gid of getAllProgressionGuildIds()) {
    const coinUser = getGuildCoinUser(gid, userId);
    const xpUser = getGuildUserXp(gid, userId);
    if (!coinUser && !xpUser) continue;

    guildIdSet.add(gid);
    setName(coinUser?.userName);
    setName(xpUser?.userName);

    const xp = xpUser?.xp ?? 0;
    const messages = xpUser?.messages ?? 0;
    const level = xpUser ? calculateLevelFromXp(xp).level : 0;
    const title = level > 0 ? getRankTitleForLevel(level) : "-";
    if (level > maxLevel) maxLevel = level;
    totalXp += xp;
    totalMessages += messages;

    const balance = coinUser?.balance ?? 0;
    const totalEarned = coinUser?.totalEarned ?? 0;
    totalCoins += balance;
    totalEarnedCoins += totalEarned;

    let guildGachaUnique = 0;
    let guildGachaUr = 0;
    for (const [itemId, cnt] of Object.entries(coinUser?.collection ?? {})) {
      if (cnt > 0) {
        guildGachaUnique += 1;
        gachaItemSet.add(itemId);
        if (urIds.has(itemId)) {
          guildGachaUr += 1;
          gachaUrSet.add(itemId);
        }
      }
    }
    for (const t of coinUser?.ownedTitles ?? []) {
      titleSet.add(t);
    }

    guildStats.push({
      guildId: gid,
      guildName: guildNames[gid] ?? gid,
      level,
      title,
      xp,
      messages,
      balance,
      totalEarned,
      streak: coinUser?.dailyStreak ?? 0,
      gachaUnique: guildGachaUnique,
      gachaTotal: totalGachaItems,
      gachaPercent:
        totalGachaItems > 0
          ? Math.round((guildGachaUnique / totalGachaItems) * 100)
          : 0,
      gachaUrCount: guildGachaUr,
      equippedTitle: coinUser?.equippedTitle ?? null,
    });
  }
  guildStats.sort((a, b) => b.xp - a.xp || b.balance - a.balance);

  // API usage (current month & all-time)
  const currentMonth = formatMonthKey(new Date());
  let monthRequests = 0;
  let monthTotalTokens = 0;
  let monthEstUsd = 0;
  let allTimeRequests = 0;
  let allTimeTotalTokens = 0;
  let allTimeEstUsd = 0;
  for (const [monthKey, bucket] of getAllMonthlyUsage()) {
    const uc = bucket.byUser?.[userId];
    if (!uc) continue;
    setName(uc.name);
    const estUsd = estimateCounterCostUsd(config.geminiModel, uc);
    allTimeRequests += uc.requests;
    allTimeTotalTokens += uc.totalTokens;
    allTimeEstUsd += estUsd;
    if (monthKey === currentMonth) {
      monthRequests += uc.requests;
      monthTotalTokens += uc.totalTokens;
      monthEstUsd += estUsd;
    }
  }

  const todayKey = formatLocalDateKey(new Date());
  const userTokenAlerts = evaluateUsageTokenAlerts(
    getAllUsageTokenAlerts(),
    getDailyUsage(todayKey),
    getMonthlyUsage(currentMonth),
    guildNames,
  )
    .rules.filter((a) => a.scope === "user" && a.targetId === userId)
    .map((a) => ({
      id: a.id,
      period: a.period,
      usedTokens: a.currentTokens,
      limitTokens: a.maxTokens,
      usagePercent: a.usagePercent,
      status: a.status,
    }));

  // Games
  const gamesSnap = getDashboardGamesSnapshot();
  let ogiriPlays = 0;
  let ogiriWins = 0;
  let ogiriBestScore = 0;
  let rankingPlays = 0;
  let rankingWins = 0;
  let rankingBestPoints = 0;
  let synchroPlays = 0;
  let synchroMatches = 0;

  for (const [gid, guildMap] of Object.entries(gamesSnap.ogiriStats)) {
    const s = guildMap[userId];
    if (!s) continue;
    guildIdSet.add(gid);
    setName(s.name);
    ogiriPlays += s.roundsPlayed;
    ogiriWins += s.wins;
    ogiriBestScore = Math.max(ogiriBestScore, s.bestScore);
  }
  for (const [gid, guildMap] of Object.entries(gamesSnap.rankingStats)) {
    const s = guildMap[userId];
    if (!s) continue;
    guildIdSet.add(gid);
    setName(s.name);
    rankingPlays += s.gamesPlayed;
    rankingWins += s.wins;
    rankingBestPoints = Math.max(rankingBestPoints, s.totalPoints);
  }
  for (const [gid, srv] of Object.entries(gamesSnap.synchroStats)) {
    const s = srv.users?.[userId];
    if (!s) continue;
    guildIdSet.add(gid);
    setName(s.name);
    synchroPlays += s.rounds;
    synchroMatches += s.majorityHits;
  }

  // Community posts: birthdays, suggestions, quotes
  const posts = getDashboardCommunityPostsSnapshot();
  const birthdays: UserDetailResponse["birthdays"] = [];
  for (const [gid, list] of Object.entries(posts.birthdays)) {
    for (const b of list) {
      if (b.userId !== userId) continue;
      guildIdSet.add(gid);
      setName(b.userName);
      birthdays.push({
        guildId: gid,
        guildName: guildNames[gid] ?? gid,
        month: b.month,
        day: b.day,
        repeat: b.repeat === "once" ? "once" : "yearly",
        note: b.note ?? null,
      });
    }
  }

  const suggestions: UserDetailResponse["suggestions"] = posts.suggestions
    .filter((s) => s.authorId === userId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 10)
    .map((s) => {
      guildIdSet.add(s.guildId);
      setName(s.authorName);
      return {
        id: s.id,
        guildName: guildNames[s.guildId] ?? s.guildId,
        status: s.status,
        content: s.title ? `${s.title}: ${s.body}` : s.body,
        upvotes: s.upvotes.length,
        downvotes: s.downvotes.length,
        createdAt: s.createdAt,
      };
    });

  const quotes: UserDetailResponse["quotes"] = [];
  for (const [scopeId, list] of Object.entries(posts.quotes)) {
    for (const q of list) {
      if (q.authorId !== userId) continue;
      guildIdSet.add(scopeId);
      setName(q.authorName);
      quotes.push({
        id: q.id,
        guildName: guildNames[scopeId] ?? scopeId,
        content: q.content,
        starCount: q.stars ?? 0,
        createdAt: q.savedAt,
      });
    }
  }
  quotes.sort((a, b) => b.createdAt - a.createdAt);

  // Pets in user's guilds
  const now = Date.now();
  const pets = getAllGuildPets()
    .filter((p) => guildIdSet.has(p.guildId))
    .map((raw) => {
      const pet = applyPetDecay(raw, now);
      const level = getPetLevelFromXp(pet.xp);
      const stage = getPetStageInfo(pet.species, level, pet.evolutionRoute);
      return {
        guildId: pet.guildId,
        guildName: guildNames[pet.guildId] ?? pet.guildId,
        name: pet.name,
        speciesLabel: PET_SPECIES_LABELS[pet.species],
        stageTitle: `${stage.emoji} ${stage.title}`,
        level,
        hunger: pet.hunger,
        happiness: pet.happiness,
        cleanliness: pet.cleanliness,
        isSick: Boolean(pet.isSick),
        shiny: Boolean(pet.isShiny),
      };
    });

  // Active reminders for this user
  const reminders = getAllReminders()
    .filter((r) => r.userId === userId)
    .sort((a, b) => a.remindAt - b.remindAt)
    .slice(0, 10)
    .map((r) => ({
      id: r.id,
      channelId: r.channelId,
      message: r.message,
      remindAt: r.remindAt,
    }));

  // Manual adjustment logs
  const adjustments = adjustmentLogs
    .filter((a) => a.userId === userId)
    .slice(0, 15);
  for (const a of adjustments) {
    setName(a.userName);
  }

  // Recent activity feed entries matching user name or userId
  const nameLower = resolvedName.toLowerCase();
  const recentActivities = getRecentActivityEvents(50)
    .filter((ev) => {
      const u = ev.userName?.toLowerCase() ?? "";
      return (
        u === userId.toLowerCase() ||
        (resolvedName !== userId && u === nameLower) ||
        ev.summary.includes(userId)
      );
    })
    .slice(0, 15)
    .map((ev) => ({
      ts: ev.ts,
      kind: ev.kind,
      guildName: ev.guildName,
      channelName: ev.channelName ?? null,
      summary: ev.summary,
    }));

  const gachaUnique = gachaItemSet.size;
  const gachaPercent =
    totalGachaItems > 0 ? Math.round((gachaUnique / totalGachaItems) * 100) : 0;
  const totalPlays = ogiriPlays + rankingPlays + synchroPlays;
  const found =
    guildStats.length > 0 ||
    allTimeRequests > 0 ||
    totalPlays > 0 ||
    birthdays.length > 0 ||
    suggestions.length > 0 ||
    quotes.length > 0 ||
    reminders.length > 0 ||
    adjustments.length > 0;

  return {
    userId,
    name: resolvedName,
    found,
    guilds: [...guildIdSet].map((gid) => ({
      guildId: gid,
      guildName: guildNames[gid] ?? gid,
    })),
    summary: {
      maxLevel,
      maxLevelTitle: maxLevel > 0 ? getRankTitleForLevel(maxLevel) : "-",
      totalXp,
      totalMessages,
      totalCoins,
      totalEarnedCoins,
      gachaUnique,
      gachaTotal: totalGachaItems,
      gachaPercent,
      gachaUrCount: gachaUrSet.size,
      gachaUrTotal: urIds.size,
      titleCount: titleSet.size,
    },
    guildStats,
    usage: {
      currentMonth,
      monthRequests,
      monthTotalTokens,
      monthEstUsd: Number(monthEstUsd.toFixed(4)),
      monthEstJpy: Math.round(monthEstUsd * USD_TO_JPY),
      allTimeRequests,
      allTimeTotalTokens,
      allTimeEstUsd: Number(allTimeEstUsd.toFixed(4)),
      allTimeEstJpy: Math.round(allTimeEstUsd * USD_TO_JPY),
      tokenAlerts: userTokenAlerts,
    },
    pets,
    games: {
      totalPlays,
      ogiriPlays,
      ogiriWins,
      ogiriBestScore,
      rankingPlays,
      rankingWins,
      rankingBestPoints,
      synchroPlays,
      synchroMatches,
    },
    birthdays,
    suggestions,
    quotes: quotes.slice(0, 10),
    reminders,
    adjustments,
    recentActivities,
  };
}

export interface ArenaRankEntry {
  userId: string;
  userName: string;
  value: number;
  subText: string;
}

export interface ArenaOverallRow {
  userId: string;
  userName: string;
  arenaScore: number;
  introCorrect: number;
  anisonCorrect: number;
  betWins: number;
  thanksReceived: number;
  quizScore: number;
  ogiriWins: number;
  ogiriPlays: number;
}

export interface ArenaBoardSnapshot {
  month: string;
  scope: "all" | "monthly";
  categories: {
    intro: ArenaRankEntry[];
    anison: ArenaRankEntry[];
    bet: ArenaRankEntry[];
    thanks: ArenaRankEntry[];
    quiz: ArenaRankEntry[];
    ogiri: ArenaRankEntry[];
  };
  overall: ArenaOverallRow[];
  summary: {
    totalIntroCorrect: number;
    totalAnisonCorrect: number;
    totalBetResolved: number;
    totalThanks: number;
    totalQuizRequests: number;
    totalOgiriPlays: number;
  };
}

function toJstMonthKey(ts: number): string {
  const jst = new Date(ts + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function buildArenaBoard(input: {
  month?: string;
  scope: "all" | "monthly";
  guildFilter?: string;
}): ArenaBoardSnapshot {
  const month =
    input.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)
      ? input.month
      : formatMonthKey(new Date());
  const scope = input.scope;
  const gf = input.guildFilter?.trim() || "";

  const overallMap = new Map<string, ArenaOverallRow>();
  const ensureOverall = (userId: string, userName: string): ArenaOverallRow => {
    let row = overallMap.get(userId);
    if (!row) {
      row = {
        userId,
        userName: userName || userId,
        arenaScore: 0,
        introCorrect: 0,
        anisonCorrect: 0,
        betWins: 0,
        thanksReceived: 0,
        quizScore: 0,
        ogiriWins: 0,
        ogiriPlays: 0,
      };
      overallMap.set(userId, row);
    } else if (userName && row.userName === row.userId) {
      row.userName = userName;
    }
    return row;
  };

  // 1 & 2. /intro & /anison
  const introTotals = new Map<string, { name: string; intro: number; anison: number }>();
  let totalIntroCorrect = 0;
  let totalAnisonCorrect = 0;
  for (const [gid, users] of Object.entries(getAllGuildIntroStats())) {
    if (gf && gid !== gf) continue;
    for (const entry of Object.values(users)) {
      if (scope === "monthly" && toJstMonthKey(entry.updatedAt) !== month) {
        continue;
      }
      const prev = introTotals.get(entry.userId) ?? {
        name: entry.userName,
        intro: 0,
        anison: 0,
      };
      prev.intro += entry.introCorrect;
      prev.anison += entry.anisonCorrect;
      if (entry.userName) prev.name = entry.userName;
      introTotals.set(entry.userId, prev);
      totalIntroCorrect += entry.introCorrect;
      totalAnisonCorrect += entry.anisonCorrect;

      const ov = ensureOverall(entry.userId, entry.userName);
      ov.introCorrect += entry.introCorrect;
      ov.anisonCorrect += entry.anisonCorrect;
    }
  }

  const introTop: ArenaRankEntry[] = [...introTotals.entries()]
    .filter(([, v]) => v.intro > 0)
    .sort((a, b) => b[1].intro - a[1].intro)
    .slice(0, 8)
    .map(([uid, v]) => ({
      userId: uid,
      userName: v.name,
      value: v.intro,
      subText: `${v.intro}問正解`,
    }));

  const anisonTop: ArenaRankEntry[] = [...introTotals.entries()]
    .filter(([, v]) => v.anison > 0)
    .sort((a, b) => b[1].anison - a[1].anison)
    .slice(0, 8)
    .map(([uid, v]) => ({
      userId: uid,
      userName: v.name,
      value: v.anison,
      subText: `${v.anison}問正解`,
    }));

  // 3. /bet（的中数・賭け参加数）
  const betMap = new Map<
    string,
    { name: string; wins: number; plays: number; staked: number }
  >();
  let totalBetResolved = 0;
  for (const ev of getAllGuildBetEvents()) {
    if (gf && ev.guildId !== gf) continue;
    if (scope === "monthly") {
      const refTs = ev.resolvedAt ?? ev.createdAt;
      if (toJstMonthKey(refTs) !== month) continue;
    }
    if (ev.status === "resolved") totalBetResolved++;
    for (const w of Object.values(ev.bets ?? {})) {
      const cur = betMap.get(w.userId) ?? {
        name: w.userName,
        wins: 0,
        plays: 0,
        staked: 0,
      };
      cur.plays += 1;
      cur.staked += w.amount;
      if (ev.status === "resolved" && ev.winnerIndex === w.optionIndex) {
        cur.wins += 1;
      }
      if (w.userName) cur.name = w.userName;
      betMap.set(w.userId, cur);
    }
  }
  for (const [uid, v] of betMap.entries()) {
    const ov = ensureOverall(uid, v.name);
    ov.betWins += v.wins;
  }
  const betTop: ArenaRankEntry[] = [...betMap.entries()]
    .filter(([, v]) => v.wins > 0 || v.plays > 0)
    .sort((a, b) => b[1].wins - a[1].wins || b[1].staked - a[1].staked)
    .slice(0, 8)
    .map(([uid, v]) => ({
      userId: uid,
      userName: v.name,
      value: v.wins,
      subText: `的中 ${v.wins}回 / 参加 ${v.plays}回`,
    }));

  // 4. /thanks（ありがとう受取回数）
  const thanksMap = new Map<
    string,
    { name: string; count: number; coins: number }
  >();
  let totalThanks = 0;
  for (const bucket of getAllGuildThanksMonthly()) {
    if (gf && bucket.guildId !== gf) continue;
    if (scope === "monthly" && bucket.month !== month) continue;
    totalThanks += bucket.totalThanks;
    for (const u of Object.values(bucket.users ?? {})) {
      const cur = thanksMap.get(u.userId) ?? {
        name: u.userName,
        count: 0,
        coins: 0,
      };
      cur.count += u.count;
      cur.coins += u.coinsReceived;
      if (u.userName) cur.name = u.userName;
      thanksMap.set(u.userId, cur);
    }
  }
  for (const [uid, v] of thanksMap.entries()) {
    const ov = ensureOverall(uid, v.name);
    ov.thanksReceived += v.count;
  }
  const thanksTop: ArenaRankEntry[] = [...thanksMap.entries()]
    .filter(([, v]) => v.count > 0)
    .sort((a, b) => b[1].count - a[1].count || b[1].coins - a[1].coins)
    .slice(0, 8)
    .map(([uid, v]) => ({
      userId: uid,
      userName: v.name,
      value: v.count,
      subText: `${v.count}回 (+${v.coins.toLocaleString()}C)`,
    }));

  // 5. /quiz（利用回数・参加スコア）
  const usageMonths =
    scope === "monthly"
      ? [{ month, stat: getMonthlyUsage(month) }]
      : getAllMonthlyUsage().map(([m, stat]) => ({
          month: m,
          stat,
        }));
  let totalQuizRequests = 0;
  const quizUserMap = new Map<string, { name: string; score: number }>();
  for (const { stat } of usageMonths) {
    totalQuizRequests += stat.byFeature?.["/quiz"]?.requests ?? 0;
  }
  const games = getDashboardGamesSnapshot();
  for (const [gid, guildMap] of Object.entries(games.rankingStats)) {
    if (gf && gid !== gf) continue;
    for (const [uid, s] of Object.entries(guildMap)) {
      const cur = quizUserMap.get(uid) ?? { name: s.name, score: 0 };
      cur.score += s.gamesPlayed + s.wins * 2;
      quizUserMap.set(uid, cur);
    }
  }
  for (const [gid, srv] of Object.entries(games.synchroStats)) {
    if (gf && gid !== gf) continue;
    for (const [uid, s] of Object.entries(srv.users ?? {})) {
      const cur = quizUserMap.get(uid) ?? { name: s.name, score: 0 };
      cur.score += s.rounds + s.majorityHits * 2;
      quizUserMap.set(uid, cur);
    }
  }
  for (const [uid, v] of quizUserMap.entries()) {
    const ov = ensureOverall(uid, v.name);
    ov.quizScore += v.score;
  }
  const quizTop: ArenaRankEntry[] = [...quizUserMap.entries()]
    .filter(([, v]) => v.score > 0)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 8)
    .map(([uid, v]) => ({
      userId: uid,
      userName: v.name,
      value: v.score,
      subText: `${v.score} pt`,
    }));

  // 6. /ogiri（大喜利）
  const ogiriMap = new Map<
    string,
    { name: string; wins: number; plays: number; bestScore: number }
  >();
  let totalOgiriPlays = 0;
  if (scope === "all") {
    for (const [gid, guildMap] of Object.entries(games.ogiriStats)) {
      if (gf && gid !== gf) continue;
      for (const [uid, s] of Object.entries(guildMap)) {
        const cur = ogiriMap.get(uid) ?? {
          name: s.name,
          wins: 0,
          plays: 0,
          bestScore: 0,
        };
        cur.wins += s.wins;
        cur.plays += s.roundsPlayed;
        cur.bestScore = Math.max(cur.bestScore, s.bestScore);
        ogiriMap.set(uid, cur);
        totalOgiriPlays += s.roundsPlayed;
      }
    }
  } else {
    for (const [scopeId, list] of Object.entries(games.ogiriHallOfFame)) {
      if (gf && scopeId !== gf) continue;
      for (const e of list) {
        if (toJstMonthKey(e.createdAt) !== month) continue;
        const uid = e.userId || e.author;
        const cur = ogiriMap.get(uid) ?? {
          name: e.author,
          wins: 0,
          plays: 0,
          bestScore: 0,
        };
        cur.wins += 1;
        cur.plays += 1;
        cur.bestScore = Math.max(cur.bestScore, e.score);
        ogiriMap.set(uid, cur);
        totalOgiriPlays += 1;
      }
    }
  }
  for (const [uid, v] of ogiriMap.entries()) {
    const ov = ensureOverall(uid, v.name);
    ov.ogiriWins += v.wins;
    ov.ogiriPlays += v.plays;
  }
  const ogiriTop: ArenaRankEntry[] = [...ogiriMap.entries()]
    .filter(([, v]) => v.plays > 0 || v.wins > 0)
    .sort((a, b) => b[1].wins - a[1].wins || b[1].bestScore - a[1].bestScore)
    .slice(0, 8)
    .map(([uid, v]) => ({
      userId: uid,
      userName: v.name,
      value: v.wins,
      subText:
        scope === "monthly"
          ? `殿堂 ${v.wins}件 / 最高 ${v.bestScore}点`
          : `優勝 ${v.wins}回 / 最高 ${v.bestScore}点`,
    }));

  // 総合アリーナスコア計算
  const overall = [...overallMap.values()]
    .map((row) => ({
      ...row,
      arenaScore:
        row.introCorrect * 15 +
        row.anisonCorrect * 15 +
        row.betWins * 25 +
        row.thanksReceived * 10 +
        row.ogiriWins * 20 +
        row.ogiriPlays * 5 +
        row.quizScore * 5,
    }))
    .filter((r) => r.arenaScore > 0)
    .sort((a, b) => b.arenaScore - a.arenaScore)
    .slice(0, 15);

  return {
    month,
    scope,
    categories: {
      intro: introTop,
      anison: anisonTop,
      bet: betTop,
      thanks: thanksTop,
      quiz: quizTop,
      ogiri: ogiriTop,
    },
    overall,
    summary: {
      totalIntroCorrect,
      totalAnisonCorrect,
      totalBetResolved,
      totalThanks,
      totalQuizRequests,
      totalOgiriPlays,
    },
  };
}

export function buildGamesResponse(guildNames: Record<string, string>) {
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

  const ogiriHallOfFame = Object.entries(games.ogiriHallOfFame)
    .flatMap(([scopeId, list]) =>
      list.map((e) => ({
        scopeId,
        guildName: guildNames[scopeId] ?? scopeId,
        author: e.author,
        userId: e.userId,
        topic: e.topic,
        answer: e.answer,
        score: e.score,
        tsukkomi: e.tsukkomi,
        judgeLabel: e.judgeLabel,
        photoUrl: e.photoUrl ?? null,
        createdAt: e.createdAt,
      })),
    )
    .sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);

  // コイン経済サマリー＆サーバー別流通量
  const itemRarityMap = new Map<string, string>(
    GACHA_ITEMS.map((i) => [i.id, i.rarity]),
  );
  const rarityCounts: Record<string, number> = {};
  let totalCirculatingCoins = 0;
  let totalEarnedCoins = 0;
  let totalHolders = 0;
  let totalGachaPulls = 0;

  const economyByGuild = getAllProgressionGuildIds()
    .map((gid) => {
      const users = getGuildCoinUsers(gid);
      if (users.length === 0) return null;
      let circulating = 0;
      let earned = 0;
      let pulls = 0;
      let gachaPctSum = 0;
      let topUser = users[0];
      for (const u of users) {
        circulating += u.balance;
        earned += u.totalEarned;
        if (u.balance > topUser.balance) topUser = u;
        const colEntries = Object.entries(u.collection ?? {});
        const ownedUnique = colEntries.filter(([, cnt]) => cnt > 0).length;
        if (totalGachaItems > 0) {
          gachaPctSum += (ownedUnique / totalGachaItems) * 100;
        }
        for (const [itemId, cnt] of colEntries) {
          if (cnt <= 0) continue;
          pulls += cnt;
          const rarity = itemRarityMap.get(itemId) ?? "OTHER";
          rarityCounts[rarity] = (rarityCounts[rarity] ?? 0) + cnt;
        }
      }
      totalCirculatingCoins += circulating;
      totalEarnedCoins += earned;
      totalHolders += users.length;
      totalGachaPulls += pulls;
      return {
        guildId: gid,
        guildName: guildNames[gid] ?? gid,
        holders: users.length,
        circulatingCoins: circulating,
        earnedCoins: earned,
        avgCoins: Math.round(circulating / users.length),
        topHolderName: topUser.userName,
        topHolderCoins: topUser.balance,
        avgGachaPercent: Math.round(gachaPctSum / users.length),
        gachaPulls: pulls,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.circulatingCoins - a.circulatingCoins);

  const rarityOrder = ["UR", "SSR", "SR", "R", "N"];
  const rarityBreakdown = Object.entries(rarityCounts)
    .map(([rarity, count]) => ({
      rarity,
      count,
      sharePercent:
        totalGachaPulls > 0 ? Math.round((count / totalGachaPulls) * 100) : 0,
    }))
    .sort((a, b) => {
      const ia = rarityOrder.indexOf(a.rarity);
      const ib = rarityOrder.indexOf(b.rarity);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  const coinEconomy = {
    totalCirculatingCoins,
    totalEarnedCoins,
    totalHolders,
    avgCoinsPerHolder:
      totalHolders > 0 ? Math.round(totalCirculatingCoins / totalHolders) : 0,
    totalGachaPulls,
    rarityBreakdown,
    byGuild: economyByGuild,
  };

  const currentMonth = formatMonthKey(new Date());
  return {
    leaderboard,
    gachaCollections,
    coinEconomy,
    todayFortunes,
    todayKey,
    ogiriHallOfFame,
    arenaAll: buildArenaBoard({ month: currentMonth, scope: "all" }),
    arenaMonthly: buildArenaBoard({ month: currentMonth, scope: "monthly" }),
  };
}

export async function handleCommunityRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, guildNames, adjustmentLogs } = ctx;

  if (method === "GET" && url.pathname === "/api/pets") {
    sendJson(res, 200, buildPetsResponse(guildNames));
    return true;
  }

  if (
    method === "GET" &&
    url.pathname.startsWith("/api/pets/") &&
    url.pathname.endsWith("/gif")
  ) {
    const rawGuildId = url.pathname.slice("/api/pets/".length, -"/gif".length);
    const guildId = decodeURIComponent(rawGuildId);
    const pet = getGuildPet(guildId);
    if (!pet) {
      sendJson(res, 404, { error: "Pet not found" });
      return true;
    }
    const decayed = applyPetDecay(pet, Date.now());
    const gif = renderPetCardGif(decayed);
    res.writeHead(200, {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store",
    });
    res.end(gif);
    return true;
  }

  if (
    method === "GET" &&
    url.pathname.startsWith("/api/users/") &&
    url.pathname.endsWith("/detail")
  ) {
    const rawId = url.pathname.slice("/api/users/".length, -"/detail".length);
    const userId = decodeURIComponent(rawId).trim();
    if (!userId) {
      sendJson(res, 400, { error: "userId is required" });
      return true;
    }
    sendJson(
      res,
      200,
      buildUserDetailResponse(userId, guildNames, adjustmentLogs),
    );
    return true;
  }

  if (method === "GET" && url.pathname === "/api/community/members") {
    sendJson(
      res,
      200,
      buildMemberProfilesResponse(
        url.searchParams.get("q"),
        guildNames,
        url.searchParams.get("guildId"),
      ),
    );
    return true;
  }

  if (method === "GET" && url.pathname === "/api/community") {
    const comm = buildCommunityResponse(
      url.searchParams.get("guildId"),
      guildNames,
      url.searchParams.get("vcMonth"),
    );
    sendJson(res, 200, {
      ...comm,
      adjustmentLogs,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/community/vc-stats/reset") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      month?: string;
      clearAccessLogs?: boolean;
    };
    const guildId = body.guildId?.trim() || "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const result = clearGuildVcStats(guildId, {
      month: body.month?.trim() || undefined,
      clearAccessLogs: body.clearAccessLogs !== false,
    });
    sendJson(res, 200, { ok: true, guildId, ...result });
    return true;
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
      return true;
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
      (!Number.isFinite(rawSetLevel) ||
        rawSetLevel < 1 ||
        rawSetLevel > MAX_RANK_LEVEL)
    ) {
      sendJson(res, 400, {
        error: `setLevel must be an integer between 1 and ${MAX_RANK_LEVEL}`,
      });
      return true;
    }
    if (coinDelta === 0 && xpDelta === 0 && rawSetLevel === null) {
      sendJson(res, 400, {
        error: "coinDelta, xpDelta, or setLevel is required",
      });
      return true;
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
    console.log(
      `[Dashboard:Adjust] (${guildName}) ${resolvedName}: ${summary}`,
    );

    sendJson(res, 200, { ok: true, entry: logEntry });
    return true;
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
      return true;
    }
    const current = getGuildRankConfig(guildId);
    const nextRewards: Record<number, string> = {
      ...(current.roleRewards ?? {}),
    };
    let notifyLevelUp = current.notifyLevelUp;
    let notifyChannelId = current.notifyChannelId;

    if (body.action === "remove") {
      const level = Math.trunc(Number(body.level));
      if (!Number.isFinite(level) || level < 1 || level > MAX_RANK_LEVEL) {
        sendJson(res, 400, {
          error: `valid level (1-${MAX_RANK_LEVEL}) is required`,
        });
        return true;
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
      if (
        !Number.isFinite(level) ||
        level < 1 ||
        level > MAX_RANK_LEVEL ||
        !roleId
      ) {
        sendJson(res, 400, {
          error: `level (1-${MAX_RANK_LEVEL}) and roleId are required`,
        });
        return true;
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
    return true;
  }

  if (method === "GET" && url.pathname === "/api/games") {
    sendJson(res, 200, buildGamesResponse(guildNames));
    return true;
  }

  if (method === "GET" && url.pathname === "/api/games/arena") {
    const monthParam = url.searchParams.get("month")?.trim();
    const month = monthParam || formatMonthKey(new Date());
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      sendJson(res, 400, { error: "month must be YYYY-MM" });
      return true;
    }
    const scopeParam = url.searchParams.get("scope")?.trim();
    const scope: "all" | "monthly" = scopeParam === "monthly" ? "monthly" : "all";
    const guildFilter = url.searchParams.get("guildId")?.trim() || "";
    sendJson(res, 200, buildArenaBoard({ month, scope, guildFilter }));
    return true;
  }

  if (method === "POST" && url.pathname === "/api/games/ogiri/preview") {
    const body = (await readJsonBody(req)) as {
      mode?: string;
      theme?: string;
      excludeTopics?: string[];
      excludePhotoUrls?: string[];
    };
    const mode: OgiriMode = body.mode === "photo" ? "photo" : "text";
    const theme = body.theme?.trim().slice(0, 50) || undefined;
    const excludeTopics = Array.isArray(body.excludeTopics)
      ? body.excludeTopics
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .slice(-20)
      : [];
    const excludePhotoUrls = Array.isArray(body.excludePhotoUrls)
      ? body.excludePhotoUrls
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .slice(-20)
      : [];

    try {
      if (ctx.options.onGenerateOgiriPreview) {
        const preview = await ctx.options.onGenerateOgiriPreview({
          mode,
          theme,
          excludeTopics,
          excludePhotoUrls,
        });
        sendJson(res, 200, { ok: true, ...preview });
        return true;
      }

      if (mode === "photo") {
        const photo = await fetchRandomPakutasoPhoto(excludePhotoUrls);
        const downloaded = await downloadImageBuffer(photo.imageUrl);
        const photoPreviewDataUrl = downloaded
          ? `data:${downloaded.mimeType};base64,${downloaded.buffer.toString("base64")}`
          : undefined;
        sendJson(res, 200, {
          ok: true,
          mode: "photo",
          topic: "この写真で一言！",
          theme,
          photoUrl: photo.imageUrl,
          photoAlt: photo.alt,
          photoPageUrl: photo.pageUrl,
          photoPreviewDataUrl,
        });
        return true;
      }

      const topic = await generateOgiriTopic(theme, excludeTopics);
      sendJson(res, 200, {
        ok: true,
        mode: "text",
        topic,
        theme,
      });
      return true;
    } catch (error) {
      sendJson(res, 500, {
        error:
          error instanceof Error
            ? error.message
            : "大喜利プレビューの生成に失敗しました",
      });
      return true;
    }
  }

  if (method === "POST" && url.pathname === "/api/games/ogiri/publish") {
    if (!ctx.options.onPublishOgiri) {
      sendJson(res, 501, {
        error: "Discord クライアント未接続のため大喜利を投稿できません",
      });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      mode?: string;
      topic?: string;
      theme?: string;
      judgeStyle?: string;
      timeInput?: string;
      photoUrl?: string;
      photoAlt?: string;
      photoPageUrl?: string;
    };

    const channelId = body.channelId?.trim() || "";
    if (!channelId) {
      sendJson(res, 400, { error: "投稿先チャンネルを選択してください" });
      return true;
    }
    if (getOgiriSession(channelId)) {
      sendJson(res, 409, {
        error: "選択されたチャンネルではすでに大喜利バトルが進行中です",
      });
      return true;
    }

    const mode: OgiriMode = body.mode === "photo" ? "photo" : "text";
    const topic = body.topic?.trim().slice(0, 150) || "";
    if (!topic) {
      sendJson(res, 400, { error: "お題を入力または生成してください" });
      return true;
    }

    const photoUrl = body.photoUrl?.trim() || undefined;
    if (mode === "photo") {
      if (!photoUrl || !/^https?:\/\//i.test(photoUrl)) {
        sendJson(res, 400, {
          error: "写真で一言モードでは有効な画像 URL（http/https）が必要です",
        });
        return true;
      }
    }

    const validJudgeStyles: OgiriJudgeStyle[] = [
      "standard",
      "strict",
      "sweet",
      "kansai",
    ];
    const judgeStyle: OgiriJudgeStyle = validJudgeStyles.includes(
      body.judgeStyle as OgiriJudgeStyle,
    )
      ? (body.judgeStyle as OgiriJudgeStyle)
      : "standard";

    const timeInput = body.timeInput?.trim() || "1h";
    const now = Date.now();
    const endAt = parseRemindTime(timeInput, new Date(now));
    if (!endAt) {
      sendJson(res, 400, {
        error:
          "時間の形式を認識できませんでした（例: 60s / 30m / 1h / 3h / 24h / 21:00）",
      });
      return true;
    }
    const durationMs = endAt - now;
    if (durationMs < 20_000 || durationMs > 7 * 24 * 60 * 60 * 1000) {
      sendJson(res, 400, {
        error: "受付時間は 20秒〜7日以内 で指定してください",
      });
      return true;
    }

    try {
      const result = await ctx.options.onPublishOgiri({
        channelId,
        mode,
        topic,
        theme: body.theme?.trim().slice(0, 50) || undefined,
        judgeStyle,
        timeInput,
        photoUrl: mode === "photo" ? photoUrl : undefined,
        photoAlt: mode === "photo" ? body.photoAlt?.trim() || undefined : undefined,
        photoPageUrl:
          mode === "photo" ? body.photoPageUrl?.trim() || undefined : undefined,
      });
      sendJson(res, 200, { ok: true, ...result });
      return true;
    } catch (error) {
      sendJson(res, 500, {
        error:
          error instanceof Error
            ? error.message
            : "大喜利の投稿に失敗しました",
      });
      return true;
    }
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/games/ogiri-hof/")) {
    const parts = url.pathname
      .slice("/api/games/ogiri-hof/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
    const [scopeId, rawCreatedAt, userId] = parts;
    const createdAt = Number(rawCreatedAt);
    if (!scopeId || !Number.isFinite(createdAt)) {
      sendJson(res, 400, { error: "Invalid Ogiri hall of fame target" });
      return true;
    }
    const removed = removeOgiriHallOfFameEntry(
      scopeId,
      createdAt,
      userId || undefined,
    );
    sendJson(res, removed ? 200 : 404, { ok: removed, scopeId, createdAt });
    return true;
  }

  return false;
}
