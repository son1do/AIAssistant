export interface GracefulShutdownDeps {
  stopAllSchedulers: () => number;
  clearPendingTimers?: () => number;
  closeDashboard?: () => Promise<void>;
  flushPersistStateSync: () => boolean;
  destroyClient: () => Promise<void>;
  releaseSingleInstanceLock: () => void;
  exit?: (code: number) => void;
  forceTimeoutMs?: number;
  log?: (message: string) => void;
  logError?: (message: string, error: unknown) => void;
}

/**
 * 終了シグナル（SIGINT / SIGTERM 等）受信時に、
 * 全スケジューラ停止 → 未発火タイマー解除 → 未保存ステート即時フラッシュ →
 * Discord クライアント切断 → 最終フラッシュ＆ロック解放を安全に実行するハンドラを生成する。
 */
export function createGracefulShutdown(
  deps: GracefulShutdownDeps,
): (signal: string) => Promise<void> {
  let shuttingDown = false;
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  const forceTimeoutMs = deps.forceTimeoutMs ?? 3_000;
  const log = deps.log ?? ((msg: string) => console.log(msg));
  const logError =
    deps.logError ?? ((msg: string, err: unknown) => console.error(msg, err));

  return async function gracefulShutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;

    log(
      `[Shutdown] ${signal} を受信しました。Discord 接続を終了しています...`,
    );

    const stoppedSchedulers = deps.stopAllSchedulers();
    log(
      `[Shutdown] 定期スケジューラ ${stoppedSchedulers} 件を停止しました。`,
    );

    if (deps.clearPendingTimers) {
      const clearedTimers = deps.clearPendingTimers();
      if (clearedTimers > 0) {
        log(
          `[Shutdown] 待機中タイマー ${clearedTimers} 件をキャンセルしました。`,
        );
      }
    }

    if (deps.flushPersistStateSync()) {
      log("[Shutdown] 未保存ステートを同期フラッシュしました。");
    }

    let forcedExit = false;
    const forceTimer = setTimeout(() => {
      forcedExit = true;
      deps.flushPersistStateSync();
      deps.releaseSingleInstanceLock();
      exit(1);
    }, forceTimeoutMs);
    forceTimer.unref();

    try {
      if (deps.closeDashboard) {
        await deps.closeDashboard();
        log("[Shutdown] Web ダッシュボードを停止しました。");
      }
      await deps.destroyClient();
    } catch (error) {
      logError("[Shutdown] client.destroy() エラー:", error);
    } finally {
      clearTimeout(forceTimer);
      if (!forcedExit) {
        deps.flushPersistStateSync();
        deps.releaseSingleInstanceLock();
        exit(0);
      }
    }
  };
}
