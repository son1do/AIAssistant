import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { addGuildCoins, setGuildPet } from "../../state.js";
import type { GuildPetState } from "../../state/types.js";
import { applyPetDecay, getActiveAdventureBlockReason } from "./care.js";
import {
  clampStat,
  determinePetPersonality,
  getPetLevelFromXp,
  getPetStageInfo,
  PET_BUTTON_PREFIX,
  PET_EVOLUTION_ROUTE_INFO,
  resolveEvolutionRouteOnLevel,
} from "./constants.js";

export type PetGameMode = "rps" | "treasure";
export type RpsHand = "rock" | "scissors" | "paper";

const PET_GAME_COOLDOWN_MS = 60 * 1000;
const petGameCooldowns = new Map<string, number>();

export function clearPetGameCooldownsForTest(): void {
  petGameCooldowns.clear();
}

const RPS_LABELS: Record<RpsHand, string> = {
  rock: "✊ グー",
  scissors: "✌️ チョキ",
  paper: "🖐️ パー",
};

export interface PetMiniGameResult {
  ok: boolean;
  reason?: string;
  cooldownRemainingSec?: number;
  outcome?: "win" | "draw" | "lose" | "jackpot" | "small";
  gainedXp?: number;
  gainedCoins?: number;
  leveledUp?: boolean;
  evolved?: boolean;
  pet?: GuildPetState;
  eventMessage?: string;
}

export function playPetRpsGame(
  pet: GuildPetState,
  userHand: RpsHand,
  userId: string,
  userName: string,
  now = Date.now(),
  rng: () => number = Math.random,
): PetMiniGameResult {
  const advBlock = getActiveAdventureBlockReason(pet, now);
  if (advBlock) {
    return { ok: false, reason: advBlock };
  }

  const cdKey = `${pet.guildId}:${userId}`;
  const last = petGameCooldowns.get(cdKey) ?? 0;
  const elapsed = now - last;
  if (elapsed < PET_GAME_COOLDOWN_MS) {
    return {
      ok: false,
      cooldownRemainingSec: Math.ceil((PET_GAME_COOLDOWN_MS - elapsed) / 1000),
      reason: `ミニゲームはあと **${Math.ceil((PET_GAME_COOLDOWN_MS - elapsed) / 1000)} 秒** 待ってから遊んでください！`,
    };
  }
  petGameCooldowns.set(cdKey, now);

  const hands: RpsHand[] = ["rock", "scissors", "paper"];
  const petHand = hands[Math.min(2, Math.floor(rng() * 3))];

  let outcome: "win" | "draw" | "lose";
  if (userHand === petHand) {
    outcome = "draw";
  } else if (
    (userHand === "rock" && petHand === "scissors") ||
    (userHand === "scissors" && petHand === "paper") ||
    (userHand === "paper" && petHand === "rock")
  ) {
    outcome = "win";
  } else {
    outcome = "lose";
  }

  const rewards =
    outcome === "win"
      ? { xp: 35, coins: 50, happy: 15, label: "🎉 あなたの勝ち！" }
      : outcome === "draw"
        ? { xp: 15, coins: 20, happy: 8, label: "🤝 あいこ！" }
        : { xp: 10, coins: 10, happy: 5, label: `🐾 ${pet.name} の勝ち！（嬉しそう！）` };

  const decayed = applyPetDecay(pet, now);
  const prevLevel = decayed.level;
  const prevStage = getPetStageInfo(decayed.species, prevLevel);
  const personality = determinePetPersonality(decayed);
  const gainedXp =
    personality === "playful" ? Math.round(rewards.xp * 1.25) : rewards.xp;

  addGuildCoins(pet.guildId, userId, userName, rewards.coins, now);

  const nextXp = decayed.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const nextMiniGameCount = (decayed.miniGameCount ?? 0) + 1;
  const nextRoute = resolveEvolutionRouteOnLevel(
    { ...decayed, miniGameCount: nextMiniGameCount },
    nextLevel,
  );
  const nextStage = getPetStageInfo(decayed.species, nextLevel, nextRoute);

  const updated: GuildPetState = {
    ...decayed,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    miniGameCount: nextMiniGameCount,
    happiness: clampStat(decayed.happiness + rewards.happy),
    lastActionBy: userName,
    lastActionText: `🎲 じゃんけん勝負 (+${gainedXp} XP)`,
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
    `🎲 **じゃんけん結果**: ${userName} ${RPS_LABELS[userHand]} vs ${updated.name} ${RPS_LABELS[petHand]}`,
    `${rewards.label}（**+${gainedXp} XP / +${rewards.coins} コイン**）`,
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
    outcome,
    gainedXp,
    gainedCoins: rewards.coins,
    leveledUp,
    evolved,
    pet: updated,
    eventMessage: lines.join("\n"),
  };
}

export function playPetTreasureGame(
  pet: GuildPetState,
  chosenIndex: number,
  userId: string,
  userName: string,
  now = Date.now(),
  rng: () => number = Math.random,
): PetMiniGameResult {
  const advBlock = getActiveAdventureBlockReason(pet, now);
  if (advBlock) {
    return { ok: false, reason: advBlock };
  }

  const cdKey = `${pet.guildId}:${userId}`;
  const last = petGameCooldowns.get(cdKey) ?? 0;
  const elapsed = now - last;
  if (elapsed < PET_GAME_COOLDOWN_MS) {
    return {
      ok: false,
      cooldownRemainingSec: Math.ceil((PET_GAME_COOLDOWN_MS - elapsed) / 1000),
      reason: `ミニゲームはあと **${Math.ceil((PET_GAME_COOLDOWN_MS - elapsed) / 1000)} 秒** 待ってから遊んでください！`,
    };
  }
  petGameCooldowns.set(cdKey, now);

  const winningIndex = Math.min(2, Math.floor(rng() * 3));
  const isJackpot = chosenIndex === winningIndex;
  const outcome = isJackpot ? "jackpot" : "small";
  const boxNames = ["左の宝箱", "真ん中の宝箱", "右の宝箱"];
  const rewards = isJackpot
    ? { xp: 55, coins: 90, happy: 18, label: "🌟 大当たり！！黄金の宝箱を見つけた！" }
    : {
        xp: 15,
        coins: 20,
        happy: 6,
        label: `🍀 小当たり！（大当たりは **${boxNames[winningIndex]}** でした）`,
      };

  const decayed = applyPetDecay(pet, now);
  const prevLevel = decayed.level;
  const prevStage = getPetStageInfo(decayed.species, prevLevel);
  const personality = determinePetPersonality(decayed);
  const gainedXp =
    personality === "playful" ? Math.round(rewards.xp * 1.25) : rewards.xp;

  addGuildCoins(pet.guildId, userId, userName, rewards.coins, now);

  const nextXp = decayed.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const nextMiniGameCount = (decayed.miniGameCount ?? 0) + 1;
  const nextRoute = resolveEvolutionRouteOnLevel(
    { ...decayed, miniGameCount: nextMiniGameCount },
    nextLevel,
  );
  const nextStage = getPetStageInfo(decayed.species, nextLevel, nextRoute);

  const updated: GuildPetState = {
    ...decayed,
    xp: nextXp,
    level: nextLevel,
    evolutionRoute: nextRoute,
    miniGameCount: nextMiniGameCount,
    happiness: clampStat(decayed.happiness + rewards.happy),
    lastActionBy: userName,
    lastActionText: `🎁 宝探しミニゲーム (+${gainedXp} XP)`,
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
    `🎁 **宝探し結果**: ${userName} さんは **${boxNames[chosenIndex] ?? "宝箱"}** を開けた！`,
    `${rewards.label}（**+${gainedXp} XP / +${rewards.coins} コイン**）`,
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
    outcome,
    gainedXp,
    gainedCoins: rewards.coins,
    leveledUp,
    evolved,
    pet: updated,
    eventMessage: lines.join("\n"),
  };
}

export function buildPetGameComponents(
  mode: PetGameMode,
  ownerUserId: string,
): ActionRowBuilder<ButtonBuilder>[] {
  if (mode === "treasure") {
    return [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${PET_BUTTON_PREFIX}treasure:0:${ownerUserId}`)
          .setLabel("📦 左の宝箱")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`${PET_BUTTON_PREFIX}treasure:1:${ownerUserId}`)
          .setLabel("📦 真ん中の宝箱")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`${PET_BUTTON_PREFIX}treasure:2:${ownerUserId}`)
          .setLabel("📦 右の宝箱")
          .setStyle(ButtonStyle.Primary),
      ),
    ];
  }
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}rps:rock:${ownerUserId}`)
        .setLabel("✊ グー")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}rps:scissors:${ownerUserId}`)
        .setLabel("✌️ チョキ")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}rps:paper:${ownerUserId}`)
        .setLabel("🖐️ パー")
        .setStyle(ButtonStyle.Danger),
    ),
  ];
}


export function clearMinigameCooldownsForTest(): void {
  petGameCooldowns.clear();
}

export function pruneMinigameCooldowns(now = Date.now()): number {
  let removed = 0;
  for (const [key, lastAt] of petGameCooldowns) {
    if (now - lastAt >= PET_GAME_COOLDOWN_MS) {
      petGameCooldowns.delete(key);
      removed++;
    }
  }
  return removed;
}
