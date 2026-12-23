import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import v8 from "node:v8";
import { ApplicationCommandOptionType } from "discord.js";
import { getRegisteredSlashCommands } from "../../commands/index.js";
import { config } from "../../config.js";
import { getRecentActivityEvents } from "../../discord/activityFeed.js";
import {
  getAntiRaidDashboardSnapshot,
  updateAntiRaidGuildConfig,
} from "../../discord/antiRaidDefense.js";
import {
  getAnomalyStats,
  updateAnomalyAlertConfig,
} from "../../discord/anomalyNotifier.js";
import {
  discardAutoHealBranch,
  getAutoHealSnapshot,
  mergeAutoHealBranch,
  updateAutoHealConfig,
} from "../../discord/autoHealCommitter.js";
import {
  getLastBackupHealthCheck,
  getRemoteBackupConfig,
  runBackupHealthCheck,
  updateRemoteBackupConfig,
} from "../../discord/backupExporter.js";
import {
  addGameServer,
  type GameServerKind,
  getGameServerSnapshot,
  refreshGameServerStatus,
  removeGameServer,
  sendGameServerCommand,
  startGameServer,
  stopGameServer,
} from "../../discord/gameServerManager.js";
import { generateWithRetry } from "../../gemini/core.js";
import { getHostResourceStatus, updateHostResourceAlertConfig } from "../../discord/hostResourceMonitor.js";
import {
  cleanupAnnouncementAttachments,
  getAnnouncementImageMimeType,
  resolveAnnouncementAttachmentPath,
  resolveAnnouncementTargetChannels,
  sanitizeAnnouncementAttachments,
  saveAnnouncementUploadedFile,
} from "../../discord/scheduledAnnouncements.js";
import {
  addNetMonitorTarget,
  checkNetMonitorById,
  getNetworkMonitorSnapshot,
  type NetMonitorType,
  removeNetMonitorTarget,
  toggleNetMonitorTarget,
} from "../../discord/networkMonitor.js";
import {
  getMaintenanceModeState,
  setMaintenanceModeState,
} from "../../discord/maintenanceMode.js";
import {
  addCameraSource,
  type CameraSourceKind,
  captureCameraSnapshot,
  getCameraSourceById,
  listCameraSourcesPublic,
  removeCameraSource,
} from "../../discord/cameraSnapshot.js";
import {
  getMorningBriefingConfig,
  updateMorningBriefingConfig,
} from "../../discord/morningBriefing.js";
import {
  cancelPendingPowerAction,
  getPowerManagerSnapshot,
  isValidPowerAction,
  scheduleOneShotPowerAction,
  updateDailyPowerSchedule,
} from "../../discord/powerManager.js";
import { getProcessAndPortSnapshot } from "../../discord/processPortViewer.js";
import {
  getSpeedTestSnapshot,
  runSpeedTestNow,
  updateSpeedTestConfig,
} from "../../discord/speedTestMonitor.js";
import {
  getMaintenanceState,
  isValidMaintenanceAction,
  runMaintenanceAction,
} from "../../discord/remoteMaintenance.js";
import { externalApiBreaker } from "../../discord/circuitBreaker.js";
import {
  maskWebhookUrl,
  sendExternalWebhookTest,
} from "../../discord/externalWebhookHub.js";
import { runInMemoryCleanup } from "../../discord/memoryCleanup.js";
import {
  getRegisteredSchedulers,
  runSchedulerNow,
} from "../../discord/schedulerRegistry.js";
import {
  type LogFilterLevel,
  listLogFiles,
  readRecentLogLines,
  summarizeRecentErrors,
} from "../../logger.js";
import {
  getBackupMaxGenerations,
  getErrorSummaryResetAt,
  isGuildSplitPersistenceEnabled,
  MAX_BACKUP_GENERATIONS_LIMIT,
  MIN_BACKUP_GENERATIONS,
  restoreStateFromParsed,
  STATE_BACKUP_DIR,
  STATE_FILE_PATH,
  setBackupMaxGenerations,
  setErrorSummaryResetAt,
} from "../../state/persistence.js";
import {
  getSqliteBackendStatus,
  migrateJsonStateToSqlite,
} from "../../state/sqliteBackend.js";
import type {
  PersistedState,
  PresenceActivityKind,
  ScheduledAnnouncementEmbed,
} from "../../state/types.js";
import {
  flushPersistStateSync,
  getAllCommandUsageDaily,
  getAllCommandUsageTotal,
  getAllDailyUsage,
  getAllGuildEvents,
  getAllMonthlyUsage,
  getAllPostedAnnouncements,
  getBotPresenceConfig,
  getDashboardChatSettingsSnapshot,
  getDashboardCommunityPostsSnapshot,
  getDashboardModerationSnapshot,
  getEphemeralAutoDeleteSeconds,
  getGeminiBillingConfig,
  getGuildBirthdays,
  getGuildKeywordTriggers,
  getPostedAnnouncement,
  removeAnnouncementDraft,
  removePostedAnnouncement,
  saveAnnouncementDraft,
  savePostedAnnouncement,
  saveScheduledAnnouncement,
  setBotPresenceConfig,
  getAllExternalWebhooks,
  getExternalWebhook,
  removeExternalWebhook,
  upsertExternalWebhook,
  type ExternalWebhookEventKind,
  type ExternalWebhookFormat,
  setEphemeralAutoDeleteSeconds,
} from "../../state.js";
import { listStateBackups } from "../../statePersistence.js";
import { estimateCounterCostUsd } from "../../discord/usage.js";
import {
  detectTailscaleHttpsInfo,
  detectTailscaleIpv4s,
  formatLocalDateKey,
  readJsonBody,
  sendJson,
  USD_TO_JPY,
} from "./http.js";
import { monitorLastCheckMap } from "./monitorsTasks.js";
import type { DashboardClientStats, DashboardRouteContext } from "./types.js";
import { checkDashboardUpdates } from "./updateChecker.js";

export function buildEnvChecklist() {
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
      key: "YOUTUBE_API_KEY",
      label: "YouTube Data API v3 キー",
      required: false,
      secret: true,
      configured: Boolean(config.youtubeApiKey),
      displayValue: maskSecret(Boolean(config.youtubeApiKey)),
      hint: "設定すると /monitor watch の YouTube 監視で公式 Data API v3 (1 unit/回) を使い HTTP 503 を回避",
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

export interface CommandTrendItem {
  feature: string;
  current7d: number;
  previous7d: number;
  delta: number;
  growthPercent: number | null;
  status: "new" | "rising" | "falling" | "steady";
}

export interface CommandTrendsSummary {
  totalCurrent7d: number;
  totalPrevious7d: number;
  overallDelta: number;
  overallGrowthPercent: number | null;
  dailySeries14d: Array<{ date: string; count: number }>;
  risingTop: CommandTrendItem[];
  fallingTop: CommandTrendItem[];
  allTrends: CommandTrendItem[];
}

export function buildCommandTrends(
  perDayMerged: Map<string, Map<string, number>>,
  now: Date = new Date(),
): CommandTrendsSummary {
  const current7Keys = new Set<string>();
  const previous7Keys = new Set<string>();
  const dailySeries14d: Array<{ date: string; count: number }> = [];

  for (let i = 13; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = formatLocalDateKey(d);
    if (i < 7) current7Keys.add(key);
    else previous7Keys.add(key);

    const dayMap = perDayMerged.get(key);
    let daySum = 0;
    if (dayMap) {
      for (const cnt of dayMap.values()) {
        if (cnt > 0) daySum += cnt;
      }
    }
    dailySeries14d.push({ date: key, count: daySum });
  }

  const featureCur = new Map<string, number>();
  const featurePrev = new Map<string, number>();
  let totalCurrent7d = 0;
  let totalPrevious7d = 0;

  for (const key of current7Keys) {
    const dayMap = perDayMerged.get(key);
    if (!dayMap) continue;
    for (const [feat, cnt] of dayMap.entries()) {
      if (cnt <= 0) continue;
      featureCur.set(feat, (featureCur.get(feat) ?? 0) + cnt);
      totalCurrent7d += cnt;
    }
  }
  for (const key of previous7Keys) {
    const dayMap = perDayMerged.get(key);
    if (!dayMap) continue;
    for (const [feat, cnt] of dayMap.entries()) {
      if (cnt <= 0) continue;
      featurePrev.set(feat, (featurePrev.get(feat) ?? 0) + cnt);
      totalPrevious7d += cnt;
    }
  }

  const allFeatures = new Set<string>([
    ...featureCur.keys(),
    ...featurePrev.keys(),
  ]);
  const allTrends: CommandTrendItem[] = [];
  for (const feature of allFeatures) {
    const current7d = featureCur.get(feature) ?? 0;
    const previous7d = featurePrev.get(feature) ?? 0;
    const delta = current7d - previous7d;
    const growthPercent =
      previous7d > 0 ? Math.round((delta / previous7d) * 1000) / 10 : null;
    const status: CommandTrendItem["status"] =
      previous7d === 0 && current7d > 0
        ? "new"
        : delta > 0
          ? "rising"
          : delta < 0
            ? "falling"
            : "steady";
    allTrends.push({
      feature,
      current7d,
      previous7d,
      delta,
      growthPercent,
      status,
    });
  }

  const risingTop = allTrends
    .filter((t) => t.delta > 0)
    .sort((a, b) => b.delta - a.delta || b.current7d - a.current7d)
    .slice(0, 5);
  const fallingTop = allTrends
    .filter((t) => t.delta < 0)
    .sort((a, b) => a.delta - b.delta || b.previous7d - a.previous7d)
    .slice(0, 5);

  const overallDelta = totalCurrent7d - totalPrevious7d;
  const overallGrowthPercent =
    totalPrevious7d > 0
      ? Math.round((overallDelta / totalPrevious7d) * 1000) / 10
      : null;

  return {
    totalCurrent7d,
    totalPrevious7d,
    overallDelta,
    overallGrowthPercent,
    dailySeries14d,
    risingTop,
    fallingTop,
    allTrends: allTrends.sort(
      (a, b) =>
        Math.abs(b.delta) - Math.abs(a.delta) || b.current7d - a.current7d,
    ),
  };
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

  // 日別コマンド実行記録と Gemini 使用量 byFeature をマージ（スラッシュコマンド "/" のみ対象・同日同コマンドは max で二重計上防止）
  const perDayMerged = new Map<string, Map<string, number>>();
  for (const [dateKey, counts] of getAllCommandUsageDaily()) {
    if (!validDateKeys.has(dateKey)) continue;
    const dayMap = perDayMerged.get(dateKey) ?? new Map<string, number>();
    for (const [feat, cnt] of Object.entries(counts)) {
      if (!feat.startsWith("/")) continue;
      dayMap.set(feat, Math.max(dayMap.get(feat) ?? 0, cnt));
    }
    perDayMerged.set(dateKey, dayMap);
  }
  for (const [dateKey, bucket] of getAllDailyUsage()) {
    if (!validDateKeys.has(dateKey)) continue;
    const dayMap = perDayMerged.get(dateKey) ?? new Map<string, number>();
    for (const [feat, counter] of Object.entries(bucket.byFeature ?? {})) {
      if (!feat.startsWith("/")) continue;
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
    .sort(
      (a, b) =>
        b.count - a.count || b.lastUsedDate.localeCompare(a.lastUsedDate),
    )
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

  // 累計（全期間）集計: スラッシュコマンド "/" のみ対象（永続化累計 + 全月別 byFeature + 30日集計の最大値で二重計上を防ぎつつ網羅）
  const lastUsedAllTime = new Map<string, string>();
  for (const [dateKey, counts] of getAllCommandUsageDaily()) {
    for (const [feat, cnt] of Object.entries(counts)) {
      if (cnt <= 0 || !feat.startsWith("/")) continue;
      const prev = lastUsedAllTime.get(feat);
      if (!prev || dateKey > prev) lastUsedAllTime.set(feat, dateKey);
    }
  }
  for (const [dateKey, bucket] of getAllDailyUsage()) {
    for (const [feat, counter] of Object.entries(bucket.byFeature ?? {})) {
      if (counter.requests <= 0 || !feat.startsWith("/")) continue;
      const prev = lastUsedAllTime.get(feat);
      if (!prev || dateKey > prev) lastUsedAllTime.set(feat, dateKey);
    }
  }
  const monthlyFeatureSum = new Map<string, number>();
  for (const [monthKey, bucket] of getAllMonthlyUsage()) {
    for (const [feat, counter] of Object.entries(bucket.byFeature ?? {})) {
      if (counter.requests <= 0 || !feat.startsWith("/")) continue;
      monthlyFeatureSum.set(
        feat,
        (monthlyFeatureSum.get(feat) ?? 0) + counter.requests,
      );
      if (!lastUsedAllTime.has(feat)) {
        lastUsedAllTime.set(feat, monthKey);
      }
    }
  }

  const totalCmdMap = getAllCommandUsageTotal();
  const allTimeCounts = new Map<string, number>();
  const allKeys = new Set<string>([
    ...Object.keys(totalCmdMap).filter((k) => k.startsWith("/")),
    ...monthlyFeatureSum.keys(),
    ...agg.keys(),
  ]);
  let totalExecutionsAllTime = 0;
  for (const feat of allKeys) {
    const cnt = Math.max(
      totalCmdMap[feat] ?? 0,
      monthlyFeatureSum.get(feat) ?? 0,
      agg.get(feat)?.count ?? 0,
    );
    if (cnt <= 0) continue;
    allTimeCounts.set(feat, cnt);
    totalExecutionsAllTime += cnt;
  }

  const rankingAllTime = [...allTimeCounts.entries()]
    .map(([feature, count]) => ({
      feature,
      count,
      sharePercent:
        totalExecutionsAllTime > 0
          ? Math.round((count / totalExecutionsAllTime) * 100)
          : 0,
      lastUsedDate: lastUsedAllTime.get(feature) ?? "-",
    }))
    .sort(
      (a, b) =>
        b.count - a.count || b.lastUsedDate.localeCompare(a.lastUsedDate),
    )
    .slice(0, 30);

  const usedSlashAllTimeSet = new Set(
    [...allTimeCounts.keys()]
      .filter((k) => k.startsWith("/"))
      .map((k) => k.slice(1).toLowerCase()),
  );
  const unusedAllTime = registered
    .filter((c) => !usedSlashAllTimeSet.has(c.name.toLowerCase()))
    .map((c) => ({
      name: c.name,
      description: c.description,
      subcommandCount: c.subcommands.length,
    }));

  const unused30dDetailed = unused30d.map((u) => {
    const slashKey = `/${u.name}`;
    const lastUsed = lastUsedAllTime.get(slashKey) ?? null;
    const neverUsed = !usedSlashAllTimeSet.has(u.name.toLowerCase());
    return {
      ...u,
      lastUsedDate: lastUsed,
      neverUsed,
    };
  });
  const dormantCount = unused30dDetailed.filter((u) => !u.neverUsed).length;
  const neverUsedCount = unusedAllTime.length;
  const activeCommandCount = registered.length - unused30d.length;
  const activeCommandCountAllTime = registered.length - unusedAllTime.length;
  const coveragePercent30d =
    registered.length > 0
      ? Math.round((activeCommandCount / registered.length) * 1000) / 10
      : 0;
  const coveragePercentAllTime =
    registered.length > 0
      ? Math.round((activeCommandCountAllTime / registered.length) * 1000) / 10
      : 0;
  const trends = buildCommandTrends(perDayMerged, today);

  return {
    windowDays,
    totalExecutions30d,
    totalExecutionsAllTime,
    totalRegisteredCommands: registered.length,
    activeCommandCount,
    activeCommandCountAllTime,
    coveragePercent30d,
    coveragePercentAllTime,
    dormantCount,
    neverUsedCount,
    ranking,
    rankingAllTime,
    unused30d: unused30dDetailed,
    unusedAllTime,
    trends,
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

const STATE_SECTION_LABELS: Record<string, string> = {
  usageDaily: "📊 API 日別使用量",
  usageMonthly: "📊 API 月別使用量",
  commandUsageDaily: "📚 コマンド日別実行履歴",
  commandUsageTotal: "📚 コマンド累計実行数",
  usageNotifies: "🔔 使用量定期通知設定",
  usageBudget: "💴 月間予算設定",
  geminiBilling: "💳 Gemini API 課金制御",
  guildActivityDaily: "📈 サーバー日別発言統計",
  guildCoins: "🪙 コイン・ガチャ図鑑",
  guildUserXp: "⭐ XP・レベル",
  guildRankConfigs: "🎖️ ランク報酬設定",
  guildPets: "🐾 ペット状態",
  guildPetHallOfFame: "🏛️ ペット殿堂入り",
  memories: "🧠 チャンネル記憶メモ",
  personas: "🎭 チャンネル別ペルソナ",
  models: "🤖 チャンネル別モデル",
  thinkingLevels: "💭 思考レベル設定",
  chatThreads: "🧵 専用チャットスレッド",
  mutedChannels: "🔕 ミュートチャンネル",
  adminGuardGuilds: "🛡️ 管理者ガード",
  translateBridges: "🌐 翻訳ブリッジ",
  reminders: "⏰ リマインダー",
  digests: "📰 デイリーダイジェスト",
  scheduledAnnouncements: "📢 予約アナウンス",
  watchSubscriptions: "🎬 YouTube/Twitch 監視",
  githubWatches: "🐙 GitHub 監視",
  rssSubscriptions: "📰 RSS 購読",
  steamWatches: "🎮 Steam セール監視",
  weatherAlerts: "🌤️ 天気アラート",
  priceAlerts: "💹 価格アラート",
  quakeAlerts: "🌋 地震速報",
  trainAlerts: "🚃 電車遅延アラート",
  guildQuotes: "⭐ 名言集",
  guildQuoteConfigs: "⭐ 名言しきい値設定",
  guildSuggestions: "📮 意見箱投稿",
  guildSuggestConfigs: "📮 意見箱設定",
  guildEvents: "📅 イベント",
  schedulePolls: "📆 日程調整投票",
  guildBirthdays: "🎂 誕生日一覧",
  guildBirthdayConfigs: "🎂 誕生日お祝い設定",
  countdowns: "⏳ カウントダウン",
  guildRecapConfigs: "📰 月間ハイライト新聞",
  guildAuditLogs: "🪵 監査ログ設定",
  guildAutoMods: "🤖 AutoMod 設定",
  guildTempVcs: "🔊 TempVC 設定",
  tempVcChannels: "🔊 一時VC一覧",
  guildTicketConfigs: "🎫 チケット設定",
  stickyMessages: "📌 固定メッセージ",
  guildWelcomes: "👋 ウェルカム設定",
  botPresence: "🎮 Bot ステータス設定",
  ogiriStats: "🎭 大喜利戦績",
  ogiriHallOfFame: "🎭 大喜利殿堂入り",
  rankingStats: "🏆 ランキング戦績",
  synchroStats: "🤝 シンクロ戦績",
  dailyFortunes: "⛩️ おみくじ履歴",
};

function buildStateStorageBreakdown(backupsTotalKb: number) {
  let totalBytes = 0;
  let parsed: Record<string, unknown> = {};
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const raw = fs.readFileSync(STATE_FILE_PATH, "utf8");
      totalBytes = Buffer.byteLength(raw, "utf8");
      const json = JSON.parse(raw) as unknown;
      if (json && typeof json === "object" && !Array.isArray(json)) {
        parsed = json as Record<string, unknown>;
      }
    }
  } catch {
    // ignore parse error and return empty breakdown
  }

  const rawEntries = Object.entries(parsed).map(([key, value]) => {
    const bytes = Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
    const entryCount = Array.isArray(value)
      ? value.length
      : value && typeof value === "object"
        ? Object.keys(value as Record<string, unknown>).length
        : 1;
    return { key, bytes, entryCount };
  });

  const sumSectionBytes = rawEntries.reduce((s, e) => s + e.bytes, 0);
  const denom = Math.max(1, sumSectionBytes, totalBytes);
  const sections = rawEntries
    .map((e) => {
      const sizeKb = Number((e.bytes / 1024).toFixed(2));
      const sharePercent = Math.round((e.bytes / denom) * 1000) / 10;
      return {
        key: e.key,
        label: STATE_SECTION_LABELS[e.key] ?? e.key,
        bytes: e.bytes,
        sizeKb,
        sharePercent,
        entryCount: e.entryCount,
        isHeavy: e.bytes >= 100 * 1024 || sharePercent >= 35,
      };
    })
    .sort((a, b) => b.bytes - a.bytes);

  const totalKb = Number((totalBytes / 1024).toFixed(1));
  const warningLevel: "ok" | "warn" | "high" =
    totalBytes >= 5 * 1024 * 1024
      ? "high"
      : totalBytes >= 1024 * 1024
        ? "warn"
        : "ok";

  return {
    totalBytes,
    totalKb,
    backupsTotalKb: Number(backupsTotalKb.toFixed(1)),
    sectionCount: sections.length,
    warningLevel,
    sections,
  };
}

export interface StateBackupSectionDiff {
  key: string;
  label: string;
  currentCount: number;
  backupCount: number;
  delta: number;
  currentKb: number;
  backupKb: number;
}

export interface StateBackupDiffResult {
  currentTotalKb: number;
  backupTotalKb: number;
  changedCount: number;
  unchangedCount: number;
  addedSections: number;
  removedSections: number;
  sections: StateBackupSectionDiff[];
}

function measureStateValue(value: unknown): { count: number; kb: number } {
  if (value === undefined || value === null) return { count: 0, kb: 0 };
  const bytes = Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
  const count = Array.isArray(value)
    ? value.length
    : typeof value === "object"
      ? Object.keys(value as Record<string, unknown>).length
      : 1;
  return { count, kb: Number((bytes / 1024).toFixed(1)) };
}

export function computeStateBackupDiff(
  currentObj: Record<string, unknown>,
  backupObj: Record<string, unknown>,
): StateBackupDiffResult {
  const keys = new Set<string>([
    ...Object.keys(currentObj),
    ...Object.keys(backupObj),
  ]);
  const sections: StateBackupSectionDiff[] = [];
  let changedCount = 0;
  let unchangedCount = 0;
  let addedSections = 0;
  let removedSections = 0;

  for (const key of keys) {
    const cur = measureStateValue(currentObj[key]);
    const bak = measureStateValue(backupObj[key]);
    const delta = bak.count - cur.count;
    const isChanged = delta !== 0 || cur.kb !== bak.kb;
    if (isChanged) {
      changedCount += 1;
      if (delta > 0) addedSections += 1;
      else if (delta < 0) removedSections += 1;
    } else {
      unchangedCount += 1;
    }
    sections.push({
      key,
      label: STATE_SECTION_LABELS[key] ?? key,
      currentCount: cur.count,
      backupCount: bak.count,
      delta,
      currentKb: cur.kb,
      backupKb: bak.kb,
    });
  }

  sections.sort((a, b) => {
    const aCh = a.delta !== 0 || a.currentKb !== a.backupKb ? 1 : 0;
    const bCh = b.delta !== 0 || b.currentKb !== b.backupKb ? 1 : 0;
    if (bCh !== aCh) return bCh - aCh;
    if (Math.abs(b.delta) !== Math.abs(a.delta)) {
      return Math.abs(b.delta) - Math.abs(a.delta);
    }
    return b.backupKb - a.backupKb;
  });

  const currentTotalKb = Number(
    (Buffer.byteLength(JSON.stringify(currentObj), "utf8") / 1024).toFixed(1),
  );
  const backupTotalKb = Number(
    (Buffer.byteLength(JSON.stringify(backupObj), "utf8") / 1024).toFixed(1),
  );

  return {
    currentTotalKb,
    backupTotalKb,
    changedCount,
    unchangedCount,
    addedSections,
    removedSections,
    sections,
  };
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
  const backupsTotalKb = backups.reduce((s, b) => s + b.sizeKb, 0);
  const storage = buildStateStorageBreakdown(backupsTotalKb);
  const stateSizeKb = storage.totalKb;

  const tailscaleIps = detectTailscaleIpv4s();
  const tailscaleHttps = detectTailscaleHttpsInfo();
  const port = config.dashboardPort ?? 3456;
  const host = config.dashboardHost;
  const tailscaleUrls = tailscaleIps.map((ip) => `http://${ip}:${port}`);

  return {
    stateSizeKb,
    backupMaxGenerations: getBackupMaxGenerations(),
    backups,
    storage,
    presence: getBotPresenceConfig(),
    ephemeralAutoDeleteSec: getEphemeralAutoDeleteSeconds(),
    networkAccess: {
      host,
      port,
      tokenEnabled: Boolean(config.dashboardToken),
      tailscaleIps,
      tailscaleUrls,
      tailscaleDnsName: tailscaleHttps.dnsName,
      tailscaleHttpsUrl: tailscaleHttps.httpsUrl,
      tailscaleFunnelActive: tailscaleHttps.funnelActive,
      tailscaleServeActive: tailscaleHttps.serveActive,
      tailscaleServeCmd: `tailscale serve --bg http://127.0.0.1:${port}`,
      tailscaleFunnelCmd: `tailscale funnel --bg http://127.0.0.1:${port}`,
    },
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
  fs.mkdirSync(STATE_BACKUP_DIR, { recursive: true, mode: 0o700 });
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
  const fileName = `${prefix}-${stamp}.json`;
  const dest = path.join(STATE_BACKUP_DIR, fileName);
  if (fs.existsSync(STATE_FILE_PATH)) {
    fs.copyFileSync(STATE_FILE_PATH, dest);
  } else {
    fs.writeFileSync(dest, "{}", { encoding: "utf8", mode: 0o600 });
  }
  const sizeKb = Number((fs.statSync(dest).size / 1024).toFixed(1));
  return { fileName, sizeKb };
}

export interface GuildComparisonRow {
  guildId: string;
  guildName: string;
  monthlyRequests: number;
  monthlyTokens: number;
  monthlyCostJpy: number;
  activeUsers: number;
  configEnabled: number;
  configTotal: number;
  configCoveragePct: number;
  features: {
    guard: boolean;
    automod: boolean;
    audit: boolean;
    welcome: boolean;
    ticket: boolean;
    tempvc: boolean;
  };
  birthdays: number;
  triggers: number;
  events: number;
  suggestions: number;
  quotes: number;
  missingPermissions: number;
  aiDisabled: boolean;
}

export function buildGuildComparison(
  clientStats: DashboardClientStats,
): { month: string; guilds: GuildComparisonRow[] } {
  const guildNames = clientStats.guildNames ?? {};
  const permMap = new Map<string, number>();
  for (const p of clientStats.permissionChecks ?? []) {
    permMap.set(p.guildId, p.missing?.length ?? 0);
  }
  const chat = getDashboardChatSettingsSnapshot();
  const mod = getDashboardModerationSnapshot();
  const posts = getDashboardCommunityPostsSnapshot();
  const guardSet = new Set(chat.adminGuardGuildIds);
  const billing = getGeminiBillingConfig();
  const disabledGuilds = billing.disabledGuilds ?? {};

  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const curMonth = getAllMonthlyUsage().find(([m]) => m === monthKey)?.[1];

  const guildIds = new Set<string>([
    ...Object.keys(guildNames),
    ...(clientStats.permissionChecks ?? []).map((p) => p.guildId),
    ...Object.keys(curMonth?.byGuild ?? {}),
  ]);

  const eventsAll = getAllGuildEvents();
  const rows: GuildComparisonRow[] = [];

  for (const guildId of guildIds) {
    if (!guildId || guildId === "dm") continue;
    const gUsage = curMonth?.byGuild?.[guildId];
    const monthlyRequests = gUsage?.requests ?? 0;
    const monthlyTokens = gUsage?.totalTokens ?? 0;
    const monthlyCostJpy = gUsage
      ? Math.round(
          estimateCounterCostUsd(config.geminiModel, gUsage) * USD_TO_JPY,
        )
      : 0;
    const activeUsers =
      monthlyRequests > 0
        ? Math.min(monthlyRequests, Object.keys(curMonth?.byUser ?? {}).length)
        : 0;

    const features = {
      guard: guardSet.has(guildId),
      automod: Boolean(mod.autoMods[guildId]),
      audit: Boolean(mod.auditLogs[guildId]?.logChannelId),
      welcome: Boolean(mod.welcomes[guildId]?.channelId),
      ticket: Boolean(mod.ticketConfigs[guildId]),
      tempvc: Boolean(mod.tempVcs[guildId]?.lobbyChannelId),
    };
    const configEnabled = Object.values(features).filter(Boolean).length;
    const configTotal = 6;
    const configCoveragePct = Math.round((configEnabled / configTotal) * 100);

    rows.push({
      guildId,
      guildName: guildNames[guildId] ?? guildId,
      monthlyRequests,
      monthlyTokens,
      monthlyCostJpy,
      activeUsers,
      configEnabled,
      configTotal,
      configCoveragePct,
      features,
      birthdays: getGuildBirthdays(guildId).length,
      triggers: getGuildKeywordTriggers(guildId).length,
      events: eventsAll.filter((e) => e.guildId === guildId).length,
      suggestions: posts.suggestions.filter((s) => s.guildId === guildId).length,
      quotes: posts.quotes[guildId]?.length ?? 0,
      missingPermissions: permMap.get(guildId) ?? 0,
      aiDisabled: Boolean(!billing.enabled || disabledGuilds[guildId]),
    });
  }

  rows.sort(
    (a, b) =>
      b.monthlyRequests - a.monthlyRequests ||
      b.configCoveragePct - a.configCoveragePct ||
      a.guildName.localeCompare(b.guildName, "ja"),
  );

  return { month: monthKey, guilds: rows };
}

export async function handleOpsRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, options, clientStats, metricsHistory } = ctx;

  if (method === "GET" && url.pathname === "/api/overview") {
    const mem = process.memoryUsage();
    sendJson(res, 200, {
      pid: process.pid,
      nodeVersion: process.version,
      uptimeSec: Math.floor(process.uptime()),
      geminiBilling: getGeminiBillingConfig(),
      memoryMb: {
        rss: Number((mem.rss / 1024 / 1024).toFixed(1)),
        heapUsed: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
        heapTotal: Number((mem.heapTotal / 1024 / 1024).toFixed(1)),
        heapLimit: Number(
          (v8.getHeapStatistics().heap_size_limit / 1024 / 1024).toFixed(1),
        ),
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
      guildNames: clientStats.guildNames ?? {},
      guildComparison: buildGuildComparison(clientStats),
      postedAnnouncements: getAllPostedAnnouncements().slice(0, 30),
      auth: {
        role: ctx.authRole ?? "admin",
        label: ctx.authLabel ?? "管理者",
        sessionId: ctx.sessionId ?? null,
      },
      permissionChecks: clientStats.permissionChecks ?? [],
      channelPermissionChecks: clientStats.channelPermissionChecks ?? [],
      textChannels: clientStats.textChannels ?? [],
      voiceChannels: clientStats.voiceChannels ?? [],
      roles: clientStats.roles ?? [],
      recentActivities: getRecentActivityEvents(50),
      externalWebhooks: getAllExternalWebhooks().map((w) => ({
        id: w.id,
        name: w.name,
        maskedUrl: maskWebhookUrl(w.url),
        format: w.format,
        enabled: w.enabled,
        events: w.events,
        secretConfigured: Boolean(w.secret),
        createdAt: w.createdAt,
        lastSentAt: w.lastSentAt ?? null,
        lastStatus: w.lastStatus ?? null,
        lastError: w.lastError ?? null,
        sentCount: w.sentCount ?? 0,
        errorCount: w.errorCount ?? 0,
      })),
      metricsHistory,
      schedulers: getRegisteredSchedulers(),
      circuitBreakers: externalApiBreaker.getAllStatuses(),
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/commands/analytics") {
    sendJson(res, 200, buildCommandAnalyticsResponse());
    return true;
  }

  if (method === "GET" && url.pathname === "/api/commands") {
    sendJson(res, 200, buildCommandsResponse());
    return true;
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
    const errorSummary = summarizeRecentErrors({
      maxFiles: 7,
      topN: 5,
      sinceMs: getErrorSummaryResetAt(),
    });
    sendJson(res, 200, {
      files,
      ...result,
      errorSummary,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/logs/error-summary/reset") {
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      clear?: boolean;
    };
    const resetAt = setErrorSummaryResetAt(body.clear ? null : Date.now());
    sendJson(res, 200, { ok: true, resetAt });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops") {
    sendJson(res, 200, buildOpsResponse());
    return true;
  }

  if (
    method === "POST" &&
    url.pathname.startsWith("/api/ops/schedulers/") &&
    url.pathname.endsWith("/run")
  ) {
    const name = decodeURIComponent(
      url.pathname.slice("/api/ops/schedulers/".length, -"/run".length),
    );
    const result = await runSchedulerNow(name);
    if (!result) {
      sendJson(res, 404, { error: "Scheduler not found" });
      return true;
    }
    sendJson(res, 200, { name, ...result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/backup") {
    const created = createManualBackupNow();
    sendJson(res, 200, { ok: true, ...created });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/backup/config") {
    const body = (await readJsonBody(req)) as { maxGenerations?: number };
    const raw = Number(body.maxGenerations);
    if (
      !Number.isFinite(raw) ||
      raw < MIN_BACKUP_GENERATIONS ||
      raw > MAX_BACKUP_GENERATIONS_LIMIT
    ) {
      sendJson(res, 400, {
        error: `maxGenerations must be between ${MIN_BACKUP_GENERATIONS} and ${MAX_BACKUP_GENERATIONS_LIMIT}`,
      });
      return true;
    }
    const saved = setBackupMaxGenerations(raw);
    sendJson(res, 200, { ok: true, ...saved });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops/backup/diff") {
    const fileName = url.searchParams.get("file")?.trim() ?? "";
    if (!isSafeBackupFileName(fileName)) {
      sendJson(res, 400, { error: "Invalid backup filename" });
      return true;
    }
    const targetPath = path.join(STATE_BACKUP_DIR, fileName);
    if (!fs.existsSync(targetPath)) {
      sendJson(res, 404, { error: "Backup file not found" });
      return true;
    }
    let backupObj: Record<string, unknown>;
    try {
      const parsed = JSON.parse(fs.readFileSync(targetPath, "utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        sendJson(res, 400, { error: "Invalid backup JSON object" });
        return true;
      }
      backupObj = parsed as Record<string, unknown>;
    } catch {
      sendJson(res, 400, { error: "Failed to parse backup JSON" });
      return true;
    }

    flushPersistStateSync(true);
    let currentObj: Record<string, unknown> = {};
    try {
      if (fs.existsSync(STATE_FILE_PATH)) {
        const curParsed = JSON.parse(
          fs.readFileSync(STATE_FILE_PATH, "utf8"),
        ) as unknown;
        if (
          curParsed &&
          typeof curParsed === "object" &&
          !Array.isArray(curParsed)
        ) {
          currentObj = curParsed as Record<string, unknown>;
        }
      }
    } catch {
      // ignore
    }

    const diff = computeStateBackupDiff(currentObj, backupObj);
    sendJson(res, 200, { fileName, ...diff });
    return true;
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
        return true;
      }
      targetPath = path.join(STATE_BACKUP_DIR, rawFile);
      downloadName = rawFile;
    }
    if (!fs.existsSync(targetPath)) {
      sendJson(res, 404, { error: "Backup file not found" });
      return true;
    }
    const content = fs.readFileSync(targetPath, "utf8");
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${downloadName}"`,
      "Cache-Control": "no-store",
    });
    res.end(content);
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/backup/restore") {
    const body = (await readJsonBody(req)) as { fileName?: string };
    const fileName = body.fileName?.trim() ?? "";
    if (!isSafeBackupFileName(fileName)) {
      sendJson(res, 400, { error: "Invalid backup filename" });
      return true;
    }
    const targetPath = path.join(STATE_BACKUP_DIR, fileName);
    if (!fs.existsSync(targetPath)) {
      sendJson(res, 404, { error: "Backup file not found" });
      return true;
    }
    const raw = fs.readFileSync(targetPath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      sendJson(res, 400, { error: "Invalid JSON state object" });
      return true;
    }
    const preBackup = createManualBackupNow("state-pre-restore");
    restoreStateFromParsed(parsed as PersistedState);
    sendJson(res, 200, {
      ok: true,
      restoredFrom: fileName,
      preRestoreBackup: preBackup.fileName,
    });
    return true;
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
        return true;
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
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/cleanup") {
    const summary = runInMemoryCleanup();
    sendJson(res, 200, { ok: true, ...summary });
    return true;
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
      return true;
    }
    if (!options.onTriggerMonitorPoll) {
      sendJson(res, 501, { error: "Monitor poll trigger not configured" });
      return true;
    }
    const result = await options.onTriggerMonitorPoll(kind);
    monitorLastCheckMap.set(kind, {
      checkedAt: Date.now(),
      checked: result.checked,
      notified: result.notified,
      errors: result.errors,
    });
    sendJson(res, 200, { ok: true, kind, ...result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/poll-batch") {
    if (!options.onTriggerMonitorPoll) {
      sendJson(res, 501, { error: "Monitor poll trigger not configured" });
      return true;
    }
    const body = (await readJsonBody(req)) as { kinds?: unknown };
    const allowed = new Set(["watch", "github", "rss", "steam"]);
    const kinds = Array.isArray(body.kinds)
      ? ([
          ...new Set(
            body.kinds.filter(
              (k): k is "watch" | "github" | "rss" | "steam" =>
                typeof k === "string" && allowed.has(k),
            ),
          ),
        ] as Array<"watch" | "github" | "rss" | "steam">)
      : [];
    if (kinds.length === 0) {
      sendJson(res, 400, { error: "kinds array is required" });
      return true;
    }
    const results: Array<{
      kind: string;
      checked: number;
      notified: number;
      errors: number;
    }> = [];
    for (const k of kinds) {
      const r = await options.onTriggerMonitorPoll(k);
      monitorLastCheckMap.set(k, {
        checkedAt: Date.now(),
        checked: r.checked,
        notified: r.notified,
        errors: r.errors,
      });
      results.push({ kind: k, ...r });
    }
    sendJson(res, 200, { ok: true, results });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/resync-commands") {
    if (!options.onResyncCommands) {
      sendJson(res, 501, { error: "Command resync not configured" });
      return true;
    }
    const result = await options.onResyncCommands();
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops/updates") {
    const forceRefresh = url.searchParams.get("refresh") === "1";
    const info = await checkDashboardUpdates({ forceRefresh });
    sendJson(res, 200, info);
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops/reliability") {
    const sqlite = await getSqliteBackendStatus();
    sendJson(res, 200, {
      anomaly: getAnomalyStats(),
      remoteBackup: getRemoteBackupConfig(),
      backupHealth: getLastBackupHealthCheck(),
      sqlite,
      hostResources: getHostResourceStatus(),
      maintenance: getMaintenanceState(),
      networkMonitors: getNetworkMonitorSnapshot(),
      gameServers: getGameServerSnapshot(),
      antiRaid: getAntiRaidDashboardSnapshot(),
      maintenanceMode: getMaintenanceModeState(),
      speedTest: getSpeedTestSnapshot(),
      cameras: listCameraSourcesPublic(),
      morningBriefing: getMorningBriefingConfig(),
      power: getPowerManagerSnapshot(),
      autoHeal: getAutoHealSnapshot(),
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops/host-resources") {
    sendJson(res, 200, getHostResourceStatus());
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/host-resources/config") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      channelId?: string | null;
      notifyOwnerDm?: boolean;
      cpuThresholdPct?: number;
      memoryThresholdPct?: number;
      diskFreeMinGb?: number;
      diskUsedThresholdPct?: number;
      cooldownMinutes?: number;
      diskPath?: string;
    };
    const next = updateHostResourceAlertConfig(body);
    sendJson(res, 200, { ok: true, config: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/host-resources/test") {
    if (!options.onTestHostResourceAlert) {
      sendJson(res, 501, {
        error: "Host resource alert sender not configured",
      });
      return true;
    }
    const result = await options.onTestHostResourceAlert();
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/anomaly-alert/config") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      channelId?: string | null;
      notifyOwnerDm?: boolean;
      notifyOnStartup?: boolean;
      errorSpikeThreshold?: number;
      reconnectThreshold?: number;
    };
    const next = updateAnomalyAlertConfig(body);
    sendJson(res, 200, { ok: true, config: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/anomaly-alert/test") {
    if (!options.onTestAnomalyAlert) {
      sendJson(res, 501, { error: "Anomaly alert sender not configured" });
      return true;
    }
    const result = await options.onTestAnomalyAlert();
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/remote-backup/config") {
    const body = (await readJsonBody(req)) as {
      frequency?:
        | "off"
        | "daily"
        | "weekly"
        | "monthly"
        | "semiannual"
        | "yearly";
      channelId?: string | null;
      hourJst?: number;
      dayOfWeek?: number;
      dayOfMonth?: number;
      monthOfYear?: number;
    };
    const next = updateRemoteBackupConfig(body);
    sendJson(res, 200, { ok: true, config: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/remote-backup/send-now") {
    if (!options.onSendRemoteBackup) {
      sendJson(res, 501, { error: "Remote backup sender not configured" });
      return true;
    }
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      channelId?: string;
    };
    const chId =
      body.channelId?.trim() || getRemoteBackupConfig().channelId || "";
    if (!chId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    const resSend = await options.onSendRemoteBackup(chId);
    updateRemoteBackupConfig({ lastSentAt: Date.now() });
    sendJson(res, 200, { ok: true, ...resSend });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/remote-backup/verify") {
    const result = runBackupHealthCheck();
    sendJson(res, 200, { ok: true, result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/anti-raid/config") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      enabled?: boolean;
      burstMaxMessages?: number;
      burstWindowSec?: number;
      maxMentions?: number;
      blockPhishingUrls?: boolean;
      blockCrossChannelSpam?: boolean;
      timeoutMinutes?: number;
      alertChannelId?: string | null;
    };
    const guildId = body.guildId?.trim() || "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const next = updateAntiRaidGuildConfig(guildId, body);
    sendJson(res, 200, { ok: true, config: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/game-servers") {
    const body = (await readJsonBody(req)) as {
      name?: string;
      kind?: GameServerKind;
      workDir?: string;
      startCommand?: string;
      stopCommand?: string;
      host?: string;
      port?: number;
      rconPort?: number;
      rconPassword?: string;
    };
    try {
      const created = addGameServer({
        name: body.name || "",
        kind: body.kind,
        workDir: body.workDir || "",
        startCommand: body.startCommand || "",
        stopCommand: body.stopCommand,
        host: body.host,
        port: body.port,
        rconPort: body.rconPort,
        rconPassword: body.rconPassword,
      });
      sendJson(res, 200, { ok: true, id: created.id });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : "登録エラー",
      });
    }
    return true;
  }

  const gsMatch = url.pathname.match(
    /^\/api\/ops\/game-servers\/([^/]+)(?:\/(start|stop|status|rcon))?$/,
  );
  if (gsMatch) {
    const srvId = decodeURIComponent(gsMatch[1]);
    const act = gsMatch[2];
    try {
      if (method === "DELETE" && !act) {
        const ok = removeGameServer(srvId);
        sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "Not found" });
        return true;
      }
      if (method === "POST" && act === "start") {
        const r = startGameServer(srvId);
        sendJson(res, 200, { ok: true, ...r });
        return true;
      }
      if (method === "POST" && act === "stop") {
        const r = await stopGameServer(srvId);
        sendJson(res, 200, { ok: true, ...r });
        return true;
      }
      if (method === "POST" && act === "status") {
        const st = await refreshGameServerStatus(srvId);
        if (!st) {
          sendJson(res, 404, { error: "Not found" });
          return true;
        }
        sendJson(res, 200, { ok: true, status: st });
        return true;
      }
      if (method === "POST" && act === "rcon") {
        const body = (await readJsonBody(req)) as { command?: string };
        const r = await sendGameServerCommand(srvId, body.command || "");
        sendJson(res, 200, { ok: true, ...r });
        return true;
      }
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : "操作エラー",
      });
      return true;
    }
  }

  if (method === "POST" && url.pathname === "/api/ops/network-monitors") {
    const body = (await readJsonBody(req)) as {
      name?: string;
      type?: NetMonitorType;
      target?: string;
      channelId?: string | null;
      timeoutMs?: number;
    };
    try {
      const target = addNetMonitorTarget({
        name: body.name || "",
        type: (body.type || "http") as NetMonitorType,
        target: body.target || "",
        channelId: body.channelId ?? null,
        timeoutMs: body.timeoutMs,
      });
      const checked = await checkNetMonitorById(target.id, null);
      sendJson(res, 200, { ok: true, target: checked ?? target });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : "登録エラー",
      });
    }
    return true;
  }

  const netMatch = url.pathname.match(
    /^\/api\/ops\/network-monitors\/([^/]+)(?:\/(check))?$/,
  );
  if (netMatch) {
    const targetId = decodeURIComponent(netMatch[1]);
    const subAction = netMatch[2];
    if (method === "POST" && subAction === "check") {
      const checked = await checkNetMonitorById(targetId, null);
      if (!checked) {
        sendJson(res, 404, { error: "Target not found" });
        return true;
      }
      sendJson(res, 200, { ok: true, target: checked });
      return true;
    }
    if (method === "PATCH" && !subAction) {
      const body = (await readJsonBody(req)) as { enabled?: boolean };
      const updated = toggleNetMonitorTarget(targetId, Boolean(body.enabled));
      if (!updated) {
        sendJson(res, 404, { error: "Target not found" });
        return true;
      }
      sendJson(res, 200, { ok: true, target: updated });
      return true;
    }
    if (method === "DELETE" && !subAction) {
      const removed = removeNetMonitorTarget(targetId);
      if (!removed) {
        sendJson(res, 404, { error: "Target not found" });
        return true;
      }
      sendJson(res, 200, { ok: true });
      return true;
    }
  }

  if (method === "POST" && url.pathname === "/api/ops/vc/disconnect") {
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      guildId?: string;
    };
    const guildId = body.guildId?.trim() || undefined;
    if (!options.onLeaveVoiceChannel) {
      sendJson(res, 501, { error: "VC disconnect handler not configured" });
      return true;
    }
    const result = await options.onLeaveVoiceChannel(guildId);
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/auto-heal/config") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      channelId?: string | null;
      notifyOwnerDm?: boolean;
      maxDailyAttempts?: number;
      cooldownMinutes?: number;
      maxDiffLines?: number;
    };
    const next = updateAutoHealConfig(body);
    sendJson(res, 200, { ok: true, config: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/auto-heal/test") {
    if (!options.onTestAutoHealAlert) {
      sendJson(res, 501, { error: "Auto-heal notifier not configured" });
      return true;
    }
    const result = await options.onTestAutoHealAlert();
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/auto-heal/merge") {
    const body = (await readJsonBody(req)) as { branchName?: string };
    try {
      const r = await mergeAutoHealBranch(body.branchName || "");
      sendJson(res, 200, { ok: true, ...r });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : "マージエラー",
      });
    }
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/auto-heal/discard") {
    const body = (await readJsonBody(req)) as { branchName?: string };
    try {
      const r = await discardAutoHealBranch(body.branchName || "");
      sendJson(res, 200, { ok: true, ...r });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : "破棄エラー",
      });
    }
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops/processes-ports") {
    const forceRefresh = url.searchParams.get("refresh") === "1";
    const snapshot = await getProcessAndPortSnapshot({ forceRefresh });
    sendJson(res, 200, { ok: true, snapshot });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/power/schedule") {
    const body = (await readJsonBody(req)) as {
      action?: unknown;
      delayMinutes?: number;
    };
    if (!isValidPowerAction(body.action)) {
      sendJson(res, 400, { error: "action は sleep / shutdown / reboot のいずれかを指定してください" });
      return true;
    }
    const task = scheduleOneShotPowerAction({
      action: body.action,
      delayMinutes: Number(body.delayMinutes ?? 30),
      requestedBy: "dashboard",
    });
    sendJson(res, 200, { ok: true, pending: task });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/power/cancel") {
    const resCancel = cancelPendingPowerAction();
    sendJson(res, 200, { ok: true, ...resCancel });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/power/daily") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      action?: unknown;
      hourJst?: number;
      minuteJst?: number;
    };
    const next = updateDailyPowerSchedule({
      enabled: body.enabled,
      action: isValidPowerAction(body.action) ? body.action : undefined,
      hourJst: body.hourJst,
      minuteJst: body.minuteJst,
    });
    sendJson(res, 200, { ok: true, daily: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/morning-briefing/config") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      channelId?: string | null;
      guildId?: string | null;
      hourJst?: number;
      minuteJst?: number;
      cityPreset?: string;
      includeCalendar?: boolean;
      includePollenLaundry?: boolean;
    };
    const next = updateMorningBriefingConfig(body);
    sendJson(res, 200, { ok: true, config: next });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/ops/morning-briefing/send-now"
  ) {
    if (!options.onSendMorningBriefing) {
      sendJson(res, 501, { error: "Morning briefing sender not configured" });
      return true;
    }
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      channelId?: string;
    };
    try {
      const r = await options.onSendMorningBriefing(body.channelId);
      updateMorningBriefingConfig({ lastSentAt: Date.now() });
      sendJson(res, 200, { ok: true, ...r });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : "配信エラー",
      });
    }
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/cameras") {
    const body = (await readJsonBody(req)) as {
      name?: string;
      kind?: CameraSourceKind;
      url?: string;
    };
    try {
      const created = addCameraSource({
        name: body.name || "",
        kind: (body.kind || "desktop") as CameraSourceKind,
        url: body.url,
      });
      sendJson(res, 200, { ok: true, id: created.id });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : "登録エラー",
      });
    }
    return true;
  }

  const camMatch = url.pathname.match(
    /^\/api\/ops\/cameras\/([^/]+)(?:\/(snapshot|send-discord))?$/,
  );
  if (camMatch) {
    const camId = decodeURIComponent(camMatch[1]);
    const act = camMatch[2];
    if (method === "DELETE" && !act) {
      const ok = removeCameraSource(camId);
      sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "Not found" });
      return true;
    }
    if (method === "GET" && act === "snapshot") {
      const src = getCameraSourceById(camId);
      if (!src) {
        sendJson(res, 404, { error: "Not found" });
        return true;
      }
      try {
        const snap = await captureCameraSnapshot(src);
        res.writeHead(200, {
          "Content-Type": snap.contentType,
          "Cache-Control": "no-store",
        });
        res.end(snap.buffer);
      } catch (error) {
        sendJson(res, 500, {
          error: error instanceof Error ? error.message : "撮影エラー",
        });
      }
      return true;
    }
    if (method === "POST" && act === "send-discord") {
      if (!options.onSendCameraSnapshot) {
        sendJson(res, 501, { error: "Camera snapshot sender not configured" });
        return true;
      }
      const body = (await readJsonBody(req)) as { channelId?: string };
      const channelId = body.channelId?.trim() || "";
      if (!channelId) {
        sendJson(res, 400, { error: "channelId is required" });
        return true;
      }
      try {
        const r = await options.onSendCameraSnapshot({
          channelId,
          sourceId: camId,
        });
        sendJson(res, 200, { ok: true, ...r });
      } catch (error) {
        sendJson(res, 500, {
          error: error instanceof Error ? error.message : "送信エラー",
        });
      }
      return true;
    }
  }

  if (method === "POST" && url.pathname === "/api/ops/speed-test/config") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      intervalMinutes?: number;
      minDownloadMbps?: number;
      maxLatencyMs?: number;
      channelId?: string | null;
    };
    const next = updateSpeedTestConfig(body);
    sendJson(res, 200, { ok: true, config: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/speed-test/run") {
    try {
      const sample = await runSpeedTestNow(null);
      sendJson(res, 200, { ok: true, sample });
    } catch (error) {
      sendJson(res, 500, {
        error:
          error instanceof Error ? error.message : "スピードテスト計測エラー",
      });
    }
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/maintenance-mode") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      message?: string;
      allowAdmins?: boolean;
    };
    const next = setMaintenanceModeState(body);
    sendJson(res, 200, { ok: true, state: next });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/maintenance/run") {
    const body = (await readJsonBody(req)) as { action?: unknown };
    if (!isValidMaintenanceAction(body.action)) {
      sendJson(res, 400, { error: "Invalid maintenance action" });
      return true;
    }
    try {
      const record = await runMaintenanceAction(body.action);
      sendJson(res, record.ok ? 200 : 500, { ok: record.ok, record });
    } catch (error) {
      sendJson(res, 409, {
        error:
          error instanceof Error ? error.message : "メンテナンス実行エラー",
      });
    }
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/sqlite/migrate") {
    flushPersistStateSync();
    const resMig = await migrateJsonStateToSqlite();
    const status = await getSqliteBackendStatus();
    sendJson(res, 200, { ok: true, ...resMig, status });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/guilds/compare") {
    sendJson(res, 200, buildGuildComparison(clientStats));
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops/announcements/posted") {
    sendJson(res, 200, { items: getAllPostedAnnouncements() });
    return true;
  }

  if (
    method === "PATCH" &&
    url.pathname.startsWith("/api/ops/announcements/posted/")
  ) {
    if (!options.onEditAnnouncement) {
      sendJson(res, 501, { error: "Announcement editor is not configured" });
      return true;
    }
    const id = decodeURIComponent(
      url.pathname.slice("/api/ops/announcements/posted/".length),
    );
    const existing = getPostedAnnouncement(id);
    if (!existing) {
      sendJson(res, 404, { error: "Posted announcement not found" });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      message?: string;
      embed?: ScheduledAnnouncementEmbed;
    };
    const content = body.message?.trim() || undefined;
    const rawEmbed = body.embed;
    const cleanEmbed: ScheduledAnnouncementEmbed | undefined = rawEmbed
      ? {
          mode: rawEmbed.mode === "v2" ? "v2" : "embed",
          title: rawEmbed.title?.trim() || undefined,
          description: rawEmbed.description?.trim() || undefined,
          color: rawEmbed.color?.trim() || undefined,
          footer: rawEmbed.footer?.trim() || undefined,
          imageUrl: rawEmbed.imageUrl?.trim() || undefined,
          thumbnailUrl: rawEmbed.thumbnailUrl?.trim() || undefined,
          buttons: Array.isArray(rawEmbed.buttons)
            ? rawEmbed.buttons
                .filter(
                  (b) =>
                    b &&
                    typeof b.label === "string" &&
                    b.label.trim() &&
                    typeof b.url === "string" &&
                    /^https?:\/\//i.test(b.url.trim()),
                )
                .slice(0, 5)
                .map((b) => ({
                  label: b.label.trim().slice(0, 80),
                  url: b.url.trim(),
                }))
            : undefined,
        }
      : undefined;
    const hasEmbed = Boolean(
      cleanEmbed &&
        (cleanEmbed.title ||
          cleanEmbed.description ||
          cleanEmbed.footer ||
          cleanEmbed.imageUrl ||
          cleanEmbed.thumbnailUrl ||
          (cleanEmbed.buttons && cleanEmbed.buttons.length > 0)),
    );
    if (!content && !hasEmbed) {
      sendJson(res, 400, { error: "message or embed content is required" });
      return true;
    }
    await options.onEditAnnouncement({
      channelId: existing.channelId,
      messageId: existing.messageId,
      content: content?.slice(0, 1900),
      embed: hasEmbed ? cleanEmbed : undefined,
    });
    const updated = {
      ...existing,
      content: content?.slice(0, 1900),
      embed: hasEmbed ? cleanEmbed : undefined,
      updatedAt: Date.now(),
    };
    savePostedAnnouncement(updated);
    sendJson(res, 200, { ok: true, item: updated });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/ops/announcements/posted/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/ops/announcements/posted/".length),
    );
    const removed = removePostedAnnouncement(id);
    if (!removed) {
      sendJson(res, 404, { error: "Posted announcement not found" });
      return true;
    }
    sendJson(res, 200, { ok: true, id });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/announcements/drafts") {
    const body = (await readJsonBody(req)) as {
      id?: string;
      name?: string;
      channelId?: string;
      extraChannelIds?: string[];
      message?: string;
      embed?: ScheduledAnnouncementEmbed;
      remindBeforeMinutes?: number;
    };
    const content = body.message?.trim() || undefined;
    const rawEmbed = body.embed;
    const embed: ScheduledAnnouncementEmbed | undefined = rawEmbed
      ? {
          mode: rawEmbed.mode === "v2" ? "v2" : "embed",
          title: rawEmbed.title?.trim() || undefined,
          description: rawEmbed.description?.trim() || undefined,
          color: rawEmbed.color?.trim() || undefined,
          footer: rawEmbed.footer?.trim() || undefined,
          imageUrl: rawEmbed.imageUrl?.trim() || undefined,
          thumbnailUrl: rawEmbed.thumbnailUrl?.trim() || undefined,
          buttons: Array.isArray(rawEmbed.buttons)
            ? rawEmbed.buttons
                .filter(
                  (b) =>
                    b &&
                    typeof b.label === "string" &&
                    b.label.trim() &&
                    typeof b.url === "string" &&
                    /^https?:\/\//i.test(b.url.trim()),
                )
                .slice(0, 5)
                .map((b) => ({
                  label: b.label.trim().slice(0, 80),
                  url: b.url.trim(),
                }))
            : undefined,
        }
      : undefined;
    const hasEmbed = Boolean(
      embed &&
        (embed.title ||
          embed.description ||
          embed.footer ||
          embed.imageUrl ||
          embed.thumbnailUrl ||
          (embed.buttons && embed.buttons.length > 0)),
    );
    if (!content && !hasEmbed) {
      sendJson(res, 400, { error: "下書き保存する本文またはカード内容を入力してください" });
      return true;
    }
    const id =
      body.id?.trim() || `draft-${crypto.randomBytes(4).toString("hex")}`;
    const name =
      body.name?.trim().slice(0, 80) ||
      embed?.title?.slice(0, 60) ||
      content?.slice(0, 40) ||
      `下書き (${new Date().toLocaleString("ja-JP")})`;
    const remindRaw = Number(body.remindBeforeMinutes || 0);
    saveAnnouncementDraft({
      id,
      name,
      channelId: body.channelId?.trim() || undefined,
      extraChannelIds: Array.isArray(body.extraChannelIds)
        ? body.extraChannelIds.filter((c) => typeof c === "string" && c.trim()).slice(0, 9)
        : undefined,
      content: content?.slice(0, 1900),
      embed: hasEmbed ? embed : undefined,
      remindBeforeMinutes:
        Number.isFinite(remindRaw) && remindRaw > 0
          ? Math.min(1440, Math.round(remindRaw))
          : undefined,
      updatedAt: Date.now(),
    });
    sendJson(res, 200, { ok: true, id, name });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/ops/announcements/drafts/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/ops/announcements/drafts/".length),
    );
    const removed = removeAnnouncementDraft(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/announce/ai-rewrite") {
    try {
      const body = (await readJsonBody(req)) as {
        text?: string;
        tone?: string;
        mode?: "plain" | "v2" | "embed";
      };
      const sourceText = String(body.text || "").trim();
      if (!sourceText) {
        sendJson(res, 400, { error: "リライト元のメモ・本文を入力してください" });
        return true;
      }
      const toneMap: Record<string, string> = {
        polite: "丁寧で読みやすい公式お知らせ調（Discord Markdown の見出しや箇条書きを活用）",
        exciting: "ワクワク感があり参加したくなるイベント告知調（適度な絵文字と Discord Markdown を活用）",
        maintenance: "簡潔で誤解のないメンテナンス・障害案内調（日時・影響範囲・対応内容を明確化）",
        summary3: "要点を 3 行の箇条書きで簡潔にまとめたお知らせ",
      };
      const toneDesc = toneMap[String(body.tone || "polite")] ?? toneMap.polite;
      const wantCard = body.mode === "v2" || body.mode === "embed";
      const prompt = wantCard
        ? [
            `以下のメモをもとに、Discord 告知カード用のタイトルと本文を「${toneDesc}」で作成してください。`,
            '出力は JSON のみ（マークダウン枠なし）: {"title":"短い見出し(絵文字可)","body":"Discord Markdown形式の本文"}',
            "",
            sourceText.slice(0, 2000),
          ].join("\n")
        : [
            `以下のメモをもとに、Discord へそのまま投稿できる文章を「${toneDesc}」で作成してください。`,
            "余計な前置きや説明は省き、投稿本文のみを出力してください。",
            "",
            sourceText.slice(0, 2000),
          ].join("\n");
      const { text: rawText, usedModel } = await generateWithRetry(
        [{ role: "user", parts: [{ text: prompt }] }],
        {
          label: "dashboard:announce-rewrite",
          systemInstruction:
            "あなたは Discord コミュニティ運営の優秀な告知ライターです。事実を捏造せず、元のメモの内容を読みやすく魅力的に整えてください。",
        },
      );
      let title = "";
      let rewritten = rawText.trim();
      if (wantCard) {
        const m = rewritten.match(/\{[\s\S]*\}/);
        if (m) {
          try {
            const parsed = JSON.parse(m[0]) as { title?: string; body?: string };
            if (typeof parsed.title === "string") title = parsed.title.trim();
            if (typeof parsed.body === "string" && parsed.body.trim()) {
              rewritten = parsed.body.trim();
            }
          } catch {
            // fallback to plain text
          }
        }
      }
      sendJson(res, 200, { ok: true, title, text: rewritten, usedModel });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return true;
  }

  if (
    method === "POST" &&
    (url.pathname === "/api/ops/announce/upload-image" ||
      url.pathname === "/api/ops/announce/upload-file")
  ) {
    try {
      const body = (await readJsonBody(req, 35 * 1024 * 1024)) as {
        fileName?: string;
        mimeType?: string;
        dataBase64?: string;
      };
      const attachment = saveAnnouncementUploadedFile({
        fileName: body.fileName,
        mimeType: body.mimeType,
        dataBase64: String(body.dataBase64 || ""),
      });
      sendJson(res, 200, { ok: true, attachment });
    } catch (error) {
      sendJson(res, 400, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return true;
  }

  if (
    method === "GET" &&
    url.pathname.startsWith("/api/ops/announce/image/")
  ) {
    const storedName = decodeURIComponent(
      url.pathname.slice("/api/ops/announce/image/".length),
    );
    const absPath = resolveAnnouncementAttachmentPath(storedName);
    if (!absPath || !fs.existsSync(absPath)) {
      sendJson(res, 404, { error: "Image not found" });
      return true;
    }
    const buf = fs.readFileSync(absPath);
    res.writeHead(200, {
      "Content-Type": getAnnouncementImageMimeType(storedName),
      "Content-Length": buf.length,
      "Cache-Control": "private, max-age=3600",
    });
    res.end(buf);
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/ops/announce/image/")
  ) {
    const storedName = decodeURIComponent(
      url.pathname.slice("/api/ops/announce/image/".length),
    );
    const absPath = resolveAnnouncementAttachmentPath(storedName);
    if (absPath && fs.existsSync(absPath)) {
      try {
        fs.unlinkSync(absPath);
      } catch {
        // ignore
      }
    }
    sendJson(res, 200, { ok: true, storedName });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/announce") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      extraChannelIds?: string[];
      message?: string;
      embed?: ScheduledAnnouncementEmbed;
      attachments?: unknown;
      remindBeforeMinutes?: number;
      sendAt?: string | number | null;
    };
    const channelId = body.channelId?.trim();
    const targetChannelIds = channelId
      ? resolveAnnouncementTargetChannels(channelId, body.extraChannelIds)
      : [];
    const extraChannelIds =
      targetChannelIds.length > 1 ? targetChannelIds.slice(1) : undefined;
    const content = body.message?.trim() || undefined;
    const attachments = sanitizeAnnouncementAttachments(body.attachments);
    const rawEmbed = body.embed;
    const embed: ScheduledAnnouncementEmbed | undefined = rawEmbed
      ? {
          mode: rawEmbed.mode === "v2" ? "v2" : "embed",
          title: rawEmbed.title?.trim() || undefined,
          description: rawEmbed.description?.trim() || undefined,
          color: rawEmbed.color?.trim() || undefined,
          footer: rawEmbed.footer?.trim() || undefined,
          imageUrl: rawEmbed.imageUrl?.trim() || undefined,
          thumbnailUrl: rawEmbed.thumbnailUrl?.trim() || undefined,
          buttons: Array.isArray(rawEmbed.buttons)
            ? rawEmbed.buttons
                .filter(
                  (b) =>
                    b &&
                    typeof b.label === "string" &&
                    b.label.trim() &&
                    typeof b.url === "string" &&
                    /^https?:\/\//i.test(b.url.trim()),
                )
                .slice(0, 5)
                .map((b) => ({
                  label: b.label.trim().slice(0, 80),
                  url: b.url.trim(),
                }))
            : undefined,
        }
      : undefined;
    const hasEmbed = Boolean(
      embed &&
        (embed.title ||
          embed.description ||
          embed.footer ||
          embed.imageUrl ||
          embed.thumbnailUrl ||
          (embed.buttons && embed.buttons.length > 0) ||
          (embed.mode === "v2" && attachments && attachments.length > 0)),
    );
    if (!channelId || (!content && !hasEmbed && !attachments?.length)) {
      sendJson(res, 400, {
        error: "channelId and message, embed, or image attachments are required",
      });
      return true;
    }

    if (body.sendAt) {
      const ts =
        typeof body.sendAt === "number"
          ? body.sendAt
          : Date.parse(String(body.sendAt));
      if (!Number.isFinite(ts) || ts <= Date.now()) {
        sendJson(res, 400, {
          error: "sendAt must be a valid future date/time",
        });
        return true;
      }
      const remindRaw = Number(body.remindBeforeMinutes || 0);
      const remindBeforeMinutes =
        Number.isFinite(remindRaw) && remindRaw > 0
          ? Math.min(1440, Math.round(remindRaw))
          : undefined;
      const id = crypto.randomBytes(4).toString("hex");
      saveScheduledAnnouncement({
        id,
        channelId,
        extraChannelIds,
        sendAt: ts,
        content: content?.slice(0, 1900),
        embed: hasEmbed ? embed : undefined,
        attachments,
        remindBeforeMinutes,
        createdAt: Date.now(),
      });
      sendJson(res, 200, {
        ok: true,
        scheduled: true,
        id,
        sendAt: ts,
        channelCount: targetChannelIds.length,
        attachmentCount: attachments?.length ?? 0,
      });
      return true;
    }

    if (!options.onSendAnnouncement) {
      sendJson(res, 501, { error: "Announcement sender not configured" });
      return true;
    }
    let firstMessageId: string | undefined;
    let firstPostedId: string | undefined;
    let deliveredCount = 0;
    try {
      for (const targetChId of targetChannelIds) {
        const sendResult = await options.onSendAnnouncement({
          channelId: targetChId,
          content: content?.slice(0, 1900),
          embed: hasEmbed ? embed : undefined,
          attachments,
        });
        deliveredCount += 1;
        const messageId =
          sendResult && typeof sendResult.messageId === "string"
            ? sendResult.messageId
            : undefined;
        if (messageId) {
          const postedId = `post-${crypto.randomBytes(4).toString("hex")}`;
          savePostedAnnouncement({
            id: postedId,
            channelId: targetChId,
            messageId,
            content: content?.slice(0, 1900),
            embed: hasEmbed ? embed : undefined,
            postedAt: Date.now(),
          });
          if (!firstMessageId) {
            firstMessageId = messageId;
            firstPostedId = postedId;
          }
        }
      }
    } finally {
      cleanupAnnouncementAttachments(attachments);
    }
    sendJson(res, 200, {
      ok: true,
      scheduled: false,
      channelId,
      deliveredCount,
      messageId: firstMessageId,
      postedId: firstPostedId,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/role-panel") {
    if (!options.onPostRolePanel) {
      sendJson(res, 501, { error: "Role panel poster is not configured" });
      return true;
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
      return true;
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
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/verify-panel") {
    if (!options.onPostVerifyPanel) {
      sendJson(res, 501, { error: "Verify panel poster is not configured" });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      roleId?: string;
      title?: string;
      description?: string;
      challenge?: boolean;
    };
    const channelId = body.channelId?.trim();
    const roleId = body.roleId?.trim();
    if (!channelId || !roleId) {
      sendJson(res, 400, { error: "channelId and roleId are required" });
      return true;
    }
    const result = await options.onPostVerifyPanel({
      channelId,
      roleId,
      title: body.title?.trim().slice(0, 100) || undefined,
      description: body.description?.trim().slice(0, 1500) || undefined,
      challenge: Boolean(body.challenge),
    });
    sendJson(res, 200, {
      ok: true,
      channelId,
      roleId,
      messageId: result.messageId,
      roleName: result.roleName,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/ephemeral") {
    const body = (await readJsonBody(req)) as { seconds?: number };
    const saved = setEphemeralAutoDeleteSeconds(Number(body.seconds ?? 0));
    sendJson(res, 200, { ok: true, ephemeralAutoDeleteSec: saved });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ops/external-webhooks") {
    const webhooks = getAllExternalWebhooks().map((w) => ({
      id: w.id,
      name: w.name,
      maskedUrl: maskWebhookUrl(w.url),
      format: w.format,
      enabled: w.enabled,
      events: w.events,
      secretConfigured: Boolean(w.secret),
      createdAt: w.createdAt,
      lastSentAt: w.lastSentAt ?? null,
      lastStatus: w.lastStatus ?? null,
      lastError: w.lastError ?? null,
      sentCount: w.sentCount ?? 0,
      errorCount: w.errorCount ?? 0,
    }));
    sendJson(res, 200, { ok: true, webhooks });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ops/external-webhooks") {
    const body = (await readJsonBody(req)) as {
      name?: string;
      url?: string;
      format?: string;
      events?: string[];
      secret?: string;
      enabled?: boolean;
    };
    const name = body.name?.trim().slice(0, 80) || "";
    const rawUrl = body.url?.trim() || "";
    if (!name) {
      sendJson(res, 400, { error: "Webhook 名を入力してください" });
      return true;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      sendJson(res, 400, { error: "有効な Webhook URL (http/https) を入力してください" });
      return true;
    }
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      sendJson(res, 400, { error: "Webhook URL は http:// または https:// のみ対応しています" });
      return true;
    }
    const validFormats: ExternalWebhookFormat[] = ["generic", "slack", "discord"];
    const format: ExternalWebhookFormat = validFormats.includes(
      body.format as ExternalWebhookFormat,
    )
      ? (body.format as ExternalWebhookFormat)
      : "generic";
    const validEvents: ExternalWebhookEventKind[] = [
      "anomaly",
      "budget",
      "monitor",
      "error",
      "breaker",
    ];
    const events = Array.isArray(body.events)
      ? body.events.filter((e): e is ExternalWebhookEventKind =>
          validEvents.includes(e as ExternalWebhookEventKind),
        )
      : validEvents;
    const saved = upsertExternalWebhook({
      id: `ewh_${crypto.randomBytes(4).toString("hex")}`,
      name,
      url: parsedUrl.toString(),
      format,
      enabled: body.enabled !== false,
      events: events.length > 0 ? events : validEvents,
      secret: body.secret?.trim().slice(0, 128) || undefined,
      createdAt: Date.now(),
      sentCount: 0,
      errorCount: 0,
    });
    sendJson(res, 200, {
      ok: true,
      webhook: {
        id: saved.id,
        name: saved.name,
        maskedUrl: maskWebhookUrl(saved.url),
        format: saved.format,
        enabled: saved.enabled,
        events: saved.events,
        secretConfigured: Boolean(saved.secret),
      },
    });
    return true;
  }

  if (url.pathname.startsWith("/api/ops/external-webhooks/")) {
    const rest = url.pathname
      .slice("/api/ops/external-webhooks/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
    const targetId = rest[0] || "";
    if (!targetId) {
      sendJson(res, 400, { error: "Invalid webhook id" });
      return true;
    }

    if (method === "POST" && rest[1] === "test") {
      const result = await sendExternalWebhookTest(targetId);
      sendJson(res, result.notFound ? 404 : result.ok ? 200 : 502, result);
      return true;
    }

    if (method === "PATCH" && rest.length === 1) {
      const cur = getExternalWebhook(targetId);
      if (!cur) {
        sendJson(res, 404, { error: "Webhook が見つかりません" });
        return true;
      }
      const body = (await readJsonBody(req)) as { enabled?: boolean };
      const updated = upsertExternalWebhook({
        ...cur,
        enabled: typeof body.enabled === "boolean" ? body.enabled : !cur.enabled,
      });
      sendJson(res, 200, { ok: true, id: updated.id, enabled: updated.enabled });
      return true;
    }

    if (method === "DELETE" && rest.length === 1) {
      const removed = removeExternalWebhook(targetId);
      sendJson(res, removed ? 200 : 404, { ok: removed, id: targetId });
      return true;
    }
  }

  if (method === "POST" && url.pathname === "/api/circuit-breaker/reset") {
    const body = (await readJsonBody(req)) as { key?: string };
    externalApiBreaker.reset(body.key?.trim() || undefined);
    sendJson(res, 200, {
      ok: true,
      resetKey: body.key?.trim() || "all",
    });
    return true;
  }

  return false;
}
