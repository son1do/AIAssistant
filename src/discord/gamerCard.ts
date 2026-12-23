import fs from "node:fs";
import path from "node:path";
import { STATE_FILE_PATH } from "../state/persistence.js";

export interface GamerCardProfile {
  userId: string;
  displayName: string;
  steamId?: string;
  riotId?: string;
  switchCode?: string;
  psnId?: string;
  favoriteGames: string[];
  mainRole?: string;
  playTime?: string;
  bio?: string;
  updatedAt: number;
}

let cachedMap: Record<string, GamerCardProfile> | null = null;
let cachedPath = "";

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "gamer-cards.json");
}

function loadAll(): Record<string, GamerCardProfile> {
  const fp = getStorePath();
  if (cachedMap && cachedPath === fp) return cachedMap;
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        cachedMap = parsed as Record<string, GamerCardProfile>;
        return cachedMap;
      }
    }
  } catch {
    // ignore
  }
  cachedMap = {};
  return cachedMap;
}

function saveAll(map: Record<string, GamerCardProfile>): void {
  const fp = getStorePath();
  cachedPath = fp;
  cachedMap = map;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(map, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
}

export function parseFavoriteGames(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,、/\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
}

export function getGamerCard(userId: string): GamerCardProfile | null {
  const found = loadAll()[userId];
  return found ? { ...found, favoriteGames: [...found.favoriteGames] } : null;
}

export function upsertGamerCard(input: {
  userId: string;
  displayName: string;
  steamId?: string | null;
  riotId?: string | null;
  switchCode?: string | null;
  psnId?: string | null;
  favoriteGamesRaw?: string | null;
  mainRole?: string | null;
  playTime?: string | null;
  bio?: string | null;
}): GamerCardProfile {
  const cur = getGamerCard(input.userId);
  const pickStr = (
    next: string | null | undefined,
    prev: string | undefined,
    maxLen: number,
  ): string | undefined => {
    if (next === undefined) return prev;
    if (next === null) return undefined;
    const trimmed = next.trim().slice(0, maxLen);
    return trimmed || undefined;
  };

  const favoriteGames =
    input.favoriteGamesRaw !== undefined
      ? parseFavoriteGames(input.favoriteGamesRaw ?? "")
      : (cur?.favoriteGames ?? []);

  const profile: GamerCardProfile = {
    userId: input.userId,
    displayName: input.displayName.trim().slice(0, 60) || input.userId,
    steamId: pickStr(input.steamId, cur?.steamId, 64),
    riotId: pickStr(input.riotId, cur?.riotId, 64),
    switchCode: pickStr(input.switchCode, cur?.switchCode, 40),
    psnId: pickStr(input.psnId, cur?.psnId, 64),
    favoriteGames,
    mainRole: pickStr(input.mainRole, cur?.mainRole, 60),
    playTime: pickStr(input.playTime, cur?.playTime, 60),
    bio: pickStr(input.bio, cur?.bio, 200),
    updatedAt: Date.now(),
  };

  const all = { ...loadAll(), [input.userId]: profile };
  saveAll(all);
  return { ...profile, favoriteGames: [...profile.favoriteGames] };
}

export function removeGamerCard(userId: string): boolean {
  const all = { ...loadAll() };
  if (!(userId in all)) return false;
  delete all[userId];
  saveAll(all);
  return true;
}

export function searchGamerCards(query = ""): GamerCardProfile[] {
  const q = query.trim().toLowerCase();
  const list = Object.values(loadAll()).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!q) return list;
  return list.filter((c) => {
    const hay = [
      c.displayName,
      c.steamId,
      c.riotId,
      c.switchCode,
      c.psnId,
      c.mainRole,
      c.playTime,
      c.bio,
      ...c.favoriteGames,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

export function resetGamerCardsForTests(): void {
  cachedMap = null;
  cachedPath = "";
}
