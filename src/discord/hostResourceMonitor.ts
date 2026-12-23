import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Client, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { getAnomalyAlertConfig } from "./anomalyNotifier.js";
import { dispatchExternalWebhookEvent } from "./externalWebhookHub.js";
import { registerInterval } from "./schedulerRegistry.js";

export type HostAlertKind = "cpu" | "memory" | "disk";

export interface HostResourceAlertConfig {
  enabled: boolean;
  channelId: string | null;
  notifyOwnerDm: boolean;
  cpuThresholdPct: number; // 50..99
  memoryThresholdPct: number; // 50..99
  diskFreeMinGb: number; // 1..500
  diskUsedThresholdPct: number; // 50..99
  cooldownMinutes: number; // 5..1440
  diskPath: string;
}

export interface HostResourceSample {
  ts: number;
  cpuPct: number;
  memUsedGb: number;
  memTotalGb: number;
  memUsedPct: number;
  diskFreeGb: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskUsedPct: number;
  diskMount: string;
}

export interface HostResourceAlertEval {
  cpu: boolean;
  memory: boolean;
  disk: boolean;
  triggered: Array<{
    kind: HostAlertKind;
    title: string;
    detail: string;
  }>;
}

export interface HostResourceStatus {
  host: {
    hostname: string;
    platform: string;
    arch: string;
    cpuModel: string;
    cpuCores: number;
    uptimeSec: number;
    diskMount: string;
  };
  current: HostResourceSample;
  history: HostResourceSample[];
  alerts: {
    cpu: boolean;
    memory: boolean;
    disk: boolean;
    activeMessages: string[];
  };
  config: HostResourceAlertConfig;
  lastAlerts: Record<HostAlertKind, number | null>;
}

const MAX_HISTORY_SAMPLES = 120; // 1分間隔で直近2時間
const SAMPLE_INTERVAL_MS = 60 * 1000;
const GB = 1024 * 1024 * 1024;

function getDefaultDiskPath(): string {
  const parsed = path.parse(path.resolve(STATE_FILE_PATH));
  return parsed.root || process.cwd();
}

function getDefaultConfig(): HostResourceAlertConfig {
  return {
    enabled: true,
    channelId: process.env.ADMIN_ALERT_CHANNEL_ID?.trim() || null,
    notifyOwnerDm: true,
    cpuThresholdPct: 85,
    memoryThresholdPct: 85,
    diskFreeMinGb: 10,
    diskUsedThresholdPct: 90,
    cooldownMinutes: 30,
    diskPath: getDefaultDiskPath(),
  };
}

let cachedConfig: HostResourceAlertConfig | null = null;
let cachedConfigPath = "";
let prevCpuTotals: { idle: number; total: number } | null = null;
let historySamples: HostResourceSample[] = [];
let consecutiveHighCpu = 0;
const lastAlertAt: Record<HostAlertKind, number | null> = {
  cpu: null,
  memory: null,
  disk: null,
};

function getConfigFilePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "host-resource-monitor.json");
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getHostResourceAlertConfig(): HostResourceAlertConfig {
  const filePath = getConfigFilePath();
  if (cachedConfig && cachedConfigPath === filePath) {
    return { ...cachedConfig };
  }
  cachedConfigPath = filePath;
  const defaults = getDefaultConfig();
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, "utf8"),
      ) as Partial<HostResourceAlertConfig>;
      cachedConfig = {
        ...defaults,
        ...parsed,
        cpuThresholdPct: clamp(
          Math.round(Number(parsed.cpuThresholdPct ?? defaults.cpuThresholdPct)),
          50,
          99,
        ),
        memoryThresholdPct: clamp(
          Math.round(
            Number(parsed.memoryThresholdPct ?? defaults.memoryThresholdPct),
          ),
          50,
          99,
        ),
        diskFreeMinGb: clamp(
          Math.round(Number(parsed.diskFreeMinGb ?? defaults.diskFreeMinGb)),
          1,
          500,
        ),
        diskUsedThresholdPct: clamp(
          Math.round(
            Number(
              parsed.diskUsedThresholdPct ?? defaults.diskUsedThresholdPct,
            ),
          ),
          50,
          99,
        ),
        cooldownMinutes: clamp(
          Math.round(
            Number(parsed.cooldownMinutes ?? defaults.cooldownMinutes),
          ),
          5,
          1440,
        ),
        diskPath: parsed.diskPath?.trim() || defaults.diskPath,
      };
      return { ...cachedConfig };
    }
  } catch {
    // ignore corrupt config
  }
  cachedConfig = defaults;
  return { ...cachedConfig };
}

export function updateHostResourceAlertConfig(
  patch: Partial<HostResourceAlertConfig>,
): HostResourceAlertConfig {
  const cur = getHostResourceAlertConfig();
  const next: HostResourceAlertConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    channelId:
      patch.channelId === undefined
        ? cur.channelId
        : patch.channelId?.trim() || null,
    notifyOwnerDm:
      typeof patch.notifyOwnerDm === "boolean"
        ? patch.notifyOwnerDm
        : cur.notifyOwnerDm,
    cpuThresholdPct:
      typeof patch.cpuThresholdPct === "number" &&
      Number.isFinite(patch.cpuThresholdPct)
        ? clamp(Math.round(patch.cpuThresholdPct), 50, 99)
        : cur.cpuThresholdPct,
    memoryThresholdPct:
      typeof patch.memoryThresholdPct === "number" &&
      Number.isFinite(patch.memoryThresholdPct)
        ? clamp(Math.round(patch.memoryThresholdPct), 50, 99)
        : cur.memoryThresholdPct,
    diskFreeMinGb:
      typeof patch.diskFreeMinGb === "number" &&
      Number.isFinite(patch.diskFreeMinGb)
        ? clamp(Math.round(patch.diskFreeMinGb), 1, 500)
        : cur.diskFreeMinGb,
    diskUsedThresholdPct:
      typeof patch.diskUsedThresholdPct === "number" &&
      Number.isFinite(patch.diskUsedThresholdPct)
        ? clamp(Math.round(patch.diskUsedThresholdPct), 50, 99)
        : cur.diskUsedThresholdPct,
    cooldownMinutes:
      typeof patch.cooldownMinutes === "number" &&
      Number.isFinite(patch.cooldownMinutes)
        ? clamp(Math.round(patch.cooldownMinutes), 5, 1440)
        : cur.cooldownMinutes,
    diskPath:
      typeof patch.diskPath === "string" && patch.diskPath.trim()
        ? patch.diskPath.trim()
        : cur.diskPath,
  };
  const filePath = getConfigFilePath();
  cachedConfigPath = filePath;
  cachedConfig = next;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore disk errors
  }
  return { ...next };
}

function readCpuTimesAggregate(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

function measureCpuPct(): number {
  const now = readCpuTimesAggregate();
  if (!prevCpuTotals) {
    prevCpuTotals = now;
    const load1 = os.loadavg()[0] || 0;
    const cores = Math.max(1, os.cpus().length);
    if (load1 > 0) {
      return round1(clamp((load1 / cores) * 100, 0, 100));
    }
    if (now.total > 0) {
      return round1(clamp(((now.total - now.idle) / now.total) * 100, 0, 100));
    }
    return 0;
  }
  const deltaIdle = now.idle - prevCpuTotals.idle;
  const deltaTotal = now.total - prevCpuTotals.total;
  prevCpuTotals = now;
  if (deltaTotal <= 0) return 0;
  return round1(clamp(((deltaTotal - deltaIdle) / deltaTotal) * 100, 0, 100));
}

function readDiskStats(targetPath: string): {
  diskFreeGb: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskUsedPct: number;
  diskMount: string;
} {
  const mount = targetPath || getDefaultDiskPath();
  try {
    const stat = fs.statfsSync(mount);
    const blockSize = Number(stat.bsize || stat.frsize || 4096);
    const totalBytes = Number(stat.blocks) * blockSize;
    const freeBytes = Number(stat.bavail ?? stat.bfree) * blockSize;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const totalGb = totalBytes / GB;
    const freeGb = freeBytes / GB;
    const usedGb = usedBytes / GB;
    const usedPct = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0;
    return {
      diskFreeGb: round1(freeGb),
      diskUsedGb: round1(usedGb),
      diskTotalGb: round1(totalGb),
      diskUsedPct: round1(clamp(usedPct, 0, 100)),
      diskMount: mount,
    };
  } catch {
    return {
      diskFreeGb: 0,
      diskUsedGb: 0,
      diskTotalGb: 0,
      diskUsedPct: 0,
      diskMount: mount,
    };
  }
}

export function collectHostResourceSample(
  diskPath?: string,
  nowMs = Date.now(),
): HostResourceSample {
  const cfg = getHostResourceAlertConfig();
  const cpuPct = measureCpuPct();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const memUsedPct = totalMem > 0 ? (usedMem / totalMem) * 100 : 0;
  const disk = readDiskStats(diskPath || cfg.diskPath);

  return {
    ts: nowMs,
    cpuPct,
    memUsedGb: round1(usedMem / GB),
    memTotalGb: round1(totalMem / GB),
    memUsedPct: round1(clamp(memUsedPct, 0, 100)),
    ...disk,
  };
}

export function evaluateHostResourceAlerts(
  sample: HostResourceSample,
  cfg: HostResourceAlertConfig,
): HostResourceAlertEval {
  const triggered: HostResourceAlertEval["triggered"] = [];

  const cpuHigh = sample.cpuPct >= cfg.cpuThresholdPct;
  if (cpuHigh) {
    triggered.push({
      kind: "cpu",
      title: `CPU 高負荷 (${sample.cpuPct}%)`,
      detail: `CPU 使用率が **${sample.cpuPct}%**（しきい値: ${cfg.cpuThresholdPct}%）に達しています。`,
    });
  }

  const memHigh = sample.memUsedPct >= cfg.memoryThresholdPct;
  if (memHigh) {
    triggered.push({
      kind: "memory",
      title: `メモリ逼迫 (${sample.memUsedPct}%)`,
      detail: `物理メモリ使用率が **${sample.memUsedPct}%**（${sample.memUsedGb} / ${sample.memTotalGb} GB、しきい値: ${cfg.memoryThresholdPct}%）に達しています。`,
    });
  }

  const diskLow =
    sample.diskTotalGb > 0 &&
    (sample.diskFreeGb <= cfg.diskFreeMinGb ||
      sample.diskUsedPct >= cfg.diskUsedThresholdPct);
  if (diskLow) {
    triggered.push({
      kind: "disk",
      title: `SSD 空き容量不足 (${sample.diskFreeGb} GB 残り)`,
      detail: `ドライブ \`${sample.diskMount}\` の空き容量が **${sample.diskFreeGb} GB**（使用率 ${sample.diskUsedPct}% / ${sample.diskUsedGb}/${sample.diskTotalGb} GB、しきい値: 空き ${cfg.diskFreeMinGb} GB 以下 または 使用率 ${cfg.diskUsedThresholdPct}% 以上）です。`,
    });
  }

  return {
    cpu: cpuHigh,
    memory: memHigh,
    disk: diskLow,
    triggered,
  };
}

function recordSample(sample: HostResourceSample): void {
  historySamples.push(sample);
  if (historySamples.length > MAX_HISTORY_SAMPLES) {
    historySamples = historySamples.slice(-MAX_HISTORY_SAMPLES);
  }
}

async function sendDiscordHostAlert(
  client: Client,
  cfg: HostResourceAlertConfig,
  embed: EmbedBuilder,
  webhookTitle: string,
  webhookMessage: string,
  severity: "info" | "warn" | "error",
): Promise<{ sentChannel: boolean; sentDm: boolean }> {
  void dispatchExternalWebhookEvent("anomaly", {
    title: webhookTitle,
    message: webhookMessage,
    severity,
    meta: { source: "host-resource-monitor", hostname: os.hostname() },
  });

  let sentChannel = false;
  let sentDm = false;
  const targetChannelId = cfg.channelId || getAnomalyAlertConfig().channelId;
  if (targetChannelId) {
    try {
      const ch = await client.channels.fetch(targetChannelId);
      if (ch?.isTextBased() && "send" in ch) {
        await ch.send({ embeds: [embed] });
        sentChannel = true;
      }
    } catch (err) {
      console.warn("[HostMonitor] チャンネル通知失敗:", err);
    }
  }
  if (cfg.notifyOwnerDm && config.botOwnerId) {
    try {
      const user = await client.users.fetch(config.botOwnerId);
      await user.send({ embeds: [embed] });
      sentDm = true;
    } catch {
      // ignore DM failure
    }
  }
  return { sentChannel, sentDm };
}

export async function runHostResourceCheck(
  client: Client | null,
  nowMs = Date.now(),
  sampleOverride?: HostResourceSample,
): Promise<{
  sample: HostResourceSample;
  evalResult: HostResourceAlertEval;
  notifiedKinds: HostAlertKind[];
}> {
  const cfg = getHostResourceAlertConfig();
  const sample = sampleOverride ?? collectHostResourceSample(cfg.diskPath, nowMs);
  recordSample(sample);
  const evalResult = evaluateHostResourceAlerts(sample, cfg);

  if (evalResult.cpu) {
    consecutiveHighCpu += 1;
  } else {
    consecutiveHighCpu = 0;
  }

  const notifiedKinds: HostAlertKind[] = [];
  if (!cfg.enabled || !client || evalResult.triggered.length === 0) {
    return { sample, evalResult, notifiedKinds };
  }

  const cooldownMs = cfg.cooldownMinutes * 60 * 1000;
  const dueItems = evalResult.triggered.filter((item) => {
    // CPU は瞬間スパイク誤報を防ぐため 2 回連続超過で通知
    if (item.kind === "cpu" && consecutiveHighCpu < 2) {
      return false;
    }
    const prev = lastAlertAt[item.kind];
    return prev === null || nowMs - prev >= cooldownMs;
  });

  if (dueItems.length === 0) {
    return { sample, evalResult, notifiedKinds };
  }

  for (const item of dueItems) {
    lastAlertAt[item.kind] = nowMs;
    notifiedKinds.push(item.kind);
  }

  const summaryTitle = `🖥️ サブ PC リソース異常検知 (${os.hostname()})`;
  const descLines = dueItems.map((item) => `• ${item.detail}`);
  const embed = new EmbedBuilder()
    .setColor(0xef4444)
    .setTitle(summaryTitle)
    .setDescription(descLines.join("\n"))
    .addFields(
      { name: "CPU", value: `${sample.cpuPct}%`, inline: true },
      {
        name: "メモリ",
        value: `${sample.memUsedPct}% (${sample.memUsedGb}/${sample.memTotalGb} GB)`,
        inline: true,
      },
      {
        name: `SSD (${sample.diskMount})`,
        value: `空き ${sample.diskFreeGb} GB (使用 ${sample.diskUsedPct}%)`,
        inline: true,
      },
    )
    .setFooter({ text: "自宅サブ PC リソース監視アラート" })
    .setTimestamp(nowMs);

  await sendDiscordHostAlert(
    client,
    cfg,
    embed,
    summaryTitle,
    descLines.join("\n"),
    "error",
  );

  return { sample, evalResult, notifiedKinds };
}

export async function sendHostResourceTestAlert(
  client: Client,
): Promise<{ sentChannel: boolean; sentDm: boolean }> {
  const cfg = getHostResourceAlertConfig();
  const sample =
    historySamples[historySamples.length - 1] ??
    collectHostResourceSample(cfg.diskPath);
  const title = `🧪 サブ PC リソース監視テスト通知 (${os.hostname()})`;
  const description =
    "ダッシュボードからのテスト通知です。CPU・メモリ高負荷または SSD 空き容量不足を検知すると、この形式で自動通知します。";
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(title)
    .setDescription(description)
    .addFields(
      {
        name: "CPU",
        value: `${sample.cpuPct}% (しきい値: ${cfg.cpuThresholdPct}%)`,
        inline: true,
      },
      {
        name: "メモリ",
        value: `${sample.memUsedPct}% (${sample.memUsedGb}/${sample.memTotalGb} GB / しきい値: ${cfg.memoryThresholdPct}%)`,
        inline: true,
      },
      {
        name: `SSD (${sample.diskMount})`,
        value: `空き ${sample.diskFreeGb} GB / ${sample.diskTotalGb} GB (使用 ${sample.diskUsedPct}% / しきい値: 空き ${cfg.diskFreeMinGb} GB以下 or ${cfg.diskUsedThresholdPct}%以上)`,
        inline: false,
      },
    )
    .setFooter({ text: "自宅サブ PC リソース監視アラート" })
    .setTimestamp();

  return sendDiscordHostAlert(client, cfg, embed, title, description, "info");
}

export function getHostResourceStatus(): HostResourceStatus {
  const cfg = getHostResourceAlertConfig();
  if (historySamples.length === 0) {
    recordSample(collectHostResourceSample(cfg.diskPath));
  }
  const current = historySamples[historySamples.length - 1];
  const evalResult = evaluateHostResourceAlerts(current, cfg);
  const cpus = os.cpus();
  return {
    host: {
      hostname: os.hostname(),
      platform: `${os.platform()} ${os.release()}`,
      arch: os.arch(),
      cpuModel: cpus[0]?.model?.trim() || "Unknown CPU",
      cpuCores: cpus.length,
      uptimeSec: Math.floor(os.uptime()),
      diskMount: current.diskMount,
    },
    current,
    history: historySamples.slice(-MAX_HISTORY_SAMPLES),
    alerts: {
      cpu: evalResult.cpu,
      memory: evalResult.memory,
      disk: evalResult.disk,
      activeMessages: evalResult.triggered.map((t) => t.title),
    },
    config: cfg,
    lastAlerts: { ...lastAlertAt },
  };
}

export function startHostResourceMonitor(client: Client): void {
  // 起動直後に初回サンプルを記録（通知はまだ送らずベースライン化）
  if (historySamples.length === 0) {
    const cfg = getHostResourceAlertConfig();
    recordSample(collectHostResourceSample(cfg.diskPath));
  }
  registerInterval("host-resource-monitor", SAMPLE_INTERVAL_MS, async () => {
    try {
      await runHostResourceCheck(client);
    } catch (error) {
      console.error("[HostMonitor] リソース監視チェックエラー:", error);
    }
  });
}

export function resetHostResourceMonitorForTests(): void {
  cachedConfig = null;
  cachedConfigPath = "";
  prevCpuTotals = null;
  historySamples = [];
  consecutiveHighCpu = 0;
  lastAlertAt.cpu = null;
  lastAlertAt.memory = null;
  lastAlertAt.disk = null;
}
