import { persistState, registerStateSlice } from "./persistence.js";
import type {
  AnnouncementDraftEntry,
  CountdownEntry,
  DigestConfig,
  GitHubWatchEntry,
  PostedAnnouncementEntry,
  PriceAlertEntry,
  QuakeAlertConfig,
  ReminderEntry,
  RssSubscriptionEntry,
  ScheduledAnnouncementEntry,
  SteamWatchEntry,
  TrainAlertEntry,
  WatchSubscription,
  WeatherAlertConfig,
} from "./types.js";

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

// --- スケジュール予約投稿（ダッシュボード） ---
const scheduledAnnouncementStore = new Map<string, ScheduledAnnouncementEntry>();

export function getAllScheduledAnnouncements(): ScheduledAnnouncementEntry[] {
  return [...scheduledAnnouncementStore.values()].sort(
    (a, b) => a.sendAt - b.sendAt,
  );
}

export function saveScheduledAnnouncement(
  entry: ScheduledAnnouncementEntry,
): void {
  scheduledAnnouncementStore.set(entry.id, {
    ...entry,
    embed: entry.embed ? { ...entry.embed } : undefined,
  });
  persistState();
}

export function removeScheduledAnnouncement(
  id: string,
): ScheduledAnnouncementEntry | undefined {
  const existing = scheduledAnnouncementStore.get(id);
  if (!existing) return undefined;
  scheduledAnnouncementStore.delete(id);
  persistState();
  return existing;
}

const announcementDraftStore = new Map<string, AnnouncementDraftEntry>();

export function getAllAnnouncementDrafts(): AnnouncementDraftEntry[] {
  return [...announcementDraftStore.values()].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
}

export function saveAnnouncementDraft(entry: AnnouncementDraftEntry): void {
  announcementDraftStore.set(entry.id, {
    ...entry,
    extraChannelIds: entry.extraChannelIds ? [...entry.extraChannelIds] : undefined,
    embed: entry.embed ? { ...entry.embed } : undefined,
  });
  if (announcementDraftStore.size > 50) {
    const oldest = getAllAnnouncementDrafts().slice(50);
    for (const d of oldest) announcementDraftStore.delete(d.id);
  }
  persistState();
}

export function removeAnnouncementDraft(id: string): boolean {
  const deleted = announcementDraftStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

const postedAnnouncementStore = new Map<string, PostedAnnouncementEntry>();

export function getAllPostedAnnouncements(): PostedAnnouncementEntry[] {
  return [...postedAnnouncementStore.values()].sort(
    (a, b) => (b.updatedAt ?? b.postedAt) - (a.updatedAt ?? a.postedAt),
  );
}

export function getPostedAnnouncement(
  id: string,
): PostedAnnouncementEntry | undefined {
  return postedAnnouncementStore.get(id);
}

export function savePostedAnnouncement(entry: PostedAnnouncementEntry): void {
  postedAnnouncementStore.set(entry.id, {
    ...entry,
    embed: entry.embed
      ? {
          ...entry.embed,
          buttons: entry.embed.buttons?.map((b) => ({ ...b })),
        }
      : undefined,
  });
  if (postedAnnouncementStore.size > 50) {
    const oldest = [...postedAnnouncementStore.values()]
      .sort((a, b) => a.postedAt - b.postedAt)
      .slice(0, postedAnnouncementStore.size - 50);
    for (const o of oldest) postedAnnouncementStore.delete(o.id);
  }
  persistState();
}

export function removePostedAnnouncement(id: string): boolean {
  const deleted = postedAnnouncementStore.delete(id);
  if (deleted) persistState();
  return deleted;
}


export function getAlertStateCounts() {
  return {
    reminders: reminderStore.size,
    digests: digestStore.size,
  };
}

registerStateSlice({
  serialize: () => ({
    reminders: [...reminderStore.values()],
    digests: Object.fromEntries(digestStore),
    watchSubscriptions: [...watchSubscriptionStore.values()],
    githubWatches: [...githubWatchStore.values()],
    weatherAlerts: Object.fromEntries(weatherAlertStore),
    priceAlerts: [...priceAlertStore.values()],
    quakeAlerts: Object.fromEntries(quakeAlertStore),
    rssSubscriptions: [...rssSubscriptionStore.values()],
    countdowns: [...countdownStore.values()],
    steamWatches: [...steamWatchStore.values()],
    trainAlerts: [...trainAlertStore.values()],
    scheduledAnnouncements: [...scheduledAnnouncementStore.values()],
    announcementDrafts: [...announcementDraftStore.values()],
    postedAnnouncements: [...postedAnnouncementStore.values()],
  }),
  hydrate: (parsed) => {
    if (Array.isArray(parsed.postedAnnouncements)) {
      for (const p of parsed.postedAnnouncements) {
        if (
          p &&
          typeof p.id === "string" &&
          typeof p.channelId === "string" &&
          typeof p.messageId === "string"
        ) {
          postedAnnouncementStore.set(p.id, {
            ...p,
            embed: p.embed
              ? {
                  ...p.embed,
                  buttons: Array.isArray(p.embed.buttons)
                    ? p.embed.buttons.map((b) => ({ ...b }))
                    : undefined,
                }
              : undefined,
          });
        }
      }
    }
    if (Array.isArray(parsed.scheduledAnnouncements)) {
      for (const s of parsed.scheduledAnnouncements) {
        if (
          s &&
          typeof s.id === "string" &&
          typeof s.channelId === "string" &&
          typeof s.sendAt === "number"
        ) {
          scheduledAnnouncementStore.set(s.id, {
            ...s,
            extraChannelIds: Array.isArray(s.extraChannelIds)
              ? s.extraChannelIds.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
              : undefined,
            embed: s.embed ? { ...s.embed } : undefined,
            attachments: Array.isArray(s.attachments)
              ? s.attachments.map((a) => ({ ...a }))
              : undefined,
          });
        }
      }
    }
    if (Array.isArray(parsed.announcementDrafts)) {
      for (const d of parsed.announcementDrafts) {
        if (d && typeof d.id === "string" && typeof d.name === "string") {
          announcementDraftStore.set(d.id, {
            ...d,
            extraChannelIds: Array.isArray(d.extraChannelIds)
              ? d.extraChannelIds.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
              : undefined,
            embed: d.embed ? { ...d.embed } : undefined,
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
            seenItemIds: Array.isArray(w.seenItemIds)
              ? w.seenItemIds.filter((x): x is string => typeof x === "string")
              : undefined,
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

  },
});
