import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ProcessInfo {
  pid: number;
  name: string;
  memoryMb: number;
  cpuSec: number;
  highlight: boolean;
  isCurrentBot: boolean;
}

export interface ListeningPortInfo {
  protocol: "TCP" | "UDP";
  localAddress: string;
  port: number;
  pid: number;
  processName: string;
}

export interface ProcessPortSnapshot {
  collectedAt: number;
  hostname: string;
  botPid: number;
  processes: ProcessInfo[];
  ports: ListeningPortInfo[];
  summary: {
    totalListedProcesses: number;
    highlightedCount: number;
    listeningPortCount: number;
  };
}

const HIGHLIGHT_PROCESS_PATTERNS: RegExp[] = [
  /^(node|nodejs|tsx|npm|pnpm|bun|deno)(\.exe)?$/i,
  /^(java|javaw)(\.exe)?$/i,
  /^(ffmpeg|ffprobe|yt-dlp)(\.exe)?$/i,
  /^(python|python3|py)(\.exe)?$/i,
  /^(tailscaled|tailscale|cloudflared|ngrok|nginx|caddy|docker|dockerd)(\.exe)?$/i,
  /^(postgres|mysqld|mongod|redis-server)(\.exe)?$/i,
];

export function isHighlightedServerProcess(name: string): boolean {
  const clean = name.trim();
  if (!clean) return false;
  return HIGHLIGHT_PROCESS_PATTERNS.some((re) => re.test(clean));
}

export function parseWindowsProcessJson(
  rawJson: string,
  botPid = process.pid,
): ProcessInfo[] {
  const trimmed = rawJson.trim();
  if (!trimmed) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const out: ProcessInfo[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as {
      Id?: unknown;
      ProcessName?: unknown;
      MemMb?: unknown;
      CpuSec?: unknown;
    };
    const pid = Number(r.Id);
    const name = String(r.ProcessName ?? "").trim();
    if (!Number.isInteger(pid) || pid <= 0 || !name) continue;
    const memoryMb = Math.max(0, Math.round(Number(r.MemMb ?? 0) * 10) / 10);
    const cpuSec = Math.max(0, Math.round(Number(r.CpuSec ?? 0) * 10) / 10);
    out.push({
      pid,
      name,
      memoryMb,
      cpuSec,
      highlight: isHighlightedServerProcess(name) || pid === botPid,
      isCurrentBot: pid === botPid,
    });
  }
  return out;
}

export function parseWindowsNetstatListening(
  output: string,
  pidToName: Map<number, string>,
): ListeningPortInfo[] {
  const seen = new Set<string>();
  const ports: ListeningPortInfo[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("TCP")) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 5) continue;
    const state = cols[3]?.toUpperCase();
    if (state !== "LISTENING") continue;
    const localEndpoint = cols[1] || "";
    const pid = Number(cols[4]);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const colonIdx = localEndpoint.lastIndexOf(":");
    if (colonIdx < 0) continue;
    const localAddress = localEndpoint.slice(0, colonIdx);
    const port = Number(localEndpoint.slice(colonIdx + 1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    const dedupKey = `TCP:${port}:${pid}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    ports.push({
      protocol: "TCP",
      localAddress,
      port,
      pid,
      processName: pidToName.get(pid) || `PID:${pid}`,
    });
  }
  ports.sort((a, b) => a.port - b.port);
  return ports;
}

export function parseUnixPsOutput(
  output: string,
  botPid = process.pid,
): ProcessInfo[] {
  const out: ProcessInfo[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("PID")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    const pid = Number(parts[0]);
    const rssKb = Number(parts[1]);
    const cpuPct = Number(parts[2]);
    const name = parts.slice(3).join(" ").trim();
    if (!Number.isInteger(pid) || pid <= 0 || !name) continue;
    out.push({
      pid,
      name,
      memoryMb: Math.max(0, Math.round((rssKb / 1024) * 10) / 10),
      cpuSec: Math.max(0, Math.round(cpuPct * 10) / 10),
      highlight: isHighlightedServerProcess(name) || pid === botPid,
      isCurrentBot: pid === botPid,
    });
  }
  return out;
}

export function parseLinuxSsListening(output: string): ListeningPortInfo[] {
  const seen = new Set<string>();
  const ports: ListeningPortInfo[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("State") || line.startsWith("Netid")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 5) continue;
    const localEndpoint = parts[3] || "";
    const colonIdx = localEndpoint.lastIndexOf(":");
    if (colonIdx < 0) continue;
    const localAddress = localEndpoint.slice(0, colonIdx);
    const port = Number(localEndpoint.slice(colonIdx + 1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    const procMatch = line.match(/"([^"]+)",pid=(\d+)/);
    const processName = procMatch?.[1] || "unknown";
    const pid = procMatch ? Number(procMatch[2]) : 0;
    const dedupKey = `TCP:${port}:${pid}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    ports.push({
      protocol: "TCP",
      localAddress,
      port,
      pid,
      processName,
    });
  }
  ports.sort((a, b) => a.port - b.port);
  return ports;
}

let cachedSnap: ProcessPortSnapshot | null = null;
const CACHE_TTL_MS = 4000;

export async function getProcessAndPortSnapshot(options?: {
  forceRefresh?: boolean;
}): Promise<ProcessPortSnapshot> {
  if (
    !options?.forceRefresh &&
    cachedSnap &&
    Date.now() - cachedSnap.collectedAt < CACHE_TTL_MS
  ) {
    return cachedSnap;
  }

  let processes: ProcessInfo[] = [];
  let ports: ListeningPortInfo[] = [];

  if (process.platform === "win32") {
    const pidToName = new Map<number, string>();
    try {
      const psScript =
        "$all = Get-Process; " +
        "$map = $all | ForEach-Object { @{ Id = $_.Id; ProcessName = $_.ProcessName; MemMb = [math]::Round($_.WorkingSet64/1MB,1); CpuSec = [math]::Round(($_.CPU -as [double]),1) } }; " +
        "$map | Sort-Object -Property MemMb -Descending | Select-Object -First 45 | ConvertTo-Json -Compress";
      const { stdout } = await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", psScript],
        { timeout: 8000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
      );
      processes = parseWindowsProcessJson(String(stdout ?? ""));
      for (const p of processes) pidToName.set(p.pid, p.name);
    } catch {
      // fallback to minimal current process info
      processes = [
        {
          pid: process.pid,
          name: "node",
          memoryMb: Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10,
          cpuSec: Math.round(process.uptime() * 10) / 10,
          highlight: true,
          isCurrentBot: true,
        },
      ];
      pidToName.set(process.pid, "node");
    }

    try {
      const { stdout } = await execFileAsync(
        "netstat.exe",
        ["-ano", "-p", "tcp"],
        { timeout: 6000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
      );
      ports = parseWindowsNetstatListening(String(stdout ?? ""), pidToName);
    } catch {
      ports = [];
    }
  } else {
    try {
      const { stdout } = await execFileAsync(
        "ps",
        ["-eo", "pid,rss,%cpu,comm", "--sort=-rss"],
        { timeout: 6000, maxBuffer: 2 * 1024 * 1024 },
      );
      processes = parseUnixPsOutput(String(stdout ?? "")).slice(0, 45);
    } catch {
      processes = [];
    }
    try {
      const { stdout } = await execFileAsync("ss", ["-tlnp"], {
        timeout: 6000,
        maxBuffer: 2 * 1024 * 1024,
      });
      ports = parseLinuxSsListening(String(stdout ?? ""));
    } catch {
      ports = [];
    }
  }

  const snap: ProcessPortSnapshot = {
    collectedAt: Date.now(),
    hostname: os.hostname(),
    botPid: process.pid,
    processes,
    ports: ports.slice(0, 60),
    summary: {
      totalListedProcesses: processes.length,
      highlightedCount: processes.filter((p) => p.highlight).length,
      listeningPortCount: ports.length,
    },
  };
  cachedSnap = snap;
  return snap;
}

export function resetProcessPortCacheForTests(): void {
  cachedSnap = null;
}
