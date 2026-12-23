import type http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ChannelPermissionCheckEntry } from "../../discord/permissionCheck.js";
import type { ActiveTempVcSnapshot } from "../../discord/tempVc.js";
import type { resolveWatchTarget } from "../../discord/watchNotifier.js";
import type {
  GuildSuggestionEntry,
  ScheduledAnnouncementAttachment,
  ScheduledAnnouncementEmbed,
  ThinkingLevelKey,
  UsageNotifyConfig,
} from "../../state/types.js";
import type { getGuildEvent } from "../../state.js";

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
    channelPermissionChecks?: ChannelPermissionCheckEntry[];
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
    attachments?: ScheduledAnnouncementAttachment[];
  }) => Promise<{ messageId?: string } | undefined | void>;
  onEditAnnouncement?: (input: {
    channelId: string;
    messageId: string;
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
  onPostVerifyPanel?: (input: {
    channelId: string;
    roleId: string;
    title?: string;
    description?: string;
    challenge: boolean;
  }) => Promise<{ messageId: string; roleName: string }>;
  onRefreshSticky?: (channelId: string) => Promise<void>;
  onTestWelcome?: (input: {
    channelId: string;
    welcomeMessage?: string;
    leaveMessage?: string;
    sendLeave: boolean;
  }) => Promise<{ messageId: string; embedCount: number }>;
  onRemindEvent?: (input: {
    event: NonNullable<ReturnType<typeof getGuildEvent>>;
    message?: string;
    mentionJoined: boolean;
    mentionMaybe: boolean;
  }) => Promise<{ messageId: string; mentionedCount: number }>;
  fetchPriceQuoteFn?: (
    symbol: string,
  ) => Promise<{ price: number; currency: string }>;
  onTestUsageNotify?: (cfg: UsageNotifyConfig) => Promise<"sent" | "skipped">;
  getActiveTempVcs?: () => ActiveTempVcSnapshot[];
  onDeleteTempVc?: (
    channelId: string,
  ) => Promise<{ deletedDiscord: boolean; removedTracking: boolean }>;
  onCleanupEmptyTempVcs?: () => Promise<{
    checked: number;
    deleted: number;
    removedStale: number;
    skippedActive: number;
  }>;
  onPublishRecap?: (input: {
    guildId: string;
    guildName: string;
    channelId: string;
    monthKey: string;
    useAi: boolean;
    customEditorial?: string;
  }) => Promise<{ messageId: string; monthLabel: string }>;
  onSyncGuildCommands?: (
    guildId: string,
  ) => Promise<{ commandCount: number; aiHidden: boolean }>;
  onLeaveGuild?: (
    guildId: string,
  ) => Promise<{ guildId: string; guildName: string }>;
  onJoinVoiceChannel?: (input: {
    guildId: string;
    channelId: string;
  }) => Promise<{ voiceChannelId: string; voiceChannelName: string }>;
  onLeaveVoiceChannel?: (
    guildId?: string,
  ) => Promise<{ disconnectedGuildIds: string[] }>;
  onTestAnomalyAlert?: () => Promise<{ sentChannel: boolean; sentDm: boolean }>;
  onTestHostResourceAlert?: () => Promise<{
    sentChannel: boolean;
    sentDm: boolean;
  }>;
  onTestAutoHealAlert?: () => Promise<{
    sentChannel: boolean;
    sentDm: boolean;
  }>;
  onSendCameraSnapshot?: (input: {
    channelId: string;
    sourceId: string;
  }) => Promise<{ fileName: string; sizeKb: number }>;
  onSendMorningBriefing?: (
    channelId?: string,
  ) => Promise<{ channelId: string; cityName: string }>;
  onSendRemoteBackup?: (
    channelId: string,
  ) => Promise<{ fileName: string; sizeKb: number }>;
  onGenerateOgiriPreview?: (input: {
    mode: "text" | "photo";
    theme?: string;
    excludeTopics?: string[];
    excludePhotoUrls?: string[];
  }) => Promise<{
    mode: "text" | "photo";
    topic: string;
    theme?: string;
    photoUrl?: string;
    photoAlt?: string;
    photoPageUrl?: string;
    photoPreviewDataUrl?: string;
  }>;
  onPublishOgiri?: (input: {
    channelId: string;
    mode: "text" | "photo";
    topic: string;
    theme?: string;
    judgeStyle: "standard" | "strict" | "sweet" | "kansai";
    timeInput: string;
    photoUrl?: string;
    photoAlt?: string;
    photoPageUrl?: string;
  }) => Promise<{
    messageId: string;
    channelId: string;
    guildId?: string;
    endUnix: number;
    topic: string;
    mode: "text" | "photo";
  }>;
  onScanChannelMemorySuggestions?: (input: {
    channelId: string;
    limit?: number;
  }) => Promise<{
    channelId: string;
    suggestionId?: string;
    candidates: string[];
  }>;
  onRefreshGalleryImageUrl?: (input: {
    guildId: string;
    channelId: string;
    messageId: string;
    fileName: string;
  }) => Promise<string | null>;
}

export interface RunningDashboardServer {
  server: http.Server;
  url: string;
  port: number;
  tailscaleUrls: string[];
  close(): Promise<void>;
}

export interface DashboardServerHandle {
  server: http.Server;
  dispose(): void;
}

export interface DashboardClientStats {
  guilds: number;
  pingMs: number;
  botTag?: string;
  guildNames?: Record<string, string>;
  permissionChecks?: Array<{
    guildId: string;
    guildName: string;
    missing: string[];
  }>;
  channelPermissionChecks?: ChannelPermissionCheckEntry[];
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
}

export interface MetricsHistoryPoint {
  ts: number;
  rssMb: number;
  heapMb: number;
  pingMs: number;
}

export interface AdjustmentLogEntry {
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
}

export interface DashboardAuditLogEntry {
  ts: number;
  method: string;
  path: string;
  category: string;
  label: string;
  statusCode: number;
  ok: boolean;
}

export interface DashboardRouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  method: string;
  url: URL;
  options: Omit<DashboardOptions, "port" | "host">;
  clientStats: DashboardClientStats;
  guildNames: Record<string, string>;
  metricsHistory: MetricsHistoryPoint[];
  adjustmentLogs: AdjustmentLogEntry[];
  authRole?: "admin" | "readonly";
  authLabel?: string;
  sessionId?: string;
}
