import crypto from "node:crypto";
import {
  executeSmartHomeAction,
  isValidSmartHomeUrl,
  maskSmartHomeHeaders,
  normalizeMacAddress,
  sendWakeOnLanPacket,
} from "../../discord/smartHomeManager.js";
import {
  getAllSmartHomeActions,
  getAllWolDevices,
  getSmartHomeAction,
  getWolDevice,
  removeSmartHomeAction,
  removeWolDevice,
  upsertSmartHomeAction,
  upsertWolDevice,
} from "../../state.js";
import { readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";

export async function handleSmartHomeRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, guildNames } = ctx;

  // GET /api/smarthome
  if (method === "GET" && url.pathname === "/api/smarthome") {
    const guildId = url.searchParams.get("guildId")?.trim() || "";
    const wolDevices = getAllWolDevices(guildId || undefined).map((d) => ({
      ...d,
      guildName: d.guildId ? (guildNames[d.guildId] ?? d.guildId) : "共通",
    }));
    const actions = getAllSmartHomeActions(guildId || undefined).map((a) => ({
      ...a,
      headers: maskSmartHomeHeaders(a.headers),
      guildName: a.guildId ? (guildNames[a.guildId] ?? a.guildId) : "共通",
    }));
    sendJson(res, 200, {
      wolDevices,
      actions,
      guilds: Object.entries(guildNames).map(([id, name]) => ({
        guildId: id,
        guildName: name,
      })),
    });
    return true;
  }

  // POST /api/smarthome/wol
  if (method === "POST" && url.pathname === "/api/smarthome/wol") {
    const body = (await readJsonBody(req)) as {
      id?: string;
      guildId?: string;
      name?: string;
      macAddress?: string;
      broadcastIp?: string;
      port?: number;
    };
    const name = body.name?.trim().slice(0, 60) ?? "";
    const normalizedMac = normalizeMacAddress(body.macAddress ?? "");
    if (!name || !normalizedMac) {
      sendJson(res, 400, {
        error: "PC名と有効な MAC アドレス（例: AA:BB:CC:DD:EE:FF）が必要です",
      });
      return true;
    }
    const broadcastIp = body.broadcastIp?.trim() || "255.255.255.255";
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(broadcastIp)) {
      sendJson(res, 400, {
        error: "ブロードキャスト IP は IPv4 形式（例: 192.168.11.255）で指定してください",
      });
      return true;
    }
    const port = Math.max(1, Math.min(65535, Math.floor(Number(body.port || 9))));
    const existing = body.id ? getWolDevice(body.id) : undefined;
    const entry = upsertWolDevice({
      id: existing?.id ?? `wol-${crypto.randomBytes(4).toString("hex")}`,
      guildId: body.guildId?.trim() ?? existing?.guildId ?? "",
      name,
      macAddress: normalizedMac,
      broadcastIp,
      port,
      lastTriggeredAt: existing?.lastTriggeredAt,
      createdAt: existing?.createdAt ?? Date.now(),
    });
    sendJson(res, 200, { ok: true, device: entry });
    return true;
  }

  // POST /api/smarthome/wol/:id/wake
  if (
    method === "POST" &&
    url.pathname.startsWith("/api/smarthome/wol/") &&
    url.pathname.endsWith("/wake")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/smarthome/wol/".length, -"/wake".length),
    ).trim();
    const device = getWolDevice(id);
    if (!device) {
      sendJson(res, 404, { error: "指定された PC が見つかりません" });
      return true;
    }
    try {
      const sent = await sendWakeOnLanPacket(
        device.macAddress,
        device.broadcastIp,
        device.port,
      );
      upsertWolDevice({ ...device, lastTriggeredAt: Date.now() });
      sendJson(res, 200, { ok: true, device: device.name, ...sent });
    } catch (err) {
      sendJson(res, 500, {
        error:
          err instanceof Error
            ? err.message
            : "Wake-on-LAN パケット送信に失敗しました",
      });
    }
    return true;
  }

  // DELETE /api/smarthome/wol/:id
  if (method === "DELETE" && url.pathname.startsWith("/api/smarthome/wol/")) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/smarthome/wol/".length),
    ).trim();
    const removed = removeWolDevice(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  // POST /api/smarthome/actions
  if (method === "POST" && url.pathname === "/api/smarthome/actions") {
    const body = (await readJsonBody(req)) as {
      id?: string;
      guildId?: string;
      name?: string;
      emoji?: string;
      url?: string;
      method?: string;
      headersJson?: string;
      bodyJson?: string;
    };
    const name = body.name?.trim().slice(0, 60) ?? "";
    const targetUrl = body.url?.trim() ?? "";
    if (!name || !isValidSmartHomeUrl(targetUrl)) {
      sendJson(res, 400, {
        error: "アクション名と有効な Webhook URL（http:// または https://）が必要です",
      });
      return true;
    }
    let headers: Record<string, string> | undefined;
    if (body.headersJson?.trim()) {
      try {
        const parsed = JSON.parse(body.headersJson.trim()) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("invalid");
        }
        headers = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>)
            .filter(([k]) => k.trim().length > 0)
            .map(([k, v]) => [k.trim(), String(v)]),
        );
      } catch {
        sendJson(res, 400, {
          error: '任意ヘッダは JSON オブジェクト形式で入力してください（例: {"Authorization":"Bearer ..."}）',
        });
        return true;
      }
    }
    const existing = body.id ? getSmartHomeAction(body.id) : undefined;
    const entry = upsertSmartHomeAction({
      id: existing?.id ?? `sh-${crypto.randomBytes(4).toString("hex")}`,
      guildId: body.guildId?.trim() ?? existing?.guildId ?? "",
      name,
      emoji: (body.emoji?.trim() || "🏠").slice(0, 8),
      url: targetUrl,
      method: body.method === "GET" ? "GET" : "POST",
      headers: headers ?? existing?.headers,
      bodyJson: body.bodyJson?.trim() || undefined,
      lastTriggeredAt: existing?.lastTriggeredAt,
      lastStatus: existing?.lastStatus,
      createdAt: existing?.createdAt ?? Date.now(),
    });
    sendJson(res, 200, {
      ok: true,
      action: { ...entry, headers: maskSmartHomeHeaders(entry.headers) },
    });
    return true;
  }

  // POST /api/smarthome/actions/:id/run
  if (
    method === "POST" &&
    url.pathname.startsWith("/api/smarthome/actions/") &&
    url.pathname.endsWith("/run")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/smarthome/actions/".length, -"/run".length),
    ).trim();
    const action = getSmartHomeAction(id);
    if (!action) {
      sendJson(res, 404, { error: "指定されたアクションが見つかりません" });
      return true;
    }
    const result = await executeSmartHomeAction(action);
    upsertSmartHomeAction({
      ...action,
      lastTriggeredAt: Date.now(),
      lastStatus: result.ok
        ? `OK (${result.status})`
        : `NG (${result.message.slice(0, 40)})`,
    });
    sendJson(res, result.ok ? 200 : 502, {
      ok: result.ok,
      status: result.status,
      message: result.message,
      name: action.name,
    });
    return true;
  }

  // DELETE /api/smarthome/actions/:id
  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/smarthome/actions/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/smarthome/actions/".length),
    ).trim();
    const removed = removeSmartHomeAction(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  return false;
}
