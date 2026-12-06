import fs from "node:fs";
import path from "node:path";
import util from "node:util";

const DEFAULT_LOG_DIR = path.resolve(process.cwd(), "logs");
const DEFAULT_RETENTION_DAYS = 14;
const LOG_FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})\.log$/;

export type LogLevel = "INFO" | "WARN" | "ERROR";

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatLocalTimestamp(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${formatLocalDateKey(date)} ${hh}:${mm}:${ss}`;
}

export function maskSecrets(text: string, secrets: string[] = []): string {
  let result = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      result = result.split(secret).join("[REDACTED]");
    }
  }
  return result;
}

export function pruneOldLogFiles(
  logDir: string,
  maxFiles = DEFAULT_RETENTION_DAYS,
): string[] {
  if (!fs.existsSync(logDir)) return [];
  const logFiles = fs
    .readdirSync(logDir)
    .filter((name) => LOG_FILE_PATTERN.test(name))
    .sort()
    .reverse();

  const removed: string[] = [];
  for (const oldName of logFiles.slice(maxFiles)) {
    const fullPath = path.join(logDir, oldName);
    try {
      fs.unlinkSync(fullPath);
      removed.push(fullPath);
    } catch {
      // 削除失敗は無視
    }
  }
  return removed;
}

export function appendLogLine(
  logDir: string,
  level: LogLevel,
  message: string,
  options?: { now?: Date; secrets?: string[] },
): string {
  const now = options?.now ?? new Date();
  fs.mkdirSync(logDir, { recursive: true });
  const filePath = path.join(logDir, `${formatLocalDateKey(now)}.log`);
  const safeMessage = maskSecrets(message, options?.secrets);
  const line = `[${formatLocalTimestamp(now)}] [${level}] ${safeMessage}\n`;
  fs.appendFileSync(filePath, line, "utf-8");
  return filePath;
}

let installed = false;

export interface FileLoggerOptions {
  logDir?: string;
  retentionDays?: number;
  secrets?: string[];
}

export function installFileLogger(options: FileLoggerOptions = {}): void {
  if (installed) return;
  installed = true;

  const logDir = options.logDir ?? DEFAULT_LOG_DIR;
  const retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS;
  const secrets = (options.secrets ?? []).filter((s) => s.length >= 6);
  let lastPrunedDate = "";

  const origLog = console.log.bind(console);
  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);

  function write(level: LogLevel, args: unknown[]): void {
    try {
      const now = new Date();
      const todayKey = formatLocalDateKey(now);
      const formatted = util.format(...args);
      appendLogLine(logDir, level, formatted, { now, secrets });
      if (lastPrunedDate !== todayKey) {
        lastPrunedDate = todayKey;
        pruneOldLogFiles(logDir, retentionDays);
      }
    } catch {
      // ログ書き込み失敗で Bot 本体を止めない
    }
  }

  console.log = (...args: unknown[]) => {
    origLog(...args);
    write("INFO", args);
  };
  console.warn = (...args: unknown[]) => {
    origWarn(...args);
    write("WARN", args);
  };
  console.error = (...args: unknown[]) => {
    origError(...args);
    write("ERROR", args);
  };
}
