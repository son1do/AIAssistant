export interface PersonaConfig {
  label: string;
  instruction: string;
}

export type ThinkingLevelKey = "low" | "medium" | "high";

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
  cachedTokens?: number;
}

export interface UsageUserCounter extends UsageCounter {
  name: string;
}

export type UsageErrorKind = "rate_limit" | "overloaded" | "timeout" | "other";

export interface UsageHealthStats {
  successCount: number;
  errorCount: number;
  fallbackCount: number;
  totalLatencyMs: number;
  maxLatencyMs?: number;
  maxLatencyFeature?: string;
  latencySamples?: number[];
  errorsByType?: Partial<Record<UsageErrorKind, number>>;
  fallbackTransitions?: Record<string, number>;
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

export interface UsageBudgetConfig {
  monthlyBudgetJpy: number;
  alertedMonth80?: string;
  alertedMonth100?: string;
}

export type UsageTokenAlertScope = "guild" | "user";
export type UsageTokenAlertPeriod = "daily" | "monthly";

export interface UsageTokenAlertRule {
  id: string;
  scope: UsageTokenAlertScope;
  targetId: string;
  targetLabel?: string;
  period: UsageTokenAlertPeriod;
  maxTokens: number;
  createdAt: number;
}

export interface GeminiBillingGuildOverride {
  reason?: string;
  updatedAt?: number;
  updatedBy?: string;
}

export interface GeminiBillingConfig {
  enabled: boolean;
  reason?: string;
  autoStopOnBudget100?: boolean;
  updatedAt?: number;
  updatedBy?: string;
  disabledGuilds?: Record<string, GeminiBillingGuildOverride>;
}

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
  useWebhook?: boolean;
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
  seenItemIds?: string[];
  isLive?: boolean;
  includeShorts?: boolean;
  includeLive?: boolean;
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
  lastPrice?: number;
  lastCheckedAt?: number;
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

export interface TempVcChannelMeta {
  guildId: string;
  ownerId: string;
  ownerName: string;
  createdAt: number;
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

export type BirthdayRepeatMode = "yearly" | "once";

export interface GuildBirthdayEntry {
  userId: string;
  userName: string;
  month: number;
  day: number;
  note?: string;
  repeat?: BirthdayRepeatMode;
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
  lastNewsGid?: string;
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
  onboardingEnabled?: boolean;
  onboardingIntroChannelId?: string;
  onboardingRuleText?: string;
  onboardingRoleIds?: string[];
  updatedAt: number;
}

export type PresenceActivityKind =
  | "playing"
  | "watching"
  | "listening"
  | "competing"
  | "custom";

export interface BotPresenceConfig {
  mode: "auto" | "manual";
  kind?: PresenceActivityKind;
  text?: string;
  updatedAt: number;
}

export interface GuildDailyActivityBucket {
  messages: number;
  byChannel: Record<string, number>;
  byHour: Record<string, number>;
  byUser: Record<string, { name: string; count: number }>;
}

export type GuildPetSpecies =
  | "cat"
  | "dog"
  | "dragon"
  | "slime"
  | "penguin"
  | "rabbit"
  | "fox"
  | "panda"
  | "owl"
  | "robot";

export type GuildPetRoomTheme =
  | "default"
  | "tatami"
  | "beach"
  | "camp"
  | "cyber"
  | "space"
  | "library"
  | "onsen"
  | "sky"
  | "amusement";

export type GuildPetBuddy =
  | "none"
  | "chick"
  | "fairy"
  | "ghost"
  | "drone"
  | "butterfly";

export type GuildPetColorVariant =
  | "default"
  | "sakura"
  | "mint"
  | "midnight"
  | "lemon"
  | "lavender"
  | "crimson"
  | "snow";

export type GuildPetFrame =
  | "none"
  | "handheld"
  | "polaroid"
  | "gold"
  | "neon";

export type GuildPetEvolutionRoute = "sun" | "moon" | "legend";

export type GuildPetPersonality =
  | "balanced"
  | "gourmet"
  | "playful"
  | "neat"
  | "adventurer"
  | "affectionate";

export type GuildPetWeatherCondition = "clear" | "cloudy" | "rain" | "snow";

export interface GuildPetHomecomingVisit {
  generation: number;
  name: string;
  species: GuildPetSpecies;
  isShiny: boolean;
  evolutionRoute?: GuildPetEvolutionRoute;
  startedAt: number;
  endsAt: number;
}

export interface GuildPetActionStats {
  feed?: number;
  play?: number;
  clean?: number;
  talk?: number;
  gift?: number;
  heal?: number;
}

export type GuildPetAdventureCourse = "park" | "forest" | "ruins";

export interface GuildPetAdventureState {
  course: GuildPetAdventureCourse;
  startedById: string;
  startedByName: string;
  startedAt: number;
  endsAt: number;
}

export type GuildPetAccessory =
  | "none"
  | "ribbon"
  | "tophat"
  | "sunglasses"
  | "scarf"
  | "flower"
  | "halo"
  | "horns"
  | "headphones"
  | "wizard"
  | "glasses"
  | "cape"
  | "crown";

export type GuildPetDecor =
  | "none"
  | "arcade"
  | "aquarium"
  | "bookshelf"
  | "plushie"
  | "cake";

export type GuildPetSeason =
  | "auto"
  | "none"
  | "sakura"
  | "rain"
  | "autumn"
  | "snow"
  | "halloween"
  | "christmas";

export interface GuildPetState {
  guildId: string;
  name: string;
  species: GuildPetSpecies;
  xp: number;
  level: number;
  hunger: number; // 0-100
  happiness: number; // 0-100
  cleanliness: number; // 0-100
  lastDecayAt: number;
  roomTheme?: GuildPetRoomTheme;
  accessory?: GuildPetAccessory;
  decor?: GuildPetDecor;
  season?: GuildPetSeason;
  buddy?: GuildPetBuddy;
  colorVariant?: GuildPetColorVariant;
  frame?: GuildPetFrame;
  evolutionRoute?: GuildPetEvolutionRoute;
  isShiny?: boolean;
  isSick?: boolean;
  activeAdventure?: GuildPetAdventureState;
  souvenirs?: Record<string, number>;
  adventureCount?: number;
  miniGameCount?: number;
  treatCount?: number;
  actionStats?: GuildPetActionStats;
  weatherAreaKey?: string;
  weatherCondition?: GuildPetWeatherCondition;
  weatherUpdatedAt?: number;
  visitingAlumni?: GuildPetHomecomingVisit;
  lastHomecomingCheckAt?: number;
  unlockedRooms?: GuildPetRoomTheme[];
  unlockedAccessories?: GuildPetAccessory[];
  lastGiftDateByUser?: Record<string, string>; // userId -> "YYYY-MM-DD"
  celebratedMilestones?: number[]; // お祝い済みの記念日日数 (7, 30, 100, 365)
  lastActionBy?: string;
  lastActionText?: string;
  lastActionAt?: number;
  panelChannelId?: string;
  panelMessageId?: string;
  careCounts: Record<string, { name: string; count: number }>;
  createdAt: number;
}

export interface GuildPetHallOfFameEntry {
  generation: number;
  name: string;
  species: GuildPetSpecies;
  stageTitle: string;
  stageEmoji: string;
  evolutionRoute?: GuildPetEvolutionRoute;
  level: number;
  xp: number;
  isShiny: boolean;
  daysTogether: number;
  totalCare: number;
  adventureCount: number;
  mvpCarerName?: string;
  mvpCarerCount?: number;
  adoptedAt: number;
  graduatedAt: number;
}

export interface GuildCoinUserEntry {
  userId: string;
  userName: string;
  balance: number;
  totalEarned: number;
  lastDailyDate?: string; // "YYYY-MM-DD"
  dailyStreak: number;
  equippedTitle?: string;
  ownedTitles: string[];
  gachaPulls: number;
  /** UR 未排出の連続ガチャ回数（50回で天井 UR 確定） */
  gachaPityCount?: number;
  /** /coin custom-role で購入した本人専用ロール ID */
  customRoleId?: string;
  collection: Record<string, number>; // itemId -> count
  updatedAt: number;
}

export type GuildBetStatus = "open" | "locked" | "resolved" | "cancelled";

export interface GuildBetWager {
  userId: string;
  userName: string;
  optionIndex: number;
  amount: number;
  placedAt: number;
}

export interface GuildBetEvent {
  id: string;
  guildId: string;
  channelId: string;
  messageId?: string;
  title: string;
  options: string[];
  creatorId: string;
  creatorName: string;
  status: GuildBetStatus;
  bets: Record<string, GuildBetWager>;
  winnerIndex?: number;
  createdAt: number;
  resolvedAt?: number;
}

export interface BlueskyWatchEntry {
  id: string;
  channelId: string;
  userId: string;
  handle: string;
  displayName?: string;
  keywords: string[];
  excludeReposts: boolean;
  mentionRoleId?: string;
  seenPostUris: string[];
  createdAt: number;
}

export interface WebDiffWatchEntry {
  id: string;
  channelId: string;
  userId: string;
  url: string;
  label: string;
  keywords: string[];
  mentionRoleId?: string;
  lastHash?: string;
  lastSnippet?: string;
  lastMatchedKeywords?: string[];
  lastCheckedAt?: number;
  createdAt: number;
}

export type AutomationTriggerType =
  | "role_added"
  | "vc_threshold"
  | "image_posted"
  | "keyword_match"
  | "reaction_count"
  | "schedule_time";

export type AutomationActionType =
  | "send_message"
  | "create_thread"
  | "add_reaction"
  | "remove_role"
  | "send_dm"
  | "grant_coins";

export interface GuildAutomationRule {
  id: string;
  guildId: string;
  name: string;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  triggerChannelId?: string;
  triggerRoleId?: string;
  triggerCount?: number;
  triggerKeyword?: string;
  /** reaction_count 用絵文字（空なら全絵文字対象） */
  triggerEmoji?: string;
  /** schedule_time 用 JST 時刻 ("HH:MM") */
  triggerTimeJst?: string;
  actionType: AutomationActionType;
  actionChannelId?: string;
  actionRoleId?: string;
  actionCoins?: number;
  actionMessage?: string;
  actionThreadName?: string;
  actionEmoji?: string;
  cooldownSec: number;
  hitCount: number;
  lastTriggeredAt?: number;
  /** schedule_time の同日二重実行防止用 ("YYYY-MM-DD") */
  lastRunDateJst?: string;
  createdAt: number;
}

export interface GuildIntroStatsEntry {
  userId: string;
  userName: string;
  introCorrect: number;
  anisonCorrect: number;
  totalCorrect: number;
  updatedAt: number;
}

export interface GuildThanksUserEntry {
  userId: string;
  userName: string;
  count: number;
  coinsReceived: number;
}

export interface GuildThanksMonthlyBucket {
  guildId: string;
  month: string; // YYYY-MM
  totalThanks: number;
  users: Record<string, GuildThanksUserEntry>;
}

export interface GuildUserVcJingleEntry {
  guildId: string;
  userId: string;
  sfxId: string;
  enabled: boolean;
  unlockedSfxIds: string[];
  updatedAt: number;
}

export interface GuildMusicTrackStatEntry {
  key: string;
  title: string;
  artist: string;
  query: string;
  url?: string;
  thumbnail?: string;
  durationSec: number;
  playCount: number;
  favorite: boolean;
  lastPlayedAt: number;
}

export interface GuildMusicPlaylistEntry {
  id: string;
  guildId: string;
  name: string;
  queries: string[];
  createdAt: number;
  updatedAt: number;
}

export type GuildSuggestStatus = "open" | "reviewing" | "accepted" | "declined";

export interface GuildSuggestConfig {
  guildId: string;
  channelId: string;
  counter: number;
  updatedAt: number;
}

export interface GuildSuggestionEntry {
  id: string;
  number: number;
  guildId: string;
  channelId: string;
  messageId?: string;
  authorId: string;
  authorName: string;
  anonymous: boolean;
  title: string;
  body: string;
  status: GuildSuggestStatus;
  upvotes: string[];
  downvotes: string[];
  reviewedBy?: string;
  reviewedAt?: number;
  reviewNote?: string;
  createdAt: number;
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

export interface ScheduledAnnouncementButton {
  label: string;
  url: string;
}

export interface ScheduledAnnouncementEmbed {
  mode?: "embed" | "v2";
  title?: string;
  description?: string;
  color?: string; // "#58a6ff" 形式
  footer?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  buttons?: ScheduledAnnouncementButton[];
}

export interface ScheduledAnnouncementAttachment {
  id: string;
  fileName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ScheduledAnnouncementEntry {
  id: string;
  channelId: string;
  extraChannelIds?: string[];
  sendAt: number;
  content?: string;
  embed?: ScheduledAnnouncementEmbed;
  attachments?: ScheduledAnnouncementAttachment[];
  remindBeforeMinutes?: number;
  remindedAt?: number;
  createdAt: number;
}

export interface PostedAnnouncementEntry {
  id: string;
  channelId: string;
  messageId: string;
  content?: string;
  embed?: ScheduledAnnouncementEmbed;
  postedAt: number;
  updatedAt?: number;
}

export interface AnnouncementDraftEntry {
  id: string;
  name: string;
  channelId?: string;
  extraChannelIds?: string[];
  content?: string;
  embed?: ScheduledAnnouncementEmbed;
  remindBeforeMinutes?: number;
  updatedAt: number;
}

export interface GuildRecruitEntry {
  id: string;
  guildId: string;
  channelId: string;
  messageId?: string;
  voiceChannelId?: string;
  autoCreateVc?: boolean;
  title: string;
  slots: number;
  note?: string;
  hostId: string;
  hostName: string;
  members: string[];
  waitlist: string[];
  closed: boolean;
  fullNotified: boolean;
  createdAt: number;
  closedAt?: number;
}

export interface GuildRecruitTemplate {
  id: string;
  guildId: string;
  name: string;
  title: string;
  need: number;
  note?: string;
  autoCreateVc?: boolean;
  createdAt: number;
}

export interface VcStatsUserEntry {
  name: string;
  seconds: number;
  sessions: number;
}

export interface VcStatsPairEntry {
  userA: string;
  userB: string;
  nameA: string;
  nameB: string;
  seconds: number;
}

export interface VcAccessLogEntry {
  ts: number;
  guildId: string;
  userId: string;
  userName: string;
  action: "join" | "leave" | "move";
  channelId: string;
  channelName: string;
  fromChannelId?: string;
  fromChannelName?: string;
  durationSec?: number;
}

export interface GuildVcStatsMonthly {
  guildId: string;
  month: string; // YYYY-MM
  /** 重複なしの実通話時間（VC に 1 人以上滞在していた合計秒数） */
  totalRoomSeconds?: number;
  /** VC ルームが 0 人→1 人以上でアクティブになった回数（重複なし） */
  totalRoomSessions?: number;
  users: Record<string, VcStatsUserEntry>;
  pairs: Record<string, VcStatsPairEntry>;
  byHour: Record<string, number>; // "0".."23" -> seconds
  /** JST 曜日×時間帯別の実通話秒数 ("0-0".."6-23", 0=日..6=土) */
  byDowHour?: Record<string, number>;
}

export interface GuildThreadKeeperConfig {
  guildId: string;
  keptThreadIds: string[];
  autoCloseChannelHours: Record<string, number>; // parentChannelId -> hours
}

export interface GuildFaqEntry {
  id: string;
  guildId: string;
  title: string;
  content: string;
  tags: string[];
  createdBy: string;
  createdAt: number;
}

export interface PersonaScheduleRule {
  id: string;
  channelId: string;
  label: string;
  instruction: string;
  startHour: number; // 0..23 (JST)
  endHour: number; // 0..23 (JST, start > end は日またぎ)
  daysOfWeek?: number[]; // 0(日)..6(土) 省略時は全曜日
}

export interface GuildEmojiUsageEntry {
  id: string;
  name: string;
  kind: "emoji" | "sticker";
  animated?: boolean;
  messageCount: number;
  reactionCount: number;
  lastUsedAt: number;
}

export type GuildQaStatus = "open" | "answered" | "dismissed";

export interface GuildQaConfig {
  guildId: string;
  channelId: string;
  defaultTargetId?: string;
  counter: number;
  updatedAt: number;
}

export interface GuildQaEntry {
  id: string;
  number: number;
  guildId: string;
  channelId: string;
  messageId?: string;
  question: string;
  targetUserId?: string;
  targetUserName?: string;
  status: GuildQaStatus;
  answer?: string;
  answeredBy?: string;
  answeredAt?: number;
  createdAt: number;
}

export type GuildTriggerMatchMode = "contains" | "exact" | "startsWith";

export interface GuildKeywordTriggerEntry {
  id: string;
  guildId: string;
  keyword: string;
  matchMode: GuildTriggerMatchMode;
  reaction?: string;
  reply?: string;
  cooldownSec: number;
  enabled: boolean;
  hitCount: number;
  createdBy: string;
  createdAt: number;
}

export type TtsEngineType = "local" | "gemini" | "voicevox";

export interface GuildTtsConfig {
  guildId: string;
  engine: TtsEngineType;
  voice: string;
  speed: number;
  readJoinLeave: boolean;
  readAuthorName: boolean;
  maxLength: number;
  /** key: 変換前ワード, value: 読み方 */
  dictionary: Record<string, string>;
}

export type ExternalWebhookEventKind =
  | "anomaly"
  | "budget"
  | "monitor"
  | "error"
  | "breaker"
  | "test";

export type ExternalWebhookFormat = "generic" | "slack" | "discord";

export interface ExternalWebhookTarget {
  id: string;
  name: string;
  url: string;
  format: ExternalWebhookFormat;
  enabled: boolean;
  events: ExternalWebhookEventKind[];
  secret?: string;
  createdAt: number;
  lastSentAt?: number;
  lastStatus?: number;
  lastError?: string;
  sentCount?: number;
  errorCount?: number;
}

export type ImageGalleryCategory =
  | "food"
  | "screenshot"
  | "illustration"
  | "photo"
  | "meme"
  | "other";

export interface GuildImageGalleryEntry {
  id: string;
  guildId: string;
  channelId: string;
  channelName: string;
  messageId: string;
  messageUrl: string;
  authorId: string;
  authorName: string;
  imageUrl: string;
  fileName: string;
  caption: string;
  category: ImageGalleryCategory;
  summary: string;
  tags: string[];
  aiTagged: boolean;
  createdAt: number;
}

export interface GuildImageGalleryConfig {
  enabled: boolean;
}

export interface WolDeviceEntry {
  id: string;
  guildId: string;
  name: string;
  macAddress: string;
  broadcastIp: string;
  port: number;
  lastTriggeredAt?: number;
  createdAt: number;
}

export interface SmartHomeActionEntry {
  id: string;
  guildId: string;
  name: string;
  emoji: string;
  url: string;
  method: "POST" | "GET";
  headers?: Record<string, string>;
  bodyJson?: string;
  lastTriggeredAt?: number;
  lastStatus?: string;
  createdAt: number;
}

export interface ShortLinkEntry {
  code: string;
  targetUrl: string;
  label?: string;
  guildId?: string;
  creatorId?: string;
  clicks: number;
  createdAt: number;
}

export interface PersistedState {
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
  commandUsageDaily?: Record<string, Record<string, number>>;
  commandUsageTotal?: Record<string, number>;
  usageNotifies?: Record<string, UsageNotifyConfig>;
  usageBudget?: UsageBudgetConfig;
  usageTokenAlerts?: Record<string, UsageTokenAlertRule>;
  geminiBilling?: GeminiBillingConfig;
  backupMaxGenerations?: number;
  errorSummaryResetAt?: number;
  mutedChannels?: string[];
  adminGuardGuilds?: string[];
  dailyFortunes?: Record<string, DailyFortuneEntry>;
  guildQuotes?: Record<string, GuildQuoteEntry[]>;
  guildQuoteConfigs?: Record<string, GuildQuoteConfig>;
  guildImageGallery?: Record<string, GuildImageGalleryEntry[]>;
  guildImageGalleryConfigs?: Record<string, GuildImageGalleryConfig>;
  wolDevices?: WolDeviceEntry[];
  smartHomeActions?: SmartHomeActionEntry[];
  shortLinks?: ShortLinkEntry[];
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
  tempVcMeta?: Record<string, TempVcChannelMeta>;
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
  botPresence?: BotPresenceConfig;
  ephemeralAutoDeleteSec?: number;
  guildActivityDaily?: Record<string, Record<string, GuildDailyActivityBucket>>;
  guildPets?: Record<string, GuildPetState>;
  guildPetHallOfFame?: Record<string, GuildPetHallOfFameEntry[]>;
  guildCoins?: Record<string, Record<string, GuildCoinUserEntry>>;
  guildSuggestConfigs?: Record<string, GuildSuggestConfig>;
  guildSuggestions?: Record<string, GuildSuggestionEntry>;
  guildRecruits?: Record<string, GuildRecruitEntry>;
  guildEmojiUsage?: Record<string, Record<string, GuildEmojiUsageEntry>>;
  guildQaConfigs?: Record<string, GuildQaConfig>;
  guildQaEntries?: Record<string, GuildQaEntry>;
  guildKeywordTriggers?: Record<string, GuildKeywordTriggerEntry[]>;
  scheduledAnnouncements?: ScheduledAnnouncementEntry[];
  announcementDrafts?: AnnouncementDraftEntry[];
  postedAnnouncements?: PostedAnnouncementEntry[];
  recruitTemplates?: GuildRecruitTemplate[];
  vcStatsMonthly?: Record<string, GuildVcStatsMonthly>;
  threadKeeperConfigs?: Record<string, GuildThreadKeeperConfig>;
  ttsConfigs?: Record<string, GuildTtsConfig>;
  guildBets?: Record<string, GuildBetEvent>;
  blueskyWatches?: BlueskyWatchEntry[];
  webDiffWatches?: WebDiffWatchEntry[];
  guildAutomationRules?: GuildAutomationRule[];
  guildIntroStats?: Record<string, Record<string, GuildIntroStatsEntry>>;
  guildThanksMonthly?: Record<string, GuildThanksMonthlyBucket>;
  guildUserVcJingles?: Record<string, GuildUserVcJingleEntry>;
  guildMusicPlaylists?: GuildMusicPlaylistEntry[];
  guildMusicTrackStats?: Record<string, Record<string, GuildMusicTrackStatEntry>>;
  guildDisabledCommands?: Record<string, string[]>;
  externalWebhooks?: ExternalWebhookTarget[];
  guildVcAccessLogs?: Record<string, VcAccessLogEntry[]>;
  guildFaqs?: GuildFaqEntry[];
  autoModelRoutingChannels?: string[];
  personaSchedules?: Record<string, PersonaScheduleRule[]>;
}
