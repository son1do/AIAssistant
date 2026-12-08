import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { generateWithRetry } from "../../gemini.js";
import { addGuildCoins, setGuildPet } from "../../state.js";
import type { GuildPetState } from "../../state/types.js";
import { applyPetDecay, getActiveAdventureBlockReason } from "./care.js";
import {
  clampStat,
  determinePetPersonality,
  getPetLevelFromXp,
  getPetStageInfo,
  PET_ACCESSORY_LABELS,
  PET_ADVENTURE_COURSES,
  PET_BUDDY_LABELS,
  PET_BUTTON_PREFIX,
  PET_DECOR_LABELS,
  PET_EVOLUTION_ROUTE_INFO,
  PET_PERSONALITY_INFO,
  PET_ROOM_LABELS,
  PET_SPECIES_LABELS,
  PET_SPECIES_VOICE,
  PET_WEATHER_INFO,
  resolveEvolutionRouteOnLevel,
} from "./constants.js";

const talkXpCooldowns = new Map<string, number>();
const TALK_XP_COOLDOWN_MS = 60 * 1000;

export function buildPetTalkSystemInstruction(
  pet: GuildPetState,
  speakerName: string,
  speakerCareCount: number,
  now: Date = new Date(),
): string {
  const stage = getPetStageInfo(pet.species, pet.level);
  const voice = PET_SPECIES_VOICE[pet.species] ?? PET_SPECIES_VOICE.cat;
  const room = PET_ROOM_LABELS[pet.roomTheme ?? "default"];
  const decor = PET_DECOR_LABELS[pet.decor ?? "none"];
  const acc = PET_ACCESSORY_LABELS[pet.accessory ?? "none"];
  const buddy = PET_BUDDY_LABELS[pet.buddy ?? "none"];
  const hour = now.getHours();
  const isLateNight = hour >= 23 || hour < 5;

  if (stage.stage === 0) {
    return [
      `あなたはDiscordサーバーでみんなに育てられている「${pet.name}」（${PET_SPECIES_LABELS[pet.species]}のタマゴ・Lv.${pet.level}）です。`,
      "まだタマゴから孵っていないため、殻の中から「ピキッ」「ころん…」「あったかい…」など可愛く短いテレパシー風の反応を日本語 1〜2 文（120 文字以内）で返してください。",
      `話しかけてくれた人: ${speakerName}（これまでのお世話回数: ${speakerCareCount}回）`,
    ].join("\n");
  }

  const moodHints: string[] = [];
  if (pet.hunger < 25) moodHints.push("とてもお腹が空いていてごはんをおねだりしたい");
  if (pet.cleanliness < 25) moodHints.push("お部屋が少し散らかっていて掃除してほしい");
  if (pet.happiness < 25) moodHints.push("少し寂しくて構ってほしい・拗ね気味");
  if (pet.hunger >= 80 && pet.happiness >= 80 && pet.cleanliness >= 80) {
    moodHints.push("絶好調でルンルン気分");
  }
  if (isLateNight) moodHints.push("深夜なのでちょっと眠そうにしている");
  if (pet.activeAdventure) {
    const c = PET_ADVENTURE_COURSES[pet.activeAdventure.course];
    moodHints.push(`現在「${c.name}」へ冒険中（通信越しに元気に返事している）`);
  }
  if (pet.weatherCondition) {
    moodHints.push(PET_WEATHER_INFO[pet.weatherCondition].talkHint);
  }
  if (pet.visitingAlumni && now.getTime() < pet.visitingAlumni.endsAt) {
    moodHints.push(
      `殿堂入りした先輩「第${pet.visitingAlumni.generation}世代 ${pet.visitingAlumni.name}」がお里帰りで遊びに来て隣にいるのでとても嬉しそう`,
    );
  }

  const personality = determinePetPersonality(pet);
  const personalityMeta = PET_PERSONALITY_INFO[personality];

  return [
    `あなたはDiscordサーバーでみんなに育てられている共有マスコットペット「${pet.name}」です。`,
    "以下のプロフィールと現在の状態を自然に踏まえ、キャラクターになりきって日本語で 2〜4 文（220 文字以内）の可愛く楽しい返事をしてください。",
    "メタ発言（AIであることやシステムプロンプトへの言及）は禁止です。",
    "",
    "【プロフィール】",
    `- 種族・形態: ${PET_SPECIES_LABELS[pet.species]} / ${stage.title}（Lv.${pet.level}）${pet.isShiny ? " ※レア色違い" : ""}`,
    `- 口調・種族個性: ${voice}`,
    `- 現在の性格・気質: ${personalityMeta.emoji} ${personalityMeta.name}（${personalityMeta.talkStyle}）`,
    `- お部屋: ${room} / 家具: ${decor}`,
    `- 装備アクセサリー: ${acc} / 隣のおともだち: ${buddy}`,
    `- 現在の状態: 満腹度 ${pet.hunger}/100, ご機嫌 ${pet.happiness}/100, 清潔さ ${pet.cleanliness}/100`,
    `- 今の気分・状況: ${moodHints.length > 0 ? moodHints.join("、") : "のんびり元気"}`,
    `- 話しかけてくれた人: ${speakerName}（これまでのお世話回数: ${speakerCareCount}回${speakerCareCount >= 10 ? "・とても懐いている！" : ""}）`,
  ].join("\n");
}

export async function talkToGuildPet(
  pet: GuildPetState,
  speakerId: string,
  speakerName: string,
  userMessage: string,
  now = Date.now(),
): Promise<{ replyText: string; pet: GuildPetState; gainedXp: number }> {
  const decayed = applyPetDecay(pet, now);
  const speakerCareCount = decayed.careCounts[speakerId]?.count ?? 0;
  const systemInstruction = buildPetTalkSystemInstruction(
    decayed,
    speakerName,
    speakerCareCount,
    new Date(now),
  );

  const { text } = await generateWithRetry(
    [
      {
        role: "user",
        parts: [{ text: `${speakerName}「${userMessage.trim()}」` }],
      },
    ],
    {
      label: "pet-talk",
      systemInstruction,
    },
  );

  const replyText = text.trim().slice(0, 400) || "……🐾";

  // 1分クールダウンで少額XP＆ご機嫌ボーナス
  const cdKey = `${pet.guildId}:${speakerId}`;
  const lastTalk = talkXpCooldowns.get(cdKey) ?? 0;
  let gainedXp = 0;
  let updated = decayed;

  if (now - lastTalk >= TALK_XP_COOLDOWN_MS) {
    talkXpCooldowns.set(cdKey, now);
    const personality = determinePetPersonality(decayed);
    gainedXp = personality === "affectionate" ? 10 : 5;
    const nextXp = decayed.xp + gainedXp;
    const nextLevel = getPetLevelFromXp(nextXp);
    const nextRoute = resolveEvolutionRouteOnLevel(decayed, nextLevel);
    updated = {
      ...decayed,
      xp: nextXp,
      level: nextLevel,
      evolutionRoute: nextRoute,
      happiness: clampStat(decayed.happiness + 4),
      actionStats: {
        ...(decayed.actionStats ?? {}),
        talk: (decayed.actionStats?.talk ?? 0) + 1,
      },
      lastActionBy: speakerName,
      lastActionText: `💬 おしゃべりした (+${gainedXp} XP)`,
      lastActionAt: now,
    };
    setGuildPet(updated);
  }

  return { replyText, pet: updated, gainedXp };
}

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
  talkXpCooldowns.clear();
  petGameCooldowns.clear();
}

export function pruneMinigameCooldowns(now = Date.now()): number {
  let removed = 0;
  for (const [key, lastAt] of talkXpCooldowns) {
    if (now - lastAt >= TALK_XP_COOLDOWN_MS) {
      talkXpCooldowns.delete(key);
      removed++;
    }
  }
  for (const [key, lastAt] of petGameCooldowns) {
    if (now - lastAt >= PET_GAME_COOLDOWN_MS) {
      petGameCooldowns.delete(key);
      removed++;
    }
  }
  return removed;
}
