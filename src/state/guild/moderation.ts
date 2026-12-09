import { persistState, registerStateSlice } from "../persistence.js";
import type {
  BotPresenceConfig,
  ChannelStickyConfig,
  GuildAuditLogConfig,
  GuildAutoModConfig,
  GuildTempVcConfig,
  GuildTicketConfig,
  GuildWelcomeConfig,
  TempVcChannelMeta,
} from "../types.js";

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
const trackedTempVcMeta = new Map<string, TempVcChannelMeta>();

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

export function addTrackedTempVc(
  channelId: string,
  meta?: TempVcChannelMeta,
): void {
  let changed = false;
  if (!trackedTempVcChannels.has(channelId)) {
    trackedTempVcChannels.add(channelId);
    changed = true;
  }
  if (meta) {
    trackedTempVcMeta.set(channelId, meta);
    changed = true;
  }
  if (changed) persistState();
}

export function removeTrackedTempVc(channelId: string): boolean {
  const deleted = trackedTempVcChannels.delete(channelId);
  const metaDeleted = trackedTempVcMeta.delete(channelId);
  if (deleted || metaDeleted) persistState();
  return deleted;
}

export function getTrackedTempVcMeta(
  channelId: string,
): TempVcChannelMeta | undefined {
  return trackedTempVcMeta.get(channelId);
}

export function getAllTrackedTempVcMetas(): Record<string, TempVcChannelMeta> {
  return Object.fromEntries(trackedTempVcMeta);
}

export function isTrackedTempVc(channelId: string): boolean {
  return trackedTempVcChannels.has(channelId);
}

export function getAllTrackedTempVcs(): string[] {
  return [...trackedTempVcChannels];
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

// --- Bot プレゼンス（プレイ中・ステータス表示）設定 (/admin presence) ---
let botPresenceConfig: BotPresenceConfig = {
  mode: "auto",
  updatedAt: 0,
};

export function getBotPresenceConfig(): BotPresenceConfig {
  return { ...botPresenceConfig };
}

export function setBotPresenceConfig(cfg: BotPresenceConfig): void {
  botPresenceConfig = { ...cfg };
  persistState();
}

// --- Ephemeral 応答の自動削除設定 (/admin ephemeral) ---
export const EPHEMERAL_AUTO_DELETE_MIN_SEC = 5;
export const EPHEMERAL_AUTO_DELETE_MAX_SEC = 600;

let ephemeralAutoDeleteSec = 0;

export function getEphemeralAutoDeleteSeconds(): number {
  return ephemeralAutoDeleteSec;
}

export function setEphemeralAutoDeleteSeconds(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    ephemeralAutoDeleteSec = 0;
  } else {
    ephemeralAutoDeleteSec = Math.min(
      EPHEMERAL_AUTO_DELETE_MAX_SEC,
      Math.max(EPHEMERAL_AUTO_DELETE_MIN_SEC, Math.round(seconds)),
    );
  }
  persistState();
  return ephemeralAutoDeleteSec;
}

export function getDashboardModerationSnapshot() {
  return {
    auditLogs: Object.fromEntries(guildAuditLogStore),
    autoMods: Object.fromEntries(guildAutoModStore),
    tempVcs: Object.fromEntries(guildTempVcStore),
    ticketConfigs: Object.fromEntries(guildTicketConfigStore),
    stickies: Object.fromEntries(stickyMessageStore),
    welcomes: Object.fromEntries(guildWelcomeStore),
  };
}


registerStateSlice({
  serialize: () => ({
    guildAuditLogs: Object.fromEntries(guildAuditLogStore),
    guildAutoMods: Object.fromEntries(guildAutoModStore),
    guildTempVcs: Object.fromEntries(guildTempVcStore),
    tempVcChannels: [...trackedTempVcChannels],
    tempVcMeta: Object.fromEntries(trackedTempVcMeta),
    guildTicketConfigs: Object.fromEntries(guildTicketConfigStore),
    stickyMessages: Object.fromEntries(stickyMessageStore),
    guildWelcomes: Object.fromEntries(guildWelcomeStore),
    botPresence: botPresenceConfig,
    ephemeralAutoDeleteSec,
  }),
  hydrate: (parsed) => {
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

    if (parsed.tempVcMeta && typeof parsed.tempVcMeta === "object") {
      for (const [chId, meta] of Object.entries(parsed.tempVcMeta)) {
        if (
          meta &&
          typeof meta.guildId === "string" &&
          typeof meta.ownerId === "string"
        ) {
          trackedTempVcMeta.set(chId, {
            guildId: meta.guildId,
            ownerId: meta.ownerId,
            ownerName:
              typeof meta.ownerName === "string" && meta.ownerName
                ? meta.ownerName
                : meta.ownerId,
            createdAt:
              typeof meta.createdAt === "number" ? meta.createdAt : Date.now(),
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

    if (parsed.botPresence && typeof parsed.botPresence === "object") {
      const bp = parsed.botPresence;
      const mode = bp.mode === "manual" ? "manual" : "auto";
      const validKinds = new Set([
        "playing",
        "watching",
        "listening",
        "competing",
        "custom",
      ]);
      botPresenceConfig = {
        mode,
        kind:
          typeof bp.kind === "string" && validKinds.has(bp.kind)
            ? bp.kind
            : undefined,
        text: typeof bp.text === "string" ? bp.text : undefined,
        updatedAt: typeof bp.updatedAt === "number" ? bp.updatedAt : Date.now(),
      };
    }

    if (
      typeof parsed.ephemeralAutoDeleteSec === "number" &&
      Number.isFinite(parsed.ephemeralAutoDeleteSec) &&
      parsed.ephemeralAutoDeleteSec > 0
    ) {
      ephemeralAutoDeleteSec = Math.min(
        EPHEMERAL_AUTO_DELETE_MAX_SEC,
        Math.max(
          EPHEMERAL_AUTO_DELETE_MIN_SEC,
          Math.round(parsed.ephemeralAutoDeleteSec),
        ),
      );
    } else {
      ephemeralAutoDeleteSec = 0;
    }

  },
});
