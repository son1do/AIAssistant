import {
  addGuildCoins,
  getChannelWeatherAlert,
  setGuildPet,
} from "../../state.js";
import type {
  GuildPetAdventureCourse,
  GuildPetState,
} from "../../state/types.js";
import {
  fetchAreaWeatherSnapshot,
  findWeatherArea,
  WEATHER_AREAS,
  type AreaWeatherSnapshot,
  type WeatherAreaSpec,
} from "../weatherAlert.js";
import { applyPetDecay, getActiveAdventureBlockReason } from "./care.js";
import {
  clampStat,
  classifyPetWeatherFromCode,
  determinePetPersonality,
  getPetLevelFromXp,
  getPetStageInfo,
  PET_ADVENTURE_COURSES,
  type PetAdventureCourseDef,
  PET_EVOLUTION_ROUTE_INFO,
  PET_PERSONALITY_INFO,
  PET_WEATHER_INFO,
  resolveEvolutionRouteOnLevel,
} from "./constants.js";

const PET_WEATHER_CACHE_MS = 30 * 60 * 1000;

export async function syncGuildPetWeather(
  pet: GuildPetState,
  channelId?: string,
  options?: {
    areaKey?: string;
    force?: boolean;
    now?: number;
    fetcher?: (area: WeatherAreaSpec) => Promise<AreaWeatherSnapshot>;
  },
): Promise<{ pet: GuildPetState; synced: boolean; area?: WeatherAreaSpec }> {
  const now = options?.now ?? Date.now();
  const force = Boolean(options?.force);

  const channelAlert = channelId ? getChannelWeatherAlert(channelId) : undefined;
  const targetAreaKey =
    options?.areaKey ?? pet.weatherAreaKey ?? channelAlert?.areaKey ?? "tokyo";
  const area = findWeatherArea(targetAreaKey) ?? WEATHER_AREAS[3]; // 既定: 東京

  if (
    !force &&
    pet.weatherCondition &&
    pet.weatherAreaKey === area.key &&
    pet.weatherUpdatedAt &&
    now - pet.weatherUpdatedAt < PET_WEATHER_CACHE_MS
  ) {
    return { pet, synced: false, area };
  }

  try {
    const fetchFn = options?.fetcher ?? fetchAreaWeatherSnapshot;
    const snap = await fetchFn(area);
    const condition = classifyPetWeatherFromCode(
      snap.weatherCode,
      snap.currentPrecipitationMm,
    );
    const updated: GuildPetState = {
      ...pet,
      weatherAreaKey: area.key,
      weatherCondition: condition,
      weatherUpdatedAt: now,
    };
    setGuildPet(updated);
    return { pet: updated, synced: true, area };
  } catch {
    return { pet, synced: false, area };
  }
}


export interface PetAdventureStartResult {
  ok: boolean;
  reason?: string;
  alreadyReadyToClaim?: boolean;
  pet?: GuildPetState;
  course?: PetAdventureCourseDef;
}

export function startPetAdventure(
  pet: GuildPetState,
  courseId: GuildPetAdventureCourse,
  userId: string,
  userName: string,
  now = Date.now(),
): PetAdventureStartResult {
  const course = PET_ADVENTURE_COURSES[courseId];
  if (!course) {
    return { ok: false, reason: "指定された冒険コースが見つかりません。" };
  }

  if (pet.activeAdventure) {
    if (now >= pet.activeAdventure.endsAt) {
      return {
        ok: false,
        alreadyReadyToClaim: true,
        reason: "すでに冒険から帰還しています！下の「🎁 帰還を受け取る」ボタンで結果を受け取ってください。",
      };
    }
    const activeCourse = PET_ADVENTURE_COURSES[pet.activeAdventure.course];
    const unixSec = Math.floor(pet.activeAdventure.endsAt / 1000);
    return {
      ok: false,
      reason: `現在 **${activeCourse.emoji} ${activeCourse.name}** へ冒険中です！（帰還予定: <t:${unixSec}:R>）`,
    };
  }

  const decayed = applyPetDecay(pet, now);
  const updated: GuildPetState = {
    ...decayed,
    activeAdventure: {
      course: courseId,
      startedById: userId,
      startedByName: userName,
      startedAt: now,
      endsAt: now + course.durationMs,
    },
    lastActionBy: userName,
    lastActionText: `${course.emoji} ${course.name}へ冒険に出発！`,
    lastActionAt: now,
  };
  setGuildPet(updated);

  return { ok: true, pet: updated, course };
}

export interface PetAdventureClaimResult {
  ok: boolean;
  reason?: string;
  pet?: GuildPetState;
  course?: PetAdventureCourseDef;
  greatSuccess?: boolean;
  gainedXp?: number;
  gainedCoins?: number;
  souvenir?: string;
  episode?: string;
  leveledUp?: boolean;
  evolved?: boolean;
  eventMessage?: string;
}

export function claimPetAdventure(
  pet: GuildPetState,
  claimerId: string,
  claimerName: string,
  now = Date.now(),
  rng: () => number = Math.random,
): PetAdventureClaimResult {
  if (!pet.activeAdventure) {
    return {
      ok: false,
      reason: "現在おさんぽ・冒険には出ていません。`/pet adventure` で出発しましょう！",
    };
  }

  const adv = pet.activeAdventure;
  const course = PET_ADVENTURE_COURSES[adv.course];
  if (now < adv.endsAt) {
    const unixSec = Math.floor(adv.endsAt / 1000);
    return {
      ok: false,
      reason: `まだ **${course.emoji} ${course.name}** を冒険中です！（帰還予定: <t:${unixSec}:R>）`,
    };
  }

  const decayed = applyPetDecay(pet, now);
  const prevLevel = decayed.level;
  const prevStage = getPetStageInfo(decayed.species, prevLevel);

  // 絶好調ボーナス＆晴れの日天気連動ボーナスで大成功確率アップ
  const baseGreatRate =
    decayed.hunger >= 80 && decayed.happiness >= 80 ? 0.35 : 0.2;
  const sunnyBonus = decayed.weatherCondition === "clear" ? 0.25 : 0;
  const greatSuccessRate = Math.min(0.9, baseGreatRate + sunnyBonus);
  const greatSuccess = rng() < greatSuccessRate;
  const mult = greatSuccess ? 1.5 : 1;

  const personality = determinePetPersonality(decayed);
  const gainedXp = Math.round(
    course.baseXp * mult * (personality === "adventurer" ? 1.2 : 1),
  );
  const gainedCoins = Math.round(
    course.baseCoins * mult * (personality === "adventurer" ? 1.15 : 1),
  );
  const souvenir =
    course.souvenirs[
      Math.min(course.souvenirs.length - 1, Math.floor(rng() * course.souvenirs.length))
    ];
  const episode =
    course.episodes[
      Math.min(course.episodes.length - 1, Math.floor(rng() * course.episodes.length))
    ];

  // コイン付与（出発者へ付与、受取人が別人なら受取人にもお礼コイン付与）
  addGuildCoins(
    pet.guildId,
    adv.startedById,
    adv.startedByName,
    gainedCoins,
    now,
  );
  if (claimerId !== adv.startedById) {
    addGuildCoins(
      pet.guildId,
      claimerId,
      claimerName,
      Math.round(gainedCoins * 0.5),
      now,
    );
  }

  const nextXp = decayed.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const nextAdventureCount = (decayed.adventureCount ?? 0) + 1;
  const nextRoute = resolveEvolutionRouteOnLevel(
    { ...decayed, adventureCount: nextAdventureCount },
    nextLevel,
  );
  const nextStage = getPetStageInfo(decayed.species, nextLevel, nextRoute);

  const souvenirs = { ...(decayed.souvenirs ?? {}) };
  souvenirs[souvenir] = (souvenirs[souvenir] ?? 0) + 1;

  const updated: GuildPetState = {
    ...decayed,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    happiness: clampStat(decayed.happiness + 15),
    activeAdventure: undefined,
    souvenirs,
    adventureCount: nextAdventureCount,
    lastActionBy: claimerName,
    lastActionText: `${course.emoji} ${course.name}から帰還 (+${gainedXp} XP / ${souvenir})`,
    lastActionAt: now,
  };
  setGuildPet(updated);

  const leveledUp = nextLevel > prevLevel;
  const evolved = nextStage.stage > prevStage.stage;
  const routeNote =
    evolved && nextStage.stage === 3 && nextRoute
      ? `【${PET_EVOLUTION_ROUTE_INFO[nextRoute].emoji} ${PET_EVOLUTION_ROUTE_INFO[nextRoute].name}】`
      : "";
  const header = greatSuccess
    ? `✨ **大成功！！** ${updated.name} が **${course.emoji} ${course.name}** から大満足で帰還しました！`
    : `🎒 ${updated.name} が **${course.emoji} ${course.name}** から無事帰還しました！`;

  const lines = [
    header,
    `📖 ${episode}`,
    `🎁 **報酬**: **+${gainedXp} XP** / **+${gainedCoins.toLocaleString()} コイン**（${adv.startedByName} へ付与） / お土産 **${souvenir}**`,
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
    pet: updated,
    course,
    greatSuccess,
    gainedXp,
    gainedCoins,
    souvenir,
    episode,
    leveledUp,
    evolved,
    eventMessage: lines.join("\n"),
  };
}

