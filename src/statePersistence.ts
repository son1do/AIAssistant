import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const BACKUP_FILE_PATTERN = /^state-(\d{4}-\d{2}-\d{2})\.json$/;

function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function writeJsonAtomically(filePath: string, data: unknown): string {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const json = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString("hex")}.tmp`;

  let fd: number | undefined;
  try {
    fd = fs.openSync(tmpPath, "wx", 0o600);
    fs.writeFileSync(fd, json, "utf-8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    fs.renameSync(tmpPath, filePath);
    return json;
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // 無視
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // 無視
    }
    throw error;
  }
}

export async function writeJsonAtomicallyAsync(
  filePath: string,
  data: unknown,
): Promise<string> {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });

  const json = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString("hex")}.tmp`;

  let handle: fs.promises.FileHandle | undefined;
  try {
    handle = await fs.promises.open(tmpPath, "wx", 0o600);
    await handle.writeFile(json, "utf-8");
    await handle.sync();
    await handle.close();
    handle = undefined;

    await fs.promises.rename(tmpPath, filePath);
    return json;
  } catch (error) {
    if (handle !== undefined) {
      try {
        await handle.close();
      } catch {
        // 無視
      }
    }
    try {
      await fs.promises.unlink(tmpPath);
    } catch {
      // 無視
    }
    throw error;
  }
}

export function listStateBackups(backupDir: string): string[] {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((name) => BACKUP_FILE_PATTERN.test(name))
    .sort()
    .reverse()
    .map((name) => path.join(backupDir, name));
}

export function ensureDailyBackup(
  backupDir: string,
  jsonContent: string,
  options?: { now?: Date; maxGenerations?: number },
): string | null {
  const now = options?.now ?? new Date();
  const maxGenerations = options?.maxGenerations ?? 7;

  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const dateKey = formatLocalDateKey(now);
  const backupPath = path.join(backupDir, `state-${dateKey}.json`);

  let createdPath: string | null = null;
  if (!fs.existsSync(backupPath)) {
    const tmpPath = `${backupPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    try {
      fs.writeFileSync(tmpPath, jsonContent, {
        encoding: "utf-8",
        flag: "wx",
        mode: 0o600,
      });
      fs.renameSync(tmpPath, backupPath);
      createdPath = backupPath;
    } catch (error) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // 無視
      }
      throw error;
    }
  }

  // 古い世代を削除して直近 maxGenerations 世代のみ保持
  const backups = listStateBackups(backupDir);
  for (const oldPath of backups.slice(maxGenerations)) {
    try {
      fs.unlinkSync(oldPath);
    } catch {
      // 削除失敗は無視
    }
  }

  return createdPath;
}

export interface ReadStateResult<T> {
  data: T | null;
  recoveredFrom?: string;
  corruptedQuarantinePath?: string;
}

export function readJsonStateWithRecovery<T>(
  filePath: string,
  backupDir: string,
  now = new Date(),
): ReadStateResult<T> {
  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw) as T;
      return { data: parsed };
    } catch {
      // 破損したファイルを調査用に退避
      let quarantinePath: string | undefined;
      try {
        fs.mkdirSync(backupDir, { recursive: true });
        const stamp = now.toISOString().replace(/[:.]/g, "-");
        quarantinePath = path.join(backupDir, `state-corrupted-${stamp}.json`);
        fs.copyFileSync(filePath, quarantinePath);
      } catch {
        // 退避失敗は無視
      }

      // 最新の正常なバックアップから自動復旧を試みる
      for (const candidate of listStateBackups(backupDir)) {
        try {
          const raw = fs.readFileSync(candidate, "utf-8");
          const parsed = JSON.parse(raw) as T;
          return {
            data: parsed,
            recoveredFrom: candidate,
            corruptedQuarantinePath: quarantinePath,
          };
        } catch {
          // 次の世代を試す
        }
      }

      return {
        data: null,
        corruptedQuarantinePath: quarantinePath,
      };
    }
  }

  // メインファイルが存在しない場合もバックアップがあれば復旧
  for (const candidate of listStateBackups(backupDir)) {
    try {
      const raw = fs.readFileSync(candidate, "utf-8");
      const parsed = JSON.parse(raw) as T;
      return { data: parsed, recoveredFrom: candidate };
    } catch {
      // 次へ
    }
  }

  return { data: null };
}
