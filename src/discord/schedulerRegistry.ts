export type SchedulerStatus = "running" | "error" | "ok" | "idle";

export interface RegisteredSchedulerInfo {
  name: string;
  intervalMs: number;
  startedAt: number;
  status: SchedulerStatus;
  running: boolean;
  runCount: number;
  errorCount: number;
  consecutiveErrors: number;
  lastRunAt: number | null;
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  lastErrorMessage: string | null;
  lastDurationMs: number | null;
  nextRunAt: number;
}

interface InternalSchedulerEntry {
  name: string;
  intervalMs: number;
  startedAt: number;
  handler: () => void | Promise<void>;
  timer: ReturnType<typeof setInterval>;
  running: boolean;
  runCount: number;
  errorCount: number;
  consecutiveErrors: number;
  lastRunAt: number | null;
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  lastErrorMessage: string | null;
  lastDurationMs: number | null;
}

const schedulerRegistry = new Map<string, InternalSchedulerEntry>();

async function executeEntry(
  entry: InternalSchedulerEntry,
): Promise<{ ok: boolean; durationMs: number; error?: string }> {
  const started = Date.now();
  entry.running = true;
  entry.lastRunAt = started;
  entry.runCount += 1;
  try {
    await entry.handler();
    const durationMs = Math.max(0, Date.now() - started);
    entry.running = false;
    entry.lastSuccessAt = Date.now();
    entry.lastDurationMs = durationMs;
    entry.consecutiveErrors = 0;
    return { ok: true, durationMs };
  } catch (error) {
    const durationMs = Math.max(0, Date.now() - started);
    const msg = error instanceof Error ? error.message : String(error);
    entry.running = false;
    entry.errorCount += 1;
    entry.consecutiveErrors += 1;
    entry.lastErrorAt = Date.now();
    entry.lastErrorMessage = msg.slice(0, 200);
    entry.lastDurationMs = durationMs;
    console.error(`[Scheduler:${entry.name}] 実行エラー:`, error);
    return { ok: false, durationMs, error: entry.lastErrorMessage };
  }
}

export function registerInterval(
  name: string,
  intervalMs: number,
  handler: () => void | Promise<void>,
): ReturnType<typeof setInterval> {
  const existing = schedulerRegistry.get(name);
  if (existing) {
    clearInterval(existing.timer);
    schedulerRegistry.delete(name);
  }

  const entry: InternalSchedulerEntry = {
    name,
    intervalMs,
    startedAt: Date.now(),
    handler,
    timer: undefined as unknown as ReturnType<typeof setInterval>,
    running: false,
    runCount: 0,
    errorCount: 0,
    consecutiveErrors: 0,
    lastRunAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastErrorMessage: null,
    lastDurationMs: null,
  };

  const timer = setInterval(() => {
    void executeEntry(entry);
  }, intervalMs);

  timer.unref();
  entry.timer = timer;
  schedulerRegistry.set(name, entry);
  return timer;
}

export async function runSchedulerNow(
  name: string,
): Promise<{ ok: boolean; durationMs: number; error?: string } | null> {
  const entry = schedulerRegistry.get(name);
  if (!entry) return null;
  return executeEntry(entry);
}

export function unregisterScheduler(name: string): boolean {
  const existing = schedulerRegistry.get(name);
  if (!existing) return false;
  clearInterval(existing.timer);
  schedulerRegistry.delete(name);
  return true;
}

export function stopAllSchedulers(): number {
  const count = schedulerRegistry.size;
  for (const entry of schedulerRegistry.values()) {
    clearInterval(entry.timer);
  }
  schedulerRegistry.clear();
  return count;
}

export function getRegisteredSchedulers(): RegisteredSchedulerInfo[] {
  return [...schedulerRegistry.values()].map((e) => {
    const status: SchedulerStatus = e.running
      ? "running"
      : e.consecutiveErrors > 0
        ? "error"
        : e.runCount > 0
          ? "ok"
          : "idle";
    return {
      name: e.name,
      intervalMs: e.intervalMs,
      startedAt: e.startedAt,
      status,
      running: e.running,
      runCount: e.runCount,
      errorCount: e.errorCount,
      consecutiveErrors: e.consecutiveErrors,
      lastRunAt: e.lastRunAt,
      lastSuccessAt: e.lastSuccessAt,
      lastErrorAt: e.lastErrorAt,
      lastErrorMessage: e.lastErrorMessage,
      lastDurationMs: e.lastDurationMs,
      nextRunAt: (e.lastRunAt ?? e.startedAt) + e.intervalMs,
    };
  });
}
