import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ThinkingLevel, type Content, type Part } from "@google/genai";
import { config } from "./config.js";
import {
  ensureDailyBackup,
  readJsonStateWithRecovery,
  writeJsonAtomically,
} from "./statePersistence.js";
import { getCurrentUsageUser } from "./usageContext.js";

export function isRunningUnderNodeTest(
  env: NodeJS.ProcessEnv = process.env,
  execArgv: string[] = process.execArgv,
  argv: string[] = process.argv,
): boolean {
  return Boolean(
    env.NODE_TEST_CONTEXT ||
      execArgv.includes("--test") ||
      argv.includes("--test"),
  );
}

export function resolveStateDataDir(options?: {
  env?: NodeJS.ProcessEnv;
  execArgv?: string[];
  argv?: string[];
  cwd?: string;
  tmpDir?: string;
  pid?: number;
}): { dataDir: string; isTempTestDir: boolean } {
  const env = options?.env ?? process.env;
  const cwd = options?.cwd ?? process.cwd();
  const customDir = env.STATE_DATA_DIR?.trim();
  if (customDir) {
    return { dataDir: path.resolve(cwd, customDir), isTempTestDir: false };
  }
  if (
    isRunningUnderNodeTest(
      env,
      options?.execArgv ?? process.execArgv,
      options?.argv ?? process.argv,
    )
  ) {
    const tmpBase = options?.tmpDir ?? os.tmpdir();
    const pid = options?.pid ?? process.pid;
    return {
      dataDir: path.join(tmpBase, "discord-gemini-bot-test-state", String(pid)),
      isTempTestDir: true,
    };
  }
  return { dataDir: path.resolve(cwd, "data"), isTempTestDir: false };
}

const resolvedStateDir = resolveStateDataDir();
const STATE_FILE_PATH = path.join(resolvedStateDir.dataDir, "state.json");
const STATE_BACKUP_DIR = path.join(resolvedStateDir.dataDir, "backups");
const MAX_BACKUP_GENERATIONS = 7;

if (resolvedStateDir.isTempTestDir) {
  process.once("exit", () => {
    try {
      fs.rmSync(resolvedStateDir.dataDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors on exit
    }
  });
}

export function getStateFilePath(): string {
  return STATE_FILE_PATH;
}

export type ReminderRepeatType = "daily" | "weekly" | "monthly";

export interface ReminderEntry {
  id: string;
  channelId: string;
  userId: string;
  message: string;
  remindAt: number;
  repeat?: ReminderRepeatType;
  repeatDayOfMonth?: number;
}

export interface DigestConfig {
  channelId: string;
  time: string; // "HH:MM"
  topic: string;
  lastSentDate?: string; // "YYYY-MM-DD"
}

export interface MemoryEntry {
  id: string;
  text: string;
  addedBy: string;
  createdAt: number;
}

export interface RankingUserCareerStats {
  userId: string;
  name: string;
  gamesPlayed: number;
  wins: number;
  totalPoints: number;
  exactMatches: number;
  totalSlots: number;
  perfectCount: number;
  titles: {
    master: number;
    contrarian: number;
    sniper: number;
  };
}

export interface RankingGamePlayerOutcome {
  userId: string;
  name: string;
  totalPoints: number;
  exactMatches: number;
  totalSlots: number;
  perfectCount: number;
  isWinner: boolean;
  gotMaster: boolean;
  gotContrarian: boolean;
  gotSniper: boolean;
}

export interface OgiriUserCareerStats {
  userId: string;
  name: string;
  gamesPlayed: number;
  wins: number;
  mvpCount: number;
  roundsPlayed: number;
  totalScore: number;
  bestScore: number;
}

export interface OgiriHallOfFameEntry {
  author: string;
  userId: string;
  topic: string;
  answer: string;
  score: number;
  tsukkomi: string;
  judgeLabel: string;
  photoUrl?: string;
  createdAt: number;
}

export interface SynchroPairRecord {
  key: string;
  nameA: string;
  nameB: string;
  sharedRounds: number;
  matches: number;
}

export interface SynchroUserStats {
  userId: string;
  name: string;
  rounds: number;
  matchScoreSum: number;
  majorityHits: number;
}

export interface SynchroServerStats {
  gamesPlayed: number;
  totalRounds: number;
  totalSuccesses: number;
  bestStreak: number;
  users: Record<string, SynchroUserStats>;
  pairs: Record<string, SynchroPairRecord>;
}

export interface UsageCounter {
  requests: number;
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
}

export interface UsageUserCounter extends UsageCounter {
  name: string;
}

export interface UsageHealthStats {
  successCount: number;
  errorCount: number;
  fallbackCount: number;
  totalLatencyMs: number;
}

export interface UsageBucket extends UsageCounter {
  byModel: Record<string, UsageCounter>;
  byUser?: Record<string, UsageUserCounter>;
  byFeature?: Record<string, UsageCounter>;
  byGuild?: Record<string, UsageUserCounter>;
  byHour?: Record<string, number>;
  health?: UsageHealthStats;
}

export type UsageNotifyFrequency = "monthly" | "weekly" | "daily";
export type UsageNotifyTargetType = "channel" | "dm";

export type FortuneRank =
  | "超大吉"
  | "大吉"
  | "中吉"
  | "小吉"
  | "吉"
  | "末吉"
  | "凶"
  | "大凶";

export interface DailyFortuneEntry {
  dateKey: string; // "YYYY-MM-DD"
  rank: FortuneRank;
  headline: string;
  workOrStudy: string;
  socialOrLove: string;
  moneyOrLuck: string;
  luckyItem: string;
  luckyColor: string;
  advice: string;
}

export interface GuildQuoteEntry {
  id: string;
  messageId: string;
  channelId: string;
  authorId: string;
  authorName: string;
  content: string;
  messageUrl: string;
  stars: number;
  savedAt: number;
  imageUrl?: string;
}

export interface GuildQuoteConfig {
  threshold: number;
}

export type TranslateBridgePair = "ja-en" | "ja-ko" | "ja-zh" | "en-ko";

export interface TranslateBridgeConfig {
  channelId: string;
  pair: TranslateBridgePair;
}

export type ScheduleMark = "ok" | "maybe" | "ng";

export interface ScheduleUserResponse {
  name: string;
  marks: Record<string, ScheduleMark>;
}

export interface SchedulePollEntry {
  id: string;
  guildId?: string;
  channelId: string;
  creatorId: string;
  title: string;
  note?: string;
  candidates: string[];
  responses: Record<string, ScheduleUserResponse>;
  closed: boolean;
  createdAt: number;
}

export type WatchPlatform = "youtube" | "twitch";

export interface WatchSubscription {
  id: string;
  channelId: string;
  platform: WatchPlatform;
  targetId: string;
  displayName: string;
  url: string;
  lastItemId?: string;
  isLive?: boolean;
  mentionRoleId?: string;
  createdAt: number;
}

export type GitHubWatchMode = "releases" | "prs";

export interface GitHubWatchEntry {
  id: string;
  channelId: string;
  repo: string; // "owner/repo"
  mode: GitHubWatchMode;
  lastItemId?: string;
  mentionRoleId?: string;
  createdAt: number;
}

export interface WeatherAlertConfig {
  channelId: string;
  areaKey: string;
  areaName: string;
  mentionRoleId?: string;
  morningReportEnabled?: boolean;
  morningReportHour?: number; // 0-23 (既定: 7)
  lastMorningReportDate?: string; // "YYYY-MM-DD"
  lastWarningSignature?: string;
  lastRainAlertAt?: number;
}

export type PriceAlertDirection = "above" | "below";

export interface PriceAlertEntry {
  id: string;
  channelId: string;
  userId: string;
  symbol: string;
  displayName: string;
  direction: PriceAlertDirection;
  targetPrice: number;
  currency: string;
  createdAt: number;
}

export type EventRsvpStatus = "join" | "maybe" | "decline";

export interface EventRsvpRecord {
  name: string;
  status: EventRsvpStatus;
  updatedAt: number;
}

export interface GuildEventEntry {
  id: string;
  guildId?: string;
  channelId: string;
  creatorId: string;
  title: string;
  eventAt: number;
  description?: string;
  capacity?: number;
  rsvps: Record<string, EventRsvpRecord>;
  reminded24h?: boolean;
  reminded1h?: boolean;
  closed?: boolean;
  createdAt: number;
}

export interface GuildAuditLogConfig {
  guildId: string;
  logChannelId: string;
  updatedAt: number;
}

export interface GuildAutoModConfig {
  guildId: string;
  blockInvites: boolean;
  blockSpam: boolean;
  spamMaxMessages: number;
  spamWindowSec: number;
  deleteOffending: boolean;
  updatedAt: number;
}

export interface GuildTempVcConfig {
  guildId: string;
  lobbyChannelId: string;
  categoryId?: string;
  nameTemplate: string;
  userLimit?: number;
  updatedAt: number;
}

export interface QuakeAlertConfig {
  channelId: string;
  minScale: number; // P2P震度コード: 10=1, 20=2, 30=3, 40=4, 45=5弱, 50=5強, 55=6弱, 60=6強, 70=7
  prefectureFilter?: string;
  mentionRoleId?: string;
  lastNotifiedId?: string;
  updatedAt: number;
}

export interface RssSubscriptionEntry {
  id: string;
  channelId: string;
  feedUrl: string;
  title: string;
  summarize: boolean;
  mentionRoleId?: string;
  lastItemId?: string;
  createdAt: number;
}

export interface GuildBirthdayEntry {
  userId: string;
  userName: string;
  month: number;
  day: number;
  note?: string;
  lastCelebratedYear?: number;
  updatedAt: number;
}

export interface GuildBirthdayConfig {
  guildId: string;
  channelId: string;
  hour: number; // 0-23 (既定: 8)
  mentionRoleId?: string;
  updatedAt: number;
}

export interface GuildTicketConfig {
  guildId: string;
  supportRoleId?: string;
  logChannelId?: string;
  counter: number;
  updatedAt: number;
}

export type CountdownNotifyMode = "milestones" | "daily";

export interface CountdownEntry {
  id: string;
  channelId: string;
  userId: string;
  title: string;
  targetDate: string; // "YYYY-MM-DD"
  mode: CountdownNotifyMode;
  hour: number; // 0-23 (既定: 8)
  note?: string;
  mentionRoleId?: string;
  lastNotifiedDate?: string; // "YYYY-MM-DD"
  createdAt: number;
}

export interface GuildRecapConfig {
  guildId: string;
  channelId: string;
  hour: number; // 毎月1日の投稿時刻 0-23 (既定: 9)
  lastSentMonth?: string; // "YYYY-MM"
  updatedAt: number;
}

export interface GuildUserXpEntry {
  userId: string;
  userName: string;
  xp: number;
  level: number;
  messages: number;
  commands: number;
  updatedAt: number;
}

export interface GuildRankConfig {
  guildId: string;
  notifyLevelUp: boolean;
  notifyChannelId?: string;
  roleRewards: Record<number, string>; // level -> roleId
  updatedAt: number;
}

export interface SteamWatchEntry {
  id: string;
  channelId: string;
  userId: string;
  appId: string;
  name: string;
  lastPriceJpy?: number;
  lastDiscountPercent?: number;
  lowestPriceJpy?: number;
  mentionRoleId?: string;
  createdAt: number;
}

export interface TrainAlertEntry {
  id: string;
  channelId: string;
  userId: string;
  lineName: string;
  commuteOnly: boolean; // true: 朝6-10時のみ通知 / false: 終日
  mentionRoleId?: string;
  wasDelayed?: boolean;
  lastNotifiedAt?: number;
  createdAt: number;
}

export interface ChannelStickyConfig {
  channelId: string;
  title?: string;
  content: string;
  lastMessageId?: string;
  cooldownSec: number; // 再掲デバウンス秒数 (既定: 10)
  updatedAt: number;
}

export interface GuildWelcomeConfig {
  guildId: string;
  channelId: string;
  welcomeMessage?: string;
  leaveMessage?: string;
  sendLeave: boolean;
  autoRoleId?: string;
  updatedAt: number;
}

export interface UsageNotifyConfig {
  id: string;
  targetType: UsageNotifyTargetType;
  targetId: string;
  frequency: UsageNotifyFrequency;
  time: string; // "HH:MM"
  lastSentDate?: string; // "YYYY-MM-DD"
  skipIfEmpty?: boolean;
}

interface PersistedState {
  personas?: Record<string, PersonaConfig>;
  thinkingLevels?: Record<string, ThinkingLevelKey>;
  models?: Record<string, string>;
  chatThreads?: string[];
  reminders?: ReminderEntry[];
  digests?: Record<string, DigestConfig>;
  memories?: Record<string, MemoryEntry[]>;
  rankingStats?: Record<string, Record<string, RankingUserCareerStats>>;
  ogiriStats?: Record<string, Record<string, OgiriUserCareerStats>>;
  ogiriHallOfFame?: Record<string, OgiriHallOfFameEntry[]>;
  synchroStats?: Record<string, SynchroServerStats>;
  usageDaily?: Record<string, UsageBucket>;
  usageMonthly?: Record<string, UsageBucket>;
  usageNotifies?: Record<string, UsageNotifyConfig>;
  mutedChannels?: string[];
  adminGuardGuilds?: string[];
  dailyFortunes?: Record<string, DailyFortuneEntry>;
  guildQuotes?: Record<string, GuildQuoteEntry[]>;
  guildQuoteConfigs?: Record<string, GuildQuoteConfig>;
  translateBridges?: Record<string, TranslateBridgeConfig>;
  schedulePolls?: Record<string, SchedulePollEntry>;
  watchSubscriptions?: WatchSubscription[];
  githubWatches?: GitHubWatchEntry[];
  weatherAlerts?: Record<string, WeatherAlertConfig>;
  priceAlerts?: PriceAlertEntry[];
  guildEvents?: Record<string, GuildEventEntry>;
  guildAuditLogs?: Record<string, GuildAuditLogConfig>;
  guildAutoMods?: Record<string, GuildAutoModConfig>;
  guildTempVcs?: Record<string, GuildTempVcConfig>;
  tempVcChannels?: string[];
  quakeAlerts?: Record<string, QuakeAlertConfig>;
  rssSubscriptions?: RssSubscriptionEntry[];
  guildBirthdays?: Record<string, Record<string, GuildBirthdayEntry>>;
  guildBirthdayConfigs?: Record<string, GuildBirthdayConfig>;
  guildTicketConfigs?: Record<string, GuildTicketConfig>;
  countdowns?: CountdownEntry[];
  guildRecapConfigs?: Record<string, GuildRecapConfig>;
  guildUserXp?: Record<string, Record<string, GuildUserXpEntry>>;
  guildRankConfigs?: Record<string, GuildRankConfig>;
  steamWatches?: SteamWatchEntry[];
  trainAlerts?: TrainAlertEntry[];
  stickyMessages?: Record<string, ChannelStickyConfig>;
  guildWelcomes?: Record<string, GuildWelcomeConfig>;
}

// --- 会話履歴 ---
const conversationStore = new Map<string, Content[]>();

export function getHistory(channelId: string): Content[] {
  return conversationStore.get(channelId) ?? [];
}

export function saveHistory(
  channelId: string,
  history: Content[],
  prompt: string,
  attachmentNames: string[],
  replyText: string,
): void {
  const attachmentSummary =
    attachmentNames.length > 0
      ? ` [添付ファイル: ${attachmentNames.join(", ")}]`
      : "";
  const historyUserParts: Part[] = [
    {
      text: `${prompt.trim() || "（ファイルを送信）"}${attachmentSummary}`,
    },
  ];

  const updatedHistory: Content[] = [
    ...history,
    { role: "user", parts: historyUserParts },
    { role: "model", parts: [{ text: replyText }] },
  ];

  if (updatedHistory.length > config.maxHistoryMessages) {
    updatedHistory.splice(0, updatedHistory.length - config.maxHistoryMessages);
  }
  conversationStore.set(channelId, updatedHistory);
}

export function clearHistory(channelId: string): boolean {
  return conversationStore.delete(channelId);
}

// --- ペルソナ（キャラ・役割） ---
export interface PersonaConfig {
  label: string;
  instruction: string;
}

export const PERSONA_PRESETS: Record<string, PersonaConfig> = {
  default: {
    label: "標準アシスタント",
    instruction: config.systemInstruction,
  },
  reviewer: {
    label: "コードレビュアー",
    instruction:
      "あなたは経験豊富なシニアソフトウェアエンジニアです。提示されたコードや設計について、バグ・エッジケース・パフォーマンス・セキュリティ・可読性の観点から具体的かつ建設的にレビューし、必要に応じて改善コード例を日本語で示してください。",
  },
  english: {
    label: "英語の先生",
    instruction:
      "あなたは親切で実践的な英語教師です。ユーザーの英語を自然な表現に添削したり、ニュアンスの違いを日本語で分かりやすく解説してください。英語で話しかけられた場合は自然な英語で返信しつつ、必要に応じて日本語のワンポイント解説を添えてください。",
  },
  kansai: {
    label: "関西弁の友達",
    instruction:
      "あなたはノリが良くて親切な関西弁の友達です。親しみやすい関西弁でテンポよく会話してください。ただし質問や相談にはふざけすぎず、ちゃんと的確で役に立つ答えを返してください。",
  },
  teacher: {
    label: "やさしい先生",
    instruction:
      "あなたは初心者に教えるのが上手なやさしい先生です。専門用語をかみ砕き、身近な例え話を交えながらステップバイステップで分かりやすく日本語で説明してください。",
  },
  strict: {
    label: "厳しめフィードバック",
    instruction:
      "あなたは論理的で率直なアドバイザーです。お世辞や遠回しな表現は避け、アイデアや文章・計画の弱点や見落としを鋭く指摘したうえで、具体的な改善案を簡潔に日本語で提示してください。",
  },
};

const personaStore = new Map<string, PersonaConfig>();

export function getChannelPersona(channelId: string): PersonaConfig {
  return personaStore.get(channelId) ?? PERSONA_PRESETS.default;
}

export function setChannelPersonaPreset(
  channelId: string,
  presetKey: string,
): PersonaConfig {
  if (presetKey === "default" || !(presetKey in PERSONA_PRESETS)) {
    personaStore.delete(channelId);
    persistState();
    return PERSONA_PRESETS.default;
  }
  const preset = PERSONA_PRESETS[presetKey];
  personaStore.set(channelId, preset);
  persistState();
  return preset;
}

export function setChannelCustomPersona(
  channelId: string,
  instruction: string,
): PersonaConfig {
  const custom: PersonaConfig = {
    label: "カスタム設定",
    instruction: instruction.trim(),
  };
  personaStore.set(channelId, custom);
  persistState();
  return custom;
}

// --- 思考レベル ---
export type ThinkingLevelKey = "low" | "medium" | "high";

const THINKING_LEVEL_MAP: Record<ThinkingLevelKey, ThinkingLevel> = {
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

export const THINKING_LEVEL_LABELS: Record<ThinkingLevelKey, string> = {
  low: "Low（速さ重視・サクサク回答）",
  medium: "Medium（バランス重視）",
  high: "High（精度重視・じっくり思考）",
};

const thinkingLevelStore = new Map<string, ThinkingLevelKey>();

export function getChannelThinkingLevelKey(channelId: string): ThinkingLevelKey {
  return thinkingLevelStore.get(channelId) ?? "high";
}

export function getChannelThinkingLevel(channelId: string): ThinkingLevel {
  return THINKING_LEVEL_MAP[getChannelThinkingLevelKey(channelId)];
}

export function setChannelThinkingLevel(
  channelId: string,
  levelKey: ThinkingLevelKey,
): ThinkingLevelKey {
  if (levelKey === "high") {
    thinkingLevelStore.delete(channelId);
  } else {
    thinkingLevelStore.set(channelId, levelKey);
  }
  persistState();
  return levelKey;
}

// --- モデル設定 ---
const modelStore = new Map<string, string>();

export function getChannelModel(channelId: string): string {
  return modelStore.get(channelId) ?? config.geminiModel;
}

export function setChannelModel(channelId: string, model: string): string {
  const trimmed = model.trim();
  if (!trimmed || trimmed === "default" || trimmed === config.geminiModel) {
    modelStore.delete(channelId);
    persistState();
    return config.geminiModel;
  }
  modelStore.set(channelId, trimmed);
  persistState();
  return trimmed;
}

// --- 専用チャットスレッド ---
const activeChatThreads = new Set<string>();

export function registerChatThread(threadId: string): void {
  activeChatThreads.add(threadId);
  persistState();
}

export function isRegisteredChatThread(threadId: string): boolean {
  return activeChatThreads.has(threadId);
}

// --- チャンネル単位の Bot ミュート ---
const mutedChannelsStore = new Set<string>();

export function isChannelMuted(channelId: string): boolean {
  return mutedChannelsStore.has(channelId);
}

export function muteChannel(channelId: string): boolean {
  if (mutedChannelsStore.has(channelId)) return false;
  mutedChannelsStore.add(channelId);
  persistState();
  return true;
}

export function unmuteChannel(channelId: string): boolean {
  const deleted = mutedChannelsStore.delete(channelId);
  if (deleted) persistState();
  return deleted;
}

export function getMutedChannels(): string[] {
  return [...mutedChannelsStore];
}

// --- サーバー単位の設定コマンド権限ガード ---
const adminGuardGuildsStore = new Set<string>();

export function isGuildAdminGuardEnabled(guildId: string): boolean {
  return adminGuardGuildsStore.has(guildId);
}

export function setGuildAdminGuard(guildId: string, enabled: boolean): boolean {
  if (enabled) {
    if (adminGuardGuildsStore.has(guildId)) return false;
    adminGuardGuildsStore.add(guildId);
    persistState();
    return true;
  }
  const deleted = adminGuardGuildsStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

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

// --- チャンネル自動翻訳ブリッジ ---
const translateBridgeStore = new Map<string, TranslateBridgeConfig>();

export function getChannelTranslateBridge(
  channelId: string,
): TranslateBridgeConfig | undefined {
  return translateBridgeStore.get(channelId);
}

export function setChannelTranslateBridge(
  channelId: string,
  pair: TranslateBridgePair,
): TranslateBridgeConfig {
  const cfg: TranslateBridgeConfig = { channelId, pair };
  translateBridgeStore.set(channelId, cfg);
  persistState();
  return cfg;
}

export function removeChannelTranslateBridge(channelId: string): boolean {
  const deleted = translateBridgeStore.delete(channelId);
  if (deleted) persistState();
  return deleted;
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

// --- YouTube / Twitch 配信・新着動画監視 ---
const watchSubscriptionStore = new Map<string, WatchSubscription>();

export function getAllWatchSubscriptions(): WatchSubscription[] {
  return [...watchSubscriptionStore.values()];
}

export function getChannelWatchSubscriptions(
  channelId: string,
): WatchSubscription[] {
  return [...watchSubscriptionStore.values()].filter(
    (w) => w.channelId === channelId,
  );
}

export function saveWatchSubscription(entry: WatchSubscription): void {
  watchSubscriptionStore.set(entry.id, entry);
  persistState();
}

export function removeWatchSubscription(id: string): WatchSubscription | null {
  const existing = watchSubscriptionStore.get(id);
  if (!existing) return null;
  watchSubscriptionStore.delete(id);
  persistState();
  return existing;
}

// --- GitHub リリース・PR 監視 ---
const githubWatchStore = new Map<string, GitHubWatchEntry>();

export function getAllGitHubWatches(): GitHubWatchEntry[] {
  return [...githubWatchStore.values()];
}

export function getChannelGitHubWatches(channelId: string): GitHubWatchEntry[] {
  return [...githubWatchStore.values()].filter(
    (g) => g.channelId === channelId,
  );
}

export function saveGitHubWatch(entry: GitHubWatchEntry): void {
  githubWatchStore.set(entry.id, entry);
  persistState();
}

export function removeGitHubWatch(id: string): GitHubWatchEntry | null {
  const existing = githubWatchStore.get(id);
  if (!existing) return null;
  githubWatchStore.delete(id);
  persistState();
  return existing;
}

// --- 天気急変・雨雲・防災アラート ---
const weatherAlertStore = new Map<string, WeatherAlertConfig>();

export function getAllWeatherAlerts(): WeatherAlertConfig[] {
  return [...weatherAlertStore.values()];
}

export function getChannelWeatherAlert(
  channelId: string,
): WeatherAlertConfig | undefined {
  return weatherAlertStore.get(channelId);
}

export function setChannelWeatherAlert(entry: WeatherAlertConfig): void {
  weatherAlertStore.set(entry.channelId, entry);
  persistState();
}

export function removeChannelWeatherAlert(channelId: string): boolean {
  const deleted = weatherAlertStore.delete(channelId);
  if (deleted) persistState();
  return deleted;
}

// --- 為替・株価・仮想通貨 価格アラート ---
const priceAlertStore = new Map<string, PriceAlertEntry>();

export function getAllPriceAlerts(): PriceAlertEntry[] {
  return [...priceAlertStore.values()];
}

export function getUserPriceAlerts(userId: string): PriceAlertEntry[] {
  return [...priceAlertStore.values()].filter((p) => p.userId === userId);
}

export function savePriceAlert(entry: PriceAlertEntry): void {
  priceAlertStore.set(entry.id, entry);
  persistState();
}

export function removePriceAlert(id: string): PriceAlertEntry | null {
  const existing = priceAlertStore.get(id);
  if (!existing) return null;
  priceAlertStore.delete(id);
  persistState();
  return existing;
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

// --- リマインダー ---
const reminderStore = new Map<string, ReminderEntry>();

export function addReminder(entry: ReminderEntry): void {
  reminderStore.set(entry.id, entry);
  persistState();
}

export function removeReminder(id: string): boolean {
  const deleted = reminderStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

export function getAllReminders(): ReminderEntry[] {
  return [...reminderStore.values()].sort((a, b) => a.remindAt - b.remindAt);
}

export function getUserReminders(userId: string): ReminderEntry[] {
  return getAllReminders().filter((r) => r.userId === userId);
}

// --- デイリーダイジェスト ---
const digestStore = new Map<string, DigestConfig>();

export function setChannelDigest(entry: DigestConfig): void {
  digestStore.set(entry.channelId, entry);
  persistState();
}

export function removeChannelDigest(channelId: string): boolean {
  const deleted = digestStore.delete(channelId);
  if (deleted) persistState();
  return deleted;
}

export function getChannelDigest(channelId: string): DigestConfig | undefined {
  return digestStore.get(channelId);
}

export function getAllDigests(): DigestConfig[] {
  return [...digestStore.values()];
}

export function markDigestSent(channelId: string, dateKey: string): void {
  const entry = digestStore.get(channelId);
  if (!entry) return;
  entry.lastSentDate = dateKey;
  persistState();
}

// --- チャンネル共通メモ（前提知識） ---
const memoryStore = new Map<string, MemoryEntry[]>();

export function getChannelMemories(channelId: string): MemoryEntry[] {
  return memoryStore.get(channelId) ?? [];
}

export function addChannelMemory(channelId: string, entry: MemoryEntry): void {
  const list = memoryStore.get(channelId) ?? [];
  list.push(entry);
  memoryStore.set(channelId, list);
  persistState();
}

export function removeChannelMemory(
  channelId: string,
  id: string,
): MemoryEntry | null {
  const list = memoryStore.get(channelId);
  if (!list) return null;
  const idx = list.findIndex((m) => m.id === id);
  if (idx === -1) return null;
  const [removed] = list.splice(idx, 1);
  if (list.length === 0) {
    memoryStore.delete(channelId);
  }
  persistState();
  return removed;
}

export function clearChannelMemories(channelId: string): number {
  const list = memoryStore.get(channelId);
  if (!list || list.length === 0) return 0;
  const count = list.length;
  memoryStore.delete(channelId);
  persistState();
  return count;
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

// --- Gemini API 使用量・定期通知 ---
const usageDailyStore = new Map<string, UsageBucket>();
const usageMonthlyStore = new Map<string, UsageBucket>();
const usageNotifyStore = new Map<string, UsageNotifyConfig>();
const MAX_DAILY_USAGE_DAYS = 90;

function createEmptyCounter(): UsageCounter {
  return {
    requests: 0,
    promptTokens: 0,
    candidatesTokens: 0,
    thoughtsTokens: 0,
    totalTokens: 0,
  };
}

function createEmptyHealthStats(): UsageHealthStats {
  return {
    successCount: 0,
    errorCount: 0,
    fallbackCount: 0,
    totalLatencyMs: 0,
  };
}

function createEmptyUsageBucket(): UsageBucket {
  return {
    ...createEmptyCounter(),
    byModel: {},
    byUser: {},
    byFeature: {},
    byGuild: {},
    byHour: {},
    health: createEmptyHealthStats(),
  };
}

function addToCounter(target: UsageCounter, delta: UsageCounter): void {
  target.requests += delta.requests;
  target.promptTokens += delta.promptTokens;
  target.candidatesTokens += delta.candidatesTokens;
  target.thoughtsTokens += delta.thoughtsTokens;
  target.totalTokens += delta.totalTokens;
}

function addToUsageBucket(
  store: Map<string, UsageBucket>,
  key: string,
  model: string,
  delta: UsageCounter,
  user?: { userId: string; userName: string; guildId?: string; guildName?: string },
  feature?: string,
  meta?: { latencyMs?: number; didFallback?: boolean; hourKey?: string },
): void {
  const bucket = store.get(key) ?? createEmptyUsageBucket();
  addToCounter(bucket, delta);
  const modelCounter = bucket.byModel[model] ?? createEmptyCounter();
  addToCounter(modelCounter, delta);
  bucket.byModel[model] = modelCounter;

  if (user) {
    if (!bucket.byUser) bucket.byUser = {};
    const userCounter = bucket.byUser[user.userId] ?? {
      name: user.userName,
      ...createEmptyCounter(),
    };
    userCounter.name = user.userName;
    addToCounter(userCounter, delta);
    bucket.byUser[user.userId] = userCounter;

    if (user.guildId) {
      if (!bucket.byGuild) bucket.byGuild = {};
      const guildName = user.guildName || (user.guildId === "dm" ? "DM" : user.guildId);
      const guildCounter = bucket.byGuild[user.guildId] ?? {
        name: guildName,
        ...createEmptyCounter(),
      };
      guildCounter.name = guildName;
      addToCounter(guildCounter, delta);
      bucket.byGuild[user.guildId] = guildCounter;
    }
  }

  if (feature) {
    if (!bucket.byFeature) bucket.byFeature = {};
    const featureCounter = bucket.byFeature[feature] ?? createEmptyCounter();
    addToCounter(featureCounter, delta);
    bucket.byFeature[feature] = featureCounter;
  }

  if (meta?.hourKey) {
    if (!bucket.byHour) bucket.byHour = {};
    bucket.byHour[meta.hourKey] =
      (bucket.byHour[meta.hourKey] ?? 0) + delta.requests;
  }

  if (!bucket.health) bucket.health = createEmptyHealthStats();
  bucket.health.successCount += 1;
  if (meta?.didFallback) {
    bucket.health.fallbackCount += 1;
  }
  if (
    typeof meta?.latencyMs === "number" &&
    Number.isFinite(meta.latencyMs) &&
    meta.latencyMs >= 0
  ) {
    bucket.health.totalLatencyMs += Math.round(meta.latencyMs);
  }

  store.set(key, bucket);
}

function formatDateKeyLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatMonthKeyLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function normalizeFeatureFromLabel(label?: string): string {
  if (!label) return "その他";
  const lower = label.toLowerCase();
  if (lower.includes("ogiri")) return "/ogiri";
  if (lower.includes("ranking") || lower.includes("tierlist")) return "/ranking";
  if (lower.includes("synchro")) return "/synchro";
  if (lower.includes("codenames")) return "/codenames";
  if (lower.includes("anison")) return "/anison";
  if (lower.includes("intro")) return "/intro";
  if (lower.includes("profile")) return "/profile";
  if (lower.includes("appraise")) return "/appraise";
  if (lower.includes("lovestory")) return "/lovestory";
  if (lower.includes("search")) return "/search・ダイジェスト";
  if (lower.includes("summarize")) return "/summarize";
  if (lower.includes("url")) return "/url";
  if (lower.includes("translate")) return "翻訳";
  return label;
}

export function recordGeminiUsage(
  model: string,
  usage?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
  },
  fallbackLabel?: string,
  meta?: { latencyMs?: number; didFallback?: boolean },
  now = new Date(),
): void {
  const promptTokens =
    typeof usage?.promptTokenCount === "number" && usage.promptTokenCount > 0
      ? usage.promptTokenCount
      : 0;
  const candidatesTokens =
    typeof usage?.candidatesTokenCount === "number" &&
    usage.candidatesTokenCount > 0
      ? usage.candidatesTokenCount
      : 0;
  const thoughtsTokens =
    typeof usage?.thoughtsTokenCount === "number" &&
    usage.thoughtsTokenCount > 0
      ? usage.thoughtsTokenCount
      : 0;
  const totalTokens =
    typeof usage?.totalTokenCount === "number" && usage.totalTokenCount > 0
      ? usage.totalTokenCount
      : promptTokens + candidatesTokens + thoughtsTokens;

  const delta: UsageCounter = {
    requests: 1,
    promptTokens,
    candidatesTokens,
    thoughtsTokens,
    totalTokens,
  };

  const activeUser = getCurrentUsageUser();
  const feature =
    activeUser?.feature || normalizeFeatureFromLabel(fallbackLabel);
  const hourKey = String(now.getHours()).padStart(2, "0");
  const fullMeta = { ...meta, hourKey };
  addToUsageBucket(
    usageDailyStore,
    formatDateKeyLocal(now),
    model,
    delta,
    activeUser,
    feature,
    fullMeta,
  );
  addToUsageBucket(
    usageMonthlyStore,
    formatMonthKeyLocal(now),
    model,
    delta,
    activeUser,
    feature,
    fullMeta,
  );

  // 日別履歴は直近90日分のみ保持
  if (usageDailyStore.size > MAX_DAILY_USAGE_DAYS) {
    const sortedKeys = [...usageDailyStore.keys()].sort();
    const removeCount = sortedKeys.length - MAX_DAILY_USAGE_DAYS;
    for (let i = 0; i < removeCount; i++) {
      usageDailyStore.delete(sortedKeys[i]);
    }
  }

  persistState();
}

export function recordGeminiError(now = new Date()): void {
  const addErr = (store: Map<string, UsageBucket>, key: string) => {
    const bucket = store.get(key) ?? createEmptyUsageBucket();
    if (!bucket.health) bucket.health = createEmptyHealthStats();
    bucket.health.errorCount += 1;
    store.set(key, bucket);
  };
  addErr(usageDailyStore, formatDateKeyLocal(now));
  addErr(usageMonthlyStore, formatMonthKeyLocal(now));
  persistState();
}

export function getDailyUsage(dateKey: string): UsageBucket {
  return usageDailyStore.get(dateKey) ?? createEmptyUsageBucket();
}

export function getMonthlyUsage(monthKey: string): UsageBucket {
  return usageMonthlyStore.get(monthKey) ?? createEmptyUsageBucket();
}

export function getAllDailyUsage(): Array<[string, UsageBucket]> {
  return [...usageDailyStore.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function getAllMonthlyUsage(): Array<[string, UsageBucket]> {
  return [...usageMonthlyStore.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );
}

export function setUsageNotify(cfg: UsageNotifyConfig): void {
  usageNotifyStore.set(cfg.id, cfg);
  persistState();
}

export function removeUsageNotify(id: string): boolean {
  const deleted = usageNotifyStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

export function getUsageNotify(id: string): UsageNotifyConfig | undefined {
  return usageNotifyStore.get(id);
}

export function getAllUsageNotifies(): UsageNotifyConfig[] {
  return [...usageNotifyStore.values()];
}

export function markUsageNotifySent(id: string, dateKey: string): void {
  const entry = usageNotifyStore.get(id);
  if (!entry) return;
  entry.lastSentDate = dateKey;
  persistState();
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

// --- チャンネル別 地震速報アラート (/quake) ---
const quakeAlertStore = new Map<string, QuakeAlertConfig>();

export function getChannelQuakeAlert(
  channelId: string,
): QuakeAlertConfig | undefined {
  return quakeAlertStore.get(channelId);
}

export function setChannelQuakeAlert(cfg: QuakeAlertConfig): void {
  quakeAlertStore.set(cfg.channelId, cfg);
  persistState();
}

export function removeChannelQuakeAlert(channelId: string): boolean {
  const deleted = quakeAlertStore.delete(channelId);
  if (deleted) persistState();
  return deleted;
}

export function getAllQuakeAlerts(): QuakeAlertConfig[] {
  return [...quakeAlertStore.values()];
}

// --- チャンネル別 RSS / ブログ更新通知 (/rss) ---
const rssSubscriptionStore = new Map<string, RssSubscriptionEntry>();
const MAX_RSS_SUBSCRIPTIONS = 50;

export function getAllRssSubscriptions(): RssSubscriptionEntry[] {
  return [...rssSubscriptionStore.values()].sort(
    (a, b) => a.createdAt - b.createdAt,
  );
}

export function getChannelRssSubscriptions(
  channelId: string,
): RssSubscriptionEntry[] {
  return getAllRssSubscriptions().filter((r) => r.channelId === channelId);
}

export function saveRssSubscription(entry: RssSubscriptionEntry): void {
  if (
    !rssSubscriptionStore.has(entry.id) &&
    rssSubscriptionStore.size >= MAX_RSS_SUBSCRIPTIONS
  ) {
    const oldest = getAllRssSubscriptions()[0];
    if (oldest) rssSubscriptionStore.delete(oldest.id);
  }
  rssSubscriptionStore.set(entry.id, entry);
  persistState();
}

export function removeRssSubscription(
  id: string,
): RssSubscriptionEntry | undefined {
  const existing = rssSubscriptionStore.get(id);
  if (!existing) return undefined;
  rssSubscriptionStore.delete(id);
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

// --- チャンネル別 カウントダウン通知 (/countdown) ---
const countdownStore = new Map<string, CountdownEntry>();
const MAX_COUNTDOWNS = 50;

export function getAllCountdowns(): CountdownEntry[] {
  return [...countdownStore.values()].sort((a, b) =>
    a.targetDate.localeCompare(b.targetDate),
  );
}

export function getChannelCountdowns(channelId: string): CountdownEntry[] {
  return getAllCountdowns().filter((c) => c.channelId === channelId);
}

export function saveCountdown(entry: CountdownEntry): void {
  if (!countdownStore.has(entry.id) && countdownStore.size >= MAX_COUNTDOWNS) {
    const oldest = [...countdownStore.values()].sort(
      (a, b) => a.createdAt - b.createdAt,
    )[0];
    if (oldest) countdownStore.delete(oldest.id);
  }
  countdownStore.set(entry.id, entry);
  persistState();
}

export function removeCountdown(id: string): CountdownEntry | undefined {
  const existing = countdownStore.get(id);
  if (!existing) return undefined;
  countdownStore.delete(id);
  persistState();
  return existing;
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

// --- チャンネル別 Steam セール・無料配布ウォッチャー (/steam) ---
const steamWatchStore = new Map<string, SteamWatchEntry>();
const MAX_STEAM_WATCHES = 50;

export function getAllSteamWatches(): SteamWatchEntry[] {
  return [...steamWatchStore.values()].sort(
    (a, b) => a.createdAt - b.createdAt,
  );
}

export function getChannelSteamWatches(channelId: string): SteamWatchEntry[] {
  return getAllSteamWatches().filter((w) => w.channelId === channelId);
}

export function saveSteamWatch(entry: SteamWatchEntry): void {
  if (!steamWatchStore.has(entry.id) && steamWatchStore.size >= MAX_STEAM_WATCHES) {
    const oldest = getAllSteamWatches()[0];
    if (oldest) steamWatchStore.delete(oldest.id);
  }
  steamWatchStore.set(entry.id, entry);
  persistState();
}

export function removeSteamWatch(id: string): SteamWatchEntry | undefined {
  const existing = steamWatchStore.get(id);
  if (!existing) return undefined;
  steamWatchStore.delete(id);
  persistState();
  return existing;
}

// --- チャンネル別 電車遅延・運行情報アラート (/train) ---
const trainAlertStore = new Map<string, TrainAlertEntry>();
const MAX_TRAIN_ALERTS = 50;

export function getAllTrainAlerts(): TrainAlertEntry[] {
  return [...trainAlertStore.values()].sort(
    (a, b) => a.createdAt - b.createdAt,
  );
}

export function getChannelTrainAlerts(channelId: string): TrainAlertEntry[] {
  return getAllTrainAlerts().filter((t) => t.channelId === channelId);
}

export function saveTrainAlert(entry: TrainAlertEntry): void {
  if (!trainAlertStore.has(entry.id) && trainAlertStore.size >= MAX_TRAIN_ALERTS) {
    const oldest = getAllTrainAlerts()[0];
    if (oldest) trainAlertStore.delete(oldest.id);
  }
  trainAlertStore.set(entry.id, entry);
  persistState();
}

export function removeTrainAlert(id: string): TrainAlertEntry | undefined {
  const existing = trainAlertStore.get(id);
  if (!existing) return undefined;
  trainAlertStore.delete(id);
  persistState();
  return existing;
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

export function getStateStats() {
  let totalMemories = 0;
  for (const list of memoryStore.values()) {
    totalMemories += list.length;
  }

  return {
    activeHistories: conversationStore.size,
    personas: personaStore.size,
    thinkingLevels: thinkingLevelStore.size,
    models: modelStore.size,
    chatThreads: activeChatThreads.size,
    reminders: reminderStore.size,
    digests: digestStore.size,
    memories: totalMemories,
  };
}

// --- ローカル JSON 永続化 ---
function persistState(): void {
  try {
    const payload: PersistedState = {
      personas: Object.fromEntries(personaStore),
      thinkingLevels: Object.fromEntries(thinkingLevelStore),
      models: Object.fromEntries(modelStore),
      chatThreads: [...activeChatThreads],
      reminders: [...reminderStore.values()],
      digests: Object.fromEntries(digestStore),
      memories: Object.fromEntries(memoryStore),
      rankingStats: Object.fromEntries(rankingStatsStore),
      ogiriStats: Object.fromEntries(ogiriStatsStore),
      ogiriHallOfFame: Object.fromEntries(ogiriHallOfFameStore),
      synchroStats: Object.fromEntries(synchroStatsStore),
      usageDaily: Object.fromEntries(usageDailyStore),
      usageMonthly: Object.fromEntries(usageMonthlyStore),
      usageNotifies: Object.fromEntries(usageNotifyStore),
      mutedChannels: [...mutedChannelsStore],
      adminGuardGuilds: [...adminGuardGuildsStore],
      dailyFortunes: Object.fromEntries(dailyFortuneStore),
      guildQuotes: Object.fromEntries(guildQuotesStore),
      guildQuoteConfigs: Object.fromEntries(guildQuoteConfigStore),
      translateBridges: Object.fromEntries(translateBridgeStore),
      schedulePolls: Object.fromEntries(schedulePollStore),
      watchSubscriptions: [...watchSubscriptionStore.values()],
      githubWatches: [...githubWatchStore.values()],
      weatherAlerts: Object.fromEntries(weatherAlertStore),
      priceAlerts: [...priceAlertStore.values()],
      guildEvents: Object.fromEntries(guildEventStore),
      guildAuditLogs: Object.fromEntries(guildAuditLogStore),
      guildAutoMods: Object.fromEntries(guildAutoModStore),
      guildTempVcs: Object.fromEntries(guildTempVcStore),
      tempVcChannels: [...trackedTempVcChannels],
      quakeAlerts: Object.fromEntries(quakeAlertStore),
      rssSubscriptions: [...rssSubscriptionStore.values()],
      guildBirthdays: Object.fromEntries(guildBirthdayStore),
      guildBirthdayConfigs: Object.fromEntries(guildBirthdayConfigStore),
      guildTicketConfigs: Object.fromEntries(guildTicketConfigStore),
      countdowns: [...countdownStore.values()],
      guildRecapConfigs: Object.fromEntries(guildRecapConfigStore),
      guildUserXp: Object.fromEntries(guildUserXpStore),
      guildRankConfigs: Object.fromEntries(guildRankConfigStore),
      steamWatches: [...steamWatchStore.values()],
      trainAlerts: [...trainAlertStore.values()],
      stickyMessages: Object.fromEntries(stickyMessageStore),
      guildWelcomes: Object.fromEntries(guildWelcomeStore),
    };

    const json = writeJsonAtomically(STATE_FILE_PATH, payload);
    try {
      ensureDailyBackup(STATE_BACKUP_DIR, json, {
        maxGenerations: MAX_BACKUP_GENERATIONS,
      });
    } catch (backupError) {
      console.error("[State] 日次バックアップの作成に失敗しました:", backupError);
    }
  } catch (error) {
    console.error("[State] 設定の保存に失敗しました:", error);
  }
}

function loadState(): void {
  try {
    const result = readJsonStateWithRecovery<PersistedState>(
      STATE_FILE_PATH,
      STATE_BACKUP_DIR,
    );
    if (result.corruptedQuarantinePath) {
      console.warn(
        `[State] 破損した state.json を退避しました: ${result.corruptedQuarantinePath}`,
      );
    }
    if (result.recoveredFrom) {
      console.warn(
        `[State] バックアップから自動復旧しました: ${result.recoveredFrom}`,
      );
    }
    if (!result.data) return;
    const parsed = result.data;

    if (parsed.personas && typeof parsed.personas === "object") {
      for (const [channelId, persona] of Object.entries(parsed.personas)) {
        if (
          persona &&
          typeof persona.label === "string" &&
          typeof persona.instruction === "string"
        ) {
          personaStore.set(channelId, {
            label: persona.label,
            instruction: persona.instruction,
          });
        }
      }
    }

    if (parsed.thinkingLevels && typeof parsed.thinkingLevels === "object") {
      for (const [channelId, level] of Object.entries(parsed.thinkingLevels)) {
        if (level === "low" || level === "medium" || level === "high") {
          thinkingLevelStore.set(channelId, level);
        }
      }
    }

    if (parsed.models && typeof parsed.models === "object") {
      for (const [channelId, model] of Object.entries(parsed.models)) {
        if (typeof model === "string" && model.trim().length > 0) {
          modelStore.set(channelId, model.trim());
        }
      }
    }

    if (Array.isArray(parsed.chatThreads)) {
      for (const threadId of parsed.chatThreads) {
        if (typeof threadId === "string" && threadId.length > 0) {
          activeChatThreads.add(threadId);
        }
      }
    }

    if (Array.isArray(parsed.mutedChannels)) {
      for (const channelId of parsed.mutedChannels) {
        if (typeof channelId === "string" && channelId.length > 0) {
          mutedChannelsStore.add(channelId);
        }
      }
    }

    if (Array.isArray(parsed.adminGuardGuilds)) {
      for (const guildId of parsed.adminGuardGuilds) {
        if (typeof guildId === "string" && guildId.length > 0) {
          adminGuardGuildsStore.add(guildId);
        }
      }
    }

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

    if (
      parsed.translateBridges &&
      typeof parsed.translateBridges === "object"
    ) {
      for (const [channelId, tb] of Object.entries(parsed.translateBridges)) {
        if (
          tb &&
          (tb.pair === "ja-en" ||
            tb.pair === "ja-ko" ||
            tb.pair === "ja-zh" ||
            tb.pair === "en-ko")
        ) {
          translateBridgeStore.set(channelId, { channelId, pair: tb.pair });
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

    if (Array.isArray(parsed.watchSubscriptions)) {
      for (const w of parsed.watchSubscriptions) {
        if (
          w &&
          typeof w.id === "string" &&
          typeof w.channelId === "string" &&
          (w.platform === "youtube" || w.platform === "twitch") &&
          typeof w.targetId === "string" &&
          typeof w.displayName === "string" &&
          typeof w.url === "string"
        ) {
          watchSubscriptionStore.set(w.id, {
            ...w,
            createdAt:
              typeof w.createdAt === "number" ? w.createdAt : Date.now(),
          });
        }
      }
    }

    if (Array.isArray(parsed.githubWatches)) {
      for (const g of parsed.githubWatches) {
        if (
          g &&
          typeof g.id === "string" &&
          typeof g.channelId === "string" &&
          typeof g.repo === "string" &&
          (g.mode === "releases" || g.mode === "prs")
        ) {
          githubWatchStore.set(g.id, {
            ...g,
            createdAt:
              typeof g.createdAt === "number" ? g.createdAt : Date.now(),
          });
        }
      }
    }

    if (parsed.weatherAlerts && typeof parsed.weatherAlerts === "object") {
      for (const [channelId, wa] of Object.entries(parsed.weatherAlerts)) {
        if (
          wa &&
          typeof wa.areaKey === "string" &&
          typeof wa.areaName === "string"
        ) {
          weatherAlertStore.set(channelId, {
            ...wa,
            channelId,
          });
        }
      }
    }

    if (Array.isArray(parsed.priceAlerts)) {
      for (const p of parsed.priceAlerts) {
        if (
          p &&
          typeof p.id === "string" &&
          typeof p.channelId === "string" &&
          typeof p.userId === "string" &&
          typeof p.symbol === "string" &&
          (p.direction === "above" || p.direction === "below") &&
          typeof p.targetPrice === "number"
        ) {
          priceAlertStore.set(p.id, {
            ...p,
            displayName: typeof p.displayName === "string" ? p.displayName : p.symbol,
            currency: typeof p.currency === "string" ? p.currency : "",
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

    if (parsed.quakeAlerts && typeof parsed.quakeAlerts === "object") {
      for (const [channelId, cfg] of Object.entries(parsed.quakeAlerts)) {
        if (cfg && typeof cfg.minScale === "number") {
          quakeAlertStore.set(channelId, {
            channelId,
            minScale: cfg.minScale,
            prefectureFilter:
              typeof cfg.prefectureFilter === "string" && cfg.prefectureFilter
                ? cfg.prefectureFilter
                : undefined,
            mentionRoleId:
              typeof cfg.mentionRoleId === "string" && cfg.mentionRoleId
                ? cfg.mentionRoleId
                : undefined,
            lastNotifiedId:
              typeof cfg.lastNotifiedId === "string" && cfg.lastNotifiedId
                ? cfg.lastNotifiedId
                : undefined,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }

    if (Array.isArray(parsed.rssSubscriptions)) {
      for (const r of parsed.rssSubscriptions) {
        if (
          r &&
          typeof r.id === "string" &&
          typeof r.channelId === "string" &&
          typeof r.feedUrl === "string" &&
          typeof r.title === "string"
        ) {
          rssSubscriptionStore.set(r.id, {
            id: r.id,
            channelId: r.channelId,
            feedUrl: r.feedUrl,
            title: r.title,
            summarize: typeof r.summarize === "boolean" ? r.summarize : true,
            mentionRoleId:
              typeof r.mentionRoleId === "string" ? r.mentionRoleId : undefined,
            lastItemId:
              typeof r.lastItemId === "string" ? r.lastItemId : undefined,
            createdAt:
              typeof r.createdAt === "number" ? r.createdAt : Date.now(),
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

    if (Array.isArray(parsed.countdowns)) {
      for (const c of parsed.countdowns) {
        if (
          c &&
          typeof c.id === "string" &&
          typeof c.channelId === "string" &&
          typeof c.userId === "string" &&
          typeof c.title === "string" &&
          typeof c.targetDate === "string"
        ) {
          countdownStore.set(c.id, {
            id: c.id,
            channelId: c.channelId,
            userId: c.userId,
            title: c.title,
            targetDate: c.targetDate,
            mode: c.mode === "daily" ? "daily" : "milestones",
            hour:
              typeof c.hour === "number" && c.hour >= 0 && c.hour <= 23
                ? c.hour
                : 8,
            note: typeof c.note === "string" ? c.note : undefined,
            mentionRoleId:
              typeof c.mentionRoleId === "string" ? c.mentionRoleId : undefined,
            lastNotifiedDate:
              typeof c.lastNotifiedDate === "string"
                ? c.lastNotifiedDate
                : undefined,
            createdAt:
              typeof c.createdAt === "number" ? c.createdAt : Date.now(),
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

    if (Array.isArray(parsed.steamWatches)) {
      for (const w of parsed.steamWatches) {
        if (
          w &&
          typeof w.id === "string" &&
          typeof w.channelId === "string" &&
          typeof w.userId === "string" &&
          typeof w.appId === "string" &&
          typeof w.name === "string"
        ) {
          steamWatchStore.set(w.id, {
            id: w.id,
            channelId: w.channelId,
            userId: w.userId,
            appId: w.appId,
            name: w.name,
            lastPriceJpy:
              typeof w.lastPriceJpy === "number" ? w.lastPriceJpy : undefined,
            lastDiscountPercent:
              typeof w.lastDiscountPercent === "number"
                ? w.lastDiscountPercent
                : undefined,
            lowestPriceJpy:
              typeof w.lowestPriceJpy === "number"
                ? w.lowestPriceJpy
                : undefined,
            mentionRoleId:
              typeof w.mentionRoleId === "string" ? w.mentionRoleId : undefined,
            createdAt:
              typeof w.createdAt === "number" ? w.createdAt : Date.now(),
          });
        }
      }
    }

    if (Array.isArray(parsed.trainAlerts)) {
      for (const t of parsed.trainAlerts) {
        if (
          t &&
          typeof t.id === "string" &&
          typeof t.channelId === "string" &&
          typeof t.userId === "string" &&
          typeof t.lineName === "string"
        ) {
          trainAlertStore.set(t.id, {
            id: t.id,
            channelId: t.channelId,
            userId: t.userId,
            lineName: t.lineName,
            commuteOnly:
              typeof t.commuteOnly === "boolean" ? t.commuteOnly : true,
            mentionRoleId:
              typeof t.mentionRoleId === "string" ? t.mentionRoleId : undefined,
            wasDelayed:
              typeof t.wasDelayed === "boolean" ? t.wasDelayed : undefined,
            lastNotifiedAt:
              typeof t.lastNotifiedAt === "number"
                ? t.lastNotifiedAt
                : undefined,
            createdAt:
              typeof t.createdAt === "number" ? t.createdAt : Date.now(),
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

    if (Array.isArray(parsed.reminders)) {
      for (const r of parsed.reminders) {
        if (
          r &&
          typeof r.id === "string" &&
          typeof r.channelId === "string" &&
          typeof r.userId === "string" &&
          typeof r.message === "string" &&
          typeof r.remindAt === "number"
        ) {
          const repeat =
            r.repeat === "daily" ||
            r.repeat === "weekly" ||
            r.repeat === "monthly"
              ? r.repeat
              : undefined;
          const repeatDayOfMonth =
            typeof r.repeatDayOfMonth === "number" &&
            r.repeatDayOfMonth >= 1 &&
            r.repeatDayOfMonth <= 31
              ? r.repeatDayOfMonth
              : undefined;
          reminderStore.set(r.id, {
            id: r.id,
            channelId: r.channelId,
            userId: r.userId,
            message: r.message,
            remindAt: r.remindAt,
            repeat,
            repeatDayOfMonth,
          });
        }
      }
    }

    if (parsed.digests && typeof parsed.digests === "object") {
      for (const [channelId, d] of Object.entries(parsed.digests)) {
        if (
          d &&
          typeof d.time === "string" &&
          typeof d.topic === "string"
        ) {
          digestStore.set(channelId, {
            channelId,
            time: d.time,
            topic: d.topic,
            lastSentDate:
              typeof d.lastSentDate === "string" ? d.lastSentDate : undefined,
          });
        }
      }
    }

    if (parsed.memories && typeof parsed.memories === "object") {
      for (const [channelId, list] of Object.entries(parsed.memories)) {
        if (!Array.isArray(list)) continue;
        const valid = list.filter(
          (m): m is MemoryEntry =>
            Boolean(m) &&
            typeof m.id === "string" &&
            typeof m.text === "string" &&
            typeof m.addedBy === "string" &&
            typeof m.createdAt === "number",
        );
        if (valid.length > 0) {
          memoryStore.set(channelId, valid);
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

    const parseUsageBucket = (raw: unknown): UsageBucket | null => {
      if (!raw || typeof raw !== "object") return null;
      const b = raw as Partial<UsageBucket>;
      if (typeof b.requests !== "number") return null;
      const byModel: Record<string, UsageCounter> = {};
      if (b.byModel && typeof b.byModel === "object") {
        for (const [mName, mc] of Object.entries(b.byModel)) {
          if (mc && typeof mc.requests === "number") {
            byModel[mName] = {
              requests: mc.requests,
              promptTokens:
                typeof mc.promptTokens === "number" ? mc.promptTokens : 0,
              candidatesTokens:
                typeof mc.candidatesTokens === "number"
                  ? mc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof mc.thoughtsTokens === "number" ? mc.thoughtsTokens : 0,
              totalTokens:
                typeof mc.totalTokens === "number" ? mc.totalTokens : 0,
            };
          }
        }
      }
      const byUser: Record<string, UsageUserCounter> = {};
      if (b.byUser && typeof b.byUser === "object") {
        for (const [uid, uc] of Object.entries(b.byUser)) {
          if (uc && typeof uc.name === "string" && typeof uc.requests === "number") {
            byUser[uid] = {
              name: uc.name,
              requests: uc.requests,
              promptTokens:
                typeof uc.promptTokens === "number" ? uc.promptTokens : 0,
              candidatesTokens:
                typeof uc.candidatesTokens === "number"
                  ? uc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof uc.thoughtsTokens === "number" ? uc.thoughtsTokens : 0,
              totalTokens:
                typeof uc.totalTokens === "number" ? uc.totalTokens : 0,
            };
          }
        }
      }
      const byFeature: Record<string, UsageCounter> = {};
      if (b.byFeature && typeof b.byFeature === "object") {
        for (const [fName, fc] of Object.entries(b.byFeature)) {
          if (fc && typeof fc.requests === "number") {
            byFeature[fName] = {
              requests: fc.requests,
              promptTokens:
                typeof fc.promptTokens === "number" ? fc.promptTokens : 0,
              candidatesTokens:
                typeof fc.candidatesTokens === "number"
                  ? fc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof fc.thoughtsTokens === "number" ? fc.thoughtsTokens : 0,
              totalTokens:
                typeof fc.totalTokens === "number" ? fc.totalTokens : 0,
            };
          }
        }
      }
      const byGuild: Record<string, UsageUserCounter> = {};
      if (b.byGuild && typeof b.byGuild === "object") {
        for (const [gid, gc] of Object.entries(b.byGuild)) {
          if (gc && typeof gc.name === "string" && typeof gc.requests === "number") {
            byGuild[gid] = {
              name: gc.name,
              requests: gc.requests,
              promptTokens:
                typeof gc.promptTokens === "number" ? gc.promptTokens : 0,
              candidatesTokens:
                typeof gc.candidatesTokens === "number"
                  ? gc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof gc.thoughtsTokens === "number" ? gc.thoughtsTokens : 0,
              totalTokens:
                typeof gc.totalTokens === "number" ? gc.totalTokens : 0,
            };
          }
        }
      }
      const byHour: Record<string, number> = {};
      if (b.byHour && typeof b.byHour === "object") {
        for (const [hKey, count] of Object.entries(b.byHour)) {
          if (typeof count === "number" && Number.isFinite(count) && count > 0) {
            byHour[hKey] = count;
          }
        }
      }
      const health: UsageHealthStats | undefined =
        b.health && typeof b.health === "object"
          ? {
              successCount:
                typeof b.health.successCount === "number"
                  ? b.health.successCount
                  : 0,
              errorCount:
                typeof b.health.errorCount === "number"
                  ? b.health.errorCount
                  : 0,
              fallbackCount:
                typeof b.health.fallbackCount === "number"
                  ? b.health.fallbackCount
                  : 0,
              totalLatencyMs:
                typeof b.health.totalLatencyMs === "number"
                  ? b.health.totalLatencyMs
                  : 0,
            }
          : undefined;
      return {
        requests: b.requests,
        promptTokens: typeof b.promptTokens === "number" ? b.promptTokens : 0,
        candidatesTokens:
          typeof b.candidatesTokens === "number" ? b.candidatesTokens : 0,
        thoughtsTokens:
          typeof b.thoughtsTokens === "number" ? b.thoughtsTokens : 0,
        totalTokens: typeof b.totalTokens === "number" ? b.totalTokens : 0,
        byModel,
        byUser,
        byFeature,
        byGuild,
        byHour,
        health,
      };
    };

    if (parsed.usageDaily && typeof parsed.usageDaily === "object") {
      for (const [dateKey, raw] of Object.entries(parsed.usageDaily)) {
        const bucket = parseUsageBucket(raw);
        if (bucket) usageDailyStore.set(dateKey, bucket);
      }
    }

    if (parsed.usageMonthly && typeof parsed.usageMonthly === "object") {
      for (const [monthKey, raw] of Object.entries(parsed.usageMonthly)) {
        const bucket = parseUsageBucket(raw);
        if (bucket) usageMonthlyStore.set(monthKey, bucket);
      }
    }

    if (parsed.usageNotifies && typeof parsed.usageNotifies === "object") {
      for (const [id, n] of Object.entries(parsed.usageNotifies)) {
        if (
          n &&
          (n.targetType === "channel" || n.targetType === "dm") &&
          typeof n.targetId === "string" &&
          (n.frequency === "monthly" ||
            n.frequency === "weekly" ||
            n.frequency === "daily") &&
          typeof n.time === "string"
        ) {
          usageNotifyStore.set(id, {
            id,
            targetType: n.targetType,
            targetId: n.targetId,
            frequency: n.frequency,
            time: n.time,
            lastSentDate:
              typeof n.lastSentDate === "string" ? n.lastSentDate : undefined,
            skipIfEmpty:
              typeof n.skipIfEmpty === "boolean" ? n.skipIfEmpty : undefined,
          });
        }
      }
    }

    let totalMemories = 0;
    for (const list of memoryStore.values()) totalMemories += list.length;

    console.log(
      `[State] 保存済み設定を読み込みました (persona: ${personaStore.size}件, thinking: ${thinkingLevelStore.size}件, model: ${modelStore.size}件, thread: ${activeChatThreads.size}件, reminder: ${reminderStore.size}件, digest: ${digestStore.size}件, memory: ${totalMemories}件)`,
    );
  } catch (error) {
    console.error("[State] 保存済み設定の読み込みに失敗しました:", error);
  }
}

loadState();
