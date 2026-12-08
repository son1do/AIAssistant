import fs from "node:fs";
import path from "node:path";
import {
  writeJsonAtomically,
  writeJsonAtomicallyAsync,
} from "../statePersistence.js";
import type { PersistedState } from "./types.js";

/**
 * PersistedState のうちトップレベルのキーが guildId である Record フィールド一覧。
 * ここに含まれるデータは data/guilds/<guildId>.json へギルド単位で分離保存できる。
 */
export const GUILD_SCOPED_RECORD_KEYS = [
  "rankingStats",
  "ogiriStats",
  "ogiriHallOfFame",
  "synchroStats",
  "guildQuotes",
  "guildQuoteConfigs",
  "guildAuditLogs",
  "guildAutoMods",
  "guildTempVcs",
  "guildBirthdays",
  "guildBirthdayConfigs",
  "guildTicketConfigs",
  "guildRecapConfigs",
  "guildUserXp",
  "guildRankConfigs",
  "guildWelcomes",
  "guildActivityDaily",
  "guildPets",
  "guildPetHallOfFame",
  "guildCoins",
  "guildSuggestConfigs",
] as const;

export type GuildScopedRecordKey = (typeof GUILD_SCOPED_RECORD_KEYS)[number];

export interface GuildScopedFilePayload {
  guildId: string;
  schemaVersion: 1;
  updatedAt: number;
  adminGuardEnabled?: boolean;
  data: Partial<Record<GuildScopedRecordKey, unknown>>;
}

export interface SplitStateResult {
  globalState: PersistedState;
  guildStates: Map<string, GuildScopedFilePayload>;
}

export interface LoadGuildStatesResult {
  guildStates: Map<string, GuildScopedFilePayload>;
  corruptedFiles: Array<{ filePath: string; quarantinePath?: string; error: string }>;
}

/**
 * パストラバーサルを防ぎ、安全なギルドファイル名を生成する。
 */
export function sanitizeGuildIdForFile(guildId: string): string | null {
  const trimmed = guildId.trim();
  if (!trimmed || trimmed.includes("/") || trimmed.includes("\\") || trimmed.includes("..")) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function getGuildStateFilePath(
  guildsDir: string,
  guildId: string,
): string | null {
  const safeId = sanitizeGuildIdForFile(guildId);
  if (!safeId) return null;
  return path.join(guildsDir, `${safeId}.json`);
}

/**
 * 単一の PersistedState を「グローバルデータ」と「ギルド別データ」に分離する。
 */
export function extractGuildScopedState(
  state: PersistedState,
  now = Date.now(),
): SplitStateResult {
  const globalState: PersistedState = { ...state };
  const guildStates = new Map<string, GuildScopedFilePayload>();

  const getOrCreate = (guildId: string): GuildScopedFilePayload => {
    let entry = guildStates.get(guildId);
    if (!entry) {
      entry = {
        guildId,
        schemaVersion: 1,
        updatedAt: now,
        data: {},
      };
      guildStates.set(guildId, entry);
    }
    return entry;
  };

  for (const key of GUILD_SCOPED_RECORD_KEYS) {
    const record = state[key] as Record<string, unknown> | undefined;
    if (!record || typeof record !== "object") continue;

    for (const [guildId, value] of Object.entries(record)) {
      if (!sanitizeGuildIdForFile(guildId)) continue;
      if (value === undefined) continue;
      const entry = getOrCreate(guildId);
      entry.data[key] = value;
    }
    delete (globalState as Record<string, unknown>)[key];
  }

  if (Array.isArray(state.adminGuardGuilds)) {
    const remaining: string[] = [];
    for (const guildId of state.adminGuardGuilds) {
      if (!sanitizeGuildIdForFile(guildId)) {
        remaining.push(guildId);
        continue;
      }
      const entry = getOrCreate(guildId);
      entry.adminGuardEnabled = true;
    }
    if (remaining.length > 0) {
      globalState.adminGuardGuilds = remaining;
    } else {
      delete globalState.adminGuardGuilds;
    }
  }

  return { globalState, guildStates };
}

/**
 * ギルド別データをグローバル PersistedState へ統合する（ギルド側が優先）。
 */
export function mergeGuildScopedState(
  baseState: PersistedState,
  guildStates: Map<string, GuildScopedFilePayload>,
): PersistedState {
  const merged: PersistedState = { ...baseState };
  const adminGuardSet = new Set<string>(baseState.adminGuardGuilds ?? []);

  for (const [guildId, payload] of guildStates.entries()) {
    if (payload.adminGuardEnabled) {
      adminGuardSet.add(guildId);
    }
    for (const key of GUILD_SCOPED_RECORD_KEYS) {
      if (!(key in payload.data) || payload.data[key] === undefined) continue;
      const existing =
        ((merged as Record<string, unknown>)[key] as
          | Record<string, unknown>
          | undefined) ?? {};
      (merged as Record<string, unknown>)[key] = {
        ...existing,
        [guildId]: payload.data[key],
      };
    }
  }

  if (adminGuardSet.size > 0) {
    merged.adminGuardGuilds = [...adminGuardSet];
  }

  return merged;
}

/**
 * ギルド別ファイルを個別に非同期アトミック保存する。
 * 1 ギルドの保存エラーが他ギルドに波及しないよう個別に例外を捕捉する。
 */
export async function writeGuildStatesAsync(
  guildsDir: string,
  guildStates: Map<string, GuildScopedFilePayload>,
): Promise<{ saved: number; errors: Array<{ guildId: string; error: unknown }> }> {
  let saved = 0;
  const errors: Array<{ guildId: string; error: unknown }> = [];
  if (guildStates.size === 0) return { saved, errors };

  await fs.promises.mkdir(guildsDir, { recursive: true });
  for (const [guildId, payload] of guildStates.entries()) {
    const filePath = getGuildStateFilePath(guildsDir, guildId);
    if (!filePath) continue;
    try {
      await writeJsonAtomicallyAsync(filePath, payload);
      saved += 1;
    } catch (error) {
      errors.push({ guildId, error });
    }
  }
  return { saved, errors };
}

/**
 * ギルド別ファイルを個別に同期アトミック保存する（終了時フラッシュ用）。
 */
export function writeGuildStatesSync(
  guildsDir: string,
  guildStates: Map<string, GuildScopedFilePayload>,
): { saved: number; errors: Array<{ guildId: string; error: unknown }> } {
  let saved = 0;
  const errors: Array<{ guildId: string; error: unknown }> = [];
  if (guildStates.size === 0) return { saved, errors };

  fs.mkdirSync(guildsDir, { recursive: true });
  for (const [guildId, payload] of guildStates.entries()) {
    const filePath = getGuildStateFilePath(guildsDir, guildId);
    if (!filePath) continue;
    try {
      writeJsonAtomically(filePath, payload);
      saved += 1;
    } catch (error) {
      errors.push({ guildId, error });
    }
  }
  return { saved, errors };
}

/**
 * data/guilds/*.json をすべて読み込む。
 * 特定ギルドのファイルが破損していてもそのファイルだけ退避し、他ギルドの読み込みを継続する。
 */
export function loadAllGuildStates(
  guildsDir: string,
  now = new Date(),
): LoadGuildStatesResult {
  const guildStates = new Map<string, GuildScopedFilePayload>();
  const corruptedFiles: LoadGuildStatesResult["corruptedFiles"] = [];

  if (!fs.existsSync(guildsDir)) {
    return { guildStates, corruptedFiles };
  }

  let entries: string[];
  try {
    entries = fs.readdirSync(guildsDir);
  } catch {
    return { guildStates, corruptedFiles };
  }

  for (const fileName of entries) {
    if (!fileName.endsWith(".json") || fileName.includes(".corrupted-")) {
      continue;
    }
    const filePath = path.join(guildsDir, fileName);
    const fallbackGuildId = fileName.slice(0, -".json".length);
    try {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<GuildScopedFilePayload>;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !parsed.data ||
        typeof parsed.data !== "object"
      ) {
        throw new Error("Invalid guild state schema");
      }
      const guildId =
        typeof parsed.guildId === "string" && sanitizeGuildIdForFile(parsed.guildId)
          ? parsed.guildId
          : fallbackGuildId;
      if (!sanitizeGuildIdForFile(guildId)) {
        throw new Error("Invalid guildId");
      }
      guildStates.set(guildId, {
        guildId,
        schemaVersion: 1,
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : now.getTime(),
        ...(parsed.adminGuardEnabled ? { adminGuardEnabled: true } : {}),
        data: parsed.data,
      });
    } catch (error) {
      let quarantinePath: string | undefined;
      try {
        const stamp = now.toISOString().replace(/[:.]/g, "-");
        quarantinePath = `${filePath}.corrupted-${stamp}`;
        fs.renameSync(filePath, quarantinePath);
      } catch {
        // 退避失敗時はログのみ
      }
      corruptedFiles.push({
        filePath,
        quarantinePath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { guildStates, corruptedFiles };
}

/**
 * 既存の単一 state.json を読み込み、ギルド別ファイル（data/guilds/<guildId>.json）と
 * グローバル state.json へ安全に分離移行するユーティリティ。
 */
export function migrateStateToGuildFiles(
  stateFilePath: string,
  guildsDir: string,
  now = Date.now(),
): { migratedGuilds: number; errors: Array<{ guildId: string; error: unknown }> } {
  if (!fs.existsSync(stateFilePath)) {
    return { migratedGuilds: 0, errors: [] };
  }
  const raw = fs.readFileSync(stateFilePath, "utf-8");
  const parsed = JSON.parse(raw) as PersistedState;
  const { globalState, guildStates } = extractGuildScopedState(parsed, now);
  const { saved, errors } = writeGuildStatesSync(guildsDir, guildStates);
  if (errors.length === 0) {
    writeJsonAtomically(stateFilePath, globalState);
  }
  return { migratedGuilds: saved, errors };
}
