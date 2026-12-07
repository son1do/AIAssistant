import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ensureDailyBackup,
  readJsonStateWithRecovery,
  writeJsonAtomically,
} from "../statePersistence.js";
import type { PersistedState } from "./types.js";

export function isRunningUnderNodeTest(
  env: NodeJS.ProcessEnv = process.env,
  execArgv: string[] = process.execArgv,
  argv: string[] = process.argv,
): boolean {
  return Boolean(
    env.NODE_TEST_CONTEXT ||
      execArgv.includes("--test") ||
      argv.includes("--test"),
  );
}

export function resolveStateDataDir(options?: {
  env?: NodeJS.ProcessEnv;
  execArgv?: string[];
  argv?: string[];
  cwd?: string;
  tmpDir?: string;
  pid?: number;
}): { dataDir: string; isTempTestDir: boolean } {
  const env = options?.env ?? process.env;
  const cwd = options?.cwd ?? process.cwd();
  const customDir = env.STATE_DATA_DIR?.trim();
  if (customDir) {
    return { dataDir: path.resolve(cwd, customDir), isTempTestDir: false };
  }
  if (
    isRunningUnderNodeTest(
      env,
      options?.execArgv ?? process.execArgv,
      options?.argv ?? process.argv,
    )
  ) {
    const tmpBase = options?.tmpDir ?? os.tmpdir();
    const pid = options?.pid ?? process.pid;
    return {
      dataDir: path.join(tmpBase, "discord-gemini-bot-test-state", String(pid)),
      isTempTestDir: true,
    };
  }
  return { dataDir: path.resolve(cwd, "data"), isTempTestDir: false };
}

const resolvedStateDir = resolveStateDataDir();
const STATE_FILE_PATH = path.join(resolvedStateDir.dataDir, "state.json");
const STATE_BACKUP_DIR = path.join(resolvedStateDir.dataDir, "backups");
const MAX_BACKUP_GENERATIONS = 7;

if (resolvedStateDir.isTempTestDir) {
  process.once("exit", () => {
    try {
      fs.rmSync(resolvedStateDir.dataDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors on exit
    }
  });
}

export function getStateFilePath(): string {
  return STATE_FILE_PATH;
}

export interface StateSlice {
  serialize: () => Partial<PersistedState>;
  hydrate: (parsed: PersistedState) => void;
}

const registeredSlices: StateSlice[] = [];
let hasLoaded = false;

export function registerStateSlice(slice: StateSlice): void {
  registeredSlices.push(slice);
}

export function persistState(): void {
  try {
    const payload: PersistedState = {};
    for (const slice of registeredSlices) {
      Object.assign(payload, slice.serialize());
    }

    const json = writeJsonAtomically(STATE_FILE_PATH, payload);
    try {
      ensureDailyBackup(STATE_BACKUP_DIR, json, {
        maxGenerations: MAX_BACKUP_GENERATIONS,
      });
    } catch (backupError) {
      console.error("[State] 日次バックアップの作成に失敗しました:", backupError);
    }
  } catch (error) {
    console.error("[State] 設定の保存に失敗しました:", error);
  }
}

export function loadAllStateSlices(onLoaded?: () => void): void {
  if (hasLoaded) return;
  hasLoaded = true;
  try {
    const result = readJsonStateWithRecovery<PersistedState>(
      STATE_FILE_PATH,
      STATE_BACKUP_DIR,
    );
    if (result.corruptedQuarantinePath) {
      console.warn(
        `[State] 破損した state.json を退避しました: ${result.corruptedQuarantinePath}`,
      );
    }
    if (result.recoveredFrom) {
      console.warn(
        `[State] バックアップから自動復旧しました: ${result.recoveredFrom}`,
      );
    }
    if (!result.data) return;
    for (const slice of registeredSlices) {
      slice.hydrate(result.data);
    }
    onLoaded?.();
  } catch (error) {
    console.error("[State] 保存済み設定の読み込みに失敗しました:", error);
  }
}
