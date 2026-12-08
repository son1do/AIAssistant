import { persistState, registerStateSlice } from "./persistence.js";
import type {
  DailyFortuneEntry,
  OgiriHallOfFameEntry,
  OgiriUserCareerStats,
  RankingGamePlayerOutcome,
  RankingUserCareerStats,
  SynchroPairRecord,
  SynchroServerStats,
  SynchroUserStats,
} from "./types.js";

// --- 1日1回 AI おみくじ ---
const dailyFortuneStore = new Map<string, DailyFortuneEntry>();

export function getUserDailyFortune(
  userId: string,
  dateKey: string,
): DailyFortuneEntry | undefined {
  const entry = dailyFortuneStore.get(userId);
  if (!entry || entry.dateKey !== dateKey) return undefined;
  return entry;
}

export function setUserDailyFortune(
  userId: string,
  entry: DailyFortuneEntry,
): void {
  dailyFortuneStore.set(userId, entry);
  // 古い日付のエントリは 300 件超え時に掃除
  if (dailyFortuneStore.size > 300) {
    for (const [uid, e] of dailyFortuneStore) {
      if (e.dateKey !== entry.dateKey) {
        dailyFortuneStore.delete(uid);
      }
    }
  }
  persistState();
}

export function deleteUserDailyFortuneForTest(userId: string): void {
  if (dailyFortuneStore.delete(userId)) {
    persistState();
  }
}


// --- /ranking サーバー通算戦績 ---
const rankingStatsStore = new Map<
  string,
  Record<string, RankingUserCareerStats>
>();

export function recordRankingGameResult(
  scopeId: string,
  outcomes: RankingGamePlayerOutcome[],
): void {
  if (outcomes.length === 0) return;
  const guildMap = rankingStatsStore.get(scopeId) ?? {};

  for (const o of outcomes) {
    const prev = guildMap[o.userId];
    guildMap[o.userId] = {
      userId: o.userId,
      name: o.name,
      gamesPlayed: (prev?.gamesPlayed ?? 0) + 1,
      wins: (prev?.wins ?? 0) + (o.isWinner ? 1 : 0),
      totalPoints: (prev?.totalPoints ?? 0) + o.totalPoints,
      exactMatches: (prev?.exactMatches ?? 0) + o.exactMatches,
      totalSlots: (prev?.totalSlots ?? 0) + o.totalSlots,
      perfectCount: (prev?.perfectCount ?? 0) + o.perfectCount,
      titles: {
        master: (prev?.titles.master ?? 0) + (o.gotMaster ? 1 : 0),
        contrarian: (prev?.titles.contrarian ?? 0) + (o.gotContrarian ? 1 : 0),
        sniper: (prev?.titles.sniper ?? 0) + (o.gotSniper ? 1 : 0),
      },
    };
  }

  rankingStatsStore.set(scopeId, guildMap);
  persistState();
}

export function getRankingCareerStats(
  scopeId: string,
): RankingUserCareerStats[] {
  const guildMap = rankingStatsStore.get(scopeId);
  if (!guildMap) return [];
  return Object.values(guildMap).sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const rateA = a.totalSlots > 0 ? a.exactMatches / a.totalSlots : 0;
    const rateB = b.totalSlots > 0 ? b.exactMatches / b.totalSlots : 0;
    return rateB - rateA;
  });
}

// --- /ogiri サーバー通算戦績＆殿堂入り神ボケ集 ---
const ogiriStatsStore = new Map<
  string,
  Record<string, OgiriUserCareerStats>
>();
const ogiriHallOfFameStore = new Map<string, OgiriHallOfFameEntry[]>();
const MAX_OGIRI_HALL_OF_FAME = 10;

export function recordOgiriRoundStats(
  scopeId: string,
  results: Array<{
    userId: string;
    author: string;
    answer: string;
    score: number;
    tsukkomi: string;
    isMvp: boolean;
  }>,
  meta: {
    topic: string;
    judgeLabel: string;
    photoUrl?: string;
  },
): void {
  if (results.length === 0) return;

  const guildMap = ogiriStatsStore.get(scopeId) ?? {};
  const hof = [...(ogiriHallOfFameStore.get(scopeId) ?? [])];
  const now = Date.now();

  for (const r of results) {
    const prev = guildMap[r.userId];
    guildMap[r.userId] = {
      userId: r.userId,
      name: r.author,
      gamesPlayed: prev?.gamesPlayed ?? 0,
      wins: prev?.wins ?? 0,
      mvpCount: (prev?.mvpCount ?? 0) + (r.isMvp ? 1 : 0),
      roundsPlayed: (prev?.roundsPlayed ?? 0) + 1,
      totalScore: (prev?.totalScore ?? 0) + r.score,
      bestScore: Math.max(prev?.bestScore ?? 0, r.score),
    };

    if (r.isMvp || r.score >= 80) {
      const duplicate = hof.some(
        (e) =>
          e.userId === r.userId &&
          e.topic === meta.topic &&
          e.answer === r.answer,
      );
      if (!duplicate) {
        hof.push({
          author: r.author,
          userId: r.userId,
          topic: meta.topic,
          answer: r.answer,
          score: r.score,
          tsukkomi: r.tsukkomi,
          judgeLabel: meta.judgeLabel,
          photoUrl: meta.photoUrl,
          createdAt: now,
        });
      }
    }
  }

  hof.sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);
  ogiriStatsStore.set(scopeId, guildMap);
  ogiriHallOfFameStore.set(scopeId, hof.slice(0, MAX_OGIRI_HALL_OF_FAME));
  persistState();
}

export function recordOgiriGameWin(
  scopeId: string,
  participants: Array<{ userId: string; name: string; isWinner: boolean }>,
): void {
  if (participants.length === 0) return;
  const guildMap = ogiriStatsStore.get(scopeId) ?? {};

  for (const p of participants) {
    const prev = guildMap[p.userId];
    guildMap[p.userId] = {
      userId: p.userId,
      name: p.name,
      gamesPlayed: (prev?.gamesPlayed ?? 0) + 1,
      wins: (prev?.wins ?? 0) + (p.isWinner ? 1 : 0),
      mvpCount: prev?.mvpCount ?? 0,
      roundsPlayed: prev?.roundsPlayed ?? 0,
      totalScore: prev?.totalScore ?? 0,
      bestScore: prev?.bestScore ?? 0,
    };
  }

  ogiriStatsStore.set(scopeId, guildMap);
  persistState();
}

export function getOgiriCareerStats(scopeId: string): OgiriUserCareerStats[] {
  const guildMap = ogiriStatsStore.get(scopeId);
  if (!guildMap) return [];
  return Object.values(guildMap).sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const avgA = a.roundsPlayed > 0 ? a.totalScore / a.roundsPlayed : 0;
    const avgB = b.roundsPlayed > 0 ? b.totalScore / b.roundsPlayed : 0;
    return avgB - avgA;
  });
}

export function getOgiriHallOfFame(scopeId: string): OgiriHallOfFameEntry[] {
  return ogiriHallOfFameStore.get(scopeId) ?? [];
}

export function removeOgiriHallOfFameEntry(
  scopeId: string,
  createdAt: number,
  userId?: string,
): boolean {
  const list = ogiriHallOfFameStore.get(scopeId);
  if (!list || list.length === 0) return false;
  const idx = list.findIndex(
    (e) =>
      e.createdAt === createdAt &&
      (!userId || e.userId === userId),
  );
  if (idx === -1) return false;
  const next = list.filter((_, i) => i !== idx);
  if (next.length === 0) {
    ogiriHallOfFameStore.delete(scopeId);
  } else {
    ogiriHallOfFameStore.set(scopeId, next);
  }
  persistState();
  return true;
}

// --- /synchro サーバー通算記録 ---
const synchroStatsStore = new Map<string, SynchroServerStats>();

export function recordSynchroGameResult(
  scopeId: string,
  data: {
    completedRounds: number;
    successCount: number;
    bestStreak: number;
    users: SynchroUserStats[];
    pairs: SynchroPairRecord[];
  },
): void {
  if (data.completedRounds <= 0) return;
  const prev = synchroStatsStore.get(scopeId) ?? {
    gamesPlayed: 0,
    totalRounds: 0,
    totalSuccesses: 0,
    bestStreak: 0,
    users: {},
    pairs: {},
  };

  prev.gamesPlayed += 1;
  prev.totalRounds += data.completedRounds;
  prev.totalSuccesses += data.successCount;
  prev.bestStreak = Math.max(prev.bestStreak, data.bestStreak);

  for (const u of data.users) {
    const existing = prev.users[u.userId];
    prev.users[u.userId] = {
      userId: u.userId,
      name: u.name,
      rounds: (existing?.rounds ?? 0) + u.rounds,
      matchScoreSum: (existing?.matchScoreSum ?? 0) + u.matchScoreSum,
      majorityHits: (existing?.majorityHits ?? 0) + u.majorityHits,
    };
  }

  for (const p of data.pairs) {
    const existing = prev.pairs[p.key];
    prev.pairs[p.key] = {
      key: p.key,
      nameA: p.nameA,
      nameB: p.nameB,
      sharedRounds: (existing?.sharedRounds ?? 0) + p.sharedRounds,
      matches: (existing?.matches ?? 0) + p.matches,
    };
  }

  synchroStatsStore.set(scopeId, prev);
  persistState();
}

export function getSynchroServerStats(
  scopeId: string,
): SynchroServerStats | undefined {
  return synchroStatsStore.get(scopeId);
}

export function getDashboardGamesSnapshot() {
  return {
    dailyFortunes: [...dailyFortuneStore.entries()].map(([userId, f]) => ({
      userId,
      ...f,
    })),
    rankingStats: Object.fromEntries(rankingStatsStore),
    ogiriStats: Object.fromEntries(ogiriStatsStore),
    ogiriHallOfFame: Object.fromEntries(ogiriHallOfFameStore),
    synchroStats: Object.fromEntries(synchroStatsStore),
  };
}


registerStateSlice({
  serialize: () => ({
    dailyFortunes: Object.fromEntries(dailyFortuneStore),
    rankingStats: Object.fromEntries(rankingStatsStore),
    ogiriStats: Object.fromEntries(ogiriStatsStore),
    ogiriHallOfFame: Object.fromEntries(ogiriHallOfFameStore),
    synchroStats: Object.fromEntries(synchroStatsStore),
  }),
  hydrate: (parsed) => {
    if (parsed.dailyFortunes && typeof parsed.dailyFortunes === "object") {
      for (const [uid, f] of Object.entries(parsed.dailyFortunes)) {
        if (
          f &&
          typeof f.dateKey === "string" &&
          typeof f.rank === "string" &&
          typeof f.headline === "string" &&
          typeof f.luckyItem === "string"
        ) {
          dailyFortuneStore.set(uid, f);
        }
      }
    }


    if (parsed.rankingStats && typeof parsed.rankingStats === "object") {
      for (const [scopeId, usersObj] of Object.entries(parsed.rankingStats)) {
        if (!usersObj || typeof usersObj !== "object") continue;
        const cleanUsers: Record<string, RankingUserCareerStats> = {};
        for (const [uid, entry] of Object.entries(usersObj)) {
          if (
            entry &&
            typeof entry.name === "string" &&
            typeof entry.totalPoints === "number"
          ) {
            cleanUsers[uid] = {
              userId: typeof entry.userId === "string" ? entry.userId : uid,
              name: entry.name,
              gamesPlayed:
                typeof entry.gamesPlayed === "number" ? entry.gamesPlayed : 0,
              wins: typeof entry.wins === "number" ? entry.wins : 0,
              totalPoints: entry.totalPoints,
              exactMatches:
                typeof entry.exactMatches === "number" ? entry.exactMatches : 0,
              totalSlots:
                typeof entry.totalSlots === "number" ? entry.totalSlots : 0,
              perfectCount:
                typeof entry.perfectCount === "number" ? entry.perfectCount : 0,
              titles: {
                master:
                  typeof entry.titles?.master === "number"
                    ? entry.titles.master
                    : 0,
                contrarian:
                  typeof entry.titles?.contrarian === "number"
                    ? entry.titles.contrarian
                    : 0,
                sniper:
                  typeof entry.titles?.sniper === "number"
                    ? entry.titles.sniper
                    : 0,
              },
            };
          }
        }
        if (Object.keys(cleanUsers).length > 0) {
          rankingStatsStore.set(scopeId, cleanUsers);
        }
      }
    }

    if (parsed.ogiriStats && typeof parsed.ogiriStats === "object") {
      for (const [scopeId, usersObj] of Object.entries(parsed.ogiriStats)) {
        if (!usersObj || typeof usersObj !== "object") continue;
        const cleanUsers: Record<string, OgiriUserCareerStats> = {};
        for (const [uid, entry] of Object.entries(usersObj)) {
          if (
            entry &&
            typeof entry.name === "string" &&
            typeof entry.totalScore === "number"
          ) {
            cleanUsers[uid] = {
              userId: typeof entry.userId === "string" ? entry.userId : uid,
              name: entry.name,
              gamesPlayed:
                typeof entry.gamesPlayed === "number" ? entry.gamesPlayed : 0,
              wins: typeof entry.wins === "number" ? entry.wins : 0,
              mvpCount: typeof entry.mvpCount === "number" ? entry.mvpCount : 0,
              roundsPlayed:
                typeof entry.roundsPlayed === "number" ? entry.roundsPlayed : 0,
              totalScore: entry.totalScore,
              bestScore:
                typeof entry.bestScore === "number" ? entry.bestScore : 0,
            };
          }
        }
        if (Object.keys(cleanUsers).length > 0) {
          ogiriStatsStore.set(scopeId, cleanUsers);
        }
      }
    }

    if (parsed.ogiriHallOfFame && typeof parsed.ogiriHallOfFame === "object") {
      for (const [scopeId, list] of Object.entries(parsed.ogiriHallOfFame)) {
        if (!Array.isArray(list)) continue;
        const valid = list.filter(
          (e): e is OgiriHallOfFameEntry =>
            Boolean(e) &&
            typeof e.author === "string" &&
            typeof e.topic === "string" &&
            typeof e.answer === "string" &&
            typeof e.score === "number" &&
            typeof e.tsukkomi === "string",
        );
        if (valid.length > 0) {
          ogiriHallOfFameStore.set(scopeId, valid.slice(0, MAX_OGIRI_HALL_OF_FAME));
        }
      }
    }

    if (parsed.synchroStats && typeof parsed.synchroStats === "object") {
      for (const [scopeId, s] of Object.entries(parsed.synchroStats)) {
        if (!s || typeof s !== "object") continue;
        const users: Record<string, SynchroUserStats> = {};
        if (s.users && typeof s.users === "object") {
          for (const [uid, u] of Object.entries(s.users)) {
            if (u && typeof u.name === "string" && typeof u.rounds === "number") {
              users[uid] = {
                userId: typeof u.userId === "string" ? u.userId : uid,
                name: u.name,
                rounds: u.rounds,
                matchScoreSum:
                  typeof u.matchScoreSum === "number" ? u.matchScoreSum : 0,
                majorityHits:
                  typeof u.majorityHits === "number" ? u.majorityHits : 0,
              };
            }
          }
        }
        const pairs: Record<string, SynchroPairRecord> = {};
        if (s.pairs && typeof s.pairs === "object") {
          for (const [key, p] of Object.entries(s.pairs)) {
            if (
              p &&
              typeof p.nameA === "string" &&
              typeof p.nameB === "string" &&
              typeof p.sharedRounds === "number"
            ) {
              pairs[key] = {
                key,
                nameA: p.nameA,
                nameB: p.nameB,
                sharedRounds: p.sharedRounds,
                matches: typeof p.matches === "number" ? p.matches : 0,
              };
            }
          }
        }
        synchroStatsStore.set(scopeId, {
          gamesPlayed: typeof s.gamesPlayed === "number" ? s.gamesPlayed : 0,
          totalRounds: typeof s.totalRounds === "number" ? s.totalRounds : 0,
          totalSuccesses:
            typeof s.totalSuccesses === "number" ? s.totalSuccesses : 0,
          bestStreak: typeof s.bestStreak === "number" ? s.bestStreak : 0,
          users,
          pairs,
        });
      }
    }

  },
});
