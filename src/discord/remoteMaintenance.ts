import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { flushPersistStateSync } from "../state.js";
import { runInMemoryCleanup } from "./memoryCleanup.js";

const execFileAsync = promisify(execFile);

export type MaintenanceAction =
  | "cleanup_temp"
  | "update_ytdlp"
  | "git_pull_build"
  | "restart_bot";

export interface MaintenanceRunRecord {
  id: string;
  action: MaintenanceAction;
  label: string;
  ok: boolean;
  startedAt: number;
  durationMs: number;
  summary: string;
  output: string;
}

const ACTION_LABELS: Record<MaintenanceAction, string> = {
  cleanup_temp: "一時ファイル＆メモリ掃除",
  update_ytdlp: "yt-dlp 最新化",
  git_pull_build: "Git Pull & ビルド更新",
  restart_bot: "Bot プロセス再起動",
};

const VALID_ACTIONS = new Set<string>(Object.keys(ACTION_LABELS));
const MAX_HISTORY = 15;
const TEMP_PREFIXES = [
  "aiassistant-",
  "discord-gemini-music-",
  "music-cache-",
  "yt-dlp-",
];

let runningAction: MaintenanceAction | null = null;
let history: MaintenanceRunRecord[] = [];

export function isValidMaintenanceAction(
  value: unknown,
): value is MaintenanceAction {
  return typeof value === "string" && VALID_ACTIONS.has(value);
}

export function getMaintenanceState(): {
  runningAction: MaintenanceAction | null;
  history: MaintenanceRunRecord[];
} {
  return {
    runningAction,
    history: history.slice(0, MAX_HISTORY),
  };
}

function recordRun(entry: MaintenanceRunRecord): void {
  history.unshift(entry);
  if (history.length > MAX_HISTORY) {
    history = history.slice(0, MAX_HISTORY);
  }
}

function removeEntryRecursive(targetPath: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  try {
    const st = fs.lstatSync(targetPath);
    if (st.isDirectory()) {
      for (const child of fs.readdirSync(targetPath)) {
        const sub = removeEntryRecursive(path.join(targetPath, child));
        files += sub.files;
        bytes += sub.bytes;
      }
      fs.rmdirSync(targetPath);
    } else {
      bytes += st.size;
      files += 1;
      fs.unlinkSync(targetPath);
    }
  } catch {
    // ignore locked temp files
  }
  return { files, bytes };
}

export function cleanupTempFiles(
  tmpRoot = os.tmpdir(),
): { removedEntries: number; removedFiles: number; freedKb: number } {
  let removedEntries = 0;
  let removedFiles = 0;
  let freedBytes = 0;
  const now = Date.now();
  const minAgeMs = 5 * 60 * 1000; // 直近5分以内に作成された使用中ファイルはスキップ

  try {
    const names = fs.readdirSync(tmpRoot);
    for (const name of names) {
      if (!TEMP_PREFIXES.some((p) => name.startsWith(p))) continue;
      const fullPath = path.join(tmpRoot, name);
      try {
        const st = fs.lstatSync(fullPath);
        if (now - st.mtimeMs < minAgeMs) continue;
        const res = removeEntryRecursive(fullPath);
        removedEntries += 1;
        removedFiles += res.files;
        freedBytes += res.bytes;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return {
    removedEntries,
    removedFiles,
    freedKb: Math.round((freedBytes / 1024) * 10) / 10,
  };
}

async function execCommand(
  cmd: string,
  args: string[],
  timeoutMs = 120_000,
): Promise<{ stdout: string; stderr: string }> {
  const res = await execFileAsync(cmd, args, {
    cwd: process.cwd(),
    timeout: timeoutMs,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });
  return {
    stdout: String(res.stdout ?? "").trim(),
    stderr: String(res.stderr ?? "").trim(),
  };
}

function resolveYtDlpBinary(): string {
  const localWin = path.join(process.cwd(), "tools", "bin", "yt-dlp.exe");
  if (fs.existsSync(localWin)) return localWin;
  const localUnix = path.join(process.cwd(), "tools", "bin", "yt-dlp");
  if (fs.existsSync(localUnix)) return localUnix;
  return process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
}

export async function runMaintenanceAction(
  action: MaintenanceAction,
  options?: { dryRunRestart?: boolean; tmpDirOverride?: string },
): Promise<MaintenanceRunRecord> {
  if (runningAction) {
    throw new Error(
      `現在「${ACTION_LABELS[runningAction]}」を実行中です。完了までお待ちください。`,
    );
  }
  const startedAt = Date.now();
  runningAction = action;
  const id = `mnt-${startedAt.toString(36)}`;
  try {
    let summary = "";
    let output = "";

    if (action === "cleanup_temp") {
      const tmpRes = cleanupTempFiles(options?.tmpDirOverride);
      const memRes = runInMemoryCleanup();
      summary = `一時ファイル ${tmpRes.removedFiles} 件 (${tmpRes.freedKb} KB) 削除 / インメモリ掃除完了`;
      output = JSON.stringify({ temp: tmpRes, memory: memRes }, null, 2);
    } else if (action === "update_ytdlp") {
      const bin = resolveYtDlpBinary();
      const res = await execCommand(bin, ["-U"], 90_000);
      output = [res.stdout, res.stderr].filter(Boolean).join("\n").slice(0, 2000);
      summary = output.split(/\r?\n/)[0] || "yt-dlp アップデートチェック完了";
    } else if (action === "git_pull_build") {
      const pull = await execCommand("git", ["pull", "--ff-only"], 60_000);
      const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
      const build = await execCommand(npmBin, ["run", "build"], 180_000);
      output = [
        "=== git pull --ff-only ===",
        pull.stdout || pull.stderr || "(出力なし)",
        "=== npm run build ===",
        build.stdout || build.stderr || "(ビルド成功)",
      ]
        .join("\n")
        .slice(0, 3000);
      summary = "git pull & TypeScript ビルド完了（反映には Bot 再起動を実行）";
    } else if (action === "restart_bot") {
      flushPersistStateSync();
      summary = options?.dryRunRestart
        ? "ステート同期完了（dryRunRestart のため終了スキップ）"
        : "ステート同期完了。1.5 秒後にプロセスを再起動します";
      output = summary;
      if (!options?.dryRunRestart) {
        setTimeout(() => {
          process.exit(0);
        }, 1500);
      }
    }

    const rec: MaintenanceRunRecord = {
      id,
      action,
      label: ACTION_LABELS[action],
      ok: true,
      startedAt,
      durationMs: Date.now() - startedAt,
      summary,
      output,
    };
    recordRun(rec);
    return rec;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const rec: MaintenanceRunRecord = {
      id,
      action,
      label: ACTION_LABELS[action],
      ok: false,
      startedAt,
      durationMs: Date.now() - startedAt,
      summary: `実行エラー: ${msg.slice(0, 140)}`,
      output: msg.slice(0, 2000),
    };
    recordRun(rec);
    return rec;
  } finally {
    runningAction = null;
  }
}

export function resetMaintenanceForTests(): void {
  runningAction = null;
  history = [];
}
