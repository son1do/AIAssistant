import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { type Client, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { getAnomalyAlertConfig } from "./anomalyNotifier.js";
import { dispatchExternalWebhookEvent } from "./externalWebhookHub.js";
import { registerInterval } from "./schedulerRegistry.js";

const execFileAsync = promisify(execFile);

export type NetMonitorType = "http" | "tcp" | "ping";

export interface NetMonitorTarget {
  id: string;
  name: string;
  type: NetMonitorType;
  target: string; // URL, host:port, or host/IP
  channelId: string | null;
  enabled: boolean;
  timeoutMs: number;
  createdAt: number;
}

export interface NetMonitorSample {
  ts: number;
  ok: boolean;
  latencyMs: number;
  error?: string;
}

export interface NetMonitorTargetStatus extends NetMonitorTarget {
  status: "up" | "down" | "unknown";
  lastCheckedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  uptimePct: number | null;
  history: NetMonitorSample[];
}

const MAX_HISTORY_PER_TARGET = 60;
const CHECK_INTERVAL_MS = 2 * 60 * 1000;

let cachedTargets: NetMonitorTarget[] | null = null;
let cachedPath = "";
const runtimeHistory = new Map<string, NetMonitorSample[]>();
const lastStatusMap = new Map<string, "up" | "down">();

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "network-monitors.json");
}

function loadTargets(): NetMonitorTarget[] {
  const fp = getStorePath();
  if (cachedTargets && cachedPath === fp) return cachedTargets;
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as unknown;
      if (Array.isArray(parsed)) {
        cachedTargets = parsed as NetMonitorTarget[];
        return cachedTargets;
      }
    }
  } catch {
    // ignore corrupt file
  }
  cachedTargets = [];
  return cachedTargets;
}

function saveTargets(list: NetMonitorTarget[]): void {
  const fp = getStorePath();
  cachedPath = fp;
  cachedTargets = list;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(list, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore disk errors
  }
}

export function listNetMonitorTargets(): NetMonitorTarget[] {
  return loadTargets().map((t) => ({ ...t }));
}

export function addNetMonitorTarget(input: {
  name: string;
  type: NetMonitorType;
  target: string;
  channelId?: string | null;
  timeoutMs?: number;
}): NetMonitorTarget {
  const name = input.name.trim();
  const target = input.target.trim();
  if (!name || !target) {
    throw new Error("名前と監視対象を入力してください");
  }
  if (
    input.type !== "http" &&
    input.type !== "tcp" &&
    input.type !== "ping"
  ) {
    throw new Error("種別は http / tcp / ping のいずれかを指定してください");
  }
  if (input.type === "http" && !/^https?:\/\//i.test(target)) {
    throw new Error("HTTP 監視は http:// または https:// URL を指定してください");
  }
  if (input.type === "tcp" && !/^[^:\s]+:\d{1,5}$/.test(target)) {
    throw new Error("TCP 監視は host:port 形式で指定してください（例: 192.168.1.10:25565）");
  }
  const entry: NetMonitorTarget = {
    id: `net-${crypto.randomBytes(4).toString("hex")}`,
    name: name.slice(0, 60),
    type: input.type,
    target: target.slice(0, 240),
    channelId: input.channelId?.trim() || null,
    enabled: true,
    timeoutMs: Math.max(1000, Math.min(20000, Math.round(input.timeoutMs ?? 5000))),
    createdAt: Date.now(),
  };
  const next = [...loadTargets(), entry];
  saveTargets(next);
  return { ...entry };
}

export function toggleNetMonitorTarget(
  id: string,
  enabled: boolean,
): NetMonitorTarget | null {
  const list = loadTargets();
  const target = list.find((t) => t.id === id);
  if (!target) return null;
  target.enabled = Boolean(enabled);
  saveTargets(list);
  return { ...target };
}

export function removeNetMonitorTarget(id: string): boolean {
  const list = loadTargets();
  const next = list.filter((t) => t.id !== id);
  if (next.length === list.length) return false;
  saveTargets(next);
  runtimeHistory.delete(id);
  lastStatusMap.delete(id);
  return true;
}

export async function probeNetTarget(
  target: Pick<NetMonitorTarget, "type" | "target" | "timeoutMs">,
): Promise<NetMonitorSample> {
  const startedAt = Date.now();
  const timeoutMs = Math.max(1000, Math.min(20000, target.timeoutMs || 5000));

  if (target.type === "http") {
    try {
      const res = await fetch(target.target, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Date.now() - startedAt;
      if (res.status >= 200 && res.status < 400) {
        return { ts: Date.now(), ok: true, latencyMs };
      }
      return {
        ts: Date.now(),
        ok: false,
        latencyMs,
        error: `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ts: Date.now(),
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  if (target.type === "tcp") {
    const idx = target.target.lastIndexOf(":");
    const host = target.target.slice(0, idx);
    const port = Number(target.target.slice(idx + 1));
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      return {
        ts: Date.now(),
        ok: false,
        latencyMs: 0,
        error: "不正な host:port です",
      };
    }
    return new Promise<NetMonitorSample>((resolve) => {
      let settled = false;
      const sock = net.createConnection({ host, port });
      const done = (ok: boolean, error?: string) => {
        if (settled) return;
        settled = true;
        sock.destroy();
        resolve({
          ts: Date.now(),
          ok,
          latencyMs: Date.now() - startedAt,
          ...(error ? { error } : {}),
        });
      };
      sock.setTimeout(timeoutMs);
      sock.once("connect", () => done(true));
      sock.once("timeout", () => done(false, "TCP タイムアウト"));
      sock.once("error", (err) => done(false, err.message));
    });
  }

  // ping
  const host = target.target.replace(/[^a-zA-Z0-9.:_-]/g, "");
  if (!host) {
    return { ts: Date.now(), ok: false, latencyMs: 0, error: "不正なホスト名です" };
  }
  try {
    const args =
      process.platform === "win32"
        ? ["-n", "1", "-w", String(timeoutMs), host]
        : ["-c", "1", "-W", String(Math.max(1, Math.ceil(timeoutMs / 1000))), host];
    await execFileAsync("ping", args, {
      timeout: timeoutMs + 2000,
      windowsHide: true,
    });
    return { ts: Date.now(), ok: true, latencyMs: Date.now() - startedAt };
  } catch (err) {
    return {
      ts: Date.now(),
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message.split(/\r?\n/)[0] : "Ping 失敗",
    };
  }
}

async function notifyStatusTransition(
  client: Client | null,
  target: NetMonitorTarget,
  nextStatus: "up" | "down",
  sample: NetMonitorSample,
): Promise<void> {
  const isDown = nextStatus === "down";
  const title = isDown
    ? `🔴 死活監視ダウン検知: ${target.name}`
    : `🟢 死活監視復旧: ${target.name}`;
  const description = isDown
    ? `監視対象 \`${target.target}\` (${target.type.toUpperCase()}) が応答しません。\n原因: ${sample.error || "タイムアウト"}`
    : `監視対象 \`${target.target}\` (${target.type.toUpperCase()}) が復旧しました（応答 ${sample.latencyMs} ms）。`;

  void dispatchExternalWebhookEvent("monitor", {
    title,
    message: description,
    severity: isDown ? "error" : "info",
    meta: { targetId: target.id, type: target.type, status: nextStatus },
  });

  if (!client) return;
  const embed = new EmbedBuilder()
    .setColor(isDown ? 0xef4444 : 0x22c55e)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "自宅ネットワーク・死活監視" })
    .setTimestamp(sample.ts);

  const chId = target.channelId || getAnomalyAlertConfig().channelId;
  if (chId) {
    try {
      const ch = await client.channels.fetch(chId);
      if (ch?.isTextBased() && "send" in ch) {
        await ch.send({ embeds: [embed] });
        return;
      }
    } catch {
      // fallback to owner DM
    }
  }
  if (config.botOwnerId) {
    try {
      const user = await client.users.fetch(config.botOwnerId);
      await user.send({ embeds: [embed] });
    } catch {
      // ignore DM error
    }
  }
}

export async function checkNetMonitorById(
  id: string,
  client: Client | null = null,
): Promise<NetMonitorTargetStatus | null> {
  const target = loadTargets().find((t) => t.id === id);
  if (!target) return null;
  const sample = await probeNetTarget(target);
  const hist = runtimeHistory.get(target.id) ?? [];
  hist.push(sample);
  if (hist.length > MAX_HISTORY_PER_TARGET) {
    hist.splice(0, hist.length - MAX_HISTORY_PER_TARGET);
  }
  runtimeHistory.set(target.id, hist);

  const prev = lastStatusMap.get(target.id);
  const curr: "up" | "down" = sample.ok ? "up" : "down";
  lastStatusMap.set(target.id, curr);

  if ((prev === "up" && curr === "down") || (prev === "down" && curr === "up")) {
    await notifyStatusTransition(client, target, curr, sample);
  } else if (prev === undefined && curr === "down") {
    await notifyStatusTransition(client, target, curr, sample);
  }

  return buildTargetStatus(target);
}

function buildTargetStatus(target: NetMonitorTarget): NetMonitorTargetStatus {
  const hist = runtimeHistory.get(target.id) ?? [];
  const last = hist[hist.length - 1] ?? null;
  const okCount = hist.filter((s) => s.ok).length;
  const uptimePct =
    hist.length > 0 ? Math.round((okCount / hist.length) * 1000) / 10 : null;
  return {
    ...target,
    status: last ? (last.ok ? "up" : "down") : "unknown",
    lastCheckedAt: last?.ts ?? null,
    lastLatencyMs: last?.latencyMs ?? null,
    lastError: last?.error ?? null,
    uptimePct,
    history: hist.slice(-30),
  };
}

export function getNetworkMonitorSnapshot(): {
  targets: NetMonitorTargetStatus[];
} {
  return {
    targets: loadTargets().map(buildTargetStatus),
  };
}

export function startNetworkMonitorScheduler(client: Client): void {
  registerInterval("network-monitor", CHECK_INTERVAL_MS, async () => {
    const targets = loadTargets().filter((t) => t.enabled);
    for (const target of targets) {
      try {
        await checkNetMonitorById(target.id, client);
      } catch (err) {
        console.error(`[NetworkMonitor] チェックエラー (${target.name}):`, err);
      }
    }
  });
}

export function resetNetworkMonitorForTests(): void {
  cachedTargets = null;
  cachedPath = "";
  runtimeHistory.clear();
  lastStatusMap.clear();
}
