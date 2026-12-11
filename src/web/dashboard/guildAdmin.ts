import crypto from "node:crypto";
import { getCommandCatalogForDashboard } from "../../commands/index.js";
import { config } from "../../config.js";
import {
  generateAiDjPlaylist,
  generateTrackTrivia,
  type TrackTriviaCard,
} from "../../gemini.js";
import {
  AMBIENT_PRESETS,
  isAmbientPresetId,
} from "../../discord/ambientSynth.js";
import { getEventRsvpGroups } from "../../discord/eventManager.js";
import { addGuildKeywordTrigger } from "../../discord/keywordTrigger.js";
import { getOrGenerateUpNextForGuild } from "./djShare.js";
import { fetchTrackLyrics } from "../../discord/lyricsManager.js";
import {
  createTrackFromUploadedBuffer,
  cycleMusicLoopMode,
  emitDjReaction,
  enqueueMusicTrack,
  extractExternalPlaylistEntries,
  fadeOutAndStopMusic,
  getDjListenerCount,
  getMusicSnapshot,
  moveMusicQueueItem,
  previousMusicTrack,
  removeMusicQueueItem,
  resolveMusicTrack,
  searchMusicCandidates,
  seekMusicTrack,
  setMusicAudioEffect,
  setMusicAutoDuck,
  setMusicEq,
  setMusicHallSettings,
  setMusicNormalizeVolume,
  setMusicPitch,
  setMusicSleepTimer,
  setMusicVolume,
  shuffleMusicQueue,
  skipMusicTrack,
  stopMusicPlayer,
  subscribeDjEvents,
  toggleMusicPause,
  touchDjListener,
  type MusicAudioEffect,
  type MusicSleepTimerMode,
} from "../../discord/musicManager.js";
import {
  advancePomodoroPhase,
  cyclePomodoroAmbientPreset,
  getPomodoroSession,
  stopPomodoroSession,
  togglePomodoroPause,
} from "../../discord/pomodoroManager.js";
import { dismissQaEntry } from "../../discord/qaManager.js";
import {
  collectMonthlyRecapData,
  formatMonthKey as formatRecapMonthKey,
  formatMonthLabel as formatRecapMonthLabel,
} from "../../discord/recapGenerator.js";
import {
  buildMonthlyRecapNewspaperSvg,
  generateRecapNewspaperAsset,
} from "../../discord/recapNewspaper.js";
import {
  applyRecruitAction,
  getRecruitRemainingSlots,
} from "../../discord/recruitManager.js";
import { evaluateScheduleCandidates } from "../../discord/schedulePoll.js";
import {
  isSfxId,
  SFX_PRESETS,
  synthesizeSfxPcm,
} from "../../discord/sfxSynth.js";
import type { ActiveTempVcSnapshot } from "../../discord/tempVc.js";
import {
  enqueueTtsPcm,
  enqueueTtsText,
  getAmbientState,
  getTtsSessionInfo,
  isTtsActiveInGuild,
  leaveTtsChannel,
  setAmbientVolume,
  setTtsReadingEnabled,
  skipTtsCurrent,
  startAmbientLoop,
  stopAmbientLoop,
} from "../../discord/ttsManager.js";
import { disableUserVcJingle } from "../../discord/vcJingleManager.js";
import type {
  GuildSuggestionEntry,
  GuildSuggestStatus,
  GuildTriggerMatchMode,
} from "../../state/types.js";
import {
  addChannelMemory,
  getAllCountdowns,
  getAllGuildBirthdayConfigs,
  getAllGuildDisabledCommands,
  getAllAutomationRules,
  getAllGuildEvents,
  getAllGuildRecapConfigs,
  getAllGuildUserVcJingles,
  getAllScheduledAnnouncements,
  getAllSchedulePolls,
  getAllTrackedTempVcs,
  getAllTrainAlerts,
  getAutomationRuleById,
  getChannelMemories,
  getDashboardChatSettingsSnapshot,
  getDashboardCommunityPostsSnapshot,
  getDashboardModerationSnapshot,
  getGuildBirthdayConfig,
  getGuildBirthdays,
  getGuildEvent,
  getGuildKeywordTriggers,
  getGuildMusicFavorites,
  getGuildMusicPlaylistById,
  getGuildMusicPlaylists,
  getGuildMusicTopTracks,
  toggleGuildMusicFavorite,
  getGuildQaEntry,
  getGuildQuoteThreshold,
  getGuildTtsConfig,
  getGuildUserVcJingle,
  removeGuildMusicPlaylist,
  removeGuildTtsDictionaryWord,
  setGuildCommandDisabled,
  setGuildCommandsDisabledBulk,
  setGuildTtsDictionaryWord,
  setGuildUserVcJingle,
  upsertGuildMusicPlaylist,
  getGuildRankConfig,
  getGuildRecruit,
  getGuildSuggestion,
  getGuildTicketConfig,
  getSchedulePoll,
  getTrackedTempVcMeta,
  removeAutomationRule,
  removeCountdown,
  removeGuildAuditLogConfig,
  removeGuildAutoModConfig,
  removeGuildBirthday,
  removeGuildBirthdayConfig,
  removeGuildEvent,
  removeGuildKeywordTrigger,
  removeGuildQaEntry,
  removeGuildQuote,
  removeGuildRecapConfig,
  removeGuildRecruit,
  removeGuildTempVcConfig,
  removeGuildTicketConfig,
  removeGuildWelcomeConfig,
  removeSchedulePoll,
  toggleAutomationRule,
  upsertAutomationRule,
  removeTrackedTempVc,
  removeTrainAlert,
  saveCountdown,
  saveGuildEvent,
  saveSchedulePoll,
  saveTrainAlert,
  setGuildAdminGuard,
  setGuildAuditLogConfig,
  setGuildAutoModConfig,
  setGuildBirthday,
  setGuildBirthdayConfig,
  setGuildQuoteThreshold,
  setGuildRankConfig,
  setGuildRecapConfig,
  setGuildTempVcConfig,
  setGuildTicketConfig,
  setGuildWelcomeConfig,
  upsertGuildKeywordTrigger,
  upsertGuildSuggestion,
} from "../../state.js";
import {
  createGuildDjShareToken,
  getActiveGuildDjShareTokenMeta,
  revokeGuildDjShareTokens,
} from "./accessControl.js";
import { detectTailscaleHttpsInfo, readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";

export interface DashboardSuggestionSummaryItem {
  id: string;
  guildId: string;
  guildName: string;
  number: number;
  content: string;
  authorName: string;
  status: GuildSuggestStatus;
  upvotes: number;
  downvotes: number;
  score: number;
  createdAt: number;
}

export interface DashboardSuggestionStats {
  total: number;
  openCount: number;
  reviewingCount: number;
  pendingCount: number;
  acceptedCount: number;
  declinedCount: number;
  decidedCount: number;
  acceptanceRate: number | null;
  overallAcceptanceRate: number;
  totalUpvotes: number;
  totalDownvotes: number;
  topRated: Array<{
    id: string;
    guildId: string;
    guildName: string;
    number: number;
    content: string;
    authorName: string;
    status: GuildSuggestStatus;
    upvotes: number;
    downvotes: number;
    score: number;
    createdAt: number;
  }>;
}

export function buildSuggestionStats(
  suggestions: DashboardSuggestionSummaryItem[],
): DashboardSuggestionStats {
  let openCount = 0;
  let reviewingCount = 0;
  let acceptedCount = 0;
  let declinedCount = 0;
  let totalUpvotes = 0;
  let totalDownvotes = 0;

  for (const s of suggestions) {
    if (s.status === "open") openCount += 1;
    else if (s.status === "reviewing") reviewingCount += 1;
    else if (s.status === "accepted") acceptedCount += 1;
    else if (s.status === "declined") declinedCount += 1;
    totalUpvotes += s.upvotes;
    totalDownvotes += s.downvotes;
  }

  const total = suggestions.length;
  const pendingCount = openCount + reviewingCount;
  const decidedCount = acceptedCount + declinedCount;
  const acceptanceRate =
    decidedCount > 0
      ? Math.round((acceptedCount / decidedCount) * 1000) / 10
      : null;
  const overallAcceptanceRate =
    total > 0 ? Math.round((acceptedCount / total) * 1000) / 10 : 0;

  const topRated = [...suggestions]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
      return b.createdAt - a.createdAt;
    })
    .slice(0, 5)
    .map((s) => ({
      id: s.id,
      guildId: s.guildId,
      guildName: s.guildName,
      number: s.number,
      content: s.content,
      authorName: s.authorName,
      status: s.status,
      upvotes: s.upvotes,
      downvotes: s.downvotes,
      score: s.score,
      createdAt: s.createdAt,
    }));

  return {
    total,
    openCount,
    reviewingCount,
    pendingCount,
    acceptedCount,
    declinedCount,
    decidedCount,
    acceptanceRate,
    overallAcceptanceRate,
    totalUpvotes,
    totalDownvotes,
    topRated,
  };
}

export interface DashboardBirthdayItem {
  guildId: string;
  guildName: string;
  userId: string;
  userName: string;
  month: number;
  day: number;
  repeat: "yearly" | "once";
  note: string | null;
}

export interface DashboardBirthdayCalendarEntry extends DashboardBirthdayItem {
  isToday: boolean;
  daysUntil: number;
}

export interface DashboardBirthdayCalendarMonth {
  month: number;
  isCurrentMonth: boolean;
  isNextMonth: boolean;
  count: number;
  entries: DashboardBirthdayCalendarEntry[];
}

export interface DashboardBirthdayCalendar {
  currentMonth: number;
  currentDay: number;
  nextMonth: number;
  totalCount: number;
  thisMonthCount: number;
  nextMonthCount: number;
  months: DashboardBirthdayCalendarMonth[];
  upcoming: DashboardBirthdayCalendarEntry[];
}

function getJstYmd(now: Date): { year: number; month: number; day: number } {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return {
    year: jst.getUTCFullYear(),
    month: jst.getUTCMonth() + 1,
    day: jst.getUTCDate(),
  };
}

function calcDaysUntilBirthday(
  todayYear: number,
  todayMonth: number,
  todayDay: number,
  month: number,
  day: number,
): number {
  const todayUtc = Date.UTC(todayYear, todayMonth - 1, todayDay);
  let targetUtc = Date.UTC(todayYear, month - 1, day);
  if (targetUtc < todayUtc) {
    targetUtc = Date.UTC(todayYear + 1, month - 1, day);
  }
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export function buildBirthdayCalendar(
  birthdays: DashboardBirthdayItem[],
  now: Date = new Date(),
): DashboardBirthdayCalendar {
  const { year, month: currentMonth, day: currentDay } = getJstYmd(now);
  const nextMonth = (currentMonth % 12) + 1;

  const byMonth = new Map<number, DashboardBirthdayCalendarEntry[]>();
  for (let m = 1; m <= 12; m += 1) {
    byMonth.set(m, []);
  }

  const allEntries: DashboardBirthdayCalendarEntry[] = [];
  for (const b of birthdays) {
    if (b.month < 1 || b.month > 12) continue;
    const daysUntil = calcDaysUntilBirthday(
      year,
      currentMonth,
      currentDay,
      b.month,
      b.day,
    );
    const entry: DashboardBirthdayCalendarEntry = {
      ...b,
      isToday: b.month === currentMonth && b.day === currentDay,
      daysUntil,
    };
    byMonth.get(b.month)?.push(entry);
    allEntries.push(entry);
  }

  const months: DashboardBirthdayCalendarMonth[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const entries = (byMonth.get(m) ?? []).sort((a, b) => {
      if (a.day !== b.day) return a.day - b.day;
      return a.userName.localeCompare(b.userName, "ja");
    });
    months.push({
      month: m,
      isCurrentMonth: m === currentMonth,
      isNextMonth: m === nextMonth,
      count: entries.length,
      entries,
    });
  }

  const upcoming = [...allEntries]
    .sort((a, b) => {
      if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
      return a.userName.localeCompare(b.userName, "ja");
    })
    .slice(0, 6);

  return {
    currentMonth,
    currentDay,
    nextMonth,
    totalCount: allEntries.length,
    thisMonthCount: months[currentMonth - 1]?.count ?? 0,
    nextMonthCount: months[nextMonth - 1]?.count ?? 0,
    months,
    upcoming,
  };
}

function buildGuildAdminResponse(
  guildNames: Record<string, string>,
  activeTempVcsOverride?: ActiveTempVcSnapshot[],
) {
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
    welcomeMessage: mod.welcomes[guildId]?.welcomeMessage ?? null,
    welcomeLeaveMessage: mod.welcomes[guildId]?.leaveMessage ?? null,
    welcomeSendLeave: Boolean(mod.welcomes[guildId]?.sendLeave),
    quoteThreshold: getGuildQuoteThreshold(guildId),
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
      score: s.upvotes.length - s.downvotes.length,
      createdAt: s.createdAt,
    }));

  const suggestionStats = buildSuggestionStats(suggestions);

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
    .map((e) => {
      const groups = getEventRsvpGroups(e);
      return {
        id: e.id,
        guildId: e.guildId ?? "",
        guildName: (e.guildId && guildNames[e.guildId]) || e.guildId || "-",
        channelId: e.channelId,
        title: e.title,
        description: e.description ?? null,
        capacity: e.capacity ?? null,
        startsAt: e.eventAt,
        closed: Boolean(e.closed),
        goingCount: groups.joined.length,
        maybeCount: groups.maybe.length,
        declinedCount: groups.declined.length,
        rsvps: groups,
      };
    });

  const birthdays: DashboardBirthdayItem[] = Object.entries(
    posts.birthdays,
  ).flatMap(([gid, list]) =>
    list.map((b) => ({
      guildId: gid,
      guildName: guildNames[gid] ?? gid,
      userId: b.userId,
      userName: b.userName,
      month: b.month,
      day: b.day,
      repeat: b.repeat === "once" ? "once" : "yearly",
      note: b.note ?? null,
    })),
  );

  const birthdayCalendar = buildBirthdayCalendar(birthdays);

  const birthdayConfigs = getAllGuildBirthdayConfigs().map((c) => ({
    guildId: c.guildId,
    guildName: guildNames[c.guildId] ?? c.guildId,
    channelId: c.channelId,
    hour: c.hour,
    mentionRoleId: c.mentionRoleId ?? null,
  }));

  const countdowns = getAllCountdowns().map((c) => ({
    id: c.id,
    channelId: c.channelId,
    title: c.title,
    targetDate: c.targetDate,
    notifyMode: c.mode,
    hour: c.hour,
    note: c.note ?? null,
  }));

  const schedulePolls = getAllSchedulePolls()
    .sort(
      (a, b) =>
        Number(a.closed) - Number(b.closed) || b.createdAt - a.createdAt,
    )
    .map((p) => {
      const evaluated = evaluateScheduleCandidates(p);
      const respondents = Object.values(p.responses).map((r) => r.name);
      const bestCandidates = evaluated
        .filter((c) => c.isBest)
        .map((c) => c.label);
      return {
        id: p.id,
        guildId: p.guildId ?? null,
        guildName: p.guildId ? (guildNames[p.guildId] ?? p.guildId) : "-",
        channelId: p.channelId,
        title: p.title,
        note: p.note ?? null,
        closed: p.closed,
        createdAt: p.createdAt,
        respondentCount: respondents.length,
        respondents,
        bestCandidates,
        candidates: evaluated.map((c) => ({
          label: c.label,
          okCount: c.okUsers.length,
          maybeCount: c.maybeUsers.length,
          ngCount: c.ngUsers.length,
          okUsers: c.okUsers,
          maybeUsers: c.maybeUsers,
          ngUsers: c.ngUsers,
          score: c.score,
          isAllOk: c.isAllOk,
          isBest: c.isBest,
        })),
      };
    });

  const recapConfigs = getAllGuildRecapConfigs().map((c) => ({
    guildId: c.guildId,
    guildName: guildNames[c.guildId] ?? c.guildId,
    channelId: c.channelId,
    hour: c.hour,
    lastSentMonth: c.lastSentMonth ?? null,
  }));

  const trainAlerts = getAllTrainAlerts().map((t) => ({
    id: t.id,
    channelId: t.channelId,
    lineName: t.lineName,
    commuteOnly: t.commuteOnly,
    mentionRoleId: t.mentionRoleId ?? null,
    wasDelayed: Boolean(t.wasDelayed),
  }));

  const activeTempVcs: ActiveTempVcSnapshot[] = activeTempVcsOverride
    ? activeTempVcsOverride
    : getAllTrackedTempVcs().map((channelId) => {
        const meta = getTrackedTempVcMeta(channelId);
        const gid = meta?.guildId ?? "";
        return {
          channelId,
          channelName: `#${channelId}`,
          guildId: gid,
          guildName: (gid && guildNames[gid]) || gid || "不明",
          ownerId: meta?.ownerId ?? null,
          ownerName: meta?.ownerName ?? null,
          createdAt: meta?.createdAt ?? null,
          humanCount: 0,
          botCount: 0,
          totalMembers: 0,
          userLimit: null,
          isEmpty: true,
          exists: true,
        };
      });

  const recruits = (posts.recruits ?? [])
    .sort(
      (a, b) =>
        Number(a.closed) - Number(b.closed) || b.createdAt - a.createdAt,
    )
    .map((r) => ({
      id: r.id,
      guildId: r.guildId,
      guildName: guildNames[r.guildId] ?? r.guildId,
      channelId: r.channelId,
      title: r.title,
      note: r.note ?? null,
      hostName: r.hostName,
      slots: r.slots,
      memberCount: r.members.length,
      remaining: getRecruitRemainingSlots(r),
      waitlistCount: r.waitlist.length,
      closed: r.closed,
      createdAt: r.createdAt,
    }));

  const qaEntries = (posts.qaEntries ?? [])
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((q) => ({
      id: q.id,
      number: q.number,
      guildId: q.guildId,
      guildName: guildNames[q.guildId] ?? q.guildId,
      question: q.question,
      status: q.status,
      answer: q.answer ?? null,
      answeredBy: q.answeredBy ?? null,
      targetUserName: q.targetUserName ?? null,
      createdAt: q.createdAt,
    }));

  const keywordTriggers = Object.entries(posts.keywordTriggers ?? {})
    .flatMap(([gid, list]) =>
      list.map((t) => ({
        id: t.id,
        guildId: gid,
        guildName: guildNames[gid] ?? gid,
        keyword: t.keyword,
        matchMode: t.matchMode,
        reaction: t.reaction ?? null,
        reply: t.reply ?? null,
        cooldownSec: t.cooldownSec,
        enabled: t.enabled,
        hitCount: t.hitCount,
        createdAt: t.createdAt,
      })),
    )
    .sort((a, b) => b.hitCount - a.hitCount || b.createdAt - a.createdAt);

  const emojiUsage = Object.entries(posts.emojiUsage ?? {})
    .flatMap(([gid, list]) =>
      list.map((e) => ({
        guildId: gid,
        guildName: guildNames[gid] ?? gid,
        id: e.id,
        name: e.name,
        kind: e.kind,
        animated: Boolean(e.animated),
        messageCount: e.messageCount,
        reactionCount: e.reactionCount,
        total: e.messageCount + e.reactionCount,
        lastUsedAt: e.lastUsedAt,
      })),
    )
    .filter((e) => e.total > 0)
    .sort((a, b) => b.total - a.total || b.lastUsedAt - a.lastUsedAt);

  return {
    guilds,
    activeTempVcs,
    suggestions,
    suggestionStats,
    quotes,
    events,
    birthdays,
    birthdayCalendar,
    birthdayConfigs,
    recapConfigs,
    trainAlerts,
    countdowns,
    schedulePolls,
    recruits,
    qaEntries,
    keywordTriggers,
    emojiUsage,
    automationRules: getAllAutomationRules().map((r) => ({
      ...r,
      guildName: guildNames[r.guildId] ?? r.guildId,
    })),
    vcMixer: (() => {
      const allJingles = getAllGuildUserVcJingles();
      const mixerGuildIds = new Set<string>([
        ...Object.keys(guildNames),
        ...guilds.map((x) => x.guildId),
        ...allJingles.map((j) => j.guildId),
      ]);
      const mixerGuilds = [...mixerGuildIds].map((gid) => {
        const ttsSession = getTtsSessionInfo(gid);
        const ambient = getAmbientState(gid);
        const pomo = getPomodoroSession(gid);
        const ttsConfig = getGuildTtsConfig(gid);
        const jingles = allJingles
          .filter((j) => j.guildId === gid)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((j) => ({
            userId: j.userId,
            sfxId: j.sfxId,
            enabled: j.enabled,
            unlockedCount: j.unlockedSfxIds.length,
            updatedAt: j.updatedAt,
          }));
        return {
          guildId: gid,
          guildName: guildNames[gid] ?? gid,
          ttsSession,
          ambient,
          pomodoro: pomo
            ? {
                voiceChannelId: pomo.voiceChannelId,
                textChannelId: pomo.textChannelId,
                workMinutes: pomo.workMinutes,
                breakMinutes: pomo.breakMinutes,
                totalCycles: pomo.totalCycles,
                currentCycle: pomo.currentCycle,
                phase: pomo.phase,
                paused: pomo.paused,
                remainingMs: pomo.paused
                  ? pomo.remainingMs
                  : Math.max(0, pomo.phaseEndsAt - Date.now()),
                phaseEndsAt: pomo.phaseEndsAt,
                ambientPreset: pomo.ambientPreset,
                volumePct: pomo.volumePct,
              }
            : null,
          ttsConfig: {
            engine: ttsConfig.engine,
            voice: ttsConfig.voice,
            speed: ttsConfig.speed,
            dictionary: ttsConfig.dictionary,
          },
          jingles,
          music: getMusicSnapshot(gid),
          djShare: (() => {
            const meta = getActiveGuildDjShareTokenMeta(gid);
            if (!meta) return null;
            const sharePath = meta.rawToken
              ? `/dj/${encodeURIComponent(gid)}?token=${encodeURIComponent(meta.rawToken)}`
              : null;
            const envPublicUrl = (
              process.env.DASHBOARD_PUBLIC_URL?.trim() ||
              config.dashboardPublicUrl ||
              ""
            ).replace(/\/+$/, "");
            const publicBaseUrl =
              envPublicUrl ||
              (detectTailscaleHttpsInfo().httpsUrl || "").replace(/\/+$/, "") ||
              null;
            const shareUrl =
              sharePath && publicBaseUrl ? `${publicBaseUrl}${sharePath}` : null;
            return {
              ...meta,
              sharePath,
              shareUrl,
            };
          })(),
          playlists: getGuildMusicPlaylists(gid),
          topTracks: getGuildMusicTopTracks(gid, 10),
          favorites: getGuildMusicFavorites(gid),
        };
      });
      return {
        sfxPresets: SFX_PRESETS.map((p) => ({
          id: p.id,
          emoji: p.emoji,
          label: p.label,
          description: p.description,
        })),
        ambientPresets: AMBIENT_PRESETS.map((p) => ({
          id: p.id,
          emoji: p.emoji,
          label: p.label,
          description: p.description,
        })),
        guilds: mixerGuilds,
      };
    })(),
    unifiedCalendar: buildUnifiedMonthlyCalendar({
      month: formatRecapMonthKey(new Date()),
      guildNames,
    }),
    commandControls: {
      catalog: getCommandCatalogForDashboard(),
      disabledByGuild: getAllGuildDisabledCommands(),
    },
  };
}

export type UnifiedCalendarItemType =
  | "event"
  | "birthday"
  | "countdown"
  | "announcement"
  | "ifttt";

export interface UnifiedCalendarItem {
  id: string;
  type: UnifiedCalendarItemType;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM
  title: string;
  detail?: string;
  guildId?: string;
  guildName?: string;
  channelId?: string;
}

export interface UnifiedMonthlyCalendarResult {
  month: string; // YYYY-MM
  year: number;
  monthNum: number;
  daysInMonth: number;
  firstWeekday: number; // 0 (Sun) - 6 (Sat)
  itemsByDate: Record<string, UnifiedCalendarItem[]>;
  dailyIftttRules: Array<{
    id: string;
    guildId: string;
    guildName: string;
    name: string;
    time: string;
    actionType: string;
    channelId?: string;
  }>;
  counts: {
    event: number;
    birthday: number;
    countdown: number;
    announcement: number;
    ifttt: number;
  };
  totalCounts: {
    event: number;
    birthday: number;
    countdown: number;
    announcement: number;
    ifttt: number;
  };
  scheduledMonths: Array<{
    month: string;
    label: string;
    count: number;
    countdownCount: number;
  }>;
}

function normalizeCalendarDateKey(raw: string): string | null {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec((raw ?? "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function formatJstDateKey(ts: number): { date: string; time: string } {
  const jst = new Date(ts + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mm = String(jst.getUTCMinutes()).padStart(2, "0");
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

export function buildUnifiedMonthlyCalendar(input: {
  month: string;
  guildNames: Record<string, string>;
  guildFilter?: string;
}): UnifiedMonthlyCalendarResult {
  const mMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(input.month);
  const now = new Date();
  const year = mMatch ? Number(mMatch[1]) : now.getFullYear();
  const monthNum = mMatch ? Number(mMatch[2]) : now.getMonth() + 1;
  const month = `${year}-${String(monthNum).padStart(2, "0")}`;
  const daysInMonth = new Date(year, monthNum, 0).getDate();
  const firstWeekday = new Date(year, monthNum - 1, 1).getDay();
  const guildNames = input.guildNames;
  const gf = input.guildFilter?.trim() || "";

  const itemsByDate: Record<string, UnifiedCalendarItem[]> = {};
  const counts = {
    event: 0,
    birthday: 0,
    countdown: 0,
    announcement: 0,
    ifttt: 0,
  };
  const totalCounts = {
    event: 0,
    birthday: 0,
    countdown: 0,
    announcement: 0,
    ifttt: 0,
  };

  const pushItem = (item: UnifiedCalendarItem) => {
    if (!item.date.startsWith(`${month}-`)) return;
    const list = itemsByDate[item.date] ?? [];
    list.push(item);
    itemsByDate[item.date] = list;
    counts[item.type] += 1;
  };

  // 1. /event
  for (const ev of getAllGuildEvents()) {
    if (gf && ev.guildId && ev.guildId !== gf) continue;
    totalCounts.event += 1;
    const { date, time } = formatJstDateKey(ev.eventAt);
    if (!date.startsWith(`${month}-`)) continue;
    const rsvpCount = getEventRsvpGroups(ev).joined.length;
    pushItem({
      id: `ev:${ev.id}`,
      type: "event",
      date,
      time,
      title: ev.title,
      detail: `${ev.closed ? "締切済" : "募集中"}・参加 ${rsvpCount}人`,
      guildId: ev.guildId,
      guildName: ev.guildId ? (guildNames[ev.guildId] ?? ev.guildId) : undefined,
      channelId: ev.channelId,
    });
  }

  // 2. /birthday
  const guildIdsForBd = new Set<string>([
    ...Object.keys(guildNames),
    ...getAllGuildBirthdayConfigs().map((c) => c.guildId),
  ]);
  for (const gid of guildIdsForBd) {
    if (gf && gid !== gf) continue;
    for (const bd of getGuildBirthdays(gid)) {
      totalCounts.birthday += 1;
      if (bd.month !== monthNum) continue;
      if (bd.day < 1 || bd.day > daysInMonth) continue;
      const date = `${month}-${String(bd.day).padStart(2, "0")}`;
      pushItem({
        id: `bd:${gid}:${bd.userId}`,
        type: "birthday",
        date,
        title: `${bd.userName} の誕生日`,
        detail: bd.repeat === "once" ? "1回きり" : "毎年お祝い",
        guildId: gid,
        guildName: guildNames[gid] ?? gid,
      });
    }
  }

  // 3. /countdown（YYYY-MM-DD / YYYY-M-D / YYYY/MM/DD いずれの表記も正規化して表示）
  const monthSummaryMap = new Map<
    string,
    { count: number; countdownCount: number }
  >();
  const bumpMonthSummary = (ym: string, isCountdown = false) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return;
    const prev = monthSummaryMap.get(ym) ?? { count: 0, countdownCount: 0 };
    prev.count += 1;
    if (isCountdown) prev.countdownCount += 1;
    monthSummaryMap.set(ym, prev);
  };
  for (const ev of getAllGuildEvents()) {
    if (gf && ev.guildId && ev.guildId !== gf) continue;
    bumpMonthSummary(formatJstDateKey(ev.eventAt).date.slice(0, 7), false);
  }
  for (const sa of getAllScheduledAnnouncements()) {
    bumpMonthSummary(formatJstDateKey(sa.sendAt).date.slice(0, 7), false);
  }
  for (const cd of getAllCountdowns()) {
    const normDate = normalizeCalendarDateKey(cd.targetDate);
    if (!normDate) continue;
    totalCounts.countdown += 1;
    bumpMonthSummary(normDate.slice(0, 7), true);
    if (!normDate.startsWith(`${month}-`)) continue;
    const baseDetail = cd.mode === "daily" ? "毎日通知" : "節目通知";
    pushItem({
      id: `cd:${cd.id}`,
      type: "countdown",
      date: normDate,
      time: `${String(cd.hour ?? 8).padStart(2, "0")}:00`,
      title: cd.title,
      detail: cd.note ? `${baseDetail}・${cd.note}` : baseDetail,
      channelId: cd.channelId,
    });
  }

  // 4. 予約投稿 (scheduledAnnouncements)
  for (const sa of getAllScheduledAnnouncements()) {
    totalCounts.announcement += 1;
    const { date, time } = formatJstDateKey(sa.sendAt);
    if (!date.startsWith(`${month}-`)) continue;
    const title =
      sa.embed?.title?.trim() ||
      sa.content?.replace(/\s+/g, " ").trim().slice(0, 40) ||
      "予約投稿";
    pushItem({
      id: `sa:${sa.id}`,
      type: "announcement",
      date,
      time,
      title,
      detail: sa.embed?.mode === "v2" ? "Components V2 予約投稿" : "予約アナウンス",
      channelId: sa.channelId,
    });
  }

  // 5. 定時 IFTTT ルール（毎日 JST HH:MM）
  const dailyIftttRules = getAllAutomationRules()
    .filter(
      (r) =>
        r.enabled &&
        r.triggerType === "schedule_time" &&
        Boolean(r.triggerTimeJst) &&
        (!gf || r.guildId === gf),
    )
    .map((r) => ({
      id: r.id,
      guildId: r.guildId,
      guildName: guildNames[r.guildId] ?? r.guildId,
      name: r.name,
      time: r.triggerTimeJst ?? "09:00",
      actionType: r.actionType,
      channelId: r.actionChannelId,
    }))
    .sort((a, b) => a.time.localeCompare(b.time));
  counts.ifttt = dailyIftttRules.length;
  totalCounts.ifttt = dailyIftttRules.length;

  for (const date of Object.keys(itemsByDate)) {
    itemsByDate[date].sort((a, b) =>
      (a.time ?? "99:99").localeCompare(b.time ?? "99:99"),
    );
  }

  const scheduledMonths = [...monthSummaryMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ym, info]) => {
      const [yy, mm] = ym.split("-");
      return {
        month: ym,
        label: `${Number(yy)}年${Number(mm)}月`,
        count: info.count,
        countdownCount: info.countdownCount,
      };
    });

  return {
    month,
    year,
    monthNum,
    daysInMonth,
    firstWeekday,
    itemsByDate,
    dailyIftttRules,
    counts,
    totalCounts,
    scheduledMonths,
  };
}

const TRACK_TRIVIA_CACHE = new Map<
  string,
  { card: TrackTriviaCard; usedModel: string; cachedAt: number }
>();

export async function handleGuildAdminRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, options, clientStats, guildNames } = ctx;

  if (method === "GET" && url.pathname === "/api/guild-admin/export") {
    const guildId = url.searchParams.get("guildId")?.trim();
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const chat = getDashboardChatSettingsSnapshot();
    const mod = getDashboardModerationSnapshot();
    const guardEnabled = chat.adminGuardGuildIds.includes(guildId);
    const autoMod = mod.autoMods[guildId] ?? null;
    const welcome = mod.welcomes[guildId] ?? null;
    const auditLog = mod.auditLogs[guildId] ?? null;
    const ticket = mod.ticketConfigs[guildId] ?? null;
    const tempVc = mod.tempVcs[guildId] ?? null;
    const birthdayConfig = getGuildBirthdayConfig(guildId) ?? null;
    const birthdays = getGuildBirthdays(guildId);
    const rankConfig = getGuildRankConfig(guildId) ?? null;

    const guildTextChannelIds = (options.getClientStats?.()?.textChannels ?? [])
      .filter((c) => c.guildId === guildId)
      .map((c) => c.id);
    const memoriesByChannel: Record<
      string,
      Array<{ text: string; addedBy: string; createdAt: number }>
    > = {};
    for (const chId of guildTextChannelIds) {
      const list = chat.memories[chId];
      if (list && list.length > 0) {
        memoriesByChannel[chId] = list.map((m) => ({
          text: m.text,
          addedBy: m.addedBy,
          createdAt: m.createdAt,
        }));
      }
    }

    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceGuildId: guildId,
      sourceGuildName: guildNames[guildId] ?? guildId,
      adminGuard: guardEnabled,
      autoMod,
      welcome,
      auditLog,
      ticket,
      tempVc,
      birthdayConfig,
      birthdays,
      rankConfig,
      memoriesByChannel,
    };
    const body = JSON.stringify(payload, null, 2);
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="guild-config-${guildId.replace(/[^a-zA-Z0-9_-]/g, "")}.json"`,
      "Cache-Control": "no-store",
    });
    res.end(body);
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/import") {
    const body = (await readJsonBody(req)) as {
      targetGuildId?: string;
      targetMemoryChannelId?: string | null;
      config?: {
        adminGuard?: boolean;
        autoMod?: {
          blockInvites?: boolean;
          blockSpam?: boolean;
          spamMaxMessages?: number;
          spamWindowSec?: number;
          deleteOffending?: boolean;
        } | null;
        welcome?: {
          channelId?: string;
          welcomeMessage?: string;
          leaveMessage?: string;
          autoRoleId?: string;
          sendLeave?: boolean;
        } | null;
        birthdayConfig?: {
          channelId?: string;
          hour?: number;
          mentionRoleId?: string;
        } | null;
        birthdays?: Array<{
          userId?: string;
          userName?: string;
          month?: number;
          day?: number;
          repeat?: "yearly" | "once";
          note?: string;
        }>;
        rankConfig?: {
          notifyLevelUp?: boolean;
          notifyChannelId?: string;
          roleRewards?: Record<string, string>;
        } | null;
        memoriesByChannel?: Record<
          string,
          Array<{ text?: string; addedBy?: string }>
        >;
      };
    };
    const targetGuildId = body.targetGuildId?.trim();
    const cfg = body.config;
    if (!targetGuildId || !cfg || typeof cfg !== "object") {
      sendJson(res, 400, {
        error: "targetGuildId and config object are required",
      });
      return true;
    }

    const nowTs = Date.now();
    const applied = {
      adminGuard: false,
      autoMod: false,
      welcome: false,
      birthdayConfig: false,
      birthdays: 0,
      rankConfig: false,
      memories: 0,
    };

    if (typeof cfg.adminGuard === "boolean") {
      setGuildAdminGuard(targetGuildId, cfg.adminGuard);
      applied.adminGuard = true;
    }

    if (cfg.autoMod && typeof cfg.autoMod === "object") {
      setGuildAutoModConfig({
        guildId: targetGuildId,
        blockInvites: Boolean(cfg.autoMod.blockInvites),
        blockSpam: Boolean(cfg.autoMod.blockSpam),
        spamMaxMessages: Math.max(
          3,
          Math.min(20, Number(cfg.autoMod.spamMaxMessages) || 5),
        ),
        spamWindowSec: Math.max(
          3,
          Math.min(60, Number(cfg.autoMod.spamWindowSec) || 8),
        ),
        deleteOffending: Boolean(cfg.autoMod.deleteOffending),
        updatedAt: nowTs,
      });
      applied.autoMod = true;
    }

    if (cfg.welcome?.channelId?.trim()) {
      setGuildWelcomeConfig({
        guildId: targetGuildId,
        channelId: cfg.welcome.channelId.trim(),
        welcomeMessage: cfg.welcome.welcomeMessage?.trim() || undefined,
        leaveMessage: cfg.welcome.leaveMessage?.trim() || undefined,
        autoRoleId: cfg.welcome.autoRoleId?.trim() || undefined,
        sendLeave: Boolean(cfg.welcome.sendLeave),
        updatedAt: nowTs,
      });
      applied.welcome = true;
    }

    if (cfg.birthdayConfig?.channelId?.trim()) {
      const rawH = Number(cfg.birthdayConfig.hour);
      setGuildBirthdayConfig({
        guildId: targetGuildId,
        channelId: cfg.birthdayConfig.channelId.trim(),
        hour: Number.isFinite(rawH)
          ? Math.max(0, Math.min(23, Math.trunc(rawH)))
          : 8,
        mentionRoleId: cfg.birthdayConfig.mentionRoleId?.trim() || undefined,
        updatedAt: nowTs,
      });
      applied.birthdayConfig = true;
    }

    if (Array.isArray(cfg.birthdays)) {
      for (const b of cfg.birthdays) {
        const uid = b?.userId?.trim();
        const m = Math.trunc(Number(b?.month));
        const d = Math.trunc(Number(b?.day));
        if (
          !uid ||
          !Number.isFinite(m) ||
          m < 1 ||
          m > 12 ||
          !Number.isFinite(d) ||
          d < 1 ||
          d > 31
        ) {
          continue;
        }
        setGuildBirthday(targetGuildId, {
          userId: uid,
          userName: (b.userName?.trim() || uid).slice(0, 80),
          month: m,
          day: d,
          repeat: b.repeat === "once" ? "once" : "yearly",
          note: b.note?.trim().slice(0, 120) || undefined,
          updatedAt: nowTs,
        });
        applied.birthdays += 1;
      }
    }

    if (cfg.rankConfig && typeof cfg.rankConfig === "object") {
      const cleanedRewards: Record<string, string> = {};
      for (const [lvKey, roleId] of Object.entries(
        cfg.rankConfig.roleRewards ?? {},
      )) {
        const lvNum = Number(lvKey);
        if (
          Number.isInteger(lvNum) &&
          lvNum >= 1 &&
          typeof roleId === "string" &&
          roleId.trim()
        ) {
          cleanedRewards[String(lvNum)] = roleId.trim();
        }
      }
      setGuildRankConfig({
        guildId: targetGuildId,
        notifyLevelUp: Boolean(cfg.rankConfig.notifyLevelUp),
        notifyChannelId: cfg.rankConfig.notifyChannelId?.trim() || undefined,
        roleRewards: cleanedRewards,
        updatedAt: nowTs,
      });
      applied.rankConfig = true;
    }

    if (cfg.memoriesByChannel && typeof cfg.memoriesByChannel === "object") {
      const overrideCh = body.targetMemoryChannelId?.trim() || "";
      for (const [srcCh, list] of Object.entries(cfg.memoriesByChannel)) {
        if (!Array.isArray(list)) continue;
        const destCh = overrideCh || srcCh.trim();
        if (!destCh) continue;
        const existingTexts = new Set(
          getChannelMemories(destCh).map((m) => m.text),
        );
        for (const item of list) {
          const txt = item?.text?.trim().slice(0, 500);
          if (!txt || existingTexts.has(txt)) continue;
          addChannelMemory(destCh, {
            id: crypto.randomBytes(4).toString("hex"),
            text: txt,
            addedBy: item?.addedBy?.trim() || "Import",
            createdAt: nowTs,
          });
          existingTexts.add(txt);
          applied.memories += 1;
        }
      }
    }

    sendJson(res, 200, { ok: true, targetGuildId, applied });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/guild-admin") {
    const activeTempVcs = options.getActiveTempVcs
      ? options.getActiveTempVcs()
      : undefined;
    sendJson(res, 200, buildGuildAdminResponse(guildNames, activeTempVcs));
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/tempvcs/cleanup"
  ) {
    if (!options.onCleanupEmptyTempVcs) {
      sendJson(res, 501, {
        error: "TempVC cleanup is unavailable in this environment",
      });
      return true;
    }
    const result = await options.onCleanupEmptyTempVcs();
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/tempvcs/")
  ) {
    const channelId = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/tempvcs/".length),
    );
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    if (options.onDeleteTempVc) {
      const result = await options.onDeleteTempVc(channelId);
      sendJson(res, 200, { ok: true, channelId, ...result });
      return true;
    }
    const removedTracking = removeTrackedTempVc(channelId);
    sendJson(res, removedTracking ? 200 : 404, {
      ok: removedTracking,
      channelId,
      deletedDiscord: false,
      removedTracking,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/guard") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      enabled?: boolean;
    };
    const guildId = body.guildId?.trim();
    if (!guildId || typeof body.enabled !== "boolean") {
      sendJson(res, 400, { error: "guildId and boolean enabled are required" });
      return true;
    }
    setGuildAdminGuard(guildId, body.enabled);
    sendJson(res, 200, { ok: true, guildId, enabled: body.enabled });
    return true;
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
      return true;
    }
    if (body.enabled === false) {
      removeGuildTicketConfig(guildId);
      sendJson(res, 200, { ok: true, guildId, enabled: false });
      return true;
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
    return true;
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
      return true;
    }
    if (body.enabled === false) {
      removeGuildTempVcConfig(guildId);
      sendJson(res, 200, { ok: true, guildId, enabled: false });
      return true;
    }
    const lobbyChannelId = body.lobbyChannelId?.trim();
    if (!lobbyChannelId) {
      sendJson(res, 400, { error: "lobbyChannelId is required" });
      return true;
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
    return true;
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
      return true;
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
          sendJson(res, 400, {
            error: "監査ログの送信先チャンネルを指定してください",
          });
          return true;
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
          sendJson(res, 400, {
            error: "ウェルカム通知先チャンネルを指定してください",
          });
          return true;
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
          sendJson(res, 400, {
            error: "TempVC のロビーボイスチャンネルIDを指定してください",
          });
          return true;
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
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      guildId,
      feature,
      enabled: body.enabled,
    });
    return true;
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
    if (
      !body.status ||
      !validStatuses.includes(body.status as GuildSuggestStatus)
    ) {
      sendJson(res, 400, { error: "Invalid status" });
      return true;
    }
    const existing = getGuildSuggestion(id);
    if (!existing) {
      sendJson(res, 404, { error: "Suggestion not found" });
      return true;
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
    return true;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/quotes/")) {
    const parts = url.pathname
      .slice("/api/quotes/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
    const [scopeId, id] = parts;
    if (!scopeId || !id) {
      sendJson(res, 400, { error: "Invalid quote target" });
      return true;
    }
    const removed = Boolean(removeGuildQuote(scopeId, id));
    sendJson(res, removed ? 200 : 404, { ok: removed });
    return true;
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
      return true;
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
    return true;
  }

  if (
    method === "POST" &&
    url.pathname.startsWith("/api/guild-admin/events/") &&
    url.pathname.endsWith("/toggle")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/events/".length, -"/toggle".length),
    );
    const existing = getGuildEvent(id);
    if (!existing) {
      sendJson(res, 404, { error: "Event not found" });
      return true;
    }
    const body = (await readJsonBody(req)) as { closed?: boolean };
    const nextClosed =
      typeof body.closed === "boolean" ? body.closed : !existing.closed;
    saveGuildEvent({ ...existing, closed: nextClosed });
    sendJson(res, 200, { ok: true, id, closed: nextClosed });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname.startsWith("/api/guild-admin/events/") &&
    url.pathname.endsWith("/remind")
  ) {
    if (!options.onRemindEvent) {
      sendJson(res, 501, { error: "Event reminder sender is not configured" });
      return true;
    }
    const eventId = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/events/".length, -"/remind".length),
    );
    const event = getGuildEvent(eventId);
    if (!event) {
      sendJson(res, 404, { error: "Event not found" });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      message?: string;
      mentionJoined?: boolean;
      mentionMaybe?: boolean;
    };
    const result = await options.onRemindEvent({
      event,
      message: body.message?.trim().slice(0, 1500) || undefined,
      mentionJoined: body.mentionJoined !== false,
      mentionMaybe: Boolean(body.mentionMaybe),
    });
    sendJson(res, 200, {
      ok: true,
      id: eventId,
      messageId: result.messageId,
      mentionedCount: result.mentionedCount,
    });
    return true;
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
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/birthdays") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      userId?: string;
      userName?: string;
      month?: number;
      day?: number;
      repeat?: string;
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
      return true;
    }
    const repeat = body.repeat === "once" ? "once" : "yearly";
    setGuildBirthday(guildId, {
      userId,
      userName: (userName ?? userId).slice(0, 80),
      month,
      day,
      repeat,
      note: body.note?.trim().slice(0, 120) || undefined,
      updatedAt: Date.now(),
    });
    sendJson(res, 200, { ok: true, guildId, userId, month, day, repeat });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/welcome/test") {
    if (!options.onTestWelcome) {
      sendJson(res, 501, { error: "Welcome test sender is not configured" });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      welcomeMessage?: string;
      leaveMessage?: string;
      sendLeave?: boolean;
    };
    const channelId = body.channelId?.trim();
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    const result = await options.onTestWelcome({
      channelId,
      welcomeMessage: body.welcomeMessage?.trim().slice(0, 1500) || undefined,
      leaveMessage: body.leaveMessage?.trim().slice(0, 1500) || undefined,
      sendLeave: Boolean(body.sendLeave),
    });
    sendJson(res, 200, {
      ok: true,
      channelId,
      messageId: result.messageId,
      embedCount: result.embedCount,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/quote-config") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      threshold?: number;
    };
    const guildId = body.guildId?.trim();
    const raw = Math.trunc(Number(body.threshold));
    if (!guildId || !Number.isFinite(raw) || raw < 1 || raw > 20) {
      sendJson(res, 400, {
        error: "guildId and threshold (1-20) are required",
      });
      return true;
    }
    setGuildQuoteThreshold(guildId, raw);
    sendJson(res, 200, {
      ok: true,
      guildId,
      threshold: getGuildQuoteThreshold(guildId),
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/recap-config") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      enabled?: boolean;
      channelId?: string;
      hour?: number;
    };
    const guildId = body.guildId?.trim();
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (body.enabled === false) {
      const removed = removeGuildRecapConfig(guildId);
      sendJson(res, 200, { ok: true, guildId, enabled: false, removed });
      return true;
    }
    const channelId = body.channelId?.trim();
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    const rawH = Number(body.hour);
    const hour = Number.isFinite(rawH)
      ? Math.max(0, Math.min(23, Math.trunc(rawH)))
      : 9;
    setGuildRecapConfig({
      guildId,
      channelId,
      hour,
      updatedAt: Date.now(),
    });
    sendJson(res, 200, { ok: true, guildId, enabled: true, channelId, hour });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/guild-admin/recap/preview") {
    const guildId = url.searchParams.get("guildId")?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const monthParam = url.searchParams.get("month")?.trim();
    const monthKey = monthParam || formatRecapMonthKey(new Date());
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      sendJson(res, 400, { error: "month must be YYYY-MM" });
      return true;
    }
    const guildName = guildNames[guildId] ?? guildId;
    const data = collectMonthlyRecapData(guildId, monthKey);
    const monthLabel = formatRecapMonthLabel(monthKey);
    const defaultEditorial = `**【見出し】${monthLabel}の振り返りをお届け！**\n今月もたくさんの会話やゲームで盛り上がりました。来月もみんなで楽しい思い出を作っていきましょう！`;
    sendJson(res, 200, {
      guildId,
      guildName,
      monthKey,
      monthLabel,
      defaultEditorial,
      data,
    });
    return true;
  }

  if (
    method === "GET" &&
    (url.pathname === "/api/guild-admin/recap/newspaper.svg" ||
      url.pathname === "/api/guild-admin/recap/newspaper.png")
  ) {
    const guildId = url.searchParams.get("guildId")?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const monthParam = url.searchParams.get("month")?.trim();
    const monthKey = monthParam || formatRecapMonthKey(new Date());
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      sendJson(res, 400, { error: "month must be YYYY-MM" });
      return true;
    }
    const guildName = guildNames[guildId] ?? guildId;
    const data = collectMonthlyRecapData(guildId, monthKey);
    const monthLabel = formatRecapMonthLabel(monthKey);
    const customEditorial = url.searchParams.get("editorial")?.trim() ?? "";
    const editorial =
      customEditorial ||
      `**【見出し】${monthLabel}の振り返りをお届け！**\n今月もたくさんの会話やゲームで盛り上がりました。来月もみんなで楽しい思い出を作っていきましょう！`;

    if (url.pathname.endsWith(".svg")) {
      const svg = buildMonthlyRecapNewspaperSvg({
        guildName,
        monthLabel,
        data,
        editorial,
      });
      res.writeHead(200, {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(svg);
      return true;
    }

    const asset = await generateRecapNewspaperAsset({
      guildName,
      monthLabel,
      data,
      editorial,
    });
    if (!asset.png) {
      sendJson(res, 503, {
        error: "PNG レンダラー（Edge/Chrome）が利用できません",
      });
      return true;
    }
    res.writeHead(200, {
      "Content-Type": "image/png",
      "Content-Disposition": `attachment; filename="${asset.filename}"`,
      "Cache-Control": "no-store",
    });
    res.end(asset.png);
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/recap/publish") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      channelId?: string;
      monthKey?: string;
      useAi?: boolean;
      customEditorial?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const channelId = body.channelId?.trim() ?? "";
    if (!guildId || !channelId) {
      sendJson(res, 400, { error: "guildId and channelId are required" });
      return true;
    }
    const monthKey = body.monthKey?.trim() || formatRecapMonthKey(new Date());
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      sendJson(res, 400, { error: "monthKey must be YYYY-MM" });
      return true;
    }
    if (!options.onPublishRecap) {
      sendJson(res, 501, {
        error: "Manual recap publish is unavailable in this environment",
      });
      return true;
    }
    const guildName = guildNames[guildId] ?? guildId;
    const result = await options.onPublishRecap({
      guildId,
      guildName,
      channelId,
      monthKey,
      useAi: body.useAi !== false,
      customEditorial: body.customEditorial?.trim() || undefined,
    });
    sendJson(res, 200, { ok: true, monthKey, ...result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/train-alerts") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      lineName?: string;
      commuteOnly?: boolean;
      mentionRoleId?: string | null;
    };
    const channelId = body.channelId?.trim();
    const lineName = body.lineName?.trim().slice(0, 60);
    if (!channelId || !lineName) {
      sendJson(res, 400, { error: "channelId and lineName are required" });
      return true;
    }
    const id = crypto.randomBytes(4).toString("hex");
    saveTrainAlert({
      id,
      channelId,
      userId: "dashboard",
      lineName,
      commuteOnly: Boolean(body.commuteOnly),
      mentionRoleId: body.mentionRoleId?.trim() || undefined,
      createdAt: Date.now(),
    });
    sendJson(res, 200, { ok: true, id, channelId, lineName });
    return true;
  }

  if (
    method === "PATCH" &&
    url.pathname.startsWith("/api/guild-admin/train-alerts/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/train-alerts/".length),
    );
    const existing = getAllTrainAlerts().find((t) => t.id === id);
    if (!existing) {
      sendJson(res, 404, { error: "Train alert not found" });
      return true;
    }
    const body = (await readJsonBody(req)) as { commuteOnly?: boolean };
    const nextCommute =
      typeof body.commuteOnly === "boolean"
        ? body.commuteOnly
        : !existing.commuteOnly;
    saveTrainAlert({ ...existing, commuteOnly: nextCommute });
    sendJson(res, 200, { ok: true, id, commuteOnly: nextCommute });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/train-alerts/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/train-alerts/".length),
    );
    const removed = Boolean(removeTrainAlert(id));
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  if (
    (method === "POST" || method === "PATCH") &&
    url.pathname === "/api/guild-admin/birthday-config/channel"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      channelId?: string;
    };
    const guildId = body.guildId?.trim();
    const channelId = body.channelId?.trim();
    if (!guildId || !channelId) {
      sendJson(res, 400, { error: "guildId and channelId are required" });
      return true;
    }
    const existing = getGuildBirthdayConfig(guildId);
    const hour = existing?.hour ?? 8;
    const mentionRoleId = existing?.mentionRoleId;
    setGuildBirthdayConfig({
      guildId,
      channelId,
      hour,
      mentionRoleId,
      updatedAt: Date.now(),
    });
    sendJson(res, 200, {
      ok: true,
      guildId,
      previousChannelId: existing?.channelId ?? null,
      channelId,
      hour,
      mentionRoleId: mentionRoleId ?? null,
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/birthday-config"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      enabled?: boolean;
      channelId?: string;
      hour?: number;
      mentionRoleId?: string | null;
    };
    const guildId = body.guildId?.trim();
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (body.enabled === false) {
      const removed = removeGuildBirthdayConfig(guildId);
      sendJson(res, 200, { ok: true, guildId, enabled: false, removed });
      return true;
    }
    const existing = getGuildBirthdayConfig(guildId);
    const channelId = body.channelId?.trim() || existing?.channelId;
    if (!channelId) {
      sendJson(res, 400, {
        error: "channelId is required when enabling birthday config",
      });
      return true;
    }
    const hasHour = body.hour !== undefined && body.hour !== null;
    const rawHour = Number(body.hour);
    const hour =
      hasHour && Number.isFinite(rawHour)
        ? Math.max(0, Math.min(23, Math.trunc(rawHour)))
        : (existing?.hour ?? 8);
    const mentionRoleId =
      body.mentionRoleId === undefined
        ? existing?.mentionRoleId
        : body.mentionRoleId?.trim() || undefined;
    setGuildBirthdayConfig({
      guildId,
      channelId,
      hour,
      mentionRoleId,
      updatedAt: Date.now(),
    });
    sendJson(res, 200, {
      ok: true,
      guildId,
      enabled: true,
      channelId,
      hour,
      mentionRoleId: mentionRoleId ?? null,
    });
    return true;
  }

  if (
    method === "PATCH" &&
    url.pathname.startsWith("/api/guild-admin/birthdays/")
  ) {
    const parts = url.pathname
      .slice("/api/guild-admin/birthdays/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
    const [guildId, userId] = parts;
    if (!guildId || !userId) {
      sendJson(res, 400, { error: "Invalid birthday target" });
      return true;
    }
    const existing = getGuildBirthdays(guildId).find(
      (b) => b.userId === userId,
    );
    if (!existing) {
      sendJson(res, 404, { error: "Birthday entry not found" });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      repeat?: string;
      note?: string | null;
    };
    const nextRepeat =
      body.repeat === "once"
        ? "once"
        : body.repeat === "yearly"
          ? "yearly"
          : (existing.repeat ?? "yearly");
    const nextNote =
      body.note !== undefined
        ? body.note?.trim().slice(0, 120) || undefined
        : existing.note;
    setGuildBirthday(guildId, {
      ...existing,
      repeat: nextRepeat,
      note: nextNote,
      updatedAt: Date.now(),
    });
    sendJson(res, 200, {
      ok: true,
      guildId,
      userId,
      repeat: nextRepeat,
      note: nextNote ?? null,
    });
    return true;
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
      return true;
    }
    const removed = removeGuildBirthday(guildId, userId);
    sendJson(res, removed ? 200 : 404, { ok: removed, guildId, userId });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname.startsWith("/api/guild-admin/schedule-polls/") &&
    url.pathname.endsWith("/toggle-close")
  ) {
    const pollId = decodeURIComponent(
      url.pathname.slice(
        "/api/guild-admin/schedule-polls/".length,
        -"/toggle-close".length,
      ),
    );
    const existing = getSchedulePoll(pollId);
    if (!existing) {
      sendJson(res, 404, { error: "Schedule poll not found" });
      return true;
    }
    saveSchedulePoll({ ...existing, closed: !existing.closed });
    sendJson(res, 200, { ok: true, id: pollId, closed: !existing.closed });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/schedule-polls/")
  ) {
    const pollId = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/schedule-polls/".length),
    );
    const removed = removeSchedulePoll(pollId);
    sendJson(res, removed ? 200 : 404, { ok: removed, id: pollId });
    return true;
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
      return true;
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
    return true;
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
    return true;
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
      return true;
    }
    if (body.enabled === false) {
      removeGuildAutoModConfig(guildId);
      sendJson(res, 200, { ok: true, guildId, enabled: false });
      return true;
    }
    setGuildAutoModConfig({
      guildId,
      blockInvites: body.blockInvites !== false,
      blockSpam: body.blockSpam !== false,
      deleteOffending: body.deleteOffending !== false,
      spamMaxMessages: Math.min(
        20,
        Math.max(3, Number(body.spamMaxMessages) || 5),
      ),
      spamWindowSec: Math.min(60, Math.max(3, Number(body.spamWindowSec) || 8)),
      updatedAt: Date.now(),
    });
    sendJson(res, 200, { ok: true, guildId, enabled: true });
    return true;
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
      return true;
    }
    if (body.enabled === false) {
      removeGuildWelcomeConfig(guildId);
      sendJson(res, 200, { ok: true, guildId, enabled: false });
      return true;
    }
    const channelId = body.channelId?.trim();
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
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
    return true;
  }

  // --- /recruit 募集パネル管理 ---
  if (
    method === "POST" &&
    url.pathname.startsWith("/api/guild-admin/recruits/") &&
    url.pathname.endsWith("/close")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/recruits/".length, -"/close".length),
    );
    const current = getGuildRecruit(id);
    if (!current) {
      sendJson(res, 404, { error: "Recruit not found" });
      return true;
    }
    const outcome = applyRecruitAction(current, "close", "dashboard", {
      isAdmin: true,
    });
    if (!outcome.ok) {
      sendJson(res, 400, { error: outcome.ephemeralNotice });
      return true;
    }
    sendJson(res, 200, { ok: true, id });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/recruits/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/recruits/".length),
    );
    const removed = removeGuildRecruit(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  // --- /qa 匿名質問箱管理 ---
  if (
    method === "POST" &&
    url.pathname.startsWith("/api/guild-admin/qa/") &&
    url.pathname.endsWith("/dismiss")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/qa/".length, -"/dismiss".length),
    );
    const current = getGuildQaEntry(id);
    if (!current) {
      sendJson(res, 404, { error: "QA entry not found" });
      return true;
    }
    dismissQaEntry(current, "Dashboard");
    sendJson(res, 200, { ok: true, id });
    return true;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/guild-admin/qa/")) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/qa/".length),
    );
    const removed = removeGuildQaEntry(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  // --- /trigger キーワード自動反応管理 ---
  if (method === "POST" && url.pathname === "/api/guild-admin/triggers") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      keyword?: string;
      matchMode?: GuildTriggerMatchMode;
      reaction?: string;
      reply?: string;
      cooldownSec?: number;
    };
    const guildId = body.guildId?.trim();
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const resAdd = addGuildKeywordTrigger({
      guildId,
      keyword: body.keyword ?? "",
      matchMode:
        body.matchMode === "exact" || body.matchMode === "startsWith"
          ? body.matchMode
          : "contains",
      reaction: body.reaction,
      reply: body.reply,
      cooldownSec:
        typeof body.cooldownSec === "number" ? body.cooldownSec : undefined,
      createdBy: "Dashboard",
    });
    if (!resAdd.ok) {
      sendJson(res, 400, { error: resAdd.reason });
      return true;
    }
    sendJson(res, 200, { ok: true, entry: resAdd.entry });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/triggers/toggle"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      id?: string;
    };
    const guildId = body.guildId?.trim();
    const id = body.id?.trim();
    if (!guildId || !id) {
      sendJson(res, 400, { error: "guildId and id are required" });
      return true;
    }
    const target = getGuildKeywordTriggers(guildId).find((t) => t.id === id);
    if (!target) {
      sendJson(res, 404, { error: "Trigger not found" });
      return true;
    }
    const next = { ...target, enabled: !target.enabled };
    upsertGuildKeywordTrigger(next);
    sendJson(res, 200, { ok: true, id, enabled: next.enabled });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/triggers/")
  ) {
    const parts = url.pathname
      .slice("/api/guild-admin/triggers/".length)
      .split("/");
    const guildId = decodeURIComponent(parts[0] ?? "");
    const id = decodeURIComponent(parts[1] ?? "");
    const removed = removeGuildKeywordTrigger(guildId, id);
    sendJson(res, removed ? 200 : 404, { ok: removed, guildId, id });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/automation-rules") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      name?: string;
      triggerType?:
        | "role_added"
        | "vc_threshold"
        | "image_posted"
        | "keyword_match"
        | "reaction_count"
        | "schedule_time";
      triggerChannelId?: string;
      triggerRoleId?: string;
      triggerCount?: number;
      triggerKeyword?: string;
      triggerEmoji?: string;
      triggerTimeJst?: string;
      actionType?:
        | "send_message"
        | "create_thread"
        | "add_reaction"
        | "remove_role"
        | "send_dm"
        | "grant_coins";
      actionChannelId?: string;
      actionRoleId?: string;
      actionCoins?: number;
      actionMessage?: string;
      actionThreadName?: string;
      actionEmoji?: string;
      cooldownSec?: number;
    };
    const guildId = body.guildId?.trim();
    const name = body.name?.trim().slice(0, 80);
    const triggerType = body.triggerType;
    const actionType = body.actionType;
    if (
      !guildId ||
      !name ||
      !triggerType ||
      !actionType ||
      ![
        "role_added",
        "vc_threshold",
        "image_posted",
        "keyword_match",
        "reaction_count",
        "schedule_time",
      ].includes(triggerType) ||
      ![
        "send_message",
        "create_thread",
        "add_reaction",
        "remove_role",
        "send_dm",
        "grant_coins",
      ].includes(actionType)
    ) {
      sendJson(res, 400, { error: "guildId, name, triggerType, actionType が必要です" });
      return true;
    }
    const rawTime = body.triggerTimeJst?.trim();
    const validTime =
      rawTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : undefined;
    if (triggerType === "schedule_time" && !validTime) {
      sendJson(res, 400, { error: "時刻は HH:MM（例: 09:00）形式で入力してください" });
      return true;
    }
    const id = crypto.randomBytes(4).toString("hex");
    const entry = {
      id,
      guildId,
      name,
      enabled: true,
      triggerType,
      triggerChannelId: body.triggerChannelId?.trim() || undefined,
      triggerRoleId: body.triggerRoleId?.trim() || undefined,
      triggerCount:
        typeof body.triggerCount === "number" && Number.isFinite(body.triggerCount)
          ? Math.max(1, Math.min(100, Math.round(body.triggerCount)))
          : undefined,
      triggerKeyword: body.triggerKeyword?.trim().slice(0, 60) || undefined,
      triggerEmoji: body.triggerEmoji?.trim().slice(0, 32) || undefined,
      triggerTimeJst: validTime,
      actionType,
      actionChannelId: body.actionChannelId?.trim() || undefined,
      actionRoleId: body.actionRoleId?.trim() || undefined,
      actionCoins:
        typeof body.actionCoins === "number" && Number.isFinite(body.actionCoins)
          ? Math.max(1, Math.min(10_000, Math.round(body.actionCoins)))
          : undefined,
      actionMessage: body.actionMessage?.trim().slice(0, 500) || undefined,
      actionThreadName: body.actionThreadName?.trim().slice(0, 80) || undefined,
      actionEmoji: body.actionEmoji?.trim().slice(0, 40) || undefined,
      cooldownSec:
        typeof body.cooldownSec === "number" && Number.isFinite(body.cooldownSec)
          ? Math.max(0, Math.min(3600, Math.round(body.cooldownSec)))
          : 60,
      hitCount: 0,
      createdAt: Date.now(),
    };
    upsertAutomationRule(entry);
    sendJson(res, 200, { ok: true, rule: entry });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/automation-rules/toggle"
  ) {
    const body = (await readJsonBody(req)) as { id?: string; enabled?: boolean };
    const id = body.id?.trim();
    if (!id) {
      sendJson(res, 400, { error: "id is required" });
      return true;
    }
    const updated = toggleAutomationRule(id, body.enabled);
    sendJson(res, updated ? 200 : 404, { ok: Boolean(updated), rule: updated ?? null });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/automation-rules/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/automation-rules/".length),
    );
    const existing = getAutomationRuleById(id);
    const removed = removeAutomationRule(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id, removedRule: existing ?? null });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/commands/toggle") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      commandName?: string;
      categoryId?: string;
      enabled?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId || typeof body.enabled !== "boolean") {
      sendJson(res, 400, { error: "guildId and enabled (boolean) are required" });
      return true;
    }
    const disabled = !body.enabled;
    let updated: string[];
    if (body.categoryId?.trim()) {
      const cat = getCommandCatalogForDashboard().find(
        (c) => c.id === body.categoryId?.trim(),
      );
      if (!cat) {
        sendJson(res, 404, { error: "category not found" });
        return true;
      }
      const targets = cat.commands
        .filter((c) => !c.protected)
        .map((c) => c.name);
      updated = setGuildCommandsDisabledBulk(guildId, targets, disabled);
    } else if (body.commandName?.trim()) {
      updated = setGuildCommandDisabled(
        guildId,
        body.commandName.trim(),
        disabled,
      );
    } else {
      sendJson(res, 400, { error: "commandName or categoryId is required" });
      return true;
    }

    let synced = false;
    if (options.onSyncGuildCommands) {
      try {
        await options.onSyncGuildCommands(guildId);
        synced = true;
      } catch (err) {
        console.warn("[Dashboard] ギルドコマンド同期エラー:", err);
      }
    }
    sendJson(res, 200, {
      ok: true,
      guildId,
      disabledCommands: updated,
      synced,
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/guild-admin/unified-calendar") {
    const monthParam = url.searchParams.get("month")?.trim();
    const month = monthParam || formatRecapMonthKey(new Date());
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      sendJson(res, 400, { error: "month must be YYYY-MM" });
      return true;
    }
    const guildFilter = url.searchParams.get("guildId")?.trim() || "";
    const result = buildUnifiedMonthlyCalendar({
      month,
      guildNames,
      guildFilter,
    });
    sendJson(res, 200, result);
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/search"
  ) {
    const body = (await readJsonBody(req)) as { query?: string; limit?: number };
    const query = body.query?.trim() ?? "";
    if (!query) {
      sendJson(res, 400, { error: "検索キーワードを入力してください" });
      return true;
    }
    const candidates = await searchMusicCandidates(query, body.limit ?? 5);
    sendJson(res, 200, { ok: true, query, candidates });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/import-playlist"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      url?: string;
      mode?: "save" | "queue";
      name?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const plUrl = body.url?.trim() ?? "";
    const mode = body.mode === "queue" ? "queue" : "save";
    if (!guildId || !plUrl) {
      sendJson(res, 400, { error: "guildId と YouTube / Spotify / Apple Music のプレイリスト URL を入力してください" });
      return true;
    }
    const extracted = await extractExternalPlaylistEntries(plUrl, 20);
    if (!extracted.ok) {
      sendJson(res, 400, { error: extracted.error || "再生リストの取得に失敗しました" });
      return true;
    }
    if (mode === "save") {
      const playlistName =
        body.name?.trim().slice(0, 60) ||
        extracted.playlistTitle?.slice(0, 60) ||
        `${extracted.sourceLabel || "外部"} プレイリスト`;
      const saved = upsertGuildMusicPlaylist({
        id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        guildId,
        name: playlistName,
        queries: extracted.entries.map((e) => e.url),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      sendJson(res, 200, {
        ok: true,
        mode: "save",
        sourceLabel: extracted.sourceLabel,
        count: extracted.entries.length,
        playlist: saved,
      });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "Bot が VC に接続していません。先に Discord で /tts join または /music play を実行してください。",
      });
      return true;
    }
    let added = 0;
    let failed = 0;
    for (const entry of extracted.entries.slice(0, 10)) {
      const resolved = await resolveMusicTrack({
        query: entry.url,
        requestedBy: `${extracted.sourceLabel || "Playlist"} Import`,
        allowItunesFallback: false,
      });
      if (!resolved.ok || !resolved.track) {
        failed++;
        continue;
      }
      const enq = enqueueMusicTrack(guildId, resolved.track);
      if (enq.error) break;
      added++;
    }
    sendJson(res, 200, {
      ok: true,
      mode: "queue",
      sourceLabel: extracted.sourceLabel,
      added,
      failed,
      totalFound: extracted.entries.length,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/upload"
  ) {
    const body = (await readJsonBody(req, 24 * 1024 * 1024)) as {
      guildId?: string;
      fileName?: string;
      dataBase64?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const fileName = body.fileName?.trim() ?? "";
    const dataBase64 = body.dataBase64?.trim() ?? "";
    if (!guildId || !fileName || !dataBase64) {
      sendJson(res, 400, { error: "guildId, fileName, dataBase64 が必要です" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "Bot が VC に接続していません。先に Discord で /tts join または /music play を実行してください。",
      });
      return true;
    }
    const cleanB64 = dataBase64.includes(",")
      ? dataBase64.slice(dataBase64.indexOf(",") + 1)
      : dataBase64;
    const buffer = Buffer.from(cleanB64, "base64");
    const created = await createTrackFromUploadedBuffer({
      fileName,
      buffer,
      requestedBy: "Dashboard Upload",
    });
    if (!created.ok) {
      sendJson(res, 400, { error: created.error });
      return true;
    }
    const enq = enqueueMusicTrack(guildId, created.track);
    if (enq.error) {
      sendJson(res, 409, { error: enq.error });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      startedImmediately: enq.startedImmediately,
      position: enq.position,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/up-next"
  ) {
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      guildId?: string;
      force?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const resUp = await getOrGenerateUpNextForGuild(guildId, Boolean(body.force));
    if (!resUp.ok) {
      sendJson(res, resUp.status, { error: resUp.error });
      return true;
    }
    sendJson(res, 200, resUp.payload);
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/trivia"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      title?: string;
      artist?: string;
      force?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const snap = getMusicSnapshot(guildId);
    const title = (body.title?.trim() || snap.current?.title || "").slice(0, 140);
    const artist = (body.artist?.trim() || snap.current?.artist || "").slice(0, 100);
    if (!title) {
      sendJson(res, 400, {
        error: "現在再生中のトラックがありません",
      });
      return true;
    }
    const cacheKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    const existing = !body.force ? TRACK_TRIVIA_CACHE.get(cacheKey) : undefined;
    if (existing) {
      sendJson(res, 200, {
        ok: true,
        trackKey: cacheKey,
        title,
        artist,
        card: existing.card,
        usedModel: existing.usedModel,
        cached: true,
      });
      return true;
    }
    try {
      const { card, usedModel } = await generateTrackTrivia({
        title,
        artist,
        guildId,
      });
      if (TRACK_TRIVIA_CACHE.size >= 50) {
        const oldestKey = TRACK_TRIVIA_CACHE.keys().next().value;
        if (oldestKey) TRACK_TRIVIA_CACHE.delete(oldestKey);
      }
      TRACK_TRIVIA_CACHE.set(cacheKey, {
        card,
        usedModel,
        cachedAt: Date.now(),
      });
      sendJson(res, 200, {
        ok: true,
        trackKey: cacheKey,
        title,
        artist,
        card,
        usedModel,
        cached: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 503, { error: `解説カードの生成に失敗しました: ${msg}` });
    }
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/lyrics"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      force?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId が必要です" });
      return true;
    }
    const snap = getMusicSnapshot(guildId);
    if (!snap.current) {
      sendJson(res, 400, { error: "現在再生中のトラックがありません" });
      return true;
    }
    const result = await fetchTrackLyrics({
      title: snap.current.title,
      artist: snap.current.artist,
      durationSec: snap.current.durationSec,
      force: Boolean(body.force),
    });
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/ai-dj"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      mood?: string;
      count?: number;
      mode?: string;
      playlistName?: string;
      tracks?: Array<{
        title?: string;
        artist?: string;
        query?: string;
        reason?: string;
      }>;
    };
    const guildId = body.guildId?.trim() ?? "";
    const mood = body.mood?.trim().slice(0, 200) ?? "";
    const count = Math.max(1, Math.min(10, Math.round(Number(body.count) || 5)));
    const mode =
      body.mode === "preview" || body.mode === "save_playlist"
        ? body.mode
        : "enqueue";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (mode === "enqueue" && !isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }

    const providedTracks = Array.isArray(body.tracks)
      ? body.tracks
          .map((t) => ({
            title: String(t?.title ?? "").trim().slice(0, 100),
            artist: String(t?.artist ?? "").trim().slice(0, 80) || "Unknown",
            query: String(t?.query ?? "").trim().slice(0, 140),
            reason: String(t?.reason ?? "").trim().slice(0, 120),
          }))
          .filter((t) => t.query.length > 0)
          .slice(0, 10)
      : [];

    let tracks = providedTracks;
    let usedModel = "";
    if (tracks.length === 0) {
      if (!mood) {
        sendJson(res, 400, { error: "ムード・テーマを入力してください" });
        return true;
      }
      try {
        const snap = getMusicSnapshot(guildId);
        const excludeTitles = [
          ...(snap.current ? [snap.current.title] : []),
          ...snap.queue.map((q) => q.title),
          ...snap.history.slice(0, 10).map((h) => h.title),
        ];
        const generated = await generateAiDjPlaylist({
          mood,
          count,
          guildId,
          excludeTitles,
        });
        tracks = generated.tracks;
        usedModel = generated.usedModel;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendJson(res, 503, { error: `AI選曲に失敗しました: ${msg}` });
        return true;
      }
      if (tracks.length === 0) {
        sendJson(res, 502, {
          error: "AI から有効な選曲候補を取得できませんでした。別の表現でお試しください。",
        });
        return true;
      }
    }

    if (mode === "preview") {
      sendJson(res, 200, {
        ok: true,
        mode,
        mood,
        usedModel,
        tracks,
      });
      return true;
    }

    if (mode === "save_playlist") {
      const plName =
        body.playlistName?.trim() ||
        `🤖 ${mood ? mood.slice(0, 26) : "AIオートDJ"}`;
      const now = Date.now();
      const saved = {
        id: `pl-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        guildId,
        name: plName,
        queries: tracks.map((t) => t.query),
        createdAt: now,
        updatedAt: now,
      };
      upsertGuildMusicPlaylist(saved);
      sendJson(res, 200, {
        ok: true,
        mode,
        mood,
        usedModel,
        tracks,
        playlist: saved,
      });
      return true;
    }

    let added = 0;
    let failed = 0;
    for (const t of tracks) {
      const resolved = await resolveMusicTrack({
        query: t.query,
        requestedBy: `AI DJ (${mood || "Auto"})`,
        allowItunesFallback: false,
      });
      if (!resolved.ok || !resolved.track) {
        failed++;
        continue;
      }
      enqueueMusicTrack(guildId, resolved.track);
      added++;
    }
    if (added === 0) {
      sendJson(res, 400, {
        error: "選曲されたトラックの音源取得に失敗しました",
        tracks,
        failed,
      });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      mode,
      mood,
      usedModel,
      tracks,
      added,
      failed,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/favorite"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      key?: string;
      title?: string;
      artist?: string;
      query?: string;
      url?: string;
      durationSec?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const updated = toggleGuildMusicFavorite(guildId, {
      key: body.key,
      title: body.title,
      artist: body.artist,
      query: body.query,
      url: body.url,
      durationSec: body.durationSec,
    });
    if (!updated) {
      sendJson(res, 400, { error: "お気に入り対象を特定できませんでした" });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      entry: updated,
      favorites: getGuildMusicFavorites(guildId),
      topTracks: getGuildMusicTopTracks(guildId, 10),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/play"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      query?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const query = body.query?.trim() ?? "";
    if (!guildId || !query) {
      sendJson(res, 400, { error: "guildId と曲名または URL を入力してください" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません（先に Discord で VC に接続してください）",
      });
      return true;
    }
    const resolved = await resolveMusicTrack({
      query,
      requestedBy: "Dashboard DJ",
      allowItunesFallback: false,
    });
    if (!resolved.ok || !resolved.track) {
      sendJson(res, 400, {
        error: resolved.error ?? "楽曲の解決に失敗しました",
      });
      return true;
    }
    const enq = enqueueMusicTrack(guildId, resolved.track);
    if (enq.error) {
      sendJson(res, 400, { error: enq.error });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      startedImmediately: enq.startedImmediately,
      position: enq.position,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/control"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      volumePct?: number;
      index?: number;
      direction?: "up" | "down";
      fromIndex?: number;
      toIndex?: number;
      seconds?: number;
      deltaSec?: number;
      leaveVc?: boolean;
      mode?: string;
      minutes?: number;
      effect?: string;
      enabled?: boolean;
      holdSec?: number;
      duckVolumePct?: number;
      bassDb?: number;
      midDb?: number;
      trebleDb?: number;
      bands?: number[];
      q?: number;
      bandIndex?: number;
      gainDb?: number;
      semitones?: number;
      pitchSemitones?: number;
      reverbPct?: number;
      roomSizePct?: number;
      widthPct?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (action === "pause") {
      const paused = toggleMusicPause(guildId);
      sendJson(res, 200, { ok: paused !== null, paused, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "previous") {
      const result = previousMusicTrack(guildId);
      sendJson(res, 200, {
        ...result,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "skip") {
      const skipped = skipMusicTrack(guildId);
      sendJson(res, 200, { ok: Boolean(skipped), music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "loop") {
      const loopMode = cycleMusicLoopMode(guildId);
      sendJson(res, 200, { ok: true, loopMode, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "volume") {
      const vol = Number(body.volumePct);
      if (!Number.isFinite(vol)) {
        sendJson(res, 400, { error: "volumePct must be a number" });
        return true;
      }
      const applied = setMusicVolume(guildId, vol);
      sendJson(res, 200, { ok: true, volumePct: applied, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "seek") {
      const resSeek = seekMusicTrack(guildId, {
        seconds: typeof body.seconds === "number" ? body.seconds : undefined,
        deltaSec: typeof body.deltaSec === "number" ? body.deltaSec : undefined,
      });
      sendJson(res, 200, {
        ok: resSeek.ok,
        elapsedSec: resSeek.elapsedSec,
        durationSec: resSeek.durationSec,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "reorder") {
      const fromIndex = Number(body.fromIndex);
      const toIndex = Number(body.toIndex);
      if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) {
        sendJson(res, 400, { error: "fromIndex and toIndex must be integers" });
        return true;
      }
      const moved = moveMusicQueueItem(guildId, fromIndex, toIndex);
      sendJson(res, 200, { ok: moved, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "shuffle") {
      const count = shuffleMusicQueue(guildId);
      sendJson(res, 200, { ok: true, count, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "fade_stop") {
      const stopped = await fadeOutAndStopMusic(
        guildId,
        Boolean(body.leaveVc),
        1500,
      );
      sendJson(res, 200, { ok: stopped, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "sleep_timer") {
      const validModes: MusicSleepTimerMode[] = [
        "off",
        "after_track",
        "after_queue",
        "duration",
      ];
      const mode: MusicSleepTimerMode = validModes.includes(
        body.mode as MusicSleepTimerMode,
      )
        ? (body.mode as MusicSleepTimerMode)
        : "off";
      const sleepTimer = setMusicSleepTimer(guildId, {
        mode,
        minutes: typeof body.minutes === "number" ? body.minutes : undefined,
        leaveVc: Boolean(body.leaveVc),
      });
      sendJson(res, 200, {
        ok: true,
        sleepTimer,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "effect") {
      const validEffects: MusicAudioEffect[] = [
        "normal",
        "nightcore",
        "lofi",
        "bass",
        "vaporwave",
        "hall",
        "underwater",
        "karaoke",
        "radio",
      ];
      const effect: MusicAudioEffect = validEffects.includes(
        body.effect as MusicAudioEffect,
      )
        ? (body.effect as MusicAudioEffect)
        : "normal";
      const applied = await setMusicAudioEffect(guildId, effect);
      sendJson(res, 200, {
        ok: true,
        effect: applied,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "eq") {
      const applied = await setMusicEq(guildId, {
        bands: Array.isArray(body.bands) ? body.bands : undefined,
        q: typeof body.q === "number" ? body.q : undefined,
        bandIndex: typeof body.bandIndex === "number" ? body.bandIndex : undefined,
        gainDb: typeof body.gainDb === "number" ? body.gainDb : undefined,
        bassDb: typeof body.bassDb === "number" ? body.bassDb : undefined,
        midDb: typeof body.midDb === "number" ? body.midDb : undefined,
        trebleDb: typeof body.trebleDb === "number" ? body.trebleDb : undefined,
      });
      sendJson(res, 200, {
        ok: true,
        eq: applied,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "normalize") {
      const normalized = await setMusicNormalizeVolume(
        guildId,
        typeof body.enabled === "boolean" ? body.enabled : undefined,
      );
      sendJson(res, 200, {
        ok: true,
        normalizeVolume: normalized,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "pitch") {
      const rawPitch = Number(body.semitones ?? body.pitchSemitones ?? 0);
      const pitchSemitones = await setMusicPitch(guildId, rawPitch);
      sendJson(res, 200, {
        ok: true,
        pitchSemitones,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "hall_settings") {
      const applied = await setMusicHallSettings(guildId, {
        reverbPct: typeof body.reverbPct === "number" ? body.reverbPct : undefined,
        roomSizePct: typeof body.roomSizePct === "number" ? body.roomSizePct : undefined,
        widthPct: typeof body.widthPct === "number" ? body.widthPct : undefined,
      });
      sendJson(res, 200, {
        ok: true,
        hall: applied,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "auto_duck") {
      const autoDuckResult = setMusicAutoDuck(guildId, {
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        holdSec:
          typeof body.holdSec === "number" && Number.isFinite(body.holdSec)
            ? body.holdSec
            : undefined,
        duckVolumePct:
          typeof body.duckVolumePct === "number" && Number.isFinite(body.duckVolumePct)
            ? body.duckVolumePct
            : undefined,
      });
      sendJson(res, 200, {
        ok: true,
        autoDuck: autoDuckResult,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "stop") {
      stopMusicPlayer(guildId, false);
      sendJson(res, 200, { ok: true, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "remove") {
      const idx = Number(body.index);
      const removed = Number.isInteger(idx) ? removeMusicQueueItem(guildId, idx) : null;
      sendJson(res, removed ? 200 : 404, { ok: Boolean(removed), music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "move") {
      const idx = Number(body.index);
      const to = body.direction === "up" ? idx - 1 : idx + 1;
      const moved = Number.isInteger(idx) ? moveMusicQueueItem(guildId, idx, to) : false;
      sendJson(res, moved ? 200 : 400, { ok: moved, music: getMusicSnapshot(guildId) });
      return true;
    }
    sendJson(res, 400, { error: "invalid music control action" });
    return true;
  }

  if (
    method === "GET" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/events"
  ) {
    const guildId = url.searchParams.get("guildId")?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const clientId =
      url.searchParams.get("clientId")?.trim() ||
      `adm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders?.();
    try {
      res.write("retry: 3000\n\n");
    } catch {}
    const sendSse = (ev: unknown) => {
      if (res.writableEnded) return;
      try {
        res.write(`data: ${JSON.stringify(ev)}\n\n`);
      } catch {}
    };
    const unsubscribe = subscribeDjEvents(guildId, clientId, sendSse);
    sendSse({
      type: "listeners",
      count: getDjListenerCount(guildId),
      ts: Date.now(),
    });
    const heartbeat = setInterval(() => {
      if (res.writableEnded) return;
      touchDjListener(guildId, clientId);
      try {
        res.write(": ping\n\n");
      } catch {}
    }, 12_000);
    heartbeat.unref?.();
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(heartbeat);
      unsubscribe();
    };
    res.on("close", cleanup);
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/reaction"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      emoji?: string;
      clientId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (body.clientId) {
      touchDjListener(guildId, body.clientId);
    }
    const result = emitDjReaction(guildId, body.emoji ?? "");
    if (!result.ok) {
      sendJson(res, 400, { error: result.error });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      event: result.event,
      listenerCount: getDjListenerCount(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/playlists"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      name?: string;
      queries?: string[] | string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const name = body.name?.trim().slice(0, 60) ?? "";
    const rawList = Array.isArray(body.queries)
      ? body.queries
      : String(body.queries ?? "").split(/\r?\n/);
    const queries = rawList
      .map((q) => String(q).trim())
      .filter(Boolean)
      .slice(0, 20);
    if (!guildId || !name || queries.length === 0) {
      sendJson(res, 400, {
        error: "guildId、プレイリスト名、1曲以上の曲リストが必要です",
      });
      return true;
    }
    const now = Date.now();
    const entry = {
      id: `pl-${crypto.randomBytes(4).toString("hex")}`,
      guildId,
      name,
      queries,
      createdAt: now,
      updatedAt: now,
    };
    upsertGuildMusicPlaylist(entry);
    sendJson(res, 200, { ok: true, playlist: entry });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/vc-mixer/music/playlists/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/vc-mixer/music/playlists/".length),
    );
    const removed = removeGuildMusicPlaylist(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/playlists/load"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      playlistId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const playlistId = body.playlistId?.trim() ?? "";
    if (!guildId || !playlistId) {
      sendJson(res, 400, { error: "guildId and playlistId are required" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const pl = getGuildMusicPlaylistById(playlistId);
    if (!pl || pl.guildId !== guildId) {
      sendJson(res, 404, { error: "プレイリストが見つかりません" });
      return true;
    }
    let added = 0;
    let failed = 0;
    for (const q of pl.queries) {
      const resolved = await resolveMusicTrack({
        query: q,
        requestedBy: `Playlist: ${pl.name}`,
        allowItunesFallback: false,
      });
      if (!resolved.ok || !resolved.track) {
        failed++;
        continue;
      }
      const enq = enqueueMusicTrack(guildId, resolved.track);
      if (enq.error) {
        failed++;
        break;
      }
      added++;
    }
    sendJson(res, 200, {
      ok: added > 0,
      playlistName: pl.name,
      added,
      failed,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/share-token"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      label?: string;
      expiresInDays?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const { record, rawToken } = createGuildDjShareToken(guildId, {
      label: body.label,
      expiresInDays: body.expiresInDays,
    });
    const { tokenHash: _omit, ...safeRecord } = record;
    const sharePath = `/dj/${encodeURIComponent(guildId)}?token=${encodeURIComponent(rawToken)}`;
    const envPublicUrl = (
      process.env.DASHBOARD_PUBLIC_URL?.trim() ||
      config.dashboardPublicUrl ||
      ""
    ).replace(/\/+$/, "");
    const publicBaseUrl =
      envPublicUrl ||
      (detectTailscaleHttpsInfo().httpsUrl || "").replace(/\/+$/, "") ||
      null;
    const shareUrl = publicBaseUrl ? `${publicBaseUrl}${sharePath}` : null;
    sendJson(res, 200, {
      ok: true,
      token: rawToken,
      path: sharePath,
      publicBaseUrl,
      shareUrl,
      record: { ...safeRecord, active: true },
    });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/vc-mixer/music/share-token/")
  ) {
    const guildId = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/vc-mixer/music/share-token/".length),
    ).trim();
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const revokedCount = revokeGuildDjShareTokens(guildId);
    sendJson(res, 200, { ok: true, guildId, revokedCount });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/sfx") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      sfxId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const sfxId = body.sfxId?.trim() ?? "";
    if (!guildId || !isSfxId(sfxId)) {
      sendJson(res, 400, { error: "guildId と有効な sfxId が必要です" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません（先に Discord で /tts join 等を実行してください）",
      });
      return true;
    }
    const ok = enqueueTtsPcm(guildId, synthesizeSfxPcm(sfxId));
    sendJson(res, ok ? 200 : 500, { ok, guildId, sfxId });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/ambient") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      presetId?: string;
      volumePct?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    if (action === "play") {
      const presetId = body.presetId?.trim() ?? "";
      if (!isAmbientPresetId(presetId)) {
        sendJson(res, 400, { error: "有効な presetId が必要です" });
        return true;
      }
      const vol =
        typeof body.volumePct === "number" && Number.isFinite(body.volumePct)
          ? Math.max(1, Math.min(100, Math.round(body.volumePct)))
          : undefined;
      const ok = startAmbientLoop(guildId, presetId, vol);
      sendJson(res, 200, { ok, ambient: getAmbientState(guildId) });
      return true;
    }
    if (action === "volume") {
      const vol = Number(body.volumePct);
      if (!Number.isFinite(vol)) {
        sendJson(res, 400, { error: "volumePct must be a number" });
        return true;
      }
      const applied = setAmbientVolume(guildId, vol);
      sendJson(res, 200, {
        ok: applied !== null,
        volumePct: applied,
        ambient: getAmbientState(guildId),
      });
      return true;
    }
    if (action === "stop") {
      const stopped = stopAmbientLoop(guildId);
      sendJson(res, 200, { ok: stopped });
      return true;
    }
    sendJson(res, 400, { error: "invalid action" });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/tts-speak") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      text?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const text = body.text?.trim() ?? "";
    if (!guildId || !text) {
      sendJson(res, 400, { error: "guildId と読み上げテキストが必要です" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const ok = enqueueTtsText(guildId, text.slice(0, 200));
    sendJson(res, ok ? 200 : 400, { ok, guildId });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/vc-control") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      channelId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (
      !guildId ||
      (action !== "skip" &&
        action !== "leave" &&
        action !== "toggle_tts" &&
        action !== "join")
    ) {
      sendJson(res, 400, {
        error: "guildId and action (skip|leave|toggle_tts|join) are required",
      });
      return true;
    }
    if (action === "join") {
      const channelId = body.channelId?.trim() ?? "";
      if (!channelId) {
        sendJson(res, 400, { error: "channelId is required" });
        return true;
      }
      if (!options.onJoinVoiceChannel) {
        sendJson(res, 501, { error: "VC 接続機能が利用できません" });
        return true;
      }
      try {
        const joined = await options.onJoinVoiceChannel({ guildId, channelId });
        sendJson(res, 200, {
          ok: true,
          guildId,
          action,
          voiceChannelId: joined.voiceChannelId,
          voiceChannelName: joined.voiceChannelName,
        });
      } catch (err) {
        sendJson(res, 400, {
          error:
            err instanceof Error
              ? err.message
              : "VC への接続に失敗しました",
        });
      }
      return true;
    }
    if (action === "toggle_tts") {
      const ttsEnabled = setTtsReadingEnabled(guildId);
      sendJson(res, 200, {
        ok: ttsEnabled !== null,
        guildId,
        action,
        ttsEnabled: Boolean(ttsEnabled),
      });
      return true;
    }
    const ok =
      action === "skip" ? skipTtsCurrent(guildId) : leaveTtsChannel(guildId);
    sendJson(res, 200, { ok, guildId, action });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/pomodoro") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (action === "toggle") {
      const s = togglePomodoroPause(guildId);
      sendJson(res, s ? 200 : 404, { ok: Boolean(s), paused: s?.paused ?? false });
      return true;
    }
    if (action === "skip") {
      const s = await advancePomodoroPhase(guildId);
      sendJson(res, s ? 200 : 404, { ok: Boolean(s), phase: s?.phase ?? null });
      return true;
    }
    if (action === "bgm") {
      const s = cyclePomodoroAmbientPreset(guildId);
      sendJson(res, s ? 200 : 404, {
        ok: Boolean(s),
        ambientPreset: s?.ambientPreset ?? null,
      });
      return true;
    }
    if (action === "stop") {
      const stopped = stopPomodoroSession(guildId);
      sendJson(res, stopped ? 200 : 404, { ok: stopped });
      return true;
    }
    sendJson(res, 400, { error: "invalid pomodoro action" });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/tts-dict") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      word?: string;
      reading?: string;
      csv?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (action === "add") {
      const word = body.word?.trim() ?? "";
      const reading = body.reading?.trim() ?? "";
      if (!word || !reading) {
        sendJson(res, 400, { error: "単語と読み方を入力してください" });
        return true;
      }
      const cfg = setGuildTtsDictionaryWord(guildId, word.slice(0, 60), reading.slice(0, 100));
      sendJson(res, 200, { ok: true, dictionary: cfg.dictionary });
      return true;
    }
    if (action === "remove") {
      const word = body.word?.trim() ?? "";
      if (!word) {
        sendJson(res, 400, { error: "削除する単語を指定してください" });
        return true;
      }
      const removed = removeGuildTtsDictionaryWord(guildId, word);
      sendJson(res, removed ? 200 : 404, { ok: removed });
      return true;
    }
    if (action === "import_csv") {
      const csv = String(body.csv ?? "");
      const lines = csv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
      let imported = 0;
      for (const line of lines.slice(0, 200)) {
        const parts = line.split(/[\t,]/);
        if (parts.length < 2) continue;
        const w = parts[0].replace(/^"|"$/g, "").trim();
        const r = parts.slice(1).join(",").replace(/^"|"$/g, "").trim();
        if (!w || !r) continue;
        if (w.toLowerCase() === "word" && r.toLowerCase() === "reading") continue;
        setGuildTtsDictionaryWord(guildId, w.slice(0, 60), r.slice(0, 100));
        imported++;
      }
      sendJson(res, 200, {
        ok: true,
        imported,
        dictionary: getGuildTtsConfig(guildId).dictionary,
      });
      return true;
    }
    sendJson(res, 400, { error: "invalid tts-dict action" });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/jingle-toggle") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      userId?: string;
      enabled?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    const userId = body.userId?.trim() ?? "";
    if (!guildId || !userId) {
      sendJson(res, 400, { error: "guildId and userId are required" });
      return true;
    }
    if (body.enabled === false) {
      const ok = disableUserVcJingle(guildId, userId);
      sendJson(res, 200, { ok, enabled: false });
      return true;
    }
    const cur = getGuildUserVcJingle(guildId, userId);
    if (!cur) {
      sendJson(res, 404, { error: "jingle entry not found" });
      return true;
    }
    setGuildUserVcJingle({ ...cur, enabled: true, updatedAt: Date.now() });
    sendJson(res, 200, { ok: true, enabled: true });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/leave-guild") {
    const body = (await readJsonBody(req)) as { guildId?: string };
    const guildId = body.guildId?.trim();
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (!options.onLeaveGuild) {
      sendJson(res, 501, {
        error: "Bot が起動していないためサーバーから脱退できません",
      });
      return true;
    }
    try {
      const result = await options.onLeaveGuild(guildId);
      sendJson(res, 200, {
        ok: true,
        guildId: result.guildId,
        guildName: result.guildName,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "サーバー脱退に失敗しました";
      sendJson(res, 500, { error: message });
    }
    return true;
  }

  return false;
}
