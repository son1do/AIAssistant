import http, { type ServerResponse } from "node:http";
import { subscribeActivityFeed } from "../discord/activityFeed.js";
import { externalApiBreaker } from "../discord/circuitBreaker.js";
import { subscribeLogLine } from "../logger.js";
import { subscribeStateChange } from "../state/persistence.js";
import { handleAiRoutes } from "./dashboard/ai.js";
import { handleCommunityRoutes } from "./dashboard/community.js";
import { handleGuildAdminRoutes } from "./dashboard/guildAdmin.js";
import {
  buildAuthCookieHeader,
  checkAuth,
  describeDashboardAuditAction,
  detectTailscaleIpv4s,
  sendJson,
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
import { DASHBOARD_HTML } from "./dashboardHtml.js";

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
  const unsubBreaker = externalApiBreaker.subscribe(() =>
    broadcastUpdate("circuit-breaker"),
  );
  const unsubActivity = subscribeActivityFeed(() =>
    broadcastUpdate("activity"),
  );
  const unsubLog = subscribeLogLine((ev) => {
    const payload = `event: log\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(payload);
      } catch {
        sseClients.delete(clientRes);
      }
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
  };
  sampleMetrics();
  const metricsTimer = setInterval(sampleMetrics, 30_000);
  metricsTimer.unref();

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (
        url.pathname.startsWith("/api/") &&
        !checkAuth(req, url, options.token)
      ) {
        sendJson(res, 401, { error: "Unauthorized" });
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
        const headers: Record<string, string> = {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        };
        if (options.token && url.searchParams.get("token") === options.token) {
          headers["Set-Cookie"] = buildAuthCookieHeader(options.token);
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
      };

      for (const handle of ROUTE_HANDLERS) {
        if (await handle(ctx)) {
          return;
        }
      }

      sendJson(res, 404, { error: "Not Found" });
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : String(error),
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
