import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyPetDecay,
  buildPetAchievementsEmbed,
  buildPetComponents,
  buildPetCustomizeComponents,
  buildPetEmbed,
  buildPetGalleryEmbed,
  buildPetGameComponents,
  buildPetPersonalityEmbed,
  buildPetTalkSystemInstruction,
  checkAndCelebratePetAnniversary,
  checkPetHomecomingVisit,
  claimDailyPetGift,
  claimPetAdventure,
  classifyPetWeatherFromCode,
  clearPetCooldownsForTest,
  clearPetGameCooldownsForTest,
  createInitialGuildPet,
  determinePetEvolutionRoute,
  determinePetPersonality,
  evaluatePetAchievements,
  getNextEvolutionLevel,
  getPetLevelFromXp,
  getPetStageInfo,
  getXpForPetLevel,
  givePetTreat,
  graduateGuildPet,
  handlePetButton,
  handlePetSelectMenu,
  healGuildPet,
  performPetCareAction,
  playPetRpsGame,
  playPetTreasureGame,
  rememberPetPanelMessage,
  replyOrUpdatePetPanel,
  startPetAdventure,
  syncGuildPetWeather,
} from "../src/discord/petManager.js";
import {
  isPetSleepingTime,
  PET_GIF_HEIGHT,
  PET_GIF_WIDTH,
  PET_IMAGE_HEIGHT,
  PET_IMAGE_WIDTH,
  renderPetCardGif,
  renderPetCardPng,
  resolveEffectiveSeason,
  resolvePetMood,
  resolvePetSpeechBubbleText,
  resolvePetTimeOfDay,
} from "../src/discord/petRenderer.js";
import {
  addGuildCoins,
  clearGuildCoins,
  clearGuildPetHallOfFame,
  getGuildCoinUser,
  getGuildPet,
  getGuildPetHallOfFame,
  removeGuildPet,
  setGuildPet,
} from "../src/state.js";
import type {
  GuildPetAccessory,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetFrame,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
} from "../src/state/types.js";

describe("petManager", () => {
  it("レベル計算と4段階進化テーブルが正しく動作する", () => {
    assert.equal(getPetLevelFromXp(0), 1);
    assert.equal(getPetLevelFromXp(25), 2);
    assert.equal(getPetLevelFromXp(100), 3);

    assert.equal(getPetStageInfo("cat", 1).stage, 0);
    assert.equal(getPetStageInfo("cat", 3).stage, 1);
    assert.equal(getPetStageInfo("cat", 7).stage, 2);
    assert.equal(getPetStageInfo("cat", 15).stage, 3);
    assert.equal(getNextEvolutionLevel("cat", 1), 3);
    assert.equal(getNextEvolutionLevel("cat", 15), null);
  });

  it("時間経過による自然減少とお世話アクション・クールダウン・進化・永続化が正しく動く", () => {
    const guildId = `guild-pet-test-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    clearPetCooldownsForTest();

    try {
      removeGuildPet(guildId);
      const initial = createInitialGuildPet(guildId, "たまごっち", "dragon", t0);
      setGuildPet(initial);
      assert.equal(getGuildPet(guildId)?.name, "たまごっち");

      // 5時間経過: hunger -15, happiness -10, cleanliness -10
      const decayed = applyPetDecay(initial, t0 + 5 * 60 * 60 * 1000);
      assert.equal(decayed.hunger, 65);
      assert.equal(decayed.happiness, 70);
      assert.equal(decayed.cleanliness, 80);

      // 餌やり
      const feedRes = performPetCareAction(
        decayed,
        "feed",
        "u1",
        "Alice",
        t0 + 5 * 60 * 60 * 1000,
      );
      assert.equal(feedRes.ok, true);
      assert.equal(feedRes.pet.hunger, 93);
      assert.equal(feedRes.pet.xp, 15);
      assert.equal(feedRes.pet.careCounts["u1"].count, 1);

      // 同一ユーザー連続お世話はクールダウンで拒否
      const blocked = performPetCareAction(
        feedRes.pet,
        "play",
        "u1",
        "Alice",
        t0 + 5 * 60 * 60 * 1000 + 5_000,
      );
      assert.equal(blocked.ok, false);
      assert.ok((blocked.cooldownRemainingSec ?? 0) > 0);

      // 別ユーザーなら即お世話可能＆Lv.3 到達で進化する
      const almostEvo = { ...feedRes.pet, xp: 90, level: 2 };
      const evoRes = performPetCareAction(
        almostEvo,
        "play",
        "u2",
        "Bob",
        t0 + 5 * 60 * 60 * 1000 + 5_000,
      );
      assert.equal(evoRes.ok, true);
      assert.equal(evoRes.leveledUp, true);
      assert.equal(evoRes.evolved, true);
      assert.equal(evoRes.pet.level, 3);
      assert.ok(evoRes.eventMessage?.includes("進化"));

      const embed = buildPetEmbed(evoRes.pet, evoRes.eventMessage).toJSON();
      assert.ok(embed.title?.includes("たまごっち"));
      for (const f of embed.fields ?? []) {
        assert.ok(f.value.length <= 1024);
      }
      const rows = buildPetComponents(evoRes.pet);
      assert.equal(rows.length, 3);
      assert.equal(rows[0].components.length, 4);
      assert.equal(rows[1].components.length, 5);
      assert.equal(rows[2].components.length, 2);

      assert.equal(removeGuildPet(guildId), true);
      assert.equal(getGuildPet(guildId), undefined);
    } finally {
      removeGuildPet(guildId);
      clearPetCooldownsForTest();
    }
  });

  it("全10種族×4段階進化・5部屋テーマ・4時間帯・5アクセサリー・色違いで有効な512x288 PNGを生成できる", () => {
    const speciesList: GuildPetSpecies[] = [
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
    ];
    const themes: GuildPetRoomTheme[] = [
      "default",
      "tatami",
      "beach",
      "camp",
      "cyber",
    ];
    const accessories: GuildPetAccessory[] = [
      "none",
      "ribbon",
      "tophat",
      "sunglasses",
      "scarf",
      "flower",
    ];
    const times = [
      new Date(2026, 11, 7, 7, 0, 0),  // morning
      new Date(2026, 11, 7, 13, 0, 0), // day
      new Date(2026, 11, 7, 17, 0, 0), // evening
      new Date(2026, 11, 7, 22, 0, 0), // night
    ];
    assert.equal(resolvePetTimeOfDay(times[0]), "morning");
    assert.equal(resolvePetTimeOfDay(times[1]), "day");
    assert.equal(resolvePetTimeOfDay(times[2]), "evening");
    assert.equal(resolvePetTimeOfDay(times[3]), "night");

    const levels = [1, 3, 7, 15];
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    for (let i = 0; i < speciesList.length; i++) {
      const species = speciesList[i];
      for (const level of levels) {
        const pet = {
          ...createInitialGuildPet("g-render", "テスト", species, Date.now(), () => 0.01),
          level,
          roomTheme: themes[i % themes.length],
          accessory: accessories[i % accessories.length],
        };
        assert.equal(pet.isShiny, true);
        const png = renderPetCardPng(pet, "play", times[i % times.length]);
        assert.equal(png.subarray(0, 8).equals(pngSig), true);
        assert.equal(png.readUInt32BE(16), PET_IMAGE_WIDTH);
        assert.equal(png.readUInt32BE(20), PET_IMAGE_HEIGHT);
      }
    }

    const hungryPet = {
      ...createInitialGuildPet("g-mood", "おなか", "cat", Date.now(), () => 0.9),
      level: 5,
      hunger: 10,
    };
    assert.equal(hungryPet.isShiny, false);
    assert.equal(resolvePetMood(hungryPet), "hungry");
    const dirtyPet = {
      ...createInitialGuildPet("g-mood", "よごれ", "dog", Date.now(), () => 0.9),
      level: 5,
      cleanliness: 15,
    };
    assert.equal(resolvePetMood(dirtyPet), "dirty");
    const sulkyPet = {
      ...createInitialGuildPet("g-mood", "すね", "slime", Date.now(), () => 0.9),
      level: 5,
      happiness: 10,
    };
    assert.equal(resolvePetMood(sulkyPet), "sulky");
    assert.equal(renderPetCardPng(hungryPet).subarray(0, 8).equals(pngSig), true);
    assert.equal(renderPetCardPng(dirtyPet).subarray(0, 8).equals(pngSig), true);
    assert.equal(renderPetCardPng(sulkyPet).subarray(0, 8).equals(pngSig), true);
  });

  it("全12アクセサリー・5家具・6季節演出・深夜睡眠ポーズ・泡/ジャンプ演出で有効なPNGを生成できる", () => {
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const allAccessories: GuildPetAccessory[] = [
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
    ];
    const allDecors: GuildPetDecor[] = [
      "arcade",
      "aquarium",
      "bookshelf",
      "plushie",
      "cake",
    ];
    const allSeasons: GuildPetSeason[] = [
      "sakura",
      "rain",
      "autumn",
      "snow",
      "halloween",
      "christmas",
    ];

    assert.equal(resolveEffectiveSeason("auto", new Date(2026, 3, 10)), "sakura");
    assert.equal(resolveEffectiveSeason("auto", new Date(2026, 5, 15)), "rain");
    assert.equal(resolveEffectiveSeason("auto", new Date(2026, 9, 31)), "halloween");
    assert.equal(resolveEffectiveSeason("auto", new Date(2026, 11, 25)), "christmas");
    assert.equal(isPetSleepingTime(new Date(2026, 11, 7, 23, 30)), true);
    assert.equal(isPetSleepingTime(new Date(2026, 11, 7, 14, 0)), false);

    for (let i = 0; i < allAccessories.length; i++) {
      const pet = {
        ...createInitialGuildPet("g-extra", "おしゃれ", "rabbit", Date.now(), () => 0.9),
        level: 8,
        accessory: allAccessories[i],
        decor: allDecors[i % allDecors.length],
        season: allSeasons[i % allSeasons.length],
      };
      const png = renderPetCardPng(pet, i % 2 === 0 ? "clean" : "play", new Date(2026, 11, 7, 14, 0));
      assert.equal(png.subarray(0, 8).equals(pngSig), true);
    }

    // 深夜睡眠ポーズ
    const sleepyPet = {
      ...createInitialGuildPet("g-sleep", "ねむねむ", "cat", Date.now(), () => 0.9),
      level: 5,
      accessory: "crown" as GuildPetAccessory,
    };
    const sleepPng = renderPetCardPng(sleepyPet, undefined, new Date(2026, 11, 7, 1, 0));
    assert.equal(sleepPng.subarray(0, 8).equals(pngSig), true);
  });

  it("全10部屋テーマ・全5おともだちで有効な384x216ループアニメーションGIF89aを生成できる", () => {
    const themes: GuildPetRoomTheme[] = [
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
    ];
    const buddies: GuildPetBuddy[] = [
      "chick",
      "fairy",
      "ghost",
      "drone",
      "butterfly",
    ];

    for (let i = 0; i < themes.length; i++) {
      const pet = {
        ...createInitialGuildPet("g-gif", "あにめ", "fox", Date.now(), () => 0.9),
        level: 10,
        roomTheme: themes[i],
        buddy: buddies[i % buddies.length],
        season: "sakura" as GuildPetSeason,
      };
      const gif = renderPetCardGif(pet, i % 2 === 0 ? "play" : undefined);
      assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(gif.readUInt16LE(6), PET_GIF_WIDTH);
      assert.equal(gif.readUInt16LE(8), PET_GIF_HEIGHT);
      assert.equal(gif[gif.length - 1], 0x3b);
      assert.ok(gif.includes(Buffer.from("NETSCAPE2.0", "ascii")));
    }
  });

  it("コイン連動の高級おやつ(/pet treat)で残高消費・全回復・クールダウン貫通・進化が正しく動く", () => {
    const guildId = `guild-pet-treat-${Date.now()}`;
    try {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      const pet = {
        ...createInitialGuildPet(guildId, "もぐもぐ", "dog", Date.now(), () => 0.9),
        hunger: 10,
        happiness: 20,
        cleanliness: 30,
      };
      setGuildPet(pet);

      // 残高不足は拒否
      const poor = givePetTreat(pet, "steak", "u1", "Alice");
      assert.equal(poor.ok, false);

      // コイン付与後に特上ステーキ (150C, +130 XP -> Lv.3 進化!)
      addGuildCoins(guildId, "u1", "Alice", 1000);
      const res1 = givePetTreat(pet, "steak", "u1", "Alice");
      assert.equal(res1.ok, true);
      assert.equal(res1.remainingCoins, 850);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 850);
      assert.equal(res1.pet?.hunger, 100);
      assert.equal(res1.pet?.xp, 130);
      assert.equal(res1.pet?.level, 3);
      assert.equal(res1.evolved, true);

      // クールダウン貫通で即座に伝説のカリカリ (600C, 全回復, +650 XP)
      const res2 = givePetTreat(res1.pet!, "legend_kibble", "u1", "Alice");
      assert.equal(res2.ok, true);
      assert.equal(res2.remainingCoins, 250);
      assert.equal(res2.pet?.hunger, 100);
      assert.equal(res2.pet?.happiness, 100);
      assert.equal(res2.pet?.cleanliness, 100);
      assert.equal(res2.pet?.xp, 780);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("おさんぽ・冒険派遣(/pet adventure)の出発・進行中ブロック・帰還受取(XP/コイン/お土産)が正しく動く", () => {
    const guildId = `guild-pet-adv-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      const pet = createInitialGuildPet(guildId, "ぼうけん", "owl", t0, () => 0.9);
      setGuildPet(pet);

      // 近所の公園(15分)へ出発
      const start = startPetAdventure(pet, "park", "u1", "Alice", t0);
      assert.equal(start.ok, true);
      assert.ok(start.pet?.activeAdventure);
      assert.equal(start.pet?.activeAdventure?.endsAt, t0 + 15 * 60 * 1000);

      // 冒険中の再出発・早すぎる受取はブロック
      const dupStart = startPetAdventure(start.pet!, "forest", "u2", "Bob", t0 + 60_000);
      assert.equal(dupStart.ok, false);
      const earlyClaim = claimPetAdventure(start.pet!, "u1", "Alice", t0 + 60_000);
      assert.equal(earlyClaim.ok, false);

      // 15分経過後の帰還受取（大成功 rng=0 -> 1.5倍: +60 XP, +90 コイン）
      const claim = claimPetAdventure(
        start.pet!,
        "u1",
        "Alice",
        t0 + 15 * 60 * 1000,
        () => 0,
      );
      assert.equal(claim.ok, true);
      assert.equal(claim.greatSuccess, true);
      assert.equal(claim.gainedXp, 60);
      assert.equal(claim.gainedCoins, 90);
      assert.ok(claim.souvenir);
      assert.equal(claim.pet?.activeAdventure, undefined);
      assert.equal(claim.pet?.adventureCount, 1);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 90);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("成長アルバム＆全10種のサーバー実績バッジ(/pet achievements)を正しく判定・構築できる", () => {
    const base = createInitialGuildPet("g-ach", "レジェンド", "dragon", 1_700_000_000_000, () => 0.01);
    const initialAch = evaluatePetAchievements(base);
    assert.equal(initialAch.length, 10);
    assert.equal(initialAch.find((a) => a.id === "shiny")?.unlocked, true);
    assert.equal(initialAch.find((a) => a.id === "hatch")?.unlocked, false);

    const maxed = {
      ...base,
      level: 15,
      xp: 5000,
      careCounts: {
        u1: { name: "Alice", count: 80 },
        u2: { name: "Bob", count: 25 },
      },
      unlockedRooms: ["default", "tatami", "space"] as GuildPetRoomTheme[],
      unlockedAccessories: ["ribbon", "crown", "cape"] as GuildPetAccessory[],
      adventureCount: 6,
      treatCount: 4,
      souvenirs: { "🌟 星のかけら": 2, "🍀 四つ葉のクローバー": 1 },
    };
    const allAch = evaluatePetAchievements(maxed);
    assert.ok(allAch.every((a) => a.unlocked));

    const embed = buildPetAchievementsEmbed(maxed, 1_700_000_000_000 + 5 * 86400 * 1000).toJSON();
    assert.ok(embed.title?.includes("レジェンド"));
    assert.ok(embed.description?.includes("10 / 10"));
    for (const f of embed.fields ?? []) {
      assert.ok(f.value.length <= 1024, `field ${f.name} exceeded 1024 chars`);
    }
  });

  it("ペットとおしゃべり(/pet talk)のシステムプロンプトがタマゴ期・種族口調・状態・お部屋を反映する", () => {
    const egg = createInitialGuildPet("g-talk", "たまごん", "cat", Date.now(), () => 0.9);
    const eggPrompt = buildPetTalkSystemInstruction(egg, "Alice", 2);
    assert.ok(eggPrompt.includes("たまごん"));
    assert.ok(eggPrompt.includes("タマゴ"));

    const grown = {
      ...egg,
      species: "robot" as GuildPetSpecies,
      level: 8,
      hunger: 15,
      roomTheme: "space" as GuildPetRoomTheme,
      buddy: "drone" as GuildPetBuddy,
    };
    const robotPrompt = buildPetTalkSystemInstruction(
      grown,
      "Alice",
      15,
      new Date(2026, 11, 7, 23, 30),
    );
    assert.ok(robotPrompt.includes("ピピッ"));
    assert.ok(robotPrompt.includes("お腹が空いて"));
    assert.ok(robotPrompt.includes("宇宙ステーション"));
    assert.ok(robotPrompt.includes("ミニドローン"));
    assert.ok(robotPrompt.includes("眠そう"));
    assert.ok(robotPrompt.includes("とても懐いている"));
  });

  it("ミニゲーム(/pet game じゃんけん・宝探し)で勝敗判定・XP/コイン付与・クールダウンが正しく動く", () => {
    const guildId = `guild-pet-game-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    clearPetGameCooldownsForTest();

    try {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      const pet = createInitialGuildPet(guildId, "あそぼ", "penguin", t0, () => 0.9);
      setGuildPet(pet);

      // じゃんけん: rng=0.4 -> petHand="scissors", user="rock" => 勝ち (+35 XP, +50C)
      const rps = playPetRpsGame(pet, "rock", "u1", "Alice", t0, () => 0.4);
      assert.equal(rps.ok, true);
      assert.equal(rps.outcome, "win");
      assert.equal(rps.gainedXp, 35);
      assert.equal(rps.gainedCoins, 50);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 50);

      // クールダウン中の連打は拒否
      const blocked = playPetTreasureGame(rps.pet!, 0, "u1", "Alice", t0 + 10_000, () => 0);
      assert.equal(blocked.ok, false);

      // 60秒経過後に宝探し: rng=0 -> winningIndex=0, chosen=0 => 大当たり (+55 XP, +90C)
      const tr = playPetTreasureGame(rps.pet!, 0, "u1", "Alice", t0 + 61_000, () => 0);
      assert.equal(tr.ok, true);
      assert.equal(tr.outcome, "jackpot");
      assert.equal(tr.gainedXp, 55);
      assert.equal(tr.gainedCoins, 90);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 140);

      assert.equal(buildPetGameComponents("rps", "u1")[0].components.length, 3);
      assert.equal(buildPetGameComponents("treasure", "u1")[0].components.length, 3);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
      clearPetGameCooldownsForTest();
    }
  });

  it("殿堂入り(/pet graduate)と歴代ギャラリー(/pet gallery)が世代連番で正しく動く", () => {
    const guildId = `guild-pet-grad-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      removeGuildPet(guildId);
      clearGuildPetHallOfFame(guildId);

      const young = {
        ...createInitialGuildPet(guildId, "ちゃしろ", "cat", t0, () => 0.01),
        level: 10,
      };
      setGuildPet(young);

      // Lv.15未満は卒業不可
      const tooEarly = graduateGuildPet(young, t0 + 86400 * 1000);
      assert.equal(tooEarly.ok, false);

      // Lv.15到達で第1世代として殿堂入り
      const mastered = {
        ...young,
        level: 15,
        xp: 5000,
        careCounts: { u1: { name: "Alice", count: 42 } },
        adventureCount: 5,
      };
      setGuildPet(mastered);

      const grad = graduateGuildPet(mastered, t0 + 10 * 86400 * 1000);
      assert.equal(grad.ok, true);
      assert.equal(grad.entry?.generation, 1);
      assert.equal(grad.entry?.isShiny, true);
      assert.equal(grad.entry?.mvpCarerName, "Alice");
      assert.equal(grad.entry?.daysTogether, 11);
      assert.equal(getGuildPet(guildId), undefined);
      assert.equal(getGuildPetHallOfFame(guildId).length, 1);

      const galleryEmbed = buildPetGalleryEmbed("テストサーバー", guildId).toJSON();
      assert.ok(galleryEmbed.title?.includes("全 1 世代"));
      assert.ok(galleryEmbed.description?.includes("ちゃしろ"));
      assert.ok(galleryEmbed.description?.includes("Alice"));
    } finally {
      removeGuildPet(guildId);
      clearGuildPetHallOfFame(guildId);
    }
  });

  it("毎日お返しギフト(/pet gift)でコンディション連動コイン・お土産・同日重複拒否・翌日再受取が動く", () => {
    const guildId = `guild-pet-gift-${Date.now()}`;
    const day1 = new Date(2026, 11, 7, 12, 0, 0);
    const day2 = new Date(2026, 11, 8, 12, 0, 0);

    try {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      // 絶好調ペット（全80以上）
      const ecstatic = {
        ...createInitialGuildPet(guildId, "ぎふと", "rabbit", day1.getTime(), () => 0.9),
        hunger: 95,
        happiness: 95,
        cleanliness: 95,
      };
      setGuildPet(ecstatic);

      const g1 = claimDailyPetGift(ecstatic, "u1", "Alice", day1, () => 0);
      assert.equal(g1.ok, true);
      assert.equal(g1.tier, "ecstatic");
      assert.ok((g1.gainedCoins ?? 0) >= 120);
      assert.ok(g1.souvenir);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, g1.gainedCoins);

      // 同日2回目は拒否
      const dup = claimDailyPetGift(g1.pet!, "u1", "Alice", day1, () => 0);
      assert.equal(dup.ok, false);
      assert.equal(dup.alreadyClaimed, true);

      // 翌日は再受取可能
      const g2 = claimDailyPetGift(g1.pet!, "u1", "Alice", day2, () => 0.99);
      assert.equal(g2.ok, true);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("毛色チェンジ(/pet color)の全7種カスタムカラーで有効なGIF89aとPNGを生成できる", () => {
    const variants: GuildPetColorVariant[] = [
      "sakura",
      "mint",
      "midnight",
      "lemon",
      "lavender",
      "crimson",
      "snow",
    ];
    for (const colorVariant of variants) {
      const pet = {
        ...createInitialGuildPet("g-color", "からふる", "cat", Date.now(), () => 0.9),
        level: 7,
        colorVariant,
      };
      const gif = renderPetCardGif(pet);
      assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(gif[gif.length - 1], 0x3b);
    }

    const frames: GuildPetFrame[] = ["handheld", "polaroid", "gold", "neon"];
    for (const frame of frames) {
      const pet = {
        ...createInitialGuildPet("g-frame", "がくぶち", "dog", Date.now(), () => 0.9),
        level: 8,
        frame,
      };
      const gif = renderPetCardGif(pet);
      assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(gif[gif.length - 1], 0x3b);
    }
  });

  it("記念日オートお祝い(7日/30日/100日/1周年)がクラッカー演出・全回復・ボーナス配布＆重複防止で動く", () => {
    const guildId = `guild-pet-anniv-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      const pet = {
        ...createInitialGuildPet(guildId, "いわい", "cat", t0, () => 0.9),
        hunger: 30,
        happiness: 40,
        cleanliness: 50,
        careCounts: { u1: { name: "Alice", count: 12 } },
      };
      setGuildPet(pet);

      // 3日目はまだお祝いなし
      const day3 = checkAndCelebratePetAnniversary(
        pet,
        "u1",
        "Alice",
        t0 + 2 * 86400 * 1000,
      );
      assert.equal(day3.celebrated, false);

      // 7日目（1週間記念）で自動発動！
      const day7 = checkAndCelebratePetAnniversary(
        pet,
        "u1",
        "Alice",
        t0 + 6 * 86400 * 1000,
      );
      assert.equal(day7.celebrated, true);
      assert.equal(day7.milestone?.days, 7);
      assert.equal(day7.pet.hunger, 100);
      assert.equal(day7.pet.happiness, 100);
      assert.equal(day7.pet.cleanliness, 100);
      assert.equal(day7.pet.xp, 100);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 150);

      // 同日再チェックでは重複発動しない
      const dup = checkAndCelebratePetAnniversary(
        day7.pet,
        "u1",
        "Alice",
        t0 + 6 * 86400 * 1000 + 1000,
      );
      assert.equal(dup.celebrated, false);

      // celebrate 演出 GIF 生成確認
      const gif = renderPetCardGif(day7.pet, "celebrate");
      assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(gif[gif.length - 1], 0x3b);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("長時間放置による風邪発症・マスク&体温計GIF描画・/pet heal での看病回復(+80 XP / +50C)が動く", () => {
    const guildId = `guild-pet-sick-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      const pet = {
        ...createInitialGuildPet(guildId, "かぜひき", "cat", t0, () => 0.9),
        level: 5,
        hunger: 25,
        happiness: 25,
        cleanliness: 25,
      };
      setGuildPet(pet);

      // 健康時のお薬は拒否
      const notSick = healGuildPet(pet, "u1", "Alice", t0);
      assert.equal(notSick.ok, false);

      // 6時間放置でコンディション低下＆風邪発症
      const decayed = applyPetDecay(pet, t0 + 6 * 60 * 60 * 1000, () => 0);
      assert.equal(decayed.isSick, true);

      // マスク＋冷えピタ＋体温計GIF生成（風邪時は3行目に「💊 お薬をあげる」ボタンが出現）
      const sickGif = renderPetCardGif(decayed);
      assert.equal(sickGif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(buildPetComponents(decayed)[2].components.length, 3);

      // /pet heal で回復＆報酬獲得
      const healed = healGuildPet(decayed, "u1", "Alice", t0 + 6 * 60 * 60 * 1000);
      assert.equal(healed.ok, true);
      assert.equal(healed.pet?.isSick, false);
      assert.equal(healed.gainedXp, 80);
      assert.equal(healed.gainedCoins, 50);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 50);
      assert.ok((healed.pet?.hunger ?? 0) >= 65);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("冒険中は餌やり・遊ぶ・お掃除・おやつ・毎日ギフト・ミニゲーム・お薬がブロックされボタンも無効化される", () => {
    const guildId = `guild-pet-adv-block-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      clearPetCooldownsForTest();
      clearPetGameCooldownsForTest();
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
      addGuildCoins(guildId, "u1", "Alice", 500, t0);

      const pet = {
        ...createInitialGuildPet(guildId, "ぼうけんまる", "dog", t0, () => 0.9),
        isSick: true,
      };
      setGuildPet(pet);

      const started = startPetAdventure(pet, "park", "u1", "Alice", t0);
      assert.equal(started.ok, true);
      const advPet = started.pet!;

      // 冒険中（帰還前）は全お世話・おやつ・ギフト・ミニゲーム・お薬が拒否される
      const feedRes = performPetCareAction(advPet, "feed", "u1", "Alice", t0 + 1000);
      assert.equal(feedRes.ok, false);
      assert.match(feedRes.reason ?? "", /冒険中/);

      const playRes = performPetCareAction(advPet, "play", "u1", "Alice", t0 + 1000);
      assert.equal(playRes.ok, false);

      const cleanRes = performPetCareAction(advPet, "clean", "u1", "Alice", t0 + 1000);
      assert.equal(cleanRes.ok, false);

      const treatRes = givePetTreat(advPet, "snack", "u1", "Alice", t0 + 1000);
      assert.equal(treatRes.ok, false);
      assert.match(treatRes.reason ?? "", /冒険中/);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 500);

      const giftRes = claimDailyPetGift(advPet, "u1", "Alice", new Date(t0 + 1000));
      assert.equal(giftRes.ok, false);
      assert.match(giftRes.reason ?? "", /冒険中/);

      const rpsRes = playPetRpsGame(advPet, "rock", "u1", "Alice", t0 + 1000);
      assert.equal(rpsRes.ok, false);
      assert.match(rpsRes.reason ?? "", /冒険中/);

      const treasureRes = playPetTreasureGame(advPet, 0, "u1", "Alice", t0 + 1000);
      assert.equal(treasureRes.ok, false);
      assert.match(treasureRes.reason ?? "", /冒険中/);

      const healRes = healGuildPet(advPet, "u1", "Alice", t0 + 1000);
      assert.equal(healRes.ok, false);
      assert.match(healRes.reason ?? "", /冒険中/);

      // 帰還時間経過後でも帰還受取前はブロックされ、受取を促すメッセージになる
      const afterReturn = advPet.activeAdventure!.endsAt + 1000;
      const waitingRes = performPetCareAction(advPet, "feed", "u1", "Alice", afterReturn);
      assert.equal(waitingRes.ok, false);
      assert.match(waitingRes.reason ?? "", /帰還済み/);

      // buildPetComponents で餌やり・遊ぶ・お掃除・毎日ギフト・ミニゲーム・お薬が無効化される
      const rows = buildPetComponents(advPet);
      const allButtons = rows.flatMap((r) => r.components.map((c) => c.toJSON()));
      const byId = (suffix: string) =>
        allButtons.find((b) => "custom_id" in b && b.custom_id === `pet:${suffix}`);
      assert.equal(byId("feed")?.disabled, true);
      assert.equal(byId("play")?.disabled, true);
      assert.equal(byId("clean")?.disabled, true);
      assert.equal(byId("gift")?.disabled, true);
      assert.equal(byId("game")?.disabled, true);
      assert.equal(byId("heal")?.disabled, true);
      assert.equal(Boolean(byId("refresh")?.disabled), false);

      // 帰還受取後は再びお世話できる
      const claimed = claimPetAdventure(advPet, "u1", "Alice", afterReturn, () => 0.5);
      assert.equal(claimed.ok, true);
      const afterCare = performPetCareAction(
        claimed.pet!,
        "feed",
        "u1",
        "Alice",
        afterReturn + 1000,
      );
      assert.equal(afterCare.ok, true);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("おともだち・装備・毛色変更などの replyOrUpdatePetPanel は既存のペットメッセージを上書き更新し、未記録時は新規送信して記録する", async () => {
    const guildId = `guild-pet-panel-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      removeGuildPet(guildId);
      const pet = createInitialGuildPet(guildId, "きせかえまる", "cat", t0, () => 0.9);
      setGuildPet(pet);

      // 1) まだ既存メッセージがない場合は新規返信して panelChannelId / panelMessageId を記録
      let firstReplyPayload: Record<string, unknown> | null = null;
      const mockFirstInteraction = {
        client: { channels: { fetch: async () => null } },
        reply: async (p: Record<string, unknown>) => {
          firstReplyPayload = p;
        },
        fetchReply: async () => ({ channelId: "ch-100", id: "msg-200" }),
      } as unknown as Parameters<typeof replyOrUpdatePetPanel>[0];

      const firstRes = await replyOrUpdatePetPanel(
        mockFirstInteraction,
        pet,
        "🤝 おともだち変更",
      );
      assert.equal(firstRes.updatedExisting, false);
      assert.equal(firstRes.pet.panelChannelId, "ch-100");
      assert.equal(firstRes.pet.panelMessageId, "msg-200");
      assert.ok(Array.isArray(firstReplyPayload?.embeds));

      // 2) 既存メッセージがある場合は既存メッセージを edit して Ephemeral 通知のみ返す
      let editedPayload: Record<string, unknown> | null = null;
      let secondReplyPayload: Record<string, unknown> | null = null;
      const updatedPet = rememberPetPanelMessage(
        { ...firstRes.pet, buddy: "chick", colorVariant: "sakura" },
        "ch-100",
        "msg-200",
      );
      const mockSecondInteraction = {
        client: {
          channels: {
            fetch: async (cid: string) =>
              cid === "ch-100"
                ? {
                    isTextBased: () => true,
                    messages: {
                      fetch: async (mid: string) =>
                        mid === "msg-200"
                          ? {
                              edit: async (p: Record<string, unknown>) => {
                                editedPayload = p;
                              },
                            }
                          : null,
                    },
                  }
                : null,
          },
        },
        reply: async (p: Record<string, unknown>) => {
          secondReplyPayload = p;
        },
        fetchReply: async () => ({ channelId: "ch-100", id: "msg-999" }),
      } as unknown as Parameters<typeof replyOrUpdatePetPanel>[0];

      const secondRes = await replyOrUpdatePetPanel(
        mockSecondInteraction,
        updatedPet,
        "🎨 毛色変更",
      );
      assert.equal(secondRes.updatedExisting, true);
      assert.ok(Array.isArray(editedPayload?.embeds));
      assert.deepEqual(editedPayload?.attachments, []);
      assert.match(String(secondReplyPayload?.content ?? ""), /既存のペット画面を更新しました/);

      // 3) 既存メッセージが削除されていて fetch 失敗時は新規返信へフォールバック＆ID更新
      const mockFallbackInteraction = {
        client: {
          channels: {
            fetch: async () => ({
              isTextBased: () => true,
              messages: {
                fetch: async () => {
                  throw new Error("Unknown Message");
                },
              },
            }),
          },
        },
        reply: async () => {},
        fetchReply: async () => ({ channelId: "ch-100", id: "msg-300" }),
      } as unknown as Parameters<typeof replyOrUpdatePetPanel>[0];

      const fallbackRes = await replyOrUpdatePetPanel(
        mockFallbackInteraction,
        updatedPet,
        "✨ 装備変更",
      );
      assert.equal(fallbackRes.updatedExisting, false);
      assert.equal(fallbackRes.pet.panelMessageId, "msg-300");
    } finally {
      removeGuildPet(guildId);
    }
  });

  it("Lv.15 分岐進化（太陽・月・伝説ルート）が育成傾向に応じて確定し、称号・Embed・殿堂入り・オーラGIFに反映される", () => {
    const guildId = `guild-pet-route-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      clearPetCooldownsForTest();
      clearPetGameCooldownsForTest();
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
      clearGuildPetHallOfFame(guildId);

      const base = createInitialGuildPet(guildId, "ルーター", "cat", t0, () => 0.9);
      const nearLv15Xp = getXpForPetLevel(15) - 10;

      // 1) お世話中心 -> 太陽ルート (sun)
      const sunCandidate = {
        ...base,
        xp: nearLv15Xp,
        level: 14,
        careCounts: { u1: { name: "Alice", count: 12 } },
      };
      assert.equal(determinePetEvolutionRoute(sunCandidate), "sun");
      const sunEvo = performPetCareAction(sunCandidate, "feed", "u1", "Alice", t0);
      assert.equal(sunEvo.ok, true);
      assert.equal(sunEvo.evolved, true);
      assert.equal(sunEvo.pet.evolutionRoute, "sun");
      assert.match(sunEvo.eventMessage ?? "", /太陽ルート/);
      assert.match(getPetStageInfo("cat", 15, "sun").title, /^陽光の/);

      // 2) ミニゲーム中心 -> 月ルート (moon)
      clearPetGameCooldownsForTest();
      const moonCandidate = {
        ...base,
        xp: nearLv15Xp,
        level: 14,
        careCounts: { u1: { name: "Alice", count: 2 } },
        miniGameCount: 5,
      };
      assert.equal(determinePetEvolutionRoute(moonCandidate), "moon");
      const moonEvo = playPetRpsGame(moonCandidate, "rock", "u1", "Alice", t0, () => 0.5);
      assert.equal(moonEvo.ok, true);
      assert.equal(moonEvo.pet?.evolutionRoute, "moon");
      assert.equal(moonEvo.pet?.miniGameCount, 6);
      assert.match(moonEvo.eventMessage ?? "", /月ルート/);
      assert.match(getPetStageInfo("cat", 15, "moon").title, /^蒼月の/);

      // 3) 冒険中心 -> 伝説ルート (legend)
      const legendCandidate = {
        ...base,
        xp: nearLv15Xp,
        level: 14,
        careCounts: { u1: { name: "Alice", count: 3 } },
        adventureCount: 5,
      };
      assert.equal(determinePetEvolutionRoute(legendCandidate), "legend");
      assert.match(getPetStageInfo("cat", 15, "legend").title, /^天翔る/);

      // 4) お世話・冒険・ミニゲームの万能バランス育成でも伝説ルート (legend)
      const balancedCandidate = {
        ...base,
        careCounts: { u1: { name: "Alice", count: 8 } },
        adventureCount: 2,
        miniGameCount: 3,
      };
      assert.equal(determinePetEvolutionRoute(balancedCandidate), "legend");

      // 5) 3ルートそれぞれのオーラ付き GIF & Embed & 殿堂入り記録を確認
      for (const route of ["sun", "moon", "legend"] as const) {
        const evolvedPet = {
          ...base,
          xp: getXpForPetLevel(15),
          level: 15,
          evolutionRoute: route,
        };
        const gif = renderPetCardGif(evolvedPet);
        assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
        assert.equal(gif[gif.length - 1], 0x3b);
        const embedJson = buildPetEmbed(evolvedPet).toJSON();
        assert.match(embedJson.title ?? "", /太陽ルート|月ルート|伝説ルート/);
      }

      // Lv.14 時点では進化傾向予測が Embed に表示される
      const preEmbed = buildPetEmbed(moonCandidate).toJSON();
      assert.match(preEmbed.description ?? "", /Lv\.15 進化傾向/);

      // 殿堂入りにも evolutionRoute が記録される
      setGuildPet(sunEvo.pet);
      const grad = graduateGuildPet(sunEvo.pet, t0 + 1000);
      assert.equal(grad.ok, true);
      assert.equal(grad.entry?.evolutionRoute, "sun");
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
      clearGuildPetHallOfFame(guildId);
    }
  });

  it("お世話傾向から性格・気質（くいしんぼう/やんちゃ/きれい好き/ぼうけんか/あまえんぼう）が自動変化し、得意ボーナス・AI口調・Embedに反映される", () => {
    const guildId = `guild-pet-personality-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      clearPetCooldownsForTest();
      clearPetGameCooldownsForTest();
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      const base = {
        ...createInitialGuildPet(guildId, "こせいまる", "cat", t0, () => 0.9),
        level: 5,
        hunger: 40,
        happiness: 40,
        cleanliness: 40,
      };
      // 初期状態は balanced（のんびり屋）
      assert.equal(determinePetPersonality(base), "balanced");

      // 餌やり・おやつ多め -> gourmet（くいしんぼう）＆ 餌やりボーナス（満腹+36・XP+19）
      const gourmetPet = { ...base, actionStats: { feed: 4 } };
      assert.equal(determinePetPersonality(gourmetPet), "gourmet");
      const feedRes = performPetCareAction(gourmetPet, "feed", "u1", "Alice", t0);
      assert.equal(feedRes.ok, true);
      assert.equal(feedRes.pet.hunger, 40 + 28 + 8);
      assert.equal(feedRes.pet.xp, Math.round(15 * 1.25));
      assert.match(feedRes.eventMessage ?? "", /くいしんぼうボーナス/);

      // 遊び・ミニゲーム多め -> playful（やんちゃ）＆ ミニゲーム XP+25%
      const playfulPet = { ...base, actionStats: { play: 2 }, miniGameCount: 3 };
      assert.equal(determinePetPersonality(playfulPet), "playful");
      const rpsRes = playPetRpsGame(playfulPet, "rock", "u1", "Alice", t0, () => 0.5); // win (rock vs scissors): base 35 -> 44
      assert.equal(rpsRes.ok, true);
      assert.equal(rpsRes.gainedXp, Math.round(35 * 1.25));

      // お掃除多め -> neat（きれい好き）
      const neatPet = { ...base, actionStats: { clean: 4 } };
      assert.equal(determinePetPersonality(neatPet), "neat");

      // 冒険多め -> adventurer（ぼうけんか）
      const advPet = { ...base, adventureCount: 3 };
      assert.equal(determinePetPersonality(advPet), "adventurer");

      // ギフト・おしゃべり多め -> affectionate（あまえんぼう）
      const affPet = { ...base, actionStats: { gift: 2, talk: 2 } };
      assert.equal(determinePetPersonality(affPet), "affectionate");

      // AIおしゃべりシステムプロンプトと /pet personality Embed に性格が反映される
      const sysPrompt = buildPetTalkSystemInstruction(gourmetPet, "Alice", 5);
      assert.match(sysPrompt, /くいしんぼう/);

      const personalityEmbed = buildPetPersonalityEmbed(gourmetPet).toJSON();
      assert.match(personalityEmbed.title ?? "", /くいしんぼう/);
      assert.ok((personalityEmbed.fields?.length ?? 0) >= 1);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("天気連動イベント（雨:カッパ&室内ボーナス / 晴れ:冒険大成功UP / 雪:雪だるま出現）が正しく動く", async () => {
    const guildId = `guild-pet-weather-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      clearPetCooldownsForTest();
      removeGuildPet(guildId);
      clearGuildCoins(guildId);

      // 天気コード分類
      assert.equal(classifyPetWeatherFromCode(0), "clear");
      assert.equal(classifyPetWeatherFromCode(3), "cloudy");
      assert.equal(classifyPetWeatherFromCode(63), "rain");
      assert.equal(classifyPetWeatherFromCode(73), "snow");

      const base = {
        ...createInitialGuildPet(guildId, "てるてる", "cat", t0, () => 0.9),
        level: 5,
        hunger: 50,
        happiness: 50,
        cleanliness: 50,
      };
      setGuildPet(base);

      // 1) 雨の日同期 -> カッパGIF描画 & 室内お世話ボーナス (XP+25%, ご機嫌+5追加)
      const rainSynced = await syncGuildPetWeather(base, undefined, {
        areaKey: "tokyo",
        force: true,
        now: t0,
        fetcher: async (area) => ({
          area,
          weatherCode: 63,
          currentPrecipitationMm: 2.4,
          weatherLabel: "🌧️ 雨",
          rainSummary: { shouldAlert: true, maxProbability: 90, maxPrecipitationMm: 3 },
          dailyUmbrella: { needLevel: "required", label: "傘必須", maxProbability: 90, slots: [] },
          activeWarnings: [],
        }),
      });
      assert.equal(rainSynced.synced, true);
      assert.equal(rainSynced.pet.weatherCondition, "rain");

      const rainCare = performPetCareAction(rainSynced.pet, "feed", "u1", "Alice", t0);
      assert.equal(rainCare.ok, true);
      assert.equal(rainCare.pet.xp, Math.round(15 * 1.25));
      assert.equal(rainCare.pet.happiness, 50 + 5 + 5);
      assert.match(rainCare.eventMessage ?? "", /雨の日室内ボーナス/);

      // 30分以内の再同期はキャッシュヒットでスキップ
      const cached = await syncGuildPetWeather(rainSynced.pet, undefined, {
        areaKey: "tokyo",
        now: t0 + 5 * 60 * 1000,
        fetcher: async () => {
          throw new Error("should not be called");
        },
      });
      assert.equal(cached.synced, false);

      // 2) 晴れの日 -> 冒険大成功確率 +25% (通常 0.20 -> 0.45 なので rng=0.35 で大成功になる)
      const sunnyPet = { ...base, weatherCondition: "clear" as const, weatherAreaKey: "osaka" };
      const advStart = startPetAdventure(sunnyPet, "park", "u1", "Alice", t0);
      assert.equal(advStart.ok, true);
      const advClaim = claimPetAdventure(
        advStart.pet!,
        "u1",
        "Alice",
        advStart.pet!.activeAdventure!.endsAt + 1000,
        () => 0.35,
      );
      assert.equal(advClaim.ok, true);
      assert.equal(advClaim.greatSuccess, true);

      // 3) 雪の日 -> 雪だるま付き GIF 描画 & Embed・AI口調反映
      const snowPet = { ...base, weatherCondition: "snow" as const, weatherAreaKey: "sapporo" };
      for (const wp of [rainSynced.pet, sunnyPet, snowPet]) {
        const gif = renderPetCardGif(wp);
        assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
        assert.equal(gif[gif.length - 1], 0x3b);
      }
      const snowEmbed = buildPetEmbed(snowPet).toJSON();
      assert.match(snowEmbed.description ?? "", /雪だるま/);
      const rainTalk = buildPetTalkSystemInstruction(rainSynced.pet, "Alice", 5);
      assert.match(rainTalk, /カッパ/);
    } finally {
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
    }
  });

  it("殿堂入り卒業生のお里帰りサプライズ訪問・2匹並びGIF・AI口調反映・2時間後の帰宅クリアが正しく動く", () => {
    const guildId = `guild-pet-homecoming-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    try {
      removeGuildPet(guildId);
      clearGuildPetHallOfFame(guildId);

      // 1) 初代を殿堂入りさせる
      const gen1 = {
        ...createInitialGuildPet(guildId, "しょだいまる", "dragon", t0 - 10 * 86400 * 1000, () => 0.01),
        xp: getXpForPetLevel(15),
        level: 15,
        evolutionRoute: "legend" as const,
      };
      setGuildPet(gen1);
      const grad = graduateGuildPet(gen1, t0 - 86400 * 1000);
      assert.equal(grad.ok, true);

      // 2) 2代目をお迎え
      const gen2 = {
        ...createInitialGuildPet(guildId, "にだいめ", "cat", t0, () => 0.9),
        xp: getXpForPetLevel(4),
        level: 4,
        happiness: 60,
      };
      setGuildPet(gen2);

      // 抽選外れ (rng=0.9) -> 訪問しない
      const miss = checkPetHomecomingVisit(gen2, t0, () => 0.9);
      assert.equal(miss.justArrived, false);
      assert.equal(miss.visiting, undefined);

      // 30分後に抽選当たり (rng=0.1) -> 初代がお里帰り訪問！
      const tVisit = t0 + 31 * 60 * 1000;
      const hit = checkPetHomecomingVisit(miss.pet, tVisit, () => 0.1);
      assert.equal(hit.justArrived, true);
      assert.equal(hit.visiting?.name, "しょだいまる");
      assert.equal(hit.visiting?.generation, 1);
      assert.equal(hit.pet.happiness, 75);
      assert.equal(hit.pet.xp, getXpForPetLevel(4) + 25);
      assert.match(hit.eventMessage ?? "", /お里帰りサプライズ/);

      // 2匹並び GIF 生成 & AI口調反映
      const gif = renderPetCardGif(hit.pet);
      assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(gif[gif.length - 1], 0x3b);
      const talk = buildPetTalkSystemInstruction(
        hit.pet,
        "Alice",
        3,
        new Date(tVisit + 1000),
      );
      assert.match(talk, /しょだいまる/);

      // 2時間経過後に帰宅クリアされる
      const afterStay = checkPetHomecomingVisit(
        hit.pet,
        tVisit + 2 * 60 * 60 * 1000 + 1000,
        () => 0.9,
      );
      assert.equal(afterStay.justArrived, false);
      assert.equal(afterStay.pet.visitingAlumni, undefined);
    } finally {
      removeGuildPet(guildId);
      clearGuildPetHallOfFame(guildId);
    }
  });

  it("レトロゲーム風ドット吹き出しセリフが状態・アクション別に選定されGIFに合成される", () => {
    const base = {
      ...createInitialGuildPet("guild-bubble", "ドットまる", "cat", 1_700_000_000_000, () => 0.9),
      level: 5,
    };

    assert.equal(resolvePetSpeechBubbleText(base, "hungry"), "おなかすいた");
    assert.equal(resolvePetSpeechBubbleText(base, "normal", "play"), "ヤッター!");
    assert.equal(resolvePetSpeechBubbleText(base, "normal", "feed"), "おいしー!");
    assert.equal(resolvePetSpeechBubbleText(base, "normal", "clean"), "ピカピカ!");
    assert.equal(resolvePetSpeechBubbleText(base, "normal", "celebrate"), "おめでとう!");
    assert.equal(
      resolvePetSpeechBubbleText({ ...base, isSick: true }, "normal"),
      "ゴホッ…",
    );
    assert.equal(
      resolvePetSpeechBubbleText(base, "normal", undefined, true),
      "すやすや…",
    );
    assert.equal(
      resolvePetSpeechBubbleText({ ...base, weatherCondition: "snow" }, "normal"),
      "ゆきだるま!",
    );

    // 吹き出し合成済みGIFが全アクションで正常生成される
    for (const effect of [undefined, "feed", "play", "clean", "celebrate"] as const) {
      const gif = renderPetCardGif(base, effect);
      assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(gif[gif.length - 1], 0x3b);
    }
  });

  it("全部屋テーマ・全家具の動く環境アニメーション＆BGM風ドット音符アイコン入りGIFが正常生成される", () => {
    const base = {
      ...createInitialGuildPet("guild-ambient", "うごきまる", "cat", 1_700_000_000_000, () => 0.9),
      level: 7,
    };
    const themes = [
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
    ] as const;
    const decors = ["aquarium", "arcade", "cake", "plushie", "bookshelf"] as const;

    for (let i = 0; i < themes.length; i++) {
      const gif = renderPetCardGif({
        ...base,
        roomTheme: themes[i],
        decor: decors[i % decors.length],
      });
      assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
      assert.equal(gif[gif.length - 1], 0x3b);
      assert.ok(gif.length > 500);
    }
  });

  it("更新ボタン (pet:refresh) は deferUpdate を挟まず直接 interaction.update でペット画面を更新する", async () => {
    const guildId = `guild-pet-refresh-btn-${Date.now()}`;
    const t0 = Date.now();
    try {
      removeGuildPet(guildId);
      const pet = {
        ...createInitialGuildPet(guildId, "こうしんまる", "cat", t0, () => 0.9),
        weatherAreaKey: "tokyo",
        weatherCondition: "clear" as const,
        weatherUpdatedAt: t0,
      };
      setGuildPet(pet);

      const calls: string[] = [];
      let updatePayload: Record<string, unknown> | null = null;
      const mockInteraction = {
        customId: "pet:refresh",
        guildId,
        channelId: "ch-refresh",
        message: { id: "msg-refresh" },
        user: { id: "u1", displayName: "Alice", username: "alice" },
        member: { displayName: "Alice" },
        deferred: false,
        replied: false,
        deferUpdate: async () => {
          calls.push("deferUpdate");
          mockInteraction.deferred = true;
        },
        editReply: async () => {
          calls.push("editReply");
        },
        reply: async () => {
          calls.push("reply");
        },
        update: async (payload: Record<string, unknown>) => {
          calls.push("update");
          updatePayload = payload;
        },
      };

      const handled = await handlePetButton(
        mockInteraction as unknown as Parameters<typeof handlePetButton>[0],
      );
      assert.equal(handled, true);
      assert.deepEqual(calls, ["update"]);
      assert.ok(Array.isArray(updatePayload?.embeds));
      assert.ok(Array.isArray(updatePayload?.files));
      assert.deepEqual(updatePayload?.attachments, []);
    } finally {
      removeGuildPet(guildId);
    }
  });

  it("「🎨 着せ替え」ボタンから5行セレクトメニューが開き、選択するとペット状態と既存パネルが即時更新される", async () => {
    const guildId = `guild-pet-customize-${Date.now()}`;
    const t0 = Date.now();
    try {
      removeGuildPet(guildId);
      const pet = {
        ...createInitialGuildPet(guildId, "おしゃれまる", "cat", t0, () => 0.9),
        panelChannelId: "ch-panel",
        panelMessageId: "msg-panel",
      };
      setGuildPet(pet);

      // 1) buildPetCustomizeComponents は Discord 上限内の 5 行セレクトメニューを返す
      const menuRows = buildPetCustomizeComponents(pet);
      assert.equal(menuRows.length, 5);
      for (const row of menuRows) {
        const menuJson = row.components[0].toJSON();
        assert.ok(menuJson.options.length >= 2 && menuJson.options.length <= 25);
      }

      // 2) pet:customize ボタンで Ephemeral 着せ替えメニューが返る
      let customizeReply: Record<string, unknown> | null = null;
      const btnHandled = await handlePetButton({
        customId: "pet:customize",
        guildId,
        channelId: "ch-panel",
        message: { id: "msg-panel" },
        user: { id: "u1", displayName: "Alice", username: "alice" },
        member: { displayName: "Alice" },
        reply: async (p: Record<string, unknown>) => {
          customizeReply = p;
        },
      } as unknown as Parameters<typeof handlePetButton>[0]);
      assert.equal(btnHandled, true);
      assert.ok(Array.isArray(customizeReply?.components));
      assert.equal(Array.isArray(customizeReply?.components) ? customizeReply.components.length : 0, 5);

      // 3) セレクトメニューで毛色・フレームを選択すると状態保存＋既存パネル edit＋メニュー update される
      let panelEdited = 0;
      let menuUpdated: Record<string, unknown> | null = null;
      const makeSelectInteraction = (customId: string, value: string) =>
        ({
          customId,
          guildId,
          values: [value],
          client: {
            channels: {
              fetch: async () => ({
                isTextBased: () => true,
                messages: {
                  fetch: async () => ({
                    edit: async () => {
                      panelEdited += 1;
                    },
                  }),
                },
              }),
            },
          },
          update: async (p: Record<string, unknown>) => {
            menuUpdated = p;
          },
          reply: async () => {},
        }) as unknown as Parameters<typeof handlePetSelectMenu>[0];

      assert.equal(
        await handlePetSelectMenu(makeSelectInteraction("pet:select:color", "sakura")),
        true,
      );
      assert.equal(getGuildPet(guildId)?.colorVariant, "sakura");
      assert.equal(panelEdited, 1);
      assert.match(String(menuUpdated?.content ?? ""), /サクラ/);

      assert.equal(
        await handlePetSelectMenu(makeSelectInteraction("pet:select:extra", "frame:handheld")),
        true,
      );
      assert.equal(getGuildPet(guildId)?.frame, "handheld");
      assert.equal(panelEdited, 2);
    } finally {
      removeGuildPet(guildId);
    }
  });

  it("pet:game ボタン押下時は新規投稿せず既存パネルを interaction.update() でインプレース更新する", async () => {
    const guildId = `g-pet-game-inplace-${Date.now()}`;
    const baseNow = Date.now();
    const pet = createInitialGuildPet(guildId, "cat", "ミケ", baseNow);
    setGuildPet(pet);
    try {
      let replied = 0;
      let updatedPayload: Record<string, unknown> | null = null;
      const handled = await handlePetButton({
        customId: "pet:game",
        guildId,
        channelId: "ch-game",
        message: { id: "msg-game-panel" },
        user: { id: "u1", displayName: "Alice", username: "alice" },
        member: { displayName: "Alice" },
        reply: async () => {
          replied += 1;
        },
        update: async (p: Record<string, unknown>) => {
          updatedPayload = p;
        },
      } as unknown as Parameters<typeof handlePetButton>[0]);

      assert.equal(handled, true);
      assert.equal(replied, 0);
      assert.ok(updatedPayload);
      assert.ok(Array.isArray((updatedPayload as { components?: unknown[] }).components));
      assert.equal(getGuildPet(guildId)?.panelMessageId, "msg-game-panel");
    } finally {
      removeGuildPet(guildId);
    }
  });
});
