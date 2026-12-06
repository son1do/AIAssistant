import fs from "node:fs";
import path from "node:path";

const DEFAULT_LOCK_PATH = path.resolve(process.cwd(), "data", "bot.lock");

interface LockInfo {
  pid: number;
  startedAt: string;
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    // EPERM はプロセスは存在するが権限がないケース（生存扱い）
    return code === "EPERM";
  }
}

function readLockInfo(lockPath: string): LockInfo | null {
  try {
    const raw = fs.readFileSync(lockPath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<LockInfo>;
    if (typeof parsed.pid === "number") {
      return {
        pid: parsed.pid,
        startedAt:
          typeof parsed.startedAt === "string" ? parsed.startedAt : "",
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function releaseSingleInstanceLock(
  lockPath = DEFAULT_LOCK_PATH,
  ownerPid = process.pid,
): void {
  const info = readLockInfo(lockPath);
  if (info && info.pid !== ownerPid) {
    return;
  }
  try {
    fs.unlinkSync(lockPath);
  } catch {
    // すでに削除済みなら無視
  }
}

export interface AcquireLockResult {
  acquired: boolean;
  existingPid?: number;
}

export function tryAcquireSingleInstanceLock(
  lockPath = DEFAULT_LOCK_PATH,
  currentPid = process.pid,
): AcquireLockResult {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const payload: LockInfo = {
        pid: currentPid,
        startedAt: new Date().toISOString(),
      };
      fs.writeFileSync(lockPath, JSON.stringify(payload, null, 2), {
        encoding: "utf-8",
        flag: "wx",
      });
      return { acquired: true };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== "EEXIST") {
        throw error;
      }

      const existing = readLockInfo(lockPath);
      if (
        existing &&
        existing.pid !== currentPid &&
        isProcessAlive(existing.pid)
      ) {
        return { acquired: false, existingPid: existing.pid };
      }

      // 異常終了などで残った古いロックファイルは掃除して再試行
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // 競合で消えていた場合はそのまま次ループへ
      }
    }
  }

  const existing = readLockInfo(lockPath);
  return { acquired: false, existingPid: existing?.pid };
}

export function acquireSingleInstanceLockOrExit(
  lockPath = DEFAULT_LOCK_PATH,
  options?: { handleSignals?: boolean },
): () => void {
  const result = tryAcquireSingleInstanceLock(lockPath, process.pid);
  if (!result.acquired) {
    console.error(
      `⚠️ すでに別の Bot プロセス（PID: ${result.existingPid ?? "不明"}）が起動中です。二重起動を防ぐため終了します。`,
    );
    process.exit(1);
  }

  let released = false;
  const cleanup = () => {
    if (released) return;
    released = true;
    releaseSingleInstanceLock(lockPath, process.pid);
  };

  process.on("exit", cleanup);
  if (options?.handleSignals !== false) {
    process.on("SIGINT", () => {
      cleanup();
      process.exit(0);
    });
    process.on("SIGTERM", () => {
      cleanup();
      process.exit(0);
    });
  }

  return cleanup;
}
