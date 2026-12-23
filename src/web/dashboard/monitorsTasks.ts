import crypto from "node:crypto";
import { externalApiBreaker } from "../../discord/circuitBreaker.js";
import {
  calculatePriceAlertProgress,
  fetchMarketQuote,
} from "../../discord/priceAlert.js";
import {
  cleanupAnnouncementAttachments,
  resolveAnnouncementTargetChannels,
} from "../../discord/scheduledAnnouncements.js";
import { resolveWatchTarget } from "../../discord/watchNotifier.js";
import { findWeatherArea, WEATHER_AREAS } from "../../discord/weatherAlert.js";
import {
  addReminder,
  getAllAnnouncementDrafts,
  getAllDigests,
  getAllGitHubWatches,
  getAllPriceAlerts,
  getAllQuakeAlerts,
  getAllReminders,
  getAllRssSubscriptions,
  getAllScheduledAnnouncements,
  getAllSteamWatches,
  getAllTrainAlerts,
  getAllWatchSubscriptions,
  getAllWeatherAlerts,
  getMutedChannels,
  removeChannelDigest,
  removeChannelQuakeAlert,
  removeChannelWeatherAlert,
  removeGitHubWatch,
  removePriceAlert,
  removeReminder,
  removeRssSubscription,
  removeScheduledAnnouncement,
  removeSteamWatch,
  removeTrainAlert,
  removeWatchSubscription,
  saveGitHubWatch,
  savePriceAlert,
  saveRssSubscription,
  saveScheduledAnnouncement,
  saveSteamWatch,
  saveTrainAlert,
  saveWatchSubscription,
  setChannelDigest,
  setChannelQuakeAlert,
  setChannelWeatherAlert,
  unmuteChannel,
} from "../../state.js";
import { readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";

export const monitorLastCheckMap = new Map<
  string,
  { checkedAt: number; checked: number; notified: number; errors: number }
>();

const MONITOR_META: Array<{
  kind: string;
  label: string;
  canManualPoll: boolean;
  breakerPrefixes: string[];
}> = [
  {
    kind: "watch",
    label: "🎬 YouTube / Twitch",
    canManualPoll: true,
    breakerPrefixes: ["watch:"],
  },
  {
    kind: "github",
    label: "🐙 GitHub",
    canManualPoll: true,
    breakerPrefixes: ["github"],
  },
  {
    kind: "rss",
    label: "📰 RSS フィード",
    canManualPoll: true,
    breakerPrefixes: ["rss"],
  },
  {
    kind: "steam",
    label: "🎮 Steam セール",
    canManualPoll: true,
    breakerPrefixes: ["steam"],
  },
  {
    kind: "weather",
    label: "🌤️ 天気アラート",
    canManualPoll: false,
    breakerPrefixes: ["weather"],
  },
  {
    kind: "quake",
    label: "🌋 地震速報",
    canManualPoll: false,
    breakerPrefixes: ["quake"],
  },
  {
    kind: "train",
    label: "🚃 電車遅延",
    canManualPoll: false,
    breakerPrefixes: ["train"],
  },
  {
    kind: "price",
    label: "💹 価格アラート",
    canManualPoll: false,
    breakerPrefixes: ["price"],
  },
];

function buildMonitorsResponse() {
  const watch = getAllWatchSubscriptions().map((s) => ({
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
  }));
  const github = getAllGitHubWatches().map((g) => ({
    id: g.id,
    channelId: g.channelId,
    label: `${g.repo} (${g.mode})`,
    detail: g.lastItemId ?? "未同期",
  }));
  const rss = getAllRssSubscriptions().map((r) => ({
    id: r.id,
    channelId: r.channelId,
    label: r.title || r.feedUrl,
    detail: r.feedUrl,
  }));
  const steam = getAllSteamWatches().map((s) => ({
    id: s.id,
    channelId: s.channelId,
    label: `${s.name} (AppID: ${s.appId})`,
    detail:
      s.lastDiscountPercent !== undefined
        ? `-${s.lastDiscountPercent}%`
        : "監視中",
  }));
  const weather = getAllWeatherAlerts().map((w) => ({
    id: w.channelId,
    channelId: w.channelId,
    label: w.areaName,
    detail: `朝予報: ${w.morningReportHour ?? 7}時`,
  }));
  const quake = getAllQuakeAlerts().map((q) => ({
    id: q.channelId,
    channelId: q.channelId,
    label: `震度${q.minScale / 10}以上`,
    detail: q.prefectureFilter || "全国",
  }));
  const train = getAllTrainAlerts().map((t) => ({
    id: t.id,
    channelId: t.channelId,
    label: t.lineName,
    detail: t.commuteOnly ? "朝のみ(6-10時)" : "終日",
  }));
  const price = getAllPriceAlerts().map((p) => {
    const progress =
      typeof p.lastPrice === "number" && p.lastPrice > 0
        ? calculatePriceAlertProgress(p.lastPrice, p.targetPrice, p.direction)
        : null;
    return {
      id: p.id,
      channelId: p.channelId,
      symbol: p.symbol,
      displayName: p.displayName,
      targetPrice: p.targetPrice,
      currency: p.currency,
      direction: p.direction,
      lastPrice: p.lastPrice ?? null,
      lastCheckedAt: p.lastCheckedAt ?? null,
      progress,
      label: `${p.displayName} (${p.symbol})`,
      detail: `${p.targetPrice} ${p.currency} ${p.direction === "above" ? "以上" : "以下"}`,
    };
  });

  const countsByKind: Record<string, number> = {
    watch: watch.length,
    github: github.length,
    rss: rss.length,
    steam: steam.length,
    weather: weather.length,
    quake: quake.length,
    train: train.length,
    price: price.length,
  };
  const allBreakers = externalApiBreaker.getAllStatuses();
  const health = MONITOR_META.map((meta) => {
    const matched = allBreakers.filter((b) =>
      meta.breakerPrefixes.some((p) => b.key.toLowerCase().startsWith(p)),
    );
    const openBreaker = matched.find((b) => b.state === "open");
    const consecutiveFailures = matched.reduce(
      (s, b) => s + b.consecutiveFailures,
      0,
    );
    const totalSkipped = matched.reduce((s, b) => s + b.totalSkipped, 0);
    const lastErrorMessage =
      matched.find((b) => b.lastErrorMessage)?.lastErrorMessage ?? null;
    const lastCheck = monitorLastCheckMap.get(meta.kind) ?? null;
    return {
      kind: meta.kind,
      label: meta.label,
      count: countsByKind[meta.kind] ?? 0,
      canManualPoll: meta.canManualPoll,
      breakerState: openBreaker ? "open" : "closed",
      breakerKeys: matched.map((b) => b.key),
      consecutiveFailures,
      totalSkipped,
      lastErrorMessage,
      lastCheckAt: lastCheck?.checkedAt ?? null,
      lastCheckSummary: lastCheck
        ? {
            checked: lastCheck.checked,
            notified: lastCheck.notified,
            errors: lastCheck.errors,
          }
        : null,
    };
  });

  return {
    watch,
    github,
    rss,
    steam,
    weather,
    quake,
    train,
    price,
    health,
    weatherAreas: WEATHER_AREAS.map((a) => ({ key: a.key, name: a.name })),
  };
}

export function buildTasksResponse() {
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
      extraChannelIds: s.extraChannelIds ?? [],
      sendAt: s.sendAt,
      title: s.embed?.title || null,
      content: s.content || s.embed?.description || "",
      rawContent: s.content || "",
      embedTitle: s.embed?.title || "",
      embedDescription: s.embed?.description || "",
      embed: s.embed ?? null,
      hasEmbed: Boolean(s.embed),
      remindBeforeMinutes: s.remindBeforeMinutes ?? 0,
      remindedAt: s.remindedAt ?? null,
      attachments: (s.attachments ?? []).map((a) => ({
        id: a.id,
        fileName: a.fileName,
        storedName: a.storedName,
        sizeBytes: a.sizeBytes,
      })),
    })),
    announcementDrafts: getAllAnnouncementDrafts(),
    mutedChannels: getMutedChannels(),
  };
}

export function deleteMonitorEntry(kind: string, id: string): boolean {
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
    case "scheduled": {
      const removed = removeScheduledAnnouncement(id);
      if (removed) {
        cleanupAnnouncementAttachments(removed.attachments);
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

export async function handleMonitorsTasksRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, options } = ctx;

  if (method === "POST" && url.pathname === "/api/monitors/price/refresh") {
    const alerts = getAllPriceAlerts();
    const uniqueSymbols = [...new Set(alerts.map((a) => a.symbol))];
    const fetcher = options.fetchPriceQuoteFn ?? fetchMarketQuote;
    const quotes = new Map<string, { price: number; currency: string }>();
    let errors = 0;
    for (const sym of uniqueSymbols) {
      try {
        quotes.set(sym, await fetcher(sym));
      } catch {
        errors += 1;
      }
    }
    let updated = 0;
    const nowTs = Date.now();
    for (const alert of alerts) {
      const q = quotes.get(alert.symbol);
      if (!q) continue;
      savePriceAlert({
        ...alert,
        lastPrice: q.price,
        lastCheckedAt: nowTs,
      });
      updated += 1;
    }
    sendJson(res, 200, { ok: true, updated, errors });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/monitors") {
    sendJson(res, 200, buildMonitorsResponse());
    return true;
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
      return true;
    }
    const id = crypto.randomBytes(4).toString("hex");
    if (body.kind === "github") {
      const repo = body.repo?.trim();
      if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
        sendJson(res, 400, { error: "repo must be owner/repo" });
        return true;
      }
      const mode = body.mode === "prs" ? "prs" : "releases";
      saveGitHubWatch({ id, channelId, repo, mode, createdAt: Date.now() });
      sendJson(res, 200, { ok: true, kind: "github", id });
      return true;
    }
    if (body.kind === "rss") {
      const feedUrl = body.feedUrl?.trim();
      if (!feedUrl || !/^https?:\/\//i.test(feedUrl)) {
        sendJson(res, 400, { error: "valid http(s) feedUrl is required" });
        return true;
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
      return true;
    }
    if (body.kind === "train") {
      const lineName = body.lineName?.trim();
      if (!lineName) {
        sendJson(res, 400, { error: "lineName is required" });
        return true;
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
      return true;
    }
    if (body.kind === "weather") {
      const area = findWeatherArea(body.areaKey?.trim() ?? "");
      if (!area) {
        sendJson(res, 400, { error: "valid areaKey is required" });
        return true;
      }
      setChannelWeatherAlert({
        channelId,
        areaKey: area.key,
        areaName: area.name,
        morningReportEnabled: true,
        morningReportHour: 7,
      });
      sendJson(res, 200, { ok: true, kind: "weather", id: channelId });
      return true;
    }
    if (body.kind === "watch") {
      const platform = body.platform === "twitch" ? "twitch" : "youtube";
      const rawTarget = (body.target ?? body.targetId ?? "").trim();
      if (!rawTarget) {
        sendJson(res, 400, {
          error: "target (URL / @handle / ID) is required",
        });
        return true;
      }
      const resolver = options.resolveWatchTargetFn ?? resolveWatchTarget;
      let resolved: Awaited<ReturnType<typeof resolveWatchTarget>>;
      try {
        resolved = await resolver(platform, rawTarget);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : String(err),
        });
        return true;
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
        return true;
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
      return true;
    }
    if (body.kind === "steam") {
      const appId = body.appId?.trim();
      if (!appId || !/^\d+$/.test(appId)) {
        sendJson(res, 400, { error: "numeric appId is required" });
        return true;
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
      return true;
    }
    if (body.kind === "price") {
      const symbol = body.symbol?.trim();
      const targetPrice = Number(body.targetPrice);
      if (!symbol || !Number.isFinite(targetPrice) || targetPrice <= 0) {
        sendJson(res, 400, {
          error: "symbol and positive targetPrice are required",
        });
        return true;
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
      return true;
    }
    if (body.kind === "quake") {
      const validScales = new Set([10, 20, 30, 40, 45, 50, 55, 60, 70]);
      const minScale = Number(body.minScale ?? 30);
      if (!validScales.has(minScale)) {
        sendJson(res, 400, { error: "invalid minScale" });
        return true;
      }
      setChannelQuakeAlert({
        channelId,
        minScale,
        prefectureFilter: body.prefectureFilter?.trim() || undefined,
        updatedAt: Date.now(),
      });
      sendJson(res, 200, { ok: true, kind: "quake", id: channelId });
      return true;
    }
    sendJson(res, 400, { error: "Unsupported monitor kind" });
    return true;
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
      return true;
    }
    const existing = getAllWatchSubscriptions().find((w) => w.id === id);
    if (!existing) {
      sendJson(res, 404, { error: "Watch subscription not found" });
      return true;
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
        existing.platform === "youtube" && typeof body.includeLive === "boolean"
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
    return true;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/monitors/")) {
    const parts = url.pathname
      .slice("/api/monitors/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
    const [kind, id] = parts;
    if (!kind || !id) {
      sendJson(res, 400, { error: "Invalid monitor target" });
      return true;
    }
    const removed = deleteMonitorEntry(kind, id);
    sendJson(res, removed ? 200 : 404, { ok: removed, kind, id });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/tasks") {
    sendJson(res, 200, buildTasksResponse());
    return true;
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
      return true;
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
    return true;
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
      return true;
    }
    setChannelDigest({
      channelId,
      time,
      topic: topic.slice(0, 200),
    });
    sendJson(res, 200, {
      ok: true,
      channelId,
      time,
      topic: topic.slice(0, 200),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname.startsWith("/api/tasks/scheduled/") &&
    url.pathname.endsWith("/send-now")
  ) {
    if (!options.onSendAnnouncement) {
      sendJson(res, 501, { error: "Announcement sender not configured" });
      return true;
    }
    const id = decodeURIComponent(
      url.pathname.slice("/api/tasks/scheduled/".length, -"/send-now".length),
    );
    const existing = getAllScheduledAnnouncements().find((s) => s.id === id);
    if (!existing) {
      sendJson(res, 404, { error: "Scheduled announcement not found" });
      return true;
    }
    const targetChannelIds = resolveAnnouncementTargetChannels(
      existing.channelId,
      existing.extraChannelIds,
    );
    try {
      for (const targetChId of targetChannelIds) {
        await options.onSendAnnouncement({
          channelId: targetChId,
          content: existing.content,
          embed: existing.embed,
          attachments: existing.attachments,
        });
      }
    } finally {
      removeScheduledAnnouncement(id);
      cleanupAnnouncementAttachments(existing.attachments);
    }
    sendJson(res, 200, { ok: true, id, sent: true });
    return true;
  }

  if (method === "POST" && url.pathname.startsWith("/api/tasks/scheduled/")) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/tasks/scheduled/".length),
    );
    const existing = getAllScheduledAnnouncements().find((s) => s.id === id);
    if (!existing) {
      sendJson(res, 404, { error: "Scheduled announcement not found" });
      return true;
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
        return true;
      }
      nextSendAt = ts;
    }
    const nextContent =
      body.content !== undefined
        ? body.content.trim().slice(0, 1900) || undefined
        : existing.content;
    let nextEmbed = existing.embed ? { ...existing.embed } : undefined;
    if (body.embedTitle !== undefined || body.embedDescription !== undefined) {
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
    if (!nextContent && !nextEmbed && !existing.attachments?.length) {
      sendJson(res, 400, {
        error: "content or embed content is required",
      });
      return true;
    }
    saveScheduledAnnouncement({
      ...existing,
      sendAt: nextSendAt,
      content: nextContent,
      embed: nextEmbed,
    });
    sendJson(res, 200, { ok: true, id, sendAt: nextSendAt });
    return true;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/tasks/")) {
    const parts = url.pathname
      .slice("/api/tasks/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
    const [kind, id] = parts;
    if (!kind || !id) {
      sendJson(res, 400, { error: "Invalid task target" });
      return true;
    }
    const removed = deleteTaskEntry(kind, id);
    sendJson(res, removed ? 200 : 404, { ok: removed, kind, id });
    return true;
  }

  return false;
}
