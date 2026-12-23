import crypto from "node:crypto";
import http, { type ServerResponse } from "node:http";
import { buildGuildIcalFeed } from "../discord/icalGenerator.js";
import {
  getRecentActivityEvents,
  subscribeActivityFeed,
} from "../discord/activityFeed.js";
import { dispatchExternalWebhookEvent } from "../discord/externalWebhookHub.js";
import { externalApiBreaker } from "../discord/circuitBreaker.js";
import { subscribeLogLine } from "../logger.js";
import { subscribeStateChange } from "../state/persistence.js";
import {
  getAllMonthlyUsage,
  getUsageBudgetConfig,
  recordShortLinkClick,
} from "../state.js";
import { estimateUsageCostUsd } from "../discord/usage.js";
import {
  authenticateDashboardRequest,
  buildClearAuthCookies,
  buildSessionCookieHeader,
  createReadOnlyToken,
  extractPresentedToken,
  findValidGuildCalendarIcsToken,
  findValidReadOnlyToken,
  listActiveSessions,
  listReadOnlyTokens,
  revokeReadOnlyToken,
  revokeSession,
  touchDashboardSession,
} from "./dashboard/accessControl.js";
import { handleAiRoutes } from "./dashboard/ai.js";
import { handleCommunityRoutes } from "./dashboard/community.js";
import { handleDjShareRequest } from "./dashboard/djShare.js";
import { handleGalleryRoutes } from "./dashboard/galleryApi.js";
import { handleGuildAdminRoutes } from "./dashboard/guildAdmin.js";
import { handleSmartHomeRoutes } from "./dashboard/smartHomeApi.js";
import {
  buildAuthCookieHeader,
  describeDashboardAuditAction,
  detectTailscaleIpv4s,
  readJsonBody,
  safeTokenEquals,
  sendJson,
  USD_TO_JPY,
} from "./dashboard/http.js";
import { handleMonitorsTasksRoutes } from "./dashboard/monitorsTasks.js";
import { handleOpsRoutes } from "./dashboard/ops.js";
import {
  DASHBOARD_ICON_SVG,
  DASHBOARD_MANIFEST_JSON,
  DASHBOARD_SERVICE_WORKER_JS,
  getDashboardIconPng,
} from "./dashboard/pwa.js";
import type {
  AdjustmentLogEntry,
  DashboardAuditLogEntry,
  DashboardOptions,
  DashboardRouteContext,
  DashboardServerHandle,
  MetricsHistoryPoint,
  RunningDashboardServer,
} from "./dashboard/types.js";
import { handleUsageRoutes } from "./dashboard/usage.js";
import {
  getWebPushConfig,
  removeWebPushSubscription,
  sendWebPushNotification,
  updateWebPushPreferences,
  upsertWebPushSubscription,
} from "./dashboard/webPush.js";
import { DASHBOARD_HTML } from "./dashboardHtml.js";

export {
  createReadOnlyToken,
  listActiveSessions,
  listReadOnlyTokens,
  resetAccessControlForTests,
  revokeReadOnlyToken,
  revokeSession,
} from "./dashboard/accessControl.js";
export {
  buildVapidAuthHeader,
  encryptWebPushPayload,
  getWebPushConfig,
  removeWebPushSubscription,
  resetWebPushForTests,
  sendWebPushNotification,
  updateWebPushPreferences,
  upsertWebPushSubscription,
} from "./dashboard/webPush.js";

export {
  buildRankCurveSummary,
  buildUserDetailResponse,
  type RankCurvePoint,
  type RankCurveSummary,
  type RankRewardMilestone,
  type UserDetailGuildStat,
  type UserDetailResponse,
} from "./dashboard/community.js";
export {
  buildBirthdayCalendar,
  buildSuggestionStats,
  type DashboardBirthdayCalendar,
  type DashboardBirthdayCalendarEntry,
  type DashboardBirthdayCalendarMonth,
  type DashboardBirthdayItem,
  type DashboardSuggestionStats,
  type DashboardSuggestionSummaryItem,
} from "./dashboard/guildAdmin.js";
export {
  detectTailscaleIpv4s,
  isTailscaleIpv4,
} from "./dashboard/http.js";
export {
  buildCommandTrends,
  type CommandTrendItem,
  type CommandTrendsSummary,
  computeStateBackupDiff,
  type StateBackupDiffResult,
  type StateBackupSectionDiff,
} from "./dashboard/ops.js";
export type {
  DashboardOptions,
  DashboardServerHandle,
  RunningDashboardServer,
} from "./dashboard/types.js";
export {
  type EvaluatedUsageTokenAlert,
  evaluateUsageTokenAlerts,
} from "./dashboard/usage.js";

const ROUTE_HANDLERS = [
  handleOpsRoutes,
  handleUsageRoutes,
  handleCommunityRoutes,
  handleGalleryRoutes,
  handleSmartHomeRoutes,
  handleMonitorsTasksRoutes,
  handleAiRoutes,
  handleGuildAdminRoutes,
];

export function createDashboardServer(
  options: Omit<DashboardOptions, "port" | "host">,
): DashboardServerHandle {
  const sseClients = new Set<ServerResponse>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingReason = "state";

  const broadcastUpdate = (reason: string) => {
    pendingReason = reason;
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      const payload = `event: update\ndata: ${JSON.stringify({ reason: pendingReason, ts: Date.now() })}\n\n`;
      for (const clientRes of [...sseClients]) {
        try {
          clientRes.write(payload);
        } catch {
          sseClients.delete(clientRes);
        }
      }
    }, 200);
    debounceTimer.unref();
  };

  const unsubState = subscribeStateChange(() => broadcastUpdate("state"));
  const unsubBreaker = externalApiBreaker.subscribe((key) => {
    broadcastUpdate("circuit-breaker");
    const snap = externalApiBreaker.getAllStatuses().find((s) => s.key === key);
    if (snap?.state === "open") {
      void sendWebPushNotification("breaker", {
        title: "⚡ サーキットブレーカー発動",
        body: `${snap.key} で連続エラーが発生し一時遮断されました`,
        tag: "dashboard-breaker",
      });
      void dispatchExternalWebhookEvent("breaker", {
        title: "⚡ サーキットブレーカー発動",
        message: `${snap.key} で連続エラーが発生し一時遮断されました`,
        severity: "warn",
        meta: { key: snap.key },
      });
    }
  });
  const unsubActivity = subscribeActivityFeed((ev) => {
    broadcastUpdate("activity");
    const activityPayload = `event: activity\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(activityPayload);
      } catch {
        sseClients.delete(clientRes);
      }
    }
    if (ev?.kind === "monitor" && ev.summary) {
      void sendWebPushNotification("monitor", {
        title: "📡 /monitor 新着検知",
        body: `${ev.guildName ? `[${ev.guildName}] ` : ""}${ev.summary}`,
        tag: "dashboard-monitor",
      });
      void dispatchExternalWebhookEvent("monitor", {
        title: "📡 /monitor 新着検知",
        message: `${ev.guildName ? `[${ev.guildName}] ` : ""}${ev.summary}`,
        severity: "info",
        meta: { guildName: ev.guildName, channelName: ev.channelName },
      });
    }
  });
  const unsubLog = subscribeLogLine((ev) => {
    const payload = `event: log\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(payload);
      } catch {
        sseClients.delete(clientRes);
      }
    }
    if (ev?.level === "ERROR") {
      void sendWebPushNotification("error", {
        title: "🚨 Bot エラー検知",
        body: String(ev.line || "エラーログが記録されました").slice(0, 140),
        tag: "dashboard-error",
      });
      void dispatchExternalWebhookEvent("error", {
        title: "🚨 Bot エラー検知",
        message: String(ev.line || "エラーログが記録されました").slice(0, 400),
        severity: "error",
      });
    }
  });
  const keepAliveTimer = setInterval(() => {
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(": keepalive\n\n");
      } catch {
        sseClients.delete(clientRes);
      }
    }
  }, 25_000);
  keepAliveTimer.unref();

  const metricsHistory: MetricsHistoryPoint[] = [];
  const adjustmentLogs: AdjustmentLogEntry[] = [];
  const dashboardAuditLogs: DashboardAuditLogEntry[] = [];
  const notifiedBudgetKeys = new Set<string>();
  const sampleMetrics = () => {
    const mem = process.memoryUsage();
    const cs = options.getClientStats?.();
    metricsHistory.push({
      ts: Date.now(),
      rssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
      heapMb: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
      pingMs: Math.max(0, Math.round(cs?.pingMs ?? 0)),
    });
    if (metricsHistory.length > 60) {
      metricsHistory.splice(0, metricsHistory.length - 60);
    }
    const budget = getUsageBudgetConfig();
    if (budget && budget.monthlyBudgetJpy > 0) {
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const cur = getAllMonthlyUsage().find(([m]) => m === monthKey)?.[1];
      const costJpy = cur
        ? Math.round(estimateUsageCostUsd(cur) * USD_TO_JPY)
        : 0;
      const pct = Math.round((costJpy / budget.monthlyBudgetJpy) * 100);
      const threshold = pct >= 100 ? 100 : pct >= 80 ? 80 : 0;
      if (threshold > 0) {
        const key = `${monthKey}:${threshold}`;
        if (!notifiedBudgetKeys.has(key)) {
          notifiedBudgetKeys.add(key);
          void sendWebPushNotification("budget", {
            title:
              threshold >= 100
                ? "🚨 月間 AI 予算 100% 到達"
                : "⚠️ 月間 AI 予算 80% 到達",
            body: `今月 (${monthKey}) の推定利用額が ¥${costJpy.toLocaleString()} / ¥${budget.monthlyBudgetJpy.toLocaleString()} (${pct}%) に達しました`,
            tag: `dashboard-budget-${monthKey}`,
          });
          void dispatchExternalWebhookEvent("budget", {
            title:
              threshold >= 100
                ? "🚨 月間 AI 予算 100% 到達"
                : "⚠️ 月間 AI 予算 80% 到達",
            message: `今月 (${monthKey}) の推定利用額が ¥${costJpy.toLocaleString()} / ¥${budget.monthlyBudgetJpy.toLocaleString()} (${pct}%) に達しました`,
            severity: threshold >= 100 ? "error" : "warn",
            meta: { monthKey, costJpy, budgetJpy: budget.monthlyBudgetJpy, pct },
          });
        }
      }
    }
  };
  sampleMetrics();
  const metricsTimer = setInterval(sampleMetrics, 30_000);
  metricsTimer.unref();

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      // 短縮リンク リダイレクト（GET /s/:code）
      if (method === "GET" && url.pathname.startsWith("/s/")) {
        const code = decodeURIComponent(url.pathname.slice("/s/".length))
          .replace(/\/+$/, "")
          .trim();
        if (!code || code.includes("/")) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not Found");
          return;
        }
        const entry = recordShortLinkClick(code);
        if (!entry) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Short link not found");
          return;
        }
        res.writeHead(302, {
          Location: entry.targetUrl,
          "Cache-Control": "no-store",
        });
        res.end();
        return;
      }

      // ギルド別共有 Web DJ ブース（/dj/:guildId, /api/dj/:guildId/*, /dj-sw.js, /dj-icon.svg）
      if (
        url.pathname.startsWith("/dj/") ||
        url.pathname.startsWith("/api/dj/") ||
        url.pathname === "/dj-sw.js" ||
        url.pathname === "/dj-icon.svg"
      ) {
        const handledDj = await handleDjShareRequest(req, res, url, options);
        if (handledDj) return;
      }

      // ギルド別 統合カレンダー iCal (.ics) 購読フィード（GET /calendar/:guildId.ics?token=...）
      if (method === "GET" && url.pathname.startsWith("/calendar/")) {
        const rawSeg = decodeURIComponent(url.pathname.slice("/calendar/".length));
        if (rawSeg.endsWith(".ics") && !rawSeg.includes("/")) {
          const guildId = rawSeg.slice(0, -4).trim();
          const presented = extractPresentedToken(req, url);
          const validIcs =
            guildId && presented
              ? Boolean(findValidGuildCalendarIcsToken(guildId, presented))
              : false;
          let validAdmin = false;
          if (
            !validIcs &&
            options.token &&
            presented &&
            presented.length === options.token.length
          ) {
            try {
              validAdmin = crypto.timingSafeEqual(
                Buffer.from(presented, "utf8"),
                Buffer.from(options.token, "utf8"),
              );
            } catch {}
          }
          if (!guildId || (!validIcs && !validAdmin)) {
            res.writeHead(401, {
              "Content-Type": "text/plain; charset=utf-8",
              "Cache-Control": "no-store",
            });
            res.end("Unauthorized");
            return;
          }
          const stats = options.getClientStats?.();
          const guildName = stats?.guildNames?.[guildId] ?? guildId;
          const guildChannelIds = new Set(
            (stats?.textChannels ?? [])
              .filter((c) => c.guildId === guildId)
              .map((c) => c.id),
          );
          const icsBody = buildGuildIcalFeed({
            guildId,
            guildName,
            guildChannelIds,
          });
          res.writeHead(200, {
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": `inline; filename="calendar-${guildId.replace(/[^a-zA-Z0-9_-]/g, "")}.ics"`,
            "Cache-Control": "no-cache, max-age=300",
          });
          res.end(icsBody);
          return;
        }
      }

      let authRole: "admin" | "readonly" = "admin";
      let authLabel = "管理者";
      let sessionId: string | undefined;

      if (url.pathname.startsWith("/api/")) {
        const auth = authenticateDashboardRequest(req, url, options.token);
        if (!auth.ok) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        authRole = auth.role;
        authLabel = auth.label;
        sessionId = auth.sessionId;
        if (
          authRole === "readonly" &&
          ((method !== "GET" && url.pathname !== "/api/auth/logout") ||
            url.pathname === "/api/ops/backup/download" ||
            url.pathname === "/api/ops/backup/diff" ||
            url.pathname === "/api/guild-admin/export")
        ) {
          sendJson(res, 403, {
            error: "閲覧専用トークンでは変更・エクスポート操作を実行できません",
          });
          return;
        }
      }

      if (method === "POST" && url.pathname === "/api/auth/logout") {
        if (sessionId) revokeSession(sessionId);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Set-Cookie": buildClearAuthCookies(),
        });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      if (method === "GET" && url.pathname === "/api/auth/access") {
        sendJson(res, 200, {
          role: authRole,
          label: authLabel,
          sessionId: sessionId ?? null,
          authEnabled: Boolean(options.token),
          readOnlyTokens: authRole === "admin" ? listReadOnlyTokens() : [],
          sessions: authRole === "admin" ? listActiveSessions() : [],
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/auth/readonly-tokens") {
        const body = (await readJsonBody(req)) as {
          label?: string;
          expiresInDays?: number;
        };
        const label =
          typeof body.label === "string" && body.label.trim()
            ? body.label.trim()
            : "メンバー閲覧用";
        const { record, rawToken } = createReadOnlyToken({
          label,
          expiresInDays:
            typeof body.expiresInDays === "number"
              ? body.expiresInDays
              : undefined,
        });
        const { tokenHash: _omit, ...safeRecord } = record;
        sendJson(res, 200, {
          ok: true,
          token: rawToken,
          record: { ...safeRecord, active: true },
        });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/auth/readonly-tokens/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/auth/readonly-tokens/".length),
        );
        const revoked = revokeReadOnlyToken(id);
        if (!revoked) {
          sendJson(res, 404, { error: "Token not found" });
          return;
        }
        sendJson(res, 200, { ok: true, id });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/auth/sessions/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/auth/sessions/".length),
        );
        revokeSession(id);
        sendJson(res, 200, { ok: true, id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/push/config") {
        sendJson(res, 200, getWebPushConfig());
        return;
      }

      if (method === "POST" && url.pathname === "/api/push/subscribe") {
        const body = (await readJsonBody(req)) as {
          endpoint?: string;
          keys?: { p256dh?: string; auth?: string };
        };
        if (
          !body.endpoint ||
          !body.keys?.p256dh ||
          !body.keys?.auth ||
          !/^https?:\/\//i.test(body.endpoint)
        ) {
          sendJson(res, 400, { error: "Invalid push subscription" });
          return;
        }
        const entry = upsertWebPushSubscription({
          endpoint: body.endpoint,
          keys: { p256dh: body.keys.p256dh, auth: body.keys.auth },
          userAgent: String(req.headers["user-agent"] || "").slice(0, 80),
        });
        sendJson(res, 200, { ok: true, id: entry.id });
        return;
      }

      if (method === "POST" && url.pathname === "/api/push/unsubscribe") {
        const body = (await readJsonBody(req)) as {
          endpoint?: string;
          id?: string;
        };
        const target = body.endpoint || body.id || "";
        if (!target) {
          sendJson(res, 400, { error: "endpoint or id is required" });
          return;
        }
        const removed = removeWebPushSubscription(target);
        sendJson(res, 200, { ok: true, removed });
        return;
      }

      if (method === "POST" && url.pathname === "/api/push/preferences") {
        const body = (await readJsonBody(req)) as {
          budget?: boolean;
          error?: boolean;
          monitor?: boolean;
          breaker?: boolean;
        };
        const preferences = updateWebPushPreferences(body);
        sendJson(res, 200, { ok: true, preferences });
        return;
      }

      if (method === "POST" && url.pathname === "/api/push/test") {
        const result = await sendWebPushNotification("test", {
          title: "🔔 テスト通知 (Sonido Bot)",
          body: "PWA Web Push 通知が正常に動作しています！",
          url: "/",
          tag: "dashboard-test",
        });
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (
        (method === "POST" || method === "DELETE") &&
        url.pathname.startsWith("/api/") &&
        url.pathname !== "/api/audit-log"
      ) {
        const meta = describeDashboardAuditAction(method, url.pathname);
        res.on("finish", () => {
          dashboardAuditLogs.unshift({
            ts: Date.now(),
            method,
            path: url.pathname,
            category: meta.category,
            label: meta.label,
            statusCode: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 400,
          });
          if (dashboardAuditLogs.length > 200) {
            dashboardAuditLogs.length = 200;
          }
        });
      }

      if (method === "GET" && url.pathname === "/api/audit-log") {
        sendJson(res, 200, {
          total: dashboardAuditLogs.length,
          items: dashboardAuditLogs,
        });
        return;
      }

      if (method === "DELETE" && url.pathname === "/api/audit-log") {
        dashboardAuditLogs.length = 0;
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === "GET" && url.pathname === "/api/live-tail") {
        const limit = Math.min(
          200,
          Math.max(10, Number(url.searchParams.get("limit")) || 150),
        );
        const kind = url.searchParams.get("kind")?.trim() || "";
        const events = getRecentActivityEvents(limit).filter(
          (e) => !kind || kind === "all" || e.kind === kind,
        );
        sendJson(res, 200, { ok: true, events });
        return;
      }

      if (method === "GET" && url.pathname === "/api/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(
          `event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`,
        );
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      if (method === "GET" && url.pathname === "/manifest.webmanifest") {
        res.writeHead(200, {
          "Content-Type": "application/manifest+json; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        res.end(DASHBOARD_MANIFEST_JSON);
        return;
      }

      if (method === "GET" && url.pathname === "/sw.js") {
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-cache",
          "Service-Worker-Allowed": "/",
        });
        res.end(DASHBOARD_SERVICE_WORKER_JS);
        return;
      }

      if (method === "GET" && url.pathname === "/icon.svg") {
        res.writeHead(200, {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "public, max-age=86400",
        });
        res.end(DASHBOARD_ICON_SVG);
        return;
      }

      if (
        method === "GET" &&
        (url.pathname === "/icon-192.png" || url.pathname === "/icon-512.png")
      ) {
        const size = url.pathname === "/icon-512.png" ? 512 : 192;
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400",
        });
        res.end(getDashboardIconPng(size));
        return;
      }

      if (
        method === "GET" &&
        (url.pathname === "/" || url.pathname === "/index.html")
      ) {
        const headers: Record<string, string | string[]> = {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        };
        const qToken = url.searchParams.get("token")?.trim() ?? "";
        const isValidAdminToken =
          Boolean(options.token) &&
          qToken.length > 0 &&
          safeTokenEquals(qToken, options.token!);
        const ro =
          !isValidAdminToken && qToken.length > 0
            ? findValidReadOnlyToken(qToken)
            : null;
        if (isValidAdminToken && options.token) {
          const sess = touchDashboardSession(req, "admin", "管理者", undefined, true);
          headers["Set-Cookie"] = [
            buildAuthCookieHeader(options.token),
            buildSessionCookieHeader(sess.id),
          ];
        } else if (ro) {
          const sess = touchDashboardSession(
            req,
            "readonly",
            ro.label,
            ro.id,
            true,
          );
          headers["Set-Cookie"] = [
            buildAuthCookieHeader(qToken),
            buildSessionCookieHeader(sess.id),
          ];
        }
        res.writeHead(200, headers);
        res.end(DASHBOARD_HTML);
        return;
      }

      const clientStats = options.getClientStats?.() ?? {
        guilds: 0,
        pingMs: -1,
        guildNames: {},
      };
      const guildNames = clientStats.guildNames ?? {};

      const ctx: DashboardRouteContext = {
        req,
        res,
        method,
        url,
        options,
        clientStats,
        guildNames,
        metricsHistory,
        adjustmentLogs,
        authRole,
        authLabel,
        sessionId,
      };

      for (const handle of ROUTE_HANDLERS) {
        if (await handle(ctx)) {
          return;
        }
      }

      sendJson(res, 404, { error: "Not Found" });
    } catch (error) {
      console.error("[Dashboard] Unhandled route error:", error);
      sendJson(res, 500, {
        error: "Internal Server Error",
      });
    }
  });

  const dispose = () => {
    unsubState();
    unsubBreaker();
    unsubActivity();
    unsubLog();
    clearInterval(keepAliveTimer);
    clearInterval(metricsTimer);
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  };

  return { server, dispose };
}

export async function startDashboardServer(
  options: DashboardOptions,
): Promise<RunningDashboardServer> {
  const host = options.host ?? "127.0.0.1";
  const { server, dispose } = createDashboardServer({
    token: options.token,
    getClientStats: options.getClientStats,
    onPresenceUpdated: options.onPresenceUpdated,
    onTriggerMonitorPoll: options.onTriggerMonitorPoll,
    onSendAnnouncement: options.onSendAnnouncement,
    onEditAnnouncement: options.onEditAnnouncement,
    onResyncCommands: options.onResyncCommands,
    onRunPlayground: options.onRunPlayground,
    resolveWatchTargetFn: options.resolveWatchTargetFn,
    onSuggestionUpdated: options.onSuggestionUpdated,
    onPostRolePanel: options.onPostRolePanel,
    onPostVerifyPanel: options.onPostVerifyPanel,
    onRefreshSticky: options.onRefreshSticky,
    onTestWelcome: options.onTestWelcome,
    onRemindEvent: options.onRemindEvent,
    fetchPriceQuoteFn: options.fetchPriceQuoteFn,
    onTestUsageNotify: options.onTestUsageNotify,
    getActiveTempVcs: options.getActiveTempVcs,
    onDeleteTempVc: options.onDeleteTempVc,
    onCleanupEmptyTempVcs: options.onCleanupEmptyTempVcs,
    onPublishRecap: options.onPublishRecap,
    onSyncGuildCommands: options.onSyncGuildCommands,
    onLeaveGuild: options.onLeaveGuild,
    onJoinVoiceChannel: options.onJoinVoiceChannel,
    onLeaveVoiceChannel: options.onLeaveVoiceChannel,
    onTestAnomalyAlert: options.onTestAnomalyAlert,
    onTestHostResourceAlert: options.onTestHostResourceAlert,
    onTestAutoHealAlert: options.onTestAutoHealAlert,
    onSendCameraSnapshot: options.onSendCameraSnapshot,
    onSendMorningBriefing: options.onSendMorningBriefing,
    onSendRemoteBackup: options.onSendRemoteBackup,
    onGenerateOgiriPreview: options.onGenerateOgiriPreview,
    onPublishOgiri: options.onPublishOgiri,
    onScanChannelMemorySuggestions: options.onScanChannelMemorySuggestions,
    onRefreshGalleryImageUrl: options.onRefreshGalleryImageUrl,
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const boundPort = addr && typeof addr === "object" ? addr.port : options.port;
  const url = `http://${host}:${boundPort}`;
  const tailscaleIps = detectTailscaleIpv4s();
  const tailscaleUrls = tailscaleIps.map((ip) => `http://${ip}:${boundPort}`);

  return {
    server,
    url,
    port: boundPort,
    tailscaleUrls,
    close: () =>
      new Promise<void>((resolve) => {
        dispose();
        server.close(() => resolve());
      }),
  };
}
