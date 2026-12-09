import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ensureDailyBackup,
  listStateBackups,
  readJsonStateWithRecovery,
  writeJsonAtomically,
  writeJsonAtomicallyAsync,
} from "../statePersistence.js";
import {
  extractGuildScopedState,
  loadAllGuildStates,
  mergeGuildScopedState,
  writeGuildStatesAsync,
  writeGuildStatesSync,
} from "./guildStorage.js";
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
export const STATE_FILE_PATH = path.join(resolvedStateDir.dataDir, "state.json");
export const STATE_BACKUP_DIR = path.join(resolvedStateDir.dataDir, "backups");
const STATE_GUILDS_DIR = path.join(resolvedStateDir.dataDir, "guilds");
const DEFAULT_BACKUP_GENERATIONS = 7;
export const MIN_BACKUP_GENERATIONS = 1;
export const MAX_BACKUP_GENERATIONS_LIMIT = 90;
let maxBackupGenerations = DEFAULT_BACKUP_GENERATIONS;
let errorSummaryResetAt: number | null = null;

export function getErrorSummaryResetAt(): number | null {
  return errorSummaryResetAt;
}

export function setErrorSummaryResetAt(ts: number | null): number | null {
  errorSummaryResetAt =
    typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? Math.trunc(ts) : null;
  persistState();
  return errorSummaryResetAt;
}

export function getBackupMaxGenerations(): number {
  return maxBackupGenerations;
}

export function setBackupMaxGenerations(generations: number): {
  maxGenerations: number;
  prunedCount: number;
} {
  const clamped = Math.max(
    MIN_BACKUP_GENERATIONS,
    Math.min(MAX_BACKUP_GENERATIONS_LIMIT, Math.trunc(generations)),
  );
  maxBackupGenerations = clamped;
  persistState();

  let prunedCount = 0;
  try {
    const backups = listStateBackups(STATE_BACKUP_DIR);
    for (const oldPath of backups.slice(clamped)) {
      try {
        fs.unlinkSync(oldPath);
        prunedCount += 1;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return { maxGenerations: clamped, prunedCount };
}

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

export function getGuildsDataDir(): string {
  return STATE_GUILDS_DIR;
}

export function isGuildSplitPersistenceEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env.STATE_SPLIT_BY_GUILD?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export interface StateSlice {
  serialize: () => Partial<PersistedState>;
  hydrate: (parsed: PersistedState) => void;
}

const registeredSlices: StateSlice[] = [];
let hasLoaded = false;

export const DEFAULT_PERSIST_DEBOUNCE_MS = 1_500;
export const DEFAULT_PERSIST_MAX_WAIT_MS = 10_000;

export interface DebouncedPersister {
  schedule(): void;
  flushAsync(): Promise<void>;
  flushSync(force?: boolean): boolean;
  cancel(): void;
  hasPending(): boolean;
}

export function createDebouncedPersister(options: {
  debounceMs?: number;
  maxWaitMs?: number;
  writeAsync: () => Promise<void>;
  writeSync: () => void;
  onError?: (error: unknown) => void;
}): DebouncedPersister {
  const debounceMs = options.debounceMs ?? DEFAULT_PERSIST_DEBOUNCE_MS;
  const maxWaitMs = options.maxWaitMs ?? DEFAULT_PERSIST_MAX_WAIT_MS;
  const onError = options.onError ?? (() => {});

  let pending = false;
  let dirtyWhileWriting = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstPendingAt: number | null = null;
  let activeWrite: Promise<void> | null = null;

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const runAsyncWrite = async (): Promise<void> => {
    if (activeWrite) {
      await activeWrite;
      return;
    }
    if (!pending && !dirtyWhileWriting) return;

    const doLoop = async () => {
      while (pending || dirtyWhileWriting) {
        pending = false;
        dirtyWhileWriting = false;
        firstPendingAt = null;
        clearTimer();
        try {
          await options.writeAsync();
        } catch (error) {
          onError(error);
        }
      }
    };

    activeWrite = doLoop().finally(() => {
      activeWrite = null;
    });
    await activeWrite;
  };

  const schedule = () => {
    const now = Date.now();
    if (activeWrite) {
      dirtyWhileWriting = true;
      return;
    }
    pending = true;
    if (firstPendingAt === null) {
      firstPendingAt = now;
    }
    clearTimer();

    const elapsed = now - firstPendingAt;
    const delay =
      elapsed >= maxWaitMs ? 0 : Math.min(debounceMs, maxWaitMs - elapsed);

    timer = setTimeout(() => {
      timer = null;
      void runAsyncWrite();
    }, delay);
    timer.unref();
  };

  const flushSync = (force = false): boolean => {
    clearTimer();
    const shouldWrite = force || pending || dirtyWhileWriting;
    if (!shouldWrite) return false;
    pending = false;
    dirtyWhileWriting = false;
    firstPendingAt = null;
    try {
      options.writeSync();
      return true;
    } catch (error) {
      onError(error);
      return false;
    }
  };

  const cancel = () => {
    clearTimer();
    pending = false;
    dirtyWhileWriting = false;
    firstPendingAt = null;
  };

  return {
    schedule,
    flushAsync: runAsyncWrite,
    flushSync,
    cancel,
    hasPending: () => pending || dirtyWhileWriting,
  };
}

function buildPersistedPayload(): PersistedState {
  const payload: PersistedState = {
    backupMaxGenerations: maxBackupGenerations,
    ...(errorSummaryResetAt ? { errorSummaryResetAt } : {}),
  };
  for (const slice of registeredSlices) {
    Object.assign(payload, slice.serialize());
  }
  return payload;
}

const mainPersister = createDebouncedPersister({
  debounceMs: DEFAULT_PERSIST_DEBOUNCE_MS,
  maxWaitMs: DEFAULT_PERSIST_MAX_WAIT_MS,
  writeAsync: async () => {
    const payload = buildPersistedPayload();
    let json: string;
    if (isGuildSplitPersistenceEnabled()) {
      const { globalState, guildStates } = extractGuildScopedState(payload);
      const res = await writeGuildStatesAsync(STATE_GUILDS_DIR, guildStates);
      for (const err of res.errors) {
        console.error(
          `[State] ギルド別保存エラー (guildId=${err.guildId}):`,
          err.error,
        );
      }
      json = await writeJsonAtomicallyAsync(STATE_FILE_PATH, globalState);
    } else {
      json = await writeJsonAtomicallyAsync(STATE_FILE_PATH, payload);
    }
    try {
      ensureDailyBackup(STATE_BACKUP_DIR, json, {
        maxGenerations: maxBackupGenerations,
      });
    } catch (backupError) {
      console.error("[State] 日次バックアップの作成に失敗しました:", backupError);
    }
  },
  writeSync: () => {
    const payload = buildPersistedPayload();
    let json: string;
    if (isGuildSplitPersistenceEnabled()) {
      const { globalState, guildStates } = extractGuildScopedState(payload);
      const res = writeGuildStatesSync(STATE_GUILDS_DIR, guildStates);
      for (const err of res.errors) {
        console.error(
          `[State] ギルド別同期保存エラー (guildId=${err.guildId}):`,
          err.error,
        );
      }
      json = writeJsonAtomically(STATE_FILE_PATH, globalState);
    } else {
      json = writeJsonAtomically(STATE_FILE_PATH, payload);
    }
    try {
      ensureDailyBackup(STATE_BACKUP_DIR, json, {
        maxGenerations: maxBackupGenerations,
      });
    } catch (backupError) {
      console.error("[State] 日次バックアップの作成に失敗しました:", backupError);
    }
  },
  onError: (error) => {
    console.error("[State] 設定の保存に失敗しました:", error);
  },
});

if (resolvedStateDir.isTempTestDir) {
  process.once("beforeExit", () => {
    mainPersister.cancel();
  });
}

export function registerStateSlice(slice: StateSlice): void {
  registeredSlices.push(slice);
}

const stateChangeListeners = new Set<() => void>();

export function subscribeStateChange(listener: () => void): () => void {
  stateChangeListeners.add(listener);
  return () => {
    stateChangeListeners.delete(listener);
  };
}

export function persistState(): void {
  mainPersister.schedule();
  for (const listener of stateChangeListeners) {
    try {
      listener();
    } catch {
      // 購読者側の例外で永続化を妨げない
    }
  }
}

export function flushPersistStateAsync(): Promise<void> {
  return mainPersister.flushAsync();
}

export function flushPersistStateSync(force = false): boolean {
  return mainPersister.flushSync(force);
}

export function hasPendingPersistState(): boolean {
  return mainPersister.hasPending();
}

/**
 * 検証済みの PersistedState オブジェクトから全スライスを再ハイドレートし、即時同期保存する。
 */
export function restoreStateFromParsed(parsed: PersistedState): void {
  if (
    typeof parsed.backupMaxGenerations === "number" &&
    Number.isFinite(parsed.backupMaxGenerations)
  ) {
    maxBackupGenerations = Math.max(
      MIN_BACKUP_GENERATIONS,
      Math.min(
        MAX_BACKUP_GENERATIONS_LIMIT,
        Math.trunc(parsed.backupMaxGenerations),
      ),
    );
  }
  errorSummaryResetAt =
    typeof parsed.errorSummaryResetAt === "number" &&
    Number.isFinite(parsed.errorSummaryResetAt) &&
    parsed.errorSummaryResetAt > 0
      ? Math.trunc(parsed.errorSummaryResetAt)
      : null;
  for (const slice of registeredSlices) {
    slice.hydrate(parsed);
  }
  persistState();
  flushPersistStateSync(true);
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
    const guildLoaded = loadAllGuildStates(STATE_GUILDS_DIR);
    for (const bad of guildLoaded.corruptedFiles) {
      console.warn(
        `[State] 破損したギルドファイルを退避しました: ${bad.filePath} -> ${bad.quarantinePath ?? "(退避失敗)"} (${bad.error})`,
      );
    }
    const baseData: PersistedState | null = result.data;
    if (!baseData && guildLoaded.guildStates.size === 0) return;

    const mergedData =
      guildLoaded.guildStates.size > 0
        ? mergeGuildScopedState(baseData ?? {}, guildLoaded.guildStates)
        : (baseData ?? {});

    if (
      typeof mergedData.backupMaxGenerations === "number" &&
      Number.isFinite(mergedData.backupMaxGenerations)
    ) {
      maxBackupGenerations = Math.max(
        MIN_BACKUP_GENERATIONS,
        Math.min(
          MAX_BACKUP_GENERATIONS_LIMIT,
          Math.trunc(mergedData.backupMaxGenerations),
        ),
      );
    }
    errorSummaryResetAt =
      typeof mergedData.errorSummaryResetAt === "number" &&
      Number.isFinite(mergedData.errorSummaryResetAt) &&
      mergedData.errorSummaryResetAt > 0
        ? Math.trunc(mergedData.errorSummaryResetAt)
        : null;

    for (const slice of registeredSlices) {
      slice.hydrate(mergedData);
    }
    onLoaded?.();
  } catch (error) {
    console.error("[State] 保存済み設定の読み込みに失敗しました:", error);
  }
}
