export interface RegisteredSchedulerInfo {
  name: string;
  intervalMs: number;
  startedAt: number;
}

interface InternalSchedulerEntry extends RegisteredSchedulerInfo {
  timer: ReturnType<typeof setInterval>;
}

const schedulerRegistry = new Map<string, InternalSchedulerEntry>();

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

  const timer = setInterval(() => {
    try {
      const result = handler();
      if (result && typeof (result as Promise<unknown>).catch === "function") {
        (result as Promise<unknown>).catch((error) => {
          console.error(`[Scheduler:${name}] 未処理エラー:`, error);
        });
      }
    } catch (error) {
      console.error(`[Scheduler:${name}] 同期エラー:`, error);
    }
  }, intervalMs);

  timer.unref();
  schedulerRegistry.set(name, {
    name,
    intervalMs,
    startedAt: Date.now(),
    timer,
  });
  return timer;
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
  return [...schedulerRegistry.values()].map(
    ({ name, intervalMs, startedAt }) => ({
      name,
      intervalMs,
      startedAt,
    }),
  );
}
