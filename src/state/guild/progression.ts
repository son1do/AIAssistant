import { persistState, registerStateSlice } from "../persistence.js";
import type {
  GuildCoinUserEntry,
  GuildPetAccessory,
  GuildPetAdventureCourse,
  GuildPetAdventureState,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetFrame,
  GuildPetHallOfFameEntry,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
  GuildPetState,
  GuildRankConfig,
  GuildUserXpEntry,
} from "../types.js";

// --- サーバー内レベル・XP＆称号 (/rank) ---
const guildUserXpStore = new Map<string, Record<string, GuildUserXpEntry>>();
const guildRankConfigStore = new Map<string, GuildRankConfig>();

export function getGuildUserXp(
  guildId: string,
  userId: string,
): GuildUserXpEntry | undefined {
  return guildUserXpStore.get(guildId)?.[userId];
}

export function getAllGuildUserXp(guildId: string): GuildUserXpEntry[] {
  const map = guildUserXpStore.get(guildId);
  if (!map) return [];
  return Object.values(map).sort(
    (a, b) => b.xp - a.xp || b.updatedAt - a.updatedAt,
  );
}

export function setGuildUserXp(guildId: string, entry: GuildUserXpEntry): void {
  const map = { ...(guildUserXpStore.get(guildId) ?? {}) };
  map[entry.userId] = entry;
  guildUserXpStore.set(guildId, map);
  persistState();
}

export function clearGuildUserXpForTest(guildId: string): void {
  if (guildUserXpStore.delete(guildId)) {
    persistState();
  }
}

export function getGuildRankConfig(guildId: string): GuildRankConfig {
  return (
    guildRankConfigStore.get(guildId) ?? {
      guildId,
      notifyLevelUp: false,
      roleRewards: {},
      updatedAt: 0,
    }
  );
}

export function setGuildRankConfig(cfg: GuildRankConfig): void {
  guildRankConfigStore.set(cfg.guildId, cfg);
  persistState();
}

export function removeGuildRankConfig(guildId: string): boolean {
  const deleted = guildRankConfigStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}



// --- サーバー共有ペット (/pet) ---
const guildPetStore = new Map<string, GuildPetState>();

export function getGuildPet(guildId: string): GuildPetState | undefined {
  const pet = guildPetStore.get(guildId);
  if (!pet) return undefined;
  return {
    ...pet,
    activeAdventure: pet.activeAdventure ? { ...pet.activeAdventure } : undefined,
    souvenirs: pet.souvenirs ? { ...pet.souvenirs } : {},
    unlockedRooms: pet.unlockedRooms ? [...pet.unlockedRooms] : [],
    unlockedAccessories: pet.unlockedAccessories
      ? [...pet.unlockedAccessories]
      : [],
    lastGiftDateByUser: pet.lastGiftDateByUser
      ? { ...pet.lastGiftDateByUser }
      : {},
    celebratedMilestones: pet.celebratedMilestones
      ? [...pet.celebratedMilestones]
      : [],
    careCounts: Object.fromEntries(
      Object.entries(pet.careCounts).map(([uid, entry]) => [uid, { ...entry }]),
    ),
  };
}

export function setGuildPet(pet: GuildPetState): void {
  guildPetStore.set(pet.guildId, {
    ...pet,
    activeAdventure: pet.activeAdventure ? { ...pet.activeAdventure } : undefined,
    souvenirs: pet.souvenirs ? { ...pet.souvenirs } : {},
    unlockedRooms: pet.unlockedRooms ? [...pet.unlockedRooms] : [],
    unlockedAccessories: pet.unlockedAccessories
      ? [...pet.unlockedAccessories]
      : [],
    lastGiftDateByUser: pet.lastGiftDateByUser
      ? { ...pet.lastGiftDateByUser }
      : {},
    celebratedMilestones: pet.celebratedMilestones
      ? [...pet.celebratedMilestones]
      : [],
    careCounts: Object.fromEntries(
      Object.entries(pet.careCounts).map(([uid, entry]) => [uid, { ...entry }]),
    ),
  });
  persistState();
}

export function getAllGuildPets(): GuildPetState[] {
  return [...guildPetStore.values()].map((pet) => ({ ...pet }));
}

export function removeGuildPet(guildId: string): boolean {
  const deleted = guildPetStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}

// --- サーバー共有ペット 殿堂入りギャラリー (/pet gallery) ---
const guildPetHallOfFameStore = new Map<string, GuildPetHallOfFameEntry[]>();

export function getGuildPetHallOfFame(
  guildId: string,
): GuildPetHallOfFameEntry[] {
  return (guildPetHallOfFameStore.get(guildId) ?? []).map((e) => ({ ...e }));
}

export function addGuildPetHallOfFame(
  guildId: string,
  entry: GuildPetHallOfFameEntry,
): void {
  const list = [...(guildPetHallOfFameStore.get(guildId) ?? []), { ...entry }];
  guildPetHallOfFameStore.set(guildId, list);
  persistState();
}

export function clearGuildPetHallOfFame(guildId: string): void {
  if (guildPetHallOfFameStore.delete(guildId)) {
    persistState();
  }
}

// --- サーバー内通貨＆ガチャ (/coin / /gacha) ---
const guildCoinStore = new Map<string, Record<string, GuildCoinUserEntry>>();

function cloneCoinEntry(e: GuildCoinUserEntry): GuildCoinUserEntry {
  return {
    ...e,
    balance: Number.isFinite(e.balance) ? e.balance : 0,
    totalEarned: Number.isFinite(e.totalEarned) ? e.totalEarned : 0,
    dailyStreak: Number.isFinite(e.dailyStreak) ? e.dailyStreak : 0,
    ownedTitles: Array.isArray(e.ownedTitles) ? [...e.ownedTitles] : [],
    gachaPulls: Number.isFinite(e.gachaPulls) ? e.gachaPulls : 0,
    collection:
      e.collection && typeof e.collection === "object"
        ? { ...e.collection }
        : {},
  };
}

export function getGuildCoinUser(
  guildId: string,
  userId: string,
): GuildCoinUserEntry | undefined {
  const entry = guildCoinStore.get(guildId)?.[userId];
  return entry ? cloneCoinEntry(entry) : undefined;
}

export function getGuildCoinUsers(guildId: string): GuildCoinUserEntry[] {
  const map = guildCoinStore.get(guildId);
  if (!map) return [];
  return Object.values(map).map(cloneCoinEntry);
}

export function upsertGuildCoinUser(
  guildId: string,
  entry: GuildCoinUserEntry,
): void {
  const map = guildCoinStore.get(guildId) ?? {};
  map[entry.userId] = cloneCoinEntry(entry);
  guildCoinStore.set(guildId, map);
  persistState();
}

export function addGuildCoins(
  guildId: string,
  userId: string,
  userName: string,
  delta: number,
  now = Date.now(),
): GuildCoinUserEntry {
  const existing = getGuildCoinUser(guildId, userId) ?? {
    userId,
    userName,
    balance: 0,
    totalEarned: 0,
    dailyStreak: 0,
    ownedTitles: [],
    gachaPulls: 0,
    collection: {},
    updatedAt: now,
  };
  const nextBalance = Math.max(0, existing.balance + Math.floor(delta));
  const nextEarned =
    delta > 0 ? existing.totalEarned + Math.floor(delta) : existing.totalEarned;
  const updated: GuildCoinUserEntry = {
    ...existing,
    userName: userName || existing.userName,
    balance: nextBalance,
    totalEarned: nextEarned,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);
  return updated;
}

export function clearGuildCoins(guildId: string): void {
  if (guildCoinStore.delete(guildId)) {
    persistState();
  }
}

export function getAllProgressionGuildIds(): string[] {
  return [
    ...new Set([
      ...guildUserXpStore.keys(),
      ...guildCoinStore.keys(),
      ...guildPetStore.keys(),
      ...guildPetHallOfFameStore.keys(),
    ]),
  ];
}


registerStateSlice({
  serialize: () => ({
    guildUserXp: Object.fromEntries(guildUserXpStore),
    guildRankConfigs: Object.fromEntries(guildRankConfigStore),
    guildPets: Object.fromEntries(guildPetStore),
    guildPetHallOfFame: Object.fromEntries(guildPetHallOfFameStore),
    guildCoins: Object.fromEntries(guildCoinStore),
  }),
  hydrate: (parsed) => {
    if (parsed.guildUserXp && typeof parsed.guildUserXp === "object") {
      for (const [guildId, users] of Object.entries(parsed.guildUserXp)) {
        if (!users || typeof users !== "object") continue;
        const validMap: Record<string, GuildUserXpEntry> = {};
        for (const [userId, u] of Object.entries(users)) {
          if (
            u &&
            typeof u.xp === "number" &&
            typeof u.level === "number"
          ) {
            validMap[userId] = {
              userId,
              userName: typeof u.userName === "string" ? u.userName : userId,
              xp: u.xp,
              level: u.level,
              messages: typeof u.messages === "number" ? u.messages : 0,
              commands: typeof u.commands === "number" ? u.commands : 0,
              updatedAt:
                typeof u.updatedAt === "number" ? u.updatedAt : Date.now(),
            };
          }
        }
        if (Object.keys(validMap).length > 0) {
          guildUserXpStore.set(guildId, validMap);
        }
      }
    }

    if (
      parsed.guildRankConfigs &&
      typeof parsed.guildRankConfigs === "object"
    ) {
      for (const [guildId, cfg] of Object.entries(parsed.guildRankConfigs)) {
        if (cfg && typeof cfg === "object") {
          const rewards: Record<number, string> = {};
          if (cfg.roleRewards && typeof cfg.roleRewards === "object") {
            for (const [lvl, roleId] of Object.entries(cfg.roleRewards)) {
              const n = Number(lvl);
              if (Number.isInteger(n) && n >= 2 && typeof roleId === "string") {
                rewards[n] = roleId;
              }
            }
          }
          guildRankConfigStore.set(guildId, {
            guildId,
            notifyLevelUp: Boolean(cfg.notifyLevelUp),
            notifyChannelId:
              typeof cfg.notifyChannelId === "string"
                ? cfg.notifyChannelId
                : undefined,
            roleRewards: rewards,
            updatedAt:
              typeof cfg.updatedAt === "number" ? cfg.updatedAt : Date.now(),
          });
        }
      }
    }



    if (parsed.guildPets && typeof parsed.guildPets === "object") {
      const validSpecies = new Set<GuildPetSpecies>([
        "cat",
        "dog",
        "dragon",
        "slime",
        "penguin",
        "rabbit",
        "fox",
        "panda",
        "owl",
        "robot",
      ]);
      const validThemes = new Set<GuildPetRoomTheme>([
        "default",
        "tatami",
        "beach",
        "camp",
        "cyber",
        "space",
        "library",
        "onsen",
        "sky",
        "amusement",
      ]);
      const validBuddies = new Set<GuildPetBuddy>([
        "none",
        "chick",
        "fairy",
        "ghost",
        "drone",
        "butterfly",
      ]);
      const validCourses = new Set<GuildPetAdventureCourse>([
        "park",
        "forest",
        "ruins",
      ]);
      const validColors = new Set<GuildPetColorVariant>([
        "default",
        "sakura",
        "mint",
        "midnight",
        "lemon",
        "lavender",
        "crimson",
        "snow",
      ]);
      const validFrames = new Set<GuildPetFrame>([
        "none",
        "handheld",
        "polaroid",
        "gold",
        "neon",
      ]);
      const validAccessories = new Set<GuildPetAccessory>([
        "none",
        "ribbon",
        "tophat",
        "sunglasses",
        "scarf",
        "flower",
        "halo",
        "horns",
        "headphones",
        "wizard",
        "glasses",
        "cape",
        "crown",
      ]);
      const validDecors = new Set<GuildPetDecor>([
        "none",
        "arcade",
        "aquarium",
        "bookshelf",
        "plushie",
        "cake",
      ]);
      const validSeasons = new Set<GuildPetSeason>([
        "auto",
        "none",
        "sakura",
        "rain",
        "autumn",
        "snow",
        "halloween",
        "christmas",
      ]);
      for (const [guildId, p] of Object.entries(parsed.guildPets)) {
        if (
          p &&
          typeof p === "object" &&
          typeof p.name === "string" &&
          typeof p.species === "string" &&
          validSpecies.has(p.species as GuildPetSpecies)
        ) {
          const careCounts: Record<string, { name: string; count: number }> = {};
          if (p.careCounts && typeof p.careCounts === "object") {
            for (const [uid, entry] of Object.entries(p.careCounts)) {
              if (
                entry &&
                typeof entry === "object" &&
                typeof entry.count === "number" &&
                entry.count > 0
              ) {
                careCounts[uid] = {
                  name: typeof entry.name === "string" && entry.name ? entry.name : uid,
                  count: entry.count,
                };
              }
            }
          }
          guildPetStore.set(guildId, {
            guildId,
            name: p.name,
            species: p.species as GuildPetSpecies,
            xp: typeof p.xp === "number" && p.xp >= 0 ? p.xp : 0,
            level: typeof p.level === "number" && p.level >= 1 ? p.level : 1,
            hunger:
              typeof p.hunger === "number"
                ? Math.max(0, Math.min(100, p.hunger))
                : 80,
            happiness:
              typeof p.happiness === "number"
                ? Math.max(0, Math.min(100, p.happiness))
                : 80,
            cleanliness:
              typeof p.cleanliness === "number"
                ? Math.max(0, Math.min(100, p.cleanliness))
                : 80,
            lastDecayAt:
              typeof p.lastDecayAt === "number" ? p.lastDecayAt : Date.now(),
            roomTheme:
              typeof p.roomTheme === "string" &&
              validThemes.has(p.roomTheme as GuildPetRoomTheme)
                ? (p.roomTheme as GuildPetRoomTheme)
                : "default",
            accessory:
              typeof p.accessory === "string" &&
              validAccessories.has(p.accessory as GuildPetAccessory)
                ? (p.accessory as GuildPetAccessory)
                : "none",
            decor:
              typeof p.decor === "string" &&
              validDecors.has(p.decor as GuildPetDecor)
                ? (p.decor as GuildPetDecor)
                : "none",
            season:
              typeof p.season === "string" &&
              validSeasons.has(p.season as GuildPetSeason)
                ? (p.season as GuildPetSeason)
                : "auto",
            buddy:
              typeof p.buddy === "string" &&
              validBuddies.has(p.buddy as GuildPetBuddy)
                ? (p.buddy as GuildPetBuddy)
                : "none",
            colorVariant:
              typeof p.colorVariant === "string" &&
              validColors.has(p.colorVariant as GuildPetColorVariant)
                ? (p.colorVariant as GuildPetColorVariant)
                : "default",
            frame:
              typeof p.frame === "string" &&
              validFrames.has(p.frame as GuildPetFrame)
                ? (p.frame as GuildPetFrame)
                : "none",
            isShiny: Boolean(p.isShiny),
            isSick: Boolean(p.isSick),
            activeAdventure:
              p.activeAdventure &&
              typeof p.activeAdventure === "object" &&
              typeof p.activeAdventure.course === "string" &&
              validCourses.has(p.activeAdventure.course as GuildPetAdventureCourse) &&
              typeof p.activeAdventure.startedAt === "number" &&
              typeof p.activeAdventure.endsAt === "number"
                ? ({
                    course: p.activeAdventure.course as GuildPetAdventureCourse,
                    startedById:
                      typeof p.activeAdventure.startedById === "string"
                        ? p.activeAdventure.startedById
                        : "unknown",
                    startedByName:
                      typeof p.activeAdventure.startedByName === "string"
                        ? p.activeAdventure.startedByName
                        : "メンバー",
                    startedAt: p.activeAdventure.startedAt,
                    endsAt: p.activeAdventure.endsAt,
                  } satisfies GuildPetAdventureState)
                : undefined,
            souvenirs:
              p.souvenirs && typeof p.souvenirs === "object"
                ? Object.fromEntries(
                    Object.entries(p.souvenirs).filter(
                      ([, cnt]) => typeof cnt === "number" && cnt > 0,
                    ),
                  )
                : {},
            adventureCount:
              typeof p.adventureCount === "number" && p.adventureCount >= 0
                ? Math.floor(p.adventureCount)
                : 0,
            treatCount:
              typeof p.treatCount === "number" && p.treatCount >= 0
                ? Math.floor(p.treatCount)
                : 0,
            unlockedRooms: Array.isArray(p.unlockedRooms)
              ? p.unlockedRooms.filter(
                  (r): r is GuildPetRoomTheme =>
                    typeof r === "string" && validThemes.has(r as GuildPetRoomTheme),
                )
              : [],
            unlockedAccessories: Array.isArray(p.unlockedAccessories)
              ? p.unlockedAccessories.filter(
                  (a): a is GuildPetAccessory =>
                    typeof a === "string" &&
                    validAccessories.has(a as GuildPetAccessory),
                )
              : [],
            lastGiftDateByUser:
              p.lastGiftDateByUser && typeof p.lastGiftDateByUser === "object"
                ? Object.fromEntries(
                    Object.entries(p.lastGiftDateByUser).filter(
                      ([, d]) => typeof d === "string",
                    ),
                  )
                : {},
            celebratedMilestones: Array.isArray(p.celebratedMilestones)
              ? p.celebratedMilestones.filter(
                  (n): n is number => typeof n === "number" && n > 0,
                )
              : [],
            lastActionBy:
              typeof p.lastActionBy === "string" ? p.lastActionBy : undefined,
            lastActionText:
              typeof p.lastActionText === "string" ? p.lastActionText : undefined,
            lastActionAt:
              typeof p.lastActionAt === "number" ? p.lastActionAt : undefined,
            careCounts,
            createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
          });
        }
      }
    }

    if (
      parsed.guildPetHallOfFame &&
      typeof parsed.guildPetHallOfFame === "object"
    ) {
      const validSpecies = new Set<GuildPetSpecies>([
        "cat",
        "dog",
        "dragon",
        "slime",
        "penguin",
        "rabbit",
        "fox",
        "panda",
        "owl",
        "robot",
      ]);
      for (const [guildId, list] of Object.entries(parsed.guildPetHallOfFame)) {
        if (!Array.isArray(list)) continue;
        const valid: GuildPetHallOfFameEntry[] = [];
        for (const e of list) {
          if (
            e &&
            typeof e === "object" &&
            typeof e.name === "string" &&
            typeof e.species === "string" &&
            validSpecies.has(e.species as GuildPetSpecies)
          ) {
            valid.push({
              generation:
                typeof e.generation === "number" && e.generation >= 1
                  ? Math.floor(e.generation)
                  : valid.length + 1,
              name: e.name,
              species: e.species as GuildPetSpecies,
              stageTitle:
                typeof e.stageTitle === "string" ? e.stageTitle : "最終進化",
              stageEmoji:
                typeof e.stageEmoji === "string" ? e.stageEmoji : "👑",
              level:
                typeof e.level === "number" && e.level >= 1
                  ? Math.floor(e.level)
                  : 15,
              xp: typeof e.xp === "number" && e.xp >= 0 ? Math.floor(e.xp) : 0,
              isShiny: Boolean(e.isShiny),
              daysTogether:
                typeof e.daysTogether === "number" && e.daysTogether >= 1
                  ? Math.floor(e.daysTogether)
                  : 1,
              totalCare:
                typeof e.totalCare === "number" && e.totalCare >= 0
                  ? Math.floor(e.totalCare)
                  : 0,
              adventureCount:
                typeof e.adventureCount === "number" && e.adventureCount >= 0
                  ? Math.floor(e.adventureCount)
                  : 0,
              mvpCarerName:
                typeof e.mvpCarerName === "string" ? e.mvpCarerName : undefined,
              mvpCarerCount:
                typeof e.mvpCarerCount === "number"
                  ? Math.floor(e.mvpCarerCount)
                  : undefined,
              adoptedAt:
                typeof e.adoptedAt === "number" ? e.adoptedAt : Date.now(),
              graduatedAt:
                typeof e.graduatedAt === "number" ? e.graduatedAt : Date.now(),
            });
          }
        }
        if (valid.length > 0) {
          guildPetHallOfFameStore.set(guildId, valid);
        }
      }
    }

    if (parsed.guildCoins && typeof parsed.guildCoins === "object") {
      for (const [guildId, users] of Object.entries(parsed.guildCoins)) {
        if (!users || typeof users !== "object") continue;
        const validMap: Record<string, GuildCoinUserEntry> = {};
        for (const [userId, u] of Object.entries(users)) {
          if (
            u &&
            typeof u === "object" &&
            typeof u.balance === "number" &&
            u.balance >= 0
          ) {
            const collection: Record<string, number> = {};
            if (u.collection && typeof u.collection === "object") {
              for (const [itemId, cnt] of Object.entries(u.collection)) {
                if (typeof cnt === "number" && cnt > 0) {
                  collection[itemId] = cnt;
                }
              }
            }
            validMap[userId] = {
              userId,
              userName:
                typeof u.userName === "string" && u.userName
                  ? u.userName
                  : userId,
              balance: Math.floor(u.balance),
              totalEarned:
                typeof u.totalEarned === "number" && u.totalEarned >= 0
                  ? Math.floor(u.totalEarned)
                  : Math.floor(u.balance),
              lastDailyDate:
                typeof u.lastDailyDate === "string"
                  ? u.lastDailyDate
                  : undefined,
              dailyStreak:
                typeof u.dailyStreak === "number" && u.dailyStreak >= 0
                  ? Math.floor(u.dailyStreak)
                  : 0,
              equippedTitle:
                typeof u.equippedTitle === "string"
                  ? u.equippedTitle
                  : undefined,
              ownedTitles: Array.isArray(u.ownedTitles)
                ? u.ownedTitles.filter((t): t is string => typeof t === "string")
                : [],
              gachaPulls:
                typeof u.gachaPulls === "number" && u.gachaPulls >= 0
                  ? Math.floor(u.gachaPulls)
                  : 0,
              gachaPityCount:
                typeof u.gachaPityCount === "number" && u.gachaPityCount >= 0
                  ? Math.floor(u.gachaPityCount)
                  : 0,
              customRoleId:
                typeof u.customRoleId === "string" && u.customRoleId
                  ? u.customRoleId
                  : undefined,
              collection,
              updatedAt:
                typeof u.updatedAt === "number" ? u.updatedAt : Date.now(),
            };
          }
        }
        if (Object.keys(validMap).length > 0) {
          guildCoinStore.set(guildId, validMap);
        }
      }
    }

  },
});
