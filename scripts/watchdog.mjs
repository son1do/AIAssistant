#!/usr/bin/env node
/**
 * クラッシュ自動再起動ラッパー（Watchdog）
 * - Bot プロセスが異常終了（exit code !== 0）した際に指数バックオフ付きで自動再起動する
 * - 正常終了（exit code === 0）または SIGINT/SIGTERM 受信時は再起動せず終了する
 * - 短時間（5分間）に 10 回以上連続クラッシュした場合は無限ループ防止のため停止する
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = process.cwd();
const CRASH_LOG_PATH = path.resolve(ROOT_DIR, "data", "crash-reports.jsonl");
const MIN_BACKOFF_MS = 3_000;
const MAX_BACKOFF_MS = 60_000;
const STABLE_UPTIME_MS = 60_000;
const CRASH_WINDOW_MS = 5 * 60_000;
const MAX_CRASHES_IN_WINDOW = 10;

const mode = process.argv.includes("--prod") ? "prod" : "dev";

function resolveLaunchSpec() {
  if (mode === "prod") {
    return {
      command: process.execPath,
      args: [path.resolve(ROOT_DIR, "dist", "index.js")],
    };
  }
  const tsxCli = path.resolve(ROOT_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  if (fs.existsSync(tsxCli)) {
    return {
      command: process.execPath,
      args: [tsxCli, path.resolve(ROOT_DIR, "src", "index.ts")],
    };
  }
  return {
    command: process.platform === "win32" ? "npx.cmd" : "npx",
    args: ["tsx", "src/index.ts"],
  };
}

function recordWatchdogEvent(source, message) {
  try {
    fs.mkdirSync(path.dirname(CRASH_LOG_PATH), { recursive: true });
    const entry = {
      timestamp: new Date().toISOString(),
      pid: process.pid,
      source,
      name: "WatchdogEvent",
      message,
    };
    fs.appendFileSync(CRASH_LOG_PATH, `${JSON.stringify(entry)}\n`, "utf8");
  } catch {}
}

let shuttingDown = false;
let currentChild = null;
let restartTimer = null;
let consecutiveCrashes = 0;
const recentCrashTimes = [];

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  console.log(`[Watchdog] ${signal} を受信したため Bot を安全終了します...`);
  if (currentChild && !currentChild.killed) {
    try {
      currentChild.kill(signal);
    } catch {}
  } else {
    process.exit(0);
  }
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

function startBot() {
  if (shuttingDown) return;
  const spec = resolveLaunchSpec();
  const startedAt = Date.now();
  console.log(
    `[Watchdog] Bot を起動します (mode=${mode}, attempt=${consecutiveCrashes + 1})`,
  );

  const child = spawn(spec.command, spec.args, {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: process.env,
    windowsHide: false,
  });
  currentChild = child;

  child.on("exit", (code, signal) => {
    currentChild = null;
    if (shuttingDown) {
      process.exit(code ?? 0);
      return;
    }

    if (code === 0) {
      console.log("[Watchdog] Bot が正常終了 (code=0) したため監視を終了します。");
      process.exit(0);
      return;
    }

    const now = Date.now();
    const uptimeMs = now - startedAt;
    if (uptimeMs >= STABLE_UPTIME_MS) {
      consecutiveCrashes = 0;
    }
    consecutiveCrashes += 1;

    while (
      recentCrashTimes.length > 0 &&
      now - recentCrashTimes[0] >= CRASH_WINDOW_MS
    ) {
      recentCrashTimes.shift();
    }
    recentCrashTimes.push(now);

    const reason = `Bot 異常終了 (code=${code ?? "null"}, signal=${signal ?? "none"}, uptime=${Math.round(uptimeMs / 1000)}s)`;
    console.error(`[Watchdog] ${reason}`);
    recordWatchdogEvent("WatchdogExit", reason);

    if (recentCrashTimes.length >= MAX_CRASHES_IN_WINDOW) {
      const stopMsg = `5分以内に ${MAX_CRASHES_IN_WINDOW} 回連続クラッシュしたため自動再起動を停止します。data/crash-reports.jsonl を確認してください。`;
      console.error(`[Watchdog] ${stopMsg}`);
      recordWatchdogEvent("WatchdogGiveUp", stopMsg);
      process.exit(1);
      return;
    }

    const backoffMs = Math.min(
      MAX_BACKOFF_MS,
      MIN_BACKOFF_MS * Math.pow(2, Math.max(0, consecutiveCrashes - 1)),
    );
    console.log(
      `[Watchdog] ${Math.round(backoffMs / 1000)} 秒後に自動再起動します...`,
    );
    restartTimer = setTimeout(() => {
      restartTimer = null;
      startBot();
    }, backoffMs);
  });

  child.on("error", (err) => {
    console.error("[Watchdog] 子プロセス起動エラー:", err.message);
    recordWatchdogEvent("WatchdogSpawnError", err.message);
  });
}

startBot();
