import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { flushPersistStateSync } from "../state.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { registerInterval } from "./schedulerRegistry.js";

const execFileAsync = promisify(execFile);

export type PowerAction = "sleep" | "shutdown" | "reboot";

export interface PendingPowerTask {
  id: string;
  action: PowerAction;
  scheduledAt: number;
  createdAt: number;
  requestedBy: string;
}

export interface DailyPowerSchedule {
  enabled: boolean;
  action: PowerAction;
  hourJst: number; // 0..23
  minuteJst: number; // 0..59
  lastExecutedDateKey?: string;
}

export const POWER_ACTION_LABELS: Record<PowerAction, string> = {
  sleep: "スリープ（省電力）",
  shutdown: "シャットダウン",
  reboot: "再起動",
};

const DEFAULT_DAILY: DailyPowerSchedule = {
  enabled: false,
  action: "sleep",
  hourJst: 3,
  minuteJst: 0,
};

let cachedDaily: DailyPowerSchedule | null = null;
let cachedPath = "";
let pendingTask: PendingPowerTask | null = null;
let pendingTimer: NodeJS.Timeout | null = null;

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "power-schedule.json");
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function isValidPowerAction(v: unknown): v is PowerAction {
  return v === "sleep" || v === "shutdown" || v === "reboot";
}

export function getDailyPowerSchedule(): DailyPowerSchedule {
  const fp = getStorePath();
  if (cachedDaily && cachedPath === fp) return { ...cachedDaily };
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(
        fs.readFileSync(fp, "utf8"),
      ) as Partial<DailyPowerSchedule>;
      cachedDaily = {
        ...DEFAULT_DAILY,
        ...parsed,
        action: isValidPowerAction(parsed.action) ? parsed.action : "sleep",
        hourJst: clamp(Math.round(Number(parsed.hourJst ?? 3)), 0, 23),
        minuteJst: clamp(Math.round(Number(parsed.minuteJst ?? 0)), 0, 59),
      };
      return { ...cachedDaily };
    }
  } catch {
    // ignore
  }
  cachedDaily = { ...DEFAULT_DAILY };
  return { ...cachedDaily };
}

export function updateDailyPowerSchedule(
  patch: Partial<DailyPowerSchedule>,
): DailyPowerSchedule {
  const cur = getDailyPowerSchedule();
  const next: DailyPowerSchedule = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    action: isValidPowerAction(patch.action) ? patch.action : cur.action,
    hourJst:
      typeof patch.hourJst === "number" && Number.isFinite(patch.hourJst)
        ? clamp(Math.round(patch.hourJst), 0, 23)
        : cur.hourJst,
    minuteJst:
      typeof patch.minuteJst === "number" && Number.isFinite(patch.minuteJst)
        ? clamp(Math.round(patch.minuteJst), 0, 59)
        : cur.minuteJst,
    lastExecutedDateKey: patch.lastExecutedDateKey ?? cur.lastExecutedDateKey,
  };
  const fp = getStorePath();
  cachedPath = fp;
  cachedDaily = next;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
  return { ...next };
}

export async function executeOsPowerAction(
  action: PowerAction,
  options?: { dryRun?: boolean },
): Promise<string> {
  flushPersistStateSync();
  if (options?.dryRun) {
    return `[dryRun] ${POWER_ACTION_LABELS[action]} を実行予定`;
  }
  if (process.platform === "win32") {
    if (action === "sleep") {
      await execFileAsync(
        "rundll32.exe",
        ["powrprof.dll,SetSuspendState", "0,1,0"],
        { windowsHide: true },
      );
    } else if (action === "shutdown") {
      await execFileAsync(
        "shutdown.exe",
        ["/s", "/t", "10", "/c", "Sonido Bot scheduled shutdown"],
        { windowsHide: true },
      );
    } else {
      await execFileAsync(
        "shutdown.exe",
        ["/r", "/t", "10", "/c", "Sonido Bot scheduled reboot"],
        { windowsHide: true },
      );
    }
    return `${POWER_ACTION_LABELS[action]} コマンドを実行しました`;
  }

  if (action === "sleep") {
    await execFileAsync("systemctl", ["suspend"], { windowsHide: true });
  } else if (action === "shutdown") {
    await execFileAsync("shutdown", ["-h", "now"], { windowsHide: true });
  } else {
    await execFileAsync("shutdown", ["-r", "now"], { windowsHide: true });
  }
  return `${POWER_ACTION_LABELS[action]} コマンドを実行しました`;
}

export function scheduleOneShotPowerAction(input: {
  action: PowerAction;
  delayMinutes: number;
  requestedBy: string;
  dryRun?: boolean;
}): PendingPowerTask {
  cancelPendingPowerAction();
  const delayMin = clamp(Math.round(input.delayMinutes), 1, 720);
  const now = Date.now();
  const task: PendingPowerTask = {
    id: `pwr-${crypto.randomBytes(3).toString("hex")}`,
    action: input.action,
    scheduledAt: now + delayMin * 60 * 1000,
    createdAt: now,
    requestedBy: input.requestedBy.slice(0, 60) || "admin",
  };
  pendingTask = task;
  pendingTimer = setTimeout(() => {
    const active = pendingTask;
    pendingTask = null;
    pendingTimer = null;
    if (!active) return;
    void executeOsPowerAction(active.action, { dryRun: input.dryRun }).catch(
      (err) => {
        console.error("[PowerManager] 電源操作実行エラー:", err);
      },
    );
  }, delayMin * 60 * 1000);
  pendingTimer.unref?.();
  return { ...task };
}

export function cancelPendingPowerAction(): { cancelled: boolean; task?: PendingPowerTask } {
  const prev = pendingTask;
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  pendingTask = null;
  if (prev && process.platform === "win32") {
    void execFileAsync("shutdown.exe", ["/a"], { windowsHide: true }).catch(
      () => {},
    );
  }
  return prev ? { cancelled: true, task: { ...prev } } : { cancelled: false };
}

export function isDailyPowerScheduleDue(
  cfg: DailyPowerSchedule,
  now = new Date(),
): { due: boolean; dateKey: string } {
  if (!cfg.enabled) return { due: false, dateKey: "" };
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();
  const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (cfg.lastExecutedDateKey === dateKey) {
    return { due: false, dateKey };
  }
  const nowMin = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  const targetMin = cfg.hourJst * 60 + cfg.minuteJst;
  const diff = nowMin - targetMin;
  // 指定時刻〜30分以内のみ実行（PC 再起動後の誤爆防止）
  if (diff >= 0 && diff <= 30) {
    return { due: true, dateKey };
  }
  return { due: false, dateKey };
}

export function getPowerManagerSnapshot(): {
  pending: PendingPowerTask | null;
  daily: DailyPowerSchedule;
} {
  return {
    pending: pendingTask ? { ...pendingTask } : null,
    daily: getDailyPowerSchedule(),
  };
}

export function startPowerScheduleRunner(): void {
  registerInterval("power-schedule", 60 * 1000, async () => {
    const cfg = getDailyPowerSchedule();
    const check = isDailyPowerScheduleDue(cfg);
    if (!check.due) return;
    updateDailyPowerSchedule({ lastExecutedDateKey: check.dateKey });
    try {
      await executeOsPowerAction(cfg.action);
    } catch (err) {
      console.error("[PowerManager] 定時電源操作エラー:", err);
    }
  });
}

export function resetPowerManagerForTests(): void {
  cancelPendingPowerAction();
  cachedDaily = null;
  cachedPath = "";
}
