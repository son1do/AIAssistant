import fs from "node:fs";
import path from "node:path";
import { type Client, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { getAnomalyAlertConfig } from "./anomalyNotifier.js";
import { dispatchExternalWebhookEvent } from "./externalWebhookHub.js";
import { registerInterval } from "./schedulerRegistry.js";

export interface SpeedTestConfig {
  enabled: boolean;
  intervalMinutes: number; // 15..720
  minDownloadMbps: number; // 1..1000
  maxLatencyMs: number; // 10..2000
  channelId: string | null;
}

export interface SpeedTestSample {
  ts: number;
  downloadMbps: number;
  latencyMs: number;
  jitterMs: number;
  bytesTransferred: number;
  degraded: boolean;
  reason?: string;
}

interface PersistedSpeedTestStore {
  config: SpeedTestConfig;
  history: SpeedTestSample[];
}

const DEFAULT_CONFIG: SpeedTestConfig = {
  enabled: true,
  intervalMinutes: 60,
  minDownloadMbps: 20,
  maxLatencyMs: 150,
  channelId: null,
};

const MAX_HISTORY = 72;
const DEFAULT_PING_URL = "https://speed.cloudflare.com/__down?bytes=0";
const DEFAULT_DOWNLOAD_URL = "https://speed.cloudflare.com/__down?bytes=5000000";

let cachedStore: PersistedSpeedTestStore | null = null;
let cachedPath = "";
let running = false;
let lastAlertAt = 0;

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "speed-test.json");
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function loadStore(): PersistedSpeedTestStore {
  const fp = getStorePath();
  if (cachedStore && cachedPath === fp) return cachedStore;
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(
        fs.readFileSync(fp, "utf8"),
      ) as Partial<PersistedSpeedTestStore>;
      cachedStore = {
        config: {
          ...DEFAULT_CONFIG,
          ...(parsed.config ?? {}),
        },
        history: Array.isArray(parsed.history)
          ? parsed.history.slice(-MAX_HISTORY)
          : [],
      };
      return cachedStore;
    }
  } catch {
    // ignore corrupt file
  }
  cachedStore = { config: { ...DEFAULT_CONFIG }, history: [] };
  return cachedStore;
}

function saveStore(store: PersistedSpeedTestStore): void {
  const fp = getStorePath();
  cachedPath = fp;
  cachedStore = store;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(store, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
}

export function getSpeedTestConfig(): SpeedTestConfig {
  return { ...loadStore().config };
}

export function updateSpeedTestConfig(
  patch: Partial<SpeedTestConfig>,
): SpeedTestConfig {
  const store = loadStore();
  const cur = store.config;
  const next: SpeedTestConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    intervalMinutes:
      typeof patch.intervalMinutes === "number" &&
      Number.isFinite(patch.intervalMinutes)
        ? clamp(Math.round(patch.intervalMinutes), 15, 720)
        : cur.intervalMinutes,
    minDownloadMbps:
      typeof patch.minDownloadMbps === "number" &&
      Number.isFinite(patch.minDownloadMbps)
        ? clamp(Math.round(patch.minDownloadMbps), 1, 1000)
        : cur.minDownloadMbps,
    maxLatencyMs:
      typeof patch.maxLatencyMs === "number" &&
      Number.isFinite(patch.maxLatencyMs)
        ? clamp(Math.round(patch.maxLatencyMs), 10, 2000)
        : cur.maxLatencyMs,
    channelId:
      patch.channelId === undefined
        ? cur.channelId
        : patch.channelId?.trim() || null,
  };
  store.config = next;
  saveStore(store);
  return { ...next };
}

export function evaluateSpeedTestDegradation(
  sample: Pick<SpeedTestSample, "downloadMbps" | "latencyMs">,
  cfg: SpeedTestConfig,
): { degraded: boolean; reason?: string } {
  const reasons: string[] = [];
  if (sample.downloadMbps < cfg.minDownloadMbps) {
    reasons.push(
      `下り速度低下 (${sample.downloadMbps} Mbps < しきい値 ${cfg.minDownloadMbps} Mbps)`,
    );
  }
  if (sample.latencyMs > cfg.maxLatencyMs) {
    reasons.push(
      `高遅延 (${sample.latencyMs} ms > しきい値 ${cfg.maxLatencyMs} ms)`,
    );
  }
  return reasons.length > 0
    ? { degraded: true, reason: reasons.join(" / ") }
    : { degraded: false };
}

export async function runSpeedTestNow(
  client: Client | null = null,
  options?: { pingUrl?: string; downloadUrl?: string },
): Promise<SpeedTestSample> {
  if (running) {
    throw new Error("現在スピードテストを実行中です");
  }
  running = true;
  try {
    const pingUrl = options?.pingUrl || DEFAULT_PING_URL;
    const downloadUrl = options?.downloadUrl || DEFAULT_DOWNLOAD_URL;

    // 1. レイテンシ 3 回計測
    const rtts: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const res = await fetch(pingUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      await res.arrayBuffer();
      rtts.push(Math.max(1, performance.now() - t0));
    }
    rtts.sort((a, b) => a - b);
    const latencyMs = round1(rtts[1] ?? rtts[0] ?? 0);
    const jitterMs = round1(
      rtts.length >= 2 ? Math.abs(rtts[rtts.length - 1] - rtts[0]) : 0,
    );

    // 2. ダウンロード速度計測
    const dlStart = performance.now();
    const dlRes = await fetch(downloadUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    if (!dlRes.ok) {
      throw new Error(`ダウンロード計測失敗 (HTTP ${dlRes.status})`);
    }
    const buf = await dlRes.arrayBuffer();
    const elapsedSec = Math.max(0.005, (performance.now() - dlStart) / 1000);
    const bytesTransferred = buf.byteLength;
    const downloadMbps = round1((bytesTransferred * 8) / elapsedSec / 1_000_000);

    const store = loadStore();
    const evalRes = evaluateSpeedTestDegradation(
      { downloadMbps, latencyMs },
      store.config,
    );
    const sample: SpeedTestSample = {
      ts: Date.now(),
      downloadMbps,
      latencyMs,
      jitterMs,
      bytesTransferred,
      degraded: evalRes.degraded,
      ...(evalRes.reason ? { reason: evalRes.reason } : {}),
    };

    store.history.push(sample);
    if (store.history.length > MAX_HISTORY) {
      store.history = store.history.slice(-MAX_HISTORY);
    }
    saveStore(store);

    if (
      sample.degraded &&
      client &&
      Date.now() - lastAlertAt >= 60 * 60 * 1000
    ) {
      lastAlertAt = Date.now();
      const title = "📉 サブ PC 回線品質低下を検知しました";
      const description =
        `${sample.reason}\n` +
        `下り: **${sample.downloadMbps} Mbps** / 遅延: **${sample.latencyMs} ms** / ジッター: **${sample.jitterMs} ms**`;
      void dispatchExternalWebhookEvent("monitor", {
        title,
        message: description,
        severity: "warn",
        meta: {
          downloadMbps: sample.downloadMbps,
          latencyMs: sample.latencyMs,
        },
      });
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(title)
        .setDescription(description)
        .setFooter({ text: "定期スピードテスト＆回線品質ログ" })
        .setTimestamp(sample.ts);
      const chId = store.config.channelId || getAnomalyAlertConfig().channelId;
      if (chId) {
        try {
          const ch = await client.channels.fetch(chId);
          if (ch?.isTextBased() && "send" in ch) {
            await ch.send({ embeds: [embed] });
          }
        } catch {
          // ignore
        }
      } else if (config.botOwnerId) {
        try {
          const user = await client.users.fetch(config.botOwnerId);
          await user.send({ embeds: [embed] });
        } catch {
          // ignore
        }
      }
    }

    return sample;
  } finally {
    running = false;
  }
}

export function getSpeedTestSnapshot(): {
  running: boolean;
  config: SpeedTestConfig;
  latest: SpeedTestSample | null;
  history: SpeedTestSample[];
} {
  const store = loadStore();
  return {
    running,
    config: { ...store.config },
    latest: store.history[store.history.length - 1] ?? null,
    history: store.history.slice(-MAX_HISTORY),
  };
}

export function startSpeedTestScheduler(client: Client): void {
  registerInterval("speed-test-monitor", 15 * 60 * 1000, async () => {
    const store = loadStore();
    if (!store.config.enabled || running) return;
    const latest = store.history[store.history.length - 1];
    const dueMs = store.config.intervalMinutes * 60 * 1000;
    if (latest && Date.now() - latest.ts < dueMs) return;
    try {
      await runSpeedTestNow(client);
    } catch (err) {
      console.warn("[SpeedTest] 定期計測エラー:", err);
    }
  });
}

export function resetSpeedTestForTests(): void {
  cachedStore = null;
  cachedPath = "";
  running = false;
  lastAlertAt = 0;
}
