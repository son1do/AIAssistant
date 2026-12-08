import {
  addGuildCoins,
  addGuildPetHallOfFame,
  getGuildPetHallOfFame,
  removeGuildPet,
  setGuildPet,
  upsertGuildCoinUser,
} from "../../state.js";
import type {
  GuildPetAccessory,
  GuildPetHallOfFameEntry,
  GuildPetHomecomingVisit,
  GuildPetRoomTheme,
  GuildPetSpecies,
  GuildPetState,
} from "../../state/types.js";
import { getOrCreateCoinProfile } from "../coinManager.js";
import {
  CARE_COOLDOWN_MS,
  clampStat,
  DECAY_INTERVAL_MS,
  determinePetEvolutionRoute,
  determinePetPersonality,
  getPetLevelFromXp,
  getPetStageInfo,
  PET_ADVENTURE_COURSES,
  PET_ANNIVERSARY_MILESTONES,
  PET_EVOLUTION_ROUTE_INFO,
  PET_GRADUATE_MIN_LEVEL,
  PET_PERSONALITY_INFO,
  PET_SPECIES_LABELS,
  PET_TREAT_ITEMS,
  PET_WEATHER_INFO,
  type PetActionType,
  type PetAnniversaryMilestone,
  type PetTreatId,
  type PetTreatItem,
  resolveEvolutionRouteOnLevel,
  SHINY_SPAWN_RATE,
} from "./constants.js";

// userCooldowns: `${guildId}:${userId}` -> lastCareAtMs
const userCareCooldowns = new Map<string, number>();

export function clearCareCooldownsForTest(): void {
  userCareCooldowns.clear();
}

export function pruneCareCooldowns(now = Date.now()): number {
  let removed = 0;
  for (const [key, lastAt] of userCareCooldowns) {
    if (now - lastAt >= CARE_COOLDOWN_MS) {
      userCareCooldowns.delete(key);
      removed++;
    }
  }
  return removed;
}

export function createInitialGuildPet(
  guildId: string,
  name: string,
  species: GuildPetSpecies,
  now = Date.now(),
  rng: () => number = Math.random,
): GuildPetState {
  return {
    guildId,
    name: name.trim().slice(0, 30),
    species,
    xp: 0,
    level: 1,
    hunger: 80,
    happiness: 80,
    cleanliness: 90,
    lastDecayAt: now,
    roomTheme: "default",
    accessory: "none",
    decor: "none",
    season: "auto",
    buddy: "none",
    isShiny: rng() < SHINY_SPAWN_RATE,
    treatCount: 0,
    unlockedRooms: ["default"],
    unlockedAccessories: [],
    careCounts: {},
    createdAt: now,
  };
}

export function applyPetDecay(
  pet: GuildPetState,
  now = Date.now(),
  rng: () => number = Math.random,
): GuildPetState {
  const elapsedMs = Math.max(0, now - pet.lastDecayAt);
  const hours = Math.floor(elapsedMs / DECAY_INTERVAL_MS);
  if (hours <= 0) return pet;

  const hunger = clampStat(pet.hunger - hours * 3);
  const happiness = clampStat(pet.happiness - hours * 2);
  const cleanliness = clampStat(pet.cleanliness - hours * 2);

  // 孵化後(Lv.3+)で4時間以上放置され、清潔さ/満腹が低いとたまに風邪を引く
  let isSick = Boolean(pet.isSick);
  if (!isSick && pet.level >= 3 && hours >= 4) {
    const lowCount = [hunger < 20, happiness < 20, cleanliness < 25].filter(
      Boolean,
    ).length;
    if (lowCount >= 2 || (lowCount === 1 && rng() < 0.3)) {
      isSick = true;
    }
  }

  return {
    ...pet,
    hunger,
    happiness,
    cleanliness,
    isSick,
    lastDecayAt: pet.lastDecayAt + hours * DECAY_INTERVAL_MS,
  };
}

export function getActiveAdventureBlockReason(
  pet: GuildPetState,
  now = Date.now(),
): string | null {
  if (!pet.activeAdventure) return null;
  const course = PET_ADVENTURE_COURSES[pet.activeAdventure.course];
  if (now >= pet.activeAdventure.endsAt) {
    return `🎒 **${pet.name}** は **${course.emoji} ${course.name}** から帰還済みです！先に「🎁 帰還受取」（または \`/pet adventure\`）で結果を受け取ってからにしてね。`;
  }
  const unixSec = Math.floor(pet.activeAdventure.endsAt / 1000);
  return `🎒 **${pet.name}** は現在 **${course.emoji} ${course.name}** へ冒険中のため、お留守番中です！（帰還予定: <t:${unixSec}:R>）`;
}

export interface PetHealResult {
  ok: boolean;
  reason?: string;
  gainedXp?: number;
  gainedCoins?: number;
  leveledUp?: boolean;
  evolved?: boolean;
  pet?: GuildPetState;
  eventMessage?: string;
}

export function healGuildPet(
  pet: GuildPetState,
  userId: string,
  userName: string,
  now = Date.now(),
): PetHealResult {
  const advBlock = getActiveAdventureBlockReason(pet, now);
  if (advBlock) {
    return { ok: false, reason: advBlock };
  }
  if (!pet.isSick) {
    return {
      ok: false,
      reason:
        "💊 いまは元気いっぱいだよ！長時間放置などで風邪を引いたときにお薬をあげてね。",
    };
  }

  const prevLevel = pet.level;
  const prevStage = getPetStageInfo(pet.species, prevLevel);
  const personality = determinePetPersonality(pet);
  const gainedXp = personality === "neat" ? Math.round(80 * 1.2) : 80;
  const gainedCoins = 50;

  addGuildCoins(pet.guildId, userId, userName, gainedCoins, now);

  const nextXp = pet.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const careCounts = { ...pet.careCounts };
  const prevCare = careCounts[userId];
  careCounts[userId] = {
    name: userName || prevCare?.name || userId,
    count: (prevCare?.count ?? 0) + 1,
  };
  const nextRoute = resolveEvolutionRouteOnLevel({ ...pet, careCounts }, nextLevel);
  const nextStage = getPetStageInfo(pet.species, nextLevel, nextRoute);

  const updated: GuildPetState = {
    ...pet,
    isSick: false,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    hunger: Math.max(65, clampStat(pet.hunger + 30)),
    happiness: Math.max(70, clampStat(pet.happiness + 35)),
    cleanliness: Math.max(70, clampStat(pet.cleanliness + 35)),
    actionStats: {
      ...(pet.actionStats ?? {}),
      heal: (pet.actionStats?.heal ?? 0) + 1,
    },
    lastActionBy: userName,
    lastActionText: `💊 お薬で看病した (+${gainedXp} XP)`,
    lastActionAt: now,
    careCounts,
  };
  setGuildPet(updated);

  const leveledUp = nextLevel > prevLevel;
  const evolved = nextStage.stage > prevStage.stage;
  const routeNote =
    evolved && nextStage.stage === 3 && nextRoute
      ? `【${PET_EVOLUTION_ROUTE_INFO[nextRoute].emoji} ${PET_EVOLUTION_ROUTE_INFO[nextRoute].name}】`
      : "";
  const lines = [
    `💊 **${userName}** さんが **${updated.name}** にお薬をあげて看病しました！`,
    `✨ 「ありがとう〜！すっかり元気になったよ！」（感謝の **+${gainedXp} XP / +${gainedCoins} コイン**）`,
  ];
  if (evolved) {
    lines.push(
      `🎉 **進化！！** ${routeNote}${updated.name} は **${nextStage.emoji} ${nextStage.title}** に進化しました！（Lv.${nextLevel}）`,
    );
  } else if (leveledUp) {
    lines.push(
      `⬆️ **レベルアップ！** ${updated.name} は **Lv.${nextLevel}** になりました！`,
    );
  }

  return {
    ok: true,
    gainedXp,
    gainedCoins,
    leveledUp,
    evolved,
    pet: updated,
    eventMessage: lines.join("\n"),
  };
}

export interface PetCareResult {
  ok: boolean;
  pet: GuildPetState;
  reason?: string;
  cooldownRemainingSec?: number;
  leveledUp?: boolean;
  evolved?: boolean;
  oldStageTitle?: string;
  newStageTitle?: string;
  eventMessage?: string;
}

export function performPetCareAction(
  pet: GuildPetState,
  action: Exclude<PetActionType, "refresh">,
  userId: string,
  userName: string,
  now = Date.now(),
): PetCareResult {
  const decayed = applyPetDecay(pet, now);
  const advBlock = getActiveAdventureBlockReason(decayed, now);
  if (advBlock) {
    return {
      ok: false,
      pet: decayed,
      reason: advBlock,
    };
  }
  const cooldownKey = `${pet.guildId}:${userId}`;
  const lastCareAt = userCareCooldowns.get(cooldownKey) ?? 0;
  const elapsed = now - lastCareAt;
  if (elapsed < CARE_COOLDOWN_MS) {
    return {
      ok: false,
      pet: decayed,
      cooldownRemainingSec: Math.ceil((CARE_COOLDOWN_MS - elapsed) / 1000),
    };
  }

  userCareCooldowns.set(cooldownKey, now);

  const prevLevel = decayed.level;
  const prevStage = getPetStageInfo(decayed.species, prevLevel);

  let hunger = decayed.hunger;
  let happiness = decayed.happiness;
  let cleanliness = decayed.cleanliness;
  let gainedXp = 15;
  let actionLabel = "";
  const personality = determinePetPersonality(decayed);
  let bonusTag = "";

  if (action === "feed") {
    const extra = personality === "gourmet" ? 8 : 0;
    hunger = clampStat(hunger + 28 + extra);
    happiness = clampStat(happiness + 5);
    gainedXp = personality === "gourmet" ? Math.round(15 * 1.25) : 15;
    if (personality === "gourmet") bonusTag = " 🍖くいしんぼうボーナス!";
    actionLabel = "🍖 ごはんをあげた";
  } else if (action === "play") {
    const extra = personality === "playful" ? 8 : 0;
    happiness = clampStat(happiness + 28 + extra);
    hunger = clampStat(hunger - 5);
    gainedXp = personality === "playful" ? Math.round(18 * 1.25) : 18;
    if (personality === "playful") bonusTag = " 🎾やんちゃボーナス!";
    actionLabel = "🎾 いっしょに遊んだ";
  } else {
    const extra = personality === "neat" ? 8 : 0;
    cleanliness = clampStat(cleanliness + 32 + extra);
    happiness = clampStat(happiness + 6);
    gainedXp = personality === "neat" ? Math.round(15 * 1.25) : 15;
    if (personality === "neat") bonusTag = " ✨きれい好きボーナス!";
    actionLabel = "🧹 お部屋をお掃除した";
  }

  if (decayed.weatherCondition === "rain") {
    gainedXp = Math.round(gainedXp * 1.25);
    happiness = clampStat(happiness + 5);
    bonusTag += " 🌧️雨の日室内ボーナス!";
  } else if (decayed.weatherCondition === "snow") {
    gainedXp = Math.round(gainedXp * 1.15);
    bonusTag += " ❄️雪見ボーナス!";
  }

  const nextXp = decayed.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);

  const careCounts = { ...decayed.careCounts };
  const prevCare = careCounts[userId];
  careCounts[userId] = {
    name: userName || prevCare?.name || userId,
    count: (prevCare?.count ?? 0) + 1,
  };
  const nextActionStats = {
    ...(decayed.actionStats ?? {}),
    feed: (decayed.actionStats?.feed ?? 0) + (action === "feed" ? 1 : 0),
    play: (decayed.actionStats?.play ?? 0) + (action === "play" ? 1 : 0),
    clean: (decayed.actionStats?.clean ?? 0) + (action === "clean" ? 1 : 0),
  };
  const nextRoute = resolveEvolutionRouteOnLevel(
    { ...decayed, careCounts },
    nextLevel,
  );
  const nextStage = getPetStageInfo(decayed.species, nextLevel, nextRoute);

  const updated: GuildPetState = {
    ...decayed,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    hunger,
    happiness,
    cleanliness,
    actionStats: nextActionStats,
    lastActionBy: userName,
    lastActionText: `${actionLabel} (+${gainedXp} XP)`,
    lastActionAt: now,
    careCounts,
  };

  const careCoinReward = 15;
  addGuildCoins(pet.guildId, userId, userName, careCoinReward, now);

  const leveledUp = nextLevel > prevLevel;
  const evolved = nextStage.stage > prevStage.stage;
  const routeNote =
    evolved && nextStage.stage === 3 && nextRoute
      ? `【${PET_EVOLUTION_ROUTE_INFO[nextRoute].emoji} ${PET_EVOLUTION_ROUTE_INFO[nextRoute].name}】`
      : "";
  let eventMessage = `${userName} さんが ${actionLabel}！（+${gainedXp} XP / +${careCoinReward} C${bonusTag}）`;
  if (evolved) {
    eventMessage = `🎉 **進化！！** ${routeNote}${updated.name} は **${nextStage.emoji} ${nextStage.title}** に進化しました！（Lv.${nextLevel}）`;
  } else if (leveledUp) {
    eventMessage = `⬆️ **レベルアップ！** ${updated.name} は **Lv.${nextLevel}** になりました！`;
  }

  return {
    ok: true,
    pet: updated,
    leveledUp,
    evolved,
    oldStageTitle: prevStage.title,
    newStageTitle: nextStage.title,
    eventMessage,
  };
}

export interface PetTreatResult {
  ok: boolean;
  reason?: string;
  treat?: PetTreatItem;
  pet?: GuildPetState;
  remainingCoins?: number;
  leveledUp?: boolean;
  evolved?: boolean;
  eventMessage?: string;
}

export function givePetTreat(
  pet: GuildPetState,
  treatId: PetTreatId,
  userId: string,
  userName: string,
  now = Date.now(),
): PetTreatResult {
  const treat = PET_TREAT_ITEMS.find((t) => t.id === treatId);
  if (!treat) {
    return { ok: false, reason: "指定されたおやつが見つかりません。" };
  }

  const advBlock = getActiveAdventureBlockReason(pet, now);
  if (advBlock) {
    return { ok: false, reason: advBlock };
  }

  const profile = getOrCreateCoinProfile(pet.guildId, userId, userName, now);
  if (profile.balance < treat.price) {
    return {
      ok: false,
      reason: `コインが足りません（現在 **${profile.balance.toLocaleString()} コイン** / 必要 **${treat.price.toLocaleString()} コイン**）。\`/coin daily\` で毎日コインをもらえます！`,
    };
  }

  const nextBalance = profile.balance - treat.price;
  upsertGuildCoinUser(pet.guildId, {
    ...profile,
    userName: userName || profile.userName,
    balance: nextBalance,
    updatedAt: now,
  });

  const decayed = applyPetDecay(pet, now);
  const prevLevel = decayed.level;
  const prevStage = getPetStageInfo(decayed.species, prevLevel);

  const hunger = treat.fullHunger
    ? 100
    : clampStat(decayed.hunger + treat.hungerDelta);
  const happiness = treat.fullHappiness
    ? 100
    : clampStat(decayed.happiness + treat.happinessDelta);
  const cleanliness = treat.fullCleanliness
    ? 100
    : clampStat(decayed.cleanliness + treat.cleanlinessDelta);

  const personality = determinePetPersonality(decayed);
  const gainedXp =
    personality === "gourmet" ? Math.round(treat.xp * 1.2) : treat.xp;
  const nextXp = decayed.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);

  const careCounts = { ...decayed.careCounts };
  const prevCare = careCounts[userId];
  careCounts[userId] = {
    name: userName || prevCare?.name || userId,
    count: (prevCare?.count ?? 0) + 1,
  };
  const nextTreatCount = (decayed.treatCount ?? 0) + 1;
  const nextRoute = resolveEvolutionRouteOnLevel(
    { ...decayed, careCounts, treatCount: nextTreatCount },
    nextLevel,
  );
  const nextStage = getPetStageInfo(decayed.species, nextLevel, nextRoute);

  const updated: GuildPetState = {
    ...decayed,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    hunger,
    happiness,
    cleanliness,
    treatCount: nextTreatCount,
    lastActionBy: userName,
    lastActionText: `${treat.emoji} ${treat.name}をプレゼント (+${gainedXp} XP)`,
    lastActionAt: now,
    careCounts,
  };
  setGuildPet(updated);

  const leveledUp = nextLevel > prevLevel;
  const evolved = nextStage.stage > prevStage.stage;
  const routeNote =
    evolved && nextStage.stage === 3 && nextRoute
      ? `【${PET_EVOLUTION_ROUTE_INFO[nextRoute].emoji} ${PET_EVOLUTION_ROUTE_INFO[nextRoute].name}】`
      : "";
  let eventMessage = `${treat.emoji} **${userName}** さんが **${treat.name}**（${treat.price}C）をプレゼント！（+${gainedXp} XP / 残高 ${nextBalance.toLocaleString()}C）`;
  if (evolved) {
    eventMessage += `\n🎉 **進化！！** ${routeNote}${updated.name} は **${nextStage.emoji} ${nextStage.title}** に進化しました！（Lv.${nextLevel}）`;
  } else if (leveledUp) {
    eventMessage += `\n⬆️ **レベルアップ！** ${updated.name} は **Lv.${nextLevel}** になりました！`;
  }

  return {
    ok: true,
    treat,
    pet: updated,
    remainingCoins: nextBalance,
    leveledUp,
    evolved,
    eventMessage,
  };
}


export interface PetAchievementStatus {
  id: string;
  emoji: string;
  title: string;
  condition: string;
  unlocked: boolean;
}

export function evaluatePetAchievements(
  pet: GuildPetState,
): PetAchievementStatus[] {
  const totalCare = Object.values(pet.careCounts).reduce(
    (sum, c) => sum + c.count,
    0,
  );
  const roomSet = new Set<GuildPetRoomTheme>(pet.unlockedRooms ?? []);
  if (pet.roomTheme) roomSet.add(pet.roomTheme);

  const accSet = new Set<GuildPetAccessory>(
    (pet.unlockedAccessories ?? []).filter((a) => a !== "none"),
  );
  if (pet.accessory && pet.accessory !== "none") accSet.add(pet.accessory);

  const souvenirKinds = Object.keys(pet.souvenirs ?? {}).length;
  const advCount = pet.adventureCount ?? 0;
  const treatCount = pet.treatCount ?? 0;

  return [
    {
      id: "hatch",
      emoji: "🐣",
      title: "初孵化",
      condition: "Lv.3 に到達してタマゴから孵化する",
      unlocked: pet.level >= 3,
    },
    {
      id: "young",
      emoji: "🌱",
      title: "すくすく成長",
      condition: "Lv.7 に到達してヤング段階へ進化",
      unlocked: pet.level >= 7,
    },
    {
      id: "master",
      emoji: "👑",
      title: "最終進化達成",
      condition: "Lv.15 に到達して最終形態へ進化",
      unlocked: pet.level >= 15,
    },
    {
      id: "shiny",
      emoji: "✨",
      title: "奇跡の色違い",
      condition: "5% の色違いペットをお迎えする",
      unlocked: Boolean(pet.isShiny),
    },
    {
      id: "care_20",
      emoji: "💖",
      title: "みんなの人気者",
      condition: "サーバー総お世話 20 回達成",
      unlocked: totalCare >= 20,
    },
    {
      id: "care_100",
      emoji: "🏆",
      title: "愛されマスター",
      condition: "サーバー総お世話 100 回達成",
      unlocked: totalCare >= 100,
    },
    {
      id: "rooms_3",
      emoji: "🏠",
      title: "お部屋コレクター",
      condition: "3 種類以上のお部屋テーマに模様替え",
      unlocked: roomSet.size >= 3,
    },
    {
      id: "acc_3",
      emoji: "🎀",
      title: "おしゃれ番長",
      condition: "3 種類以上のアクセサリーを装備",
      unlocked: accSet.size >= 3,
    },
    {
      id: "adventurer",
      emoji: "🎒",
      title: "大冒険家",
      condition: "冒険から 5 回帰還（またはお土産 4 種収集）",
      unlocked: advCount >= 5 || souvenirKinds >= 4,
    },
    {
      id: "gourmet",
      emoji: "🍖",
      title: "グルメな毎日",
      condition: "高級おやつ（/pet treat）を 3 回以上プレゼント",
      unlocked: treatCount >= 3,
    },
  ];
}


const GIFT_SOUVENIRS = [
  "💎 キラキラビー玉",
  "🎀 ペットの手作りリボン",
  "🌈 虹色の羽根",
  "🏅 感謝の金メダル",
  "🍬 お気に入りのキャンディ",
];

function formatPetDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface PetDailyGiftResult {
  ok: boolean;
  alreadyClaimed?: boolean;
  reason?: string;
  tier?: "ecstatic" | "good" | "tired";
  gainedCoins?: number;
  gainedXp?: number;
  souvenir?: string;
  leveledUp?: boolean;
  evolved?: boolean;
  pet?: GuildPetState;
  eventMessage?: string;
}

export function claimDailyPetGift(
  pet: GuildPetState,
  userId: string,
  userName: string,
  now: Date = new Date(),
  rng: () => number = Math.random,
): PetDailyGiftResult {
  const advBlock = getActiveAdventureBlockReason(pet, now.getTime());
  if (advBlock) {
    return { ok: false, reason: advBlock };
  }

  const todayKey = formatPetDateKey(now);
  const giftMap = { ...(pet.lastGiftDateByUser ?? {}) };
  if (giftMap[userId] === todayKey) {
    return {
      ok: false,
      alreadyClaimed: true,
      reason:
        "今日はすでにペットからのお返しギフトを受け取り済みです！また明日なでなでしてあげてね🐾",
    };
  }

  const decayed = applyPetDecay(pet, now.getTime());
  const prevLevel = decayed.level;
  const prevStage = getPetStageInfo(decayed.species, prevLevel);

  const avg = (decayed.hunger + decayed.happiness + decayed.cleanliness) / 3;
  let tier: "ecstatic" | "good" | "tired";
  let minCoins: number;
  let maxCoins: number;
  let souvenirChance: number;
  let gainedXp: number;
  let flavor: string;

  if (
    decayed.hunger >= 80 &&
    decayed.happiness >= 80 &&
    decayed.cleanliness >= 80
  ) {
    tier = "ecstatic";
    minCoins = 120;
    maxCoins = 180;
    souvenirChance = 0.65;
    gainedXp = 20;
    flavor = "🌟 **絶好調ボーナス！** 飛び跳ねて大喜びしながら豪華なお返しをくれました！";
  } else if (avg >= 50) {
    tier = "good";
    minCoins = 70;
    maxCoins = 110;
    souvenirChance = 0.35;
    gainedXp = 15;
    flavor = "😊 気持ちよさそうに目を細めて、感謝のお返しをくれました！";
  } else {
    tier = "tired";
    minCoins = 40;
    maxCoins = 60;
    souvenirChance = 0;
    gainedXp = 10;
    flavor =
      "🐾 ちょっとお疲れ気味だけど一生懸命お返しをくれました（ごはんやお掃除をしてあげると明日もっと豪華になるかも！）";
  }

  const personality = determinePetPersonality(decayed);
  const baseCoins = minCoins + Math.floor(rng() * (maxCoins - minCoins + 1));
  const gainedCoins =
    personality === "affectionate" ? Math.round(baseCoins * 1.2) : baseCoins;
  if (personality === "affectionate") {
    gainedXp += 5;
  }
  const souvenir =
    rng() < souvenirChance
      ? GIFT_SOUVENIRS[
          Math.min(GIFT_SOUVENIRS.length - 1, Math.floor(rng() * GIFT_SOUVENIRS.length))
        ]
      : undefined;

  addGuildCoins(pet.guildId, userId, userName, gainedCoins, now.getTime());

  const souvenirs = { ...(decayed.souvenirs ?? {}) };
  if (souvenir) {
    souvenirs[souvenir] = (souvenirs[souvenir] ?? 0) + 1;
  }

  giftMap[userId] = todayKey;

  const nextXp = decayed.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const nextRoute = resolveEvolutionRouteOnLevel(decayed, nextLevel);
  const nextStage = getPetStageInfo(decayed.species, nextLevel, nextRoute);

  const updated: GuildPetState = {
    ...decayed,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    happiness: clampStat(decayed.happiness + 8),
    souvenirs,
    lastGiftDateByUser: giftMap,
    actionStats: {
      ...(decayed.actionStats ?? {}),
      gift: (decayed.actionStats?.gift ?? 0) + 1,
    },
    lastActionBy: userName,
    lastActionText: `🎁 なでなでお返しギフト (+${gainedCoins}C)`,
    lastActionAt: now.getTime(),
  };
  setGuildPet(updated);

  const leveledUp = nextLevel > prevLevel;
  const evolved = nextStage.stage > prevStage.stage;
  const routeNote =
    evolved && nextStage.stage === 3 && nextRoute
      ? `【${PET_EVOLUTION_ROUTE_INFO[nextRoute].emoji} ${PET_EVOLUTION_ROUTE_INFO[nextRoute].name}】`
      : "";
  const souvenirNote = souvenir ? ` / レアお土産 **${souvenir}**` : "";
  const lines = [
    `🎁 **${userName}** さんが **${updated.name}** をなでなでしました！`,
    flavor,
    `💰 **お返し**: **+${gainedCoins.toLocaleString()} コイン** / **+${gainedXp} XP**${souvenirNote}`,
  ];
  if (evolved) {
    lines.push(
      `🎉 **進化！！** ${routeNote}${updated.name} は **${nextStage.emoji} ${nextStage.title}** に進化しました！（Lv.${nextLevel}）`,
    );
  } else if (leveledUp) {
    lines.push(
      `⬆️ **レベルアップ！** ${updated.name} は **Lv.${nextLevel}** になりました！`,
    );
  }

  return {
    ok: true,
    tier,
    gainedCoins,
    gainedXp,
    souvenir,
    leveledUp,
    evolved,
    pet: updated,
    eventMessage: lines.join("\n"),
  };
}


export interface PetAnniversaryResult {
  celebrated: boolean;
  milestone?: PetAnniversaryMilestone;
  pet: GuildPetState;
  leveledUp?: boolean;
  evolved?: boolean;
  eventMessage?: string;
}

export function checkAndCelebratePetAnniversary(
  pet: GuildPetState,
  actorId?: string,
  actorName?: string,
  now = Date.now(),
): PetAnniversaryResult {
  const daysTogether = Math.max(
    1,
    Math.floor((now - pet.createdAt) / (24 * 60 * 60 * 1000)) + 1,
  );
  const done = new Set(pet.celebratedMilestones ?? []);
  const due = PET_ANNIVERSARY_MILESTONES.filter(
    (m) => daysTogether >= m.days && !done.has(m.days),
  );
  if (due.length === 0) {
    return { celebrated: false, pet };
  }

  // 未お祝いのうち最も大きい節目を盛大にお祝いし、それ以下の節目も完了済みに記録
  const target = due[due.length - 1];
  for (const m of due) {
    done.add(m.days);
  }

  const prevLevel = pet.level;
  const prevStage = getPetStageInfo(pet.species, prevLevel);
  const nextXp = pet.xp + target.bonusXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const nextRoute = resolveEvolutionRouteOnLevel(pet, nextLevel);
  const nextStage = getPetStageInfo(pet.species, nextLevel, nextRoute);

  // 記念コインを上位お世話メンバー最大3名＋実行者へ配布
  const rewardedIds = new Set<string>();
  const topCarers = Object.entries(pet.careCounts)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 3);
  for (const [uid, info] of topCarers) {
    addGuildCoins(pet.guildId, uid, info.name, target.bonusCoins, now);
    rewardedIds.add(uid);
  }
  if (actorId && !rewardedIds.has(actorId)) {
    addGuildCoins(
      pet.guildId,
      actorId,
      actorName || actorId,
      target.bonusCoins,
      now,
    );
  }

  const updated: GuildPetState = {
    ...pet,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    hunger: 100,
    happiness: 100,
    cleanliness: 100,
    celebratedMilestones: [...done].sort((a, b) => a - b),
    lastActionBy: actorName || "サーバーのみんな",
    lastActionText: `${target.emoji} ${target.label}お祝い (+${target.bonusXp} XP)`,
    lastActionAt: now,
  };
  setGuildPet(updated);

  const leveledUp = nextLevel > prevLevel;
  const evolved = nextStage.stage > prevStage.stage;
  const routeNote =
    evolved && nextStage.stage === 3 && nextRoute
      ? `【${PET_EVOLUTION_ROUTE_INFO[nextRoute].emoji} ${PET_EVOLUTION_ROUTE_INFO[nextRoute].name}】`
      : "";
  const lines = [
    `${target.emoji} **ハッピーアニバーサリー！！【${target.label}（${daysTogether}日目）】**`,
    `🎂 **${updated.name}** をお迎えしてから **${target.days} 日** を突破しました！`,
    `🎁 **記念ボーナス**: 全ステータス全回復 / **+${target.bonusXp} XP** / 飼育員へ **+${target.bonusCoins.toLocaleString()} コイン** 配布！`,
  ];
  if (evolved) {
    lines.push(
      `🎉 **進化！！** ${routeNote}${updated.name} は **${nextStage.emoji} ${nextStage.title}** に進化しました！（Lv.${nextLevel}）`,
    );
  } else if (leveledUp) {
    lines.push(
      `⬆️ **レベルアップ！** ${updated.name} は **Lv.${nextLevel}** になりました！`,
    );
  }

  return {
    celebrated: true,
    milestone: target,
    pet: updated,
    leveledUp,
    evolved,
    eventMessage: lines.join("\n"),
  };
}


export interface PetGraduateResult {
  ok: boolean;
  reason?: string;
  entry?: GuildPetHallOfFameEntry;
}

export function graduateGuildPet(
  pet: GuildPetState,
  now = Date.now(),
): PetGraduateResult {
  if (pet.level < PET_GRADUATE_MIN_LEVEL) {
    return {
      ok: false,
      reason: `殿堂入り（卒業）は最終進化（**Lv.${PET_GRADUATE_MIN_LEVEL}**）到達後に実行できます（現在 **Lv.${pet.level}**）。もう少し育ててあげよう！`,
    };
  }

  const route = pet.evolutionRoute ?? determinePetEvolutionRoute(pet);
  const stage = getPetStageInfo(pet.species, pet.level, route);
  const existing = getGuildPetHallOfFame(pet.guildId);
  const generation = existing.length + 1;
  const totalCare = Object.values(pet.careCounts).reduce(
    (sum, c) => sum + c.count,
    0,
  );
  const topCarer = Object.values(pet.careCounts).sort(
    (a, b) => b.count - a.count,
  )[0];
  const daysTogether = Math.max(
    1,
    Math.floor((now - pet.createdAt) / (24 * 60 * 60 * 1000)) + 1,
  );

  const entry: GuildPetHallOfFameEntry = {
    generation,
    name: pet.name,
    species: pet.species,
    stageTitle: stage.title,
    stageEmoji: stage.emoji,
    evolutionRoute: route,
    level: pet.level,
    xp: pet.xp,
    isShiny: Boolean(pet.isShiny),
    daysTogether,
    totalCare,
    adventureCount: pet.adventureCount ?? 0,
    mvpCarerName: topCarer?.name,
    mvpCarerCount: topCarer?.count,
    adoptedAt: pet.createdAt,
    graduatedAt: now,
  };

  addGuildPetHallOfFame(pet.guildId, entry);
  removeGuildPet(pet.guildId);

  return { ok: true, entry };
}


const HOMECOMING_CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30分おきに抽選
const HOMECOMING_STAY_DURATION_MS = 2 * 60 * 60 * 1000; // 2時間滞在
const HOMECOMING_VISIT_CHANCE = 0.25; // 25%でサプライズ訪問

export interface PetHomecomingResult {
  justArrived: boolean;
  visiting?: GuildPetHomecomingVisit;
  pet: GuildPetState;
  eventMessage?: string;
}

export function checkPetHomecomingVisit(
  pet: GuildPetState,
  now = Date.now(),
  rng: () => number = Math.random,
): PetHomecomingResult {
  // 既に滞在中なら期限チェック
  if (pet.visitingAlumni) {
    if (now < pet.visitingAlumni.endsAt) {
      return {
        justArrived: false,
        visiting: pet.visitingAlumni,
        pet,
      };
    }
    const cleared: GuildPetState = {
      ...pet,
      visitingAlumni: undefined,
      lastHomecomingCheckAt: now,
    };
    setGuildPet(cleared);
    return { justArrived: false, pet: cleared };
  }

  const hallOfFame = getGuildPetHallOfFame(pet.guildId);
  if (hallOfFame.length === 0) {
    return { justArrived: false, pet };
  }

  // クールダウン中なら抽選しない
  if (
    pet.lastHomecomingCheckAt &&
    now - pet.lastHomecomingCheckAt < HOMECOMING_CHECK_INTERVAL_MS
  ) {
    return { justArrived: false, pet };
  }

  if (rng() >= HOMECOMING_VISIT_CHANCE) {
    const checked: GuildPetState = {
      ...pet,
      lastHomecomingCheckAt: now,
    };
    setGuildPet(checked);
    return { justArrived: false, pet: checked };
  }

  const picked =
    hallOfFame[Math.min(hallOfFame.length - 1, Math.floor(rng() * hallOfFame.length))];
  const visit: GuildPetHomecomingVisit = {
    generation: picked.generation,
    name: picked.name,
    species: picked.species,
    isShiny: picked.isShiny,
    evolutionRoute: picked.evolutionRoute,
    startedAt: now,
    endsAt: now + HOMECOMING_STAY_DURATION_MS,
  };

  const gainedXp = 25;
  const nextXp = pet.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const nextRoute = resolveEvolutionRouteOnLevel(pet, nextLevel);
  const updated: GuildPetState = {
    ...pet,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    happiness: clampStat(pet.happiness + 15),
    visitingAlumni: visit,
    lastHomecomingCheckAt: now,
    lastActionBy: `第${picked.generation}世代 ${picked.name}`,
    lastActionText: `🏡 お里帰り訪問！ (+${gainedXp} XP)`,
    lastActionAt: now,
  };
  setGuildPet(updated);

  const shinyNote = picked.isShiny ? " ✨色違い" : "";
  const endUnix = Math.floor(visit.endsAt / 1000);
  return {
    justArrived: true,
    visiting: visit,
    pet: updated,
    eventMessage: `🏡 **お里帰りサプライズ！！** 殿堂入りの **第${picked.generation}世代 ${picked.stageEmoji} ${picked.name}${shinyNote}** が遊びに来てくれました！（ご機嫌+15 / +${gainedXp} XP・<t:${endUnix}:R> まで滞在）`,
  };
}

