import dgram from "node:dgram";
import type { SmartHomeActionEntry } from "../state/types.js";

/**
 * MAC アドレスを検証し、"AA:BB:CC:DD:EE:FF" 形式へ正規化する。不正なら null。
 */
export function normalizeMacAddress(raw: string): string | null {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[-:.]/g, "")
    .toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(cleaned)) return null;
  const pairs: string[] = [];
  for (let i = 0; i < 12; i += 2) {
    pairs.push(cleaned.slice(i, i + 2));
  }
  return pairs.join(":");
}

/**
 * Wake-on-LAN 標準 102 バイトマジックパケット（0xFF × 6 + MAC 6 バイト × 16 回）を構築する。
 */
export function buildWolMagicPacket(macAddress: string): Buffer {
  const normalized = normalizeMacAddress(macAddress);
  if (!normalized) {
    throw new Error(`不正な MAC アドレスです: ${macAddress}`);
  }
  const macBytes = Buffer.from(
    normalized.split(":").map((hex) => Number.parseInt(hex, 16)),
  );
  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i += 1) {
    macBytes.copy(packet, 6 + i * 6);
  }
  return packet;
}

/**
 * UDP ブロードキャストで Wake-on-LAN マジックパケットを送信する。
 */
export async function sendWakeOnLanPacket(
  macAddress: string,
  broadcastIp = "255.255.255.255",
  port = 9,
): Promise<{ macAddress: string; broadcastIp: string; port: number }> {
  const normalized = normalizeMacAddress(macAddress);
  if (!normalized) {
    throw new Error("MAC アドレスの形式が不正です（例: AA:BB:CC:DD:EE:FF）");
  }
  const safeIp = broadcastIp.trim() || "255.255.255.255";
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(safeIp)) {
    throw new Error("ブロードキャスト IP は IPv4 形式で指定してください");
  }
  const safePort = Math.max(1, Math.min(65535, Math.floor(port || 9)));
  const packet = buildWolMagicPacket(normalized);

  await new Promise<void>((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    socket.once("error", (err) => {
      try {
        socket.close();
      } catch {}
      reject(err);
    });
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        socket.send(packet, 0, packet.length, safePort, safeIp, (err) => {
          try {
            socket.close();
          } catch {}
          if (err) reject(err);
          else resolve();
        });
      } catch (err) {
        try {
          socket.close();
        } catch {}
        reject(err);
      }
    });
  });

  return { macAddress: normalized, broadcastIp: safeIp, port: safePort };
}

export function isValidSmartHomeUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function maskSmartHomeHeaders(
  headers?: Record<string, string>,
): Record<string, string> {
  if (!headers) return {};
  const masked: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (/auth|token|key|secret|sign/i.test(k)) {
      masked[k] = v.length > 6 ? `${v.slice(0, 4)}***` : "***";
    } else {
      masked[k] = v;
    }
  }
  return masked;
}

export async function executeSmartHomeAction(
  action: SmartHomeActionEntry,
): Promise<{ ok: boolean; status: number; message: string }> {
  if (!isValidSmartHomeUrl(action.url)) {
    return {
      ok: false,
      status: 0,
      message: "URL は http:// または https:// で指定してください",
    };
  }
  const headers: Record<string, string> = { ...(action.headers ?? {}) };
  let body: string | undefined;
  if (action.method === "POST" && action.bodyJson?.trim()) {
    body = action.bodyJson.trim();
    const hasCt = Object.keys(headers).some(
      (k) => k.toLowerCase() === "content-type",
    );
    if (!hasCt) {
      headers["Content-Type"] = "application/json";
    }
  }

  try {
    const resp = await fetch(action.url, {
      method: action.method,
      headers,
      body,
      signal: AbortSignal.timeout(10_000),
    });
    const text = (await resp.text().catch(() => "")).trim().slice(0, 140);
    return {
      ok: resp.ok,
      status: resp.status,
      message: resp.ok
        ? `HTTP ${resp.status}${text ? ` (${text})` : ""}`
        : `HTTP ${resp.status} エラー${text ? `: ${text}` : ""}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
