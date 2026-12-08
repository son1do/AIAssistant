export interface CircuitBreakerOptions {
  /** 何回連続失敗したらバックオフ（オープン）状態へ移行するか（既定: 2） */
  failureThreshold?: number;
  /** 初回オープン時の待機時間 ms（既定: 5分） */
  baseBackoffMs?: number;
  /** 最大待機時間 ms（既定: 60分） */
  maxBackoffMs?: number;
}

export interface CircuitBreakerStatus {
  key: string;
  state: "closed" | "open";
  consecutiveFailures: number;
  openedUntilMs: number;
  remainingMs: number;
  totalSkipped: number;
  lastErrorMessage?: string;
  lastFailedAtMs?: number;
  lastSucceededAtMs?: number;
}

interface InternalCircuitEntry {
  consecutiveFailures: number;
  openedUntilMs: number;
  totalSkipped: number;
  lastErrorMessage?: string;
  lastFailedAtMs?: number;
  lastSucceededAtMs?: number;
  options: Required<CircuitBreakerOptions>;
}

const DEFAULT_OPTIONS: Required<CircuitBreakerOptions> = {
  failureThreshold: 2,
  baseBackoffMs: 5 * 60 * 1000,
  maxBackoffMs: 60 * 60 * 1000,
};

function normalizeErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * 外部 API 監視向けのサーキットブレーカー＆指数バックオフ管理クラス。
 * 連続失敗時に自動で待機間隔を伸ばし、復旧（成功）時に即座にリセットする。
 */
export class CircuitBreakerRegistry {
  private readonly entries = new Map<string, InternalCircuitEntry>();

  private getOrCreate(
    key: string,
    options?: CircuitBreakerOptions,
  ): InternalCircuitEntry {
    const existing = this.entries.get(key);
    if (existing) {
      if (options) {
        existing.options = {
          failureThreshold:
            options.failureThreshold ?? existing.options.failureThreshold,
          baseBackoffMs: options.baseBackoffMs ?? existing.options.baseBackoffMs,
          maxBackoffMs: options.maxBackoffMs ?? existing.options.maxBackoffMs,
        };
      }
      return existing;
    }
    const created: InternalCircuitEntry = {
      consecutiveFailures: 0,
      openedUntilMs: 0,
      totalSkipped: 0,
      options: {
        failureThreshold:
          options?.failureThreshold ?? DEFAULT_OPTIONS.failureThreshold,
        baseBackoffMs: options?.baseBackoffMs ?? DEFAULT_OPTIONS.baseBackoffMs,
        maxBackoffMs: options?.maxBackoffMs ?? DEFAULT_OPTIONS.maxBackoffMs,
      },
    };
    this.entries.set(key, created);
    return created;
  }

  /**
   * 呼び出しを実行してよいか判定する。
   * オープン（バックオフ中）であればスキップ回数を加算して false を返す。
   */
  canAttempt(
    key: string,
    nowMs = Date.now(),
    options?: CircuitBreakerOptions,
  ): boolean {
    const entry = this.getOrCreate(key, options);
    if (entry.openedUntilMs > nowMs) {
      entry.totalSkipped += 1;
      return false;
    }
    return true;
  }

  /**
   * 呼び出し成功を記録し、連続失敗カウントとバックオフを即座にリセットする。
   * 障害状態から復旧した場合は true を返す。
   */
  recordSuccess(key: string, nowMs = Date.now()): boolean {
    const entry = this.getOrCreate(key);
    const wasFailing = entry.consecutiveFailures > 0 || entry.openedUntilMs > 0;
    entry.consecutiveFailures = 0;
    entry.openedUntilMs = 0;
    entry.lastSucceededAtMs = nowMs;
    if (wasFailing) {
      console.log(`[CircuitBreaker:${key}] 外部APIが復旧したため通常間隔へ復帰しました。`);
    }
    return wasFailing;
  }

  /**
   * 呼び出し失敗を記録し、閾値到達時は指数バックオフでオープン状態へ移行する。
   */
  recordFailure(
    key: string,
    error: unknown,
    nowMs = Date.now(),
    options?: CircuitBreakerOptions,
  ): {
    opened: boolean;
    backoffMs: number;
    consecutiveFailures: number;
    openedUntilMs: number;
  } {
    const entry = this.getOrCreate(key, options);
    entry.consecutiveFailures += 1;
    entry.lastFailedAtMs = nowMs;
    entry.lastErrorMessage = normalizeErrorMessage(error);

    const { failureThreshold, baseBackoffMs, maxBackoffMs } = entry.options;
    if (entry.consecutiveFailures < failureThreshold) {
      return {
        opened: false,
        backoffMs: 0,
        consecutiveFailures: entry.consecutiveFailures,
        openedUntilMs: 0,
      };
    }

    const exponent = entry.consecutiveFailures - failureThreshold;
    const backoffMs = Math.min(maxBackoffMs, baseBackoffMs * 2 ** exponent);
    entry.openedUntilMs = nowMs + backoffMs;

    const backoffMin = Math.round((backoffMs / 60_000) * 10) / 10;
    console.warn(
      `[CircuitBreaker:${key}] 連続失敗 ${entry.consecutiveFailures} 回のため ${backoffMin} 分間ポーリングをバックオフします (${entry.lastErrorMessage})`,
    );

    return {
      opened: true,
      backoffMs,
      consecutiveFailures: entry.consecutiveFailures,
      openedUntilMs: entry.openedUntilMs,
    };
  }

  getStatus(key: string, nowMs = Date.now()): CircuitBreakerStatus | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    const remainingMs = Math.max(0, entry.openedUntilMs - nowMs);
    return {
      key,
      state: remainingMs > 0 ? "open" : "closed",
      consecutiveFailures: entry.consecutiveFailures,
      openedUntilMs: entry.openedUntilMs,
      remainingMs,
      totalSkipped: entry.totalSkipped,
      lastErrorMessage: entry.lastErrorMessage,
      lastFailedAtMs: entry.lastFailedAtMs,
      lastSucceededAtMs: entry.lastSucceededAtMs,
    };
  }

  getAllStatuses(nowMs = Date.now()): CircuitBreakerStatus[] {
    return [...this.entries.keys()]
      .map((key) => this.getStatus(key, nowMs))
      .filter((s): s is CircuitBreakerStatus => Boolean(s));
  }

  reset(key?: string): void {
    if (key) {
      this.entries.delete(key);
    } else {
      this.entries.clear();
    }
  }
}

export const externalApiBreaker = new CircuitBreakerRegistry();

