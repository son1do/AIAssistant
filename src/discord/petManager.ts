import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  type ButtonInteraction,
} from "discord.js";
import { getGuildPet, setGuildPet } from "../state.js";
import type {
  GuildPetAccessory,
  GuildPetBuddy,
  GuildPetDecor,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
  GuildPetState,
} from "../state/types.js";
import { renderPetCardGif, type PetEffectKind } from "./petRenderer.js";

export const PET_BUTTON_PREFIX = "pet:";
export type PetActionType = "feed" | "play" | "clean" | "refresh";

const CARE_COOLDOWN_MS = 30 * 1000;
const DECAY_INTERVAL_MS = 60 * 60 * 1000; // 1時間ごとに自然減少

interface PetStageInfo {
  stage: number; // 0..3
  minLevel: number;
  emoji: string;
  title: string;
}

export const PET_SPECIES_LABELS: Record<GuildPetSpecies, string> = {
  cat: "ネコ系",
  dog: "イヌ系",
  dragon: "ドラゴン系",
  slime: "スライム系",
  penguin: "ペンギン系",
  rabbit: "ウサギ系",
  fox: "キツネ系",
  panda: "パンダ系",
  owl: "フクロウ系",
  robot: "ロボ系",
};

export const PET_ROOM_LABELS: Record<GuildPetRoomTheme, string> = {
  default: "🏠 ナチュラルルーム",
  tatami: "🍵 和室（畳＆盆栽）",
  beach: "🏖️ 南国ビーチ",
  camp: "🏕️ 星空キャンプ",
  cyber: "🌃 サイバーネオン",
  space: "🚀 宇宙ステーション",
  library: "🏰 魔法書庫",
  onsen: "♨️ 温泉旅館（露天風呂）",
  sky: "☁️ 天空のお城",
  amusement: "🎪 遊園地",
};

export const PET_BUDDY_LABELS: Record<GuildPetBuddy, string> = {
  none: "なし",
  chick: "🐥 ひよこ",
  fairy: "🧚 小妖精",
  ghost: "👻 おばけ",
  drone: "🛸 ミニドローン",
  butterfly: "🦋 ちょうちょ",
};

export const PET_ACCESSORY_LABELS: Record<GuildPetAccessory, string> = {
  none: "なし",
  ribbon: "🎀 リボン",
  tophat: "🎩 シルクハット",
  sunglasses: "🕶️ サングラス",
  scarf: "🧣 マフラー",
  flower: "🌸 花かんむり",
  halo: "😇 天使の輪",
  horns: "😈 悪魔の角",
  headphones: "🎧 ヘッドホン",
  wizard: "🧙 魔法使い帽子",
  glasses: "👓 丸メガネ",
  cape: "🦸 マント",
  crown: "👑 ミニ王冠",
};

export const PET_DECOR_LABELS: Record<GuildPetDecor, string> = {
  none: "なし",
  arcade: "🎮 レトロゲーム機",
  aquarium: "🐠 アクアリウム水槽",
  bookshelf: "📚 カラフル本棚",
  plushie: "🧸 くまのぬいぐるみ",
  cake: "🎂 イチゴケーキ台",
};

export const PET_SEASON_LABELS: Record<GuildPetSeason, string> = {
  auto: "🗓️ 自動（季節に連動）",
  none: "なし",
  sakura: "🌸 桜吹雪",
  rain: "☔ 雨の日",
  autumn: "🍁 紅葉",
  snow: "❄️ 雪＆雪だるま",
  halloween: "🎃 ハロウィン",
  christmas: "🎄 クリスマス",
};

export const SHINY_SPAWN_RATE = 0.05;

const PET_EVOLUTIONS: Record<GuildPetSpecies, PetStageInfo[]> = {
  cat: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "ふしぎなタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🐱", title: "こねこ" },
    { stage: 2, minLevel: 7, emoji: "🐈", title: "げんきネコ" },
    { stage: 3, minLevel: 15, emoji: "🦁", title: "伝説のライオンキング" },
  ],
  dog: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "ふしぎなタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🐶", title: "こいぬ" },
    { stage: 2, minLevel: 7, emoji: "🐕", title: "しばいぬ" },
    { stage: 3, minLevel: 15, emoji: "🐺", title: "聖なるフェンリル" },
  ],
  dragon: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "竜のタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🦎", title: "べびードラゴン" },
    { stage: 2, minLevel: 7, emoji: "🐉", title: "わかドラゴン" },
    { stage: 3, minLevel: 15, emoji: "🔥", title: "伝説のエンシェントドラゴン" },
  ],
  slime: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "ぷるぷるタマゴ" },
    { stage: 1, minLevel: 3, emoji: "💧", title: "プチスライム" },
    { stage: 2, minLevel: 7, emoji: "🫧", title: "キングスライム" },
    { stage: 3, minLevel: 15, emoji: "✨", title: "ゴールデンスライム" },
  ],
  penguin: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "氷のタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🐣", title: "ヒナペンギン" },
    { stage: 2, minLevel: 7, emoji: "🐧", title: "おとなペンギン" },
    { stage: 3, minLevel: 15, emoji: "👑", title: "エンペラーペンギン" },
  ],
  rabbit: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "ふわふわタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🐰", title: "こウサギ" },
    { stage: 2, minLevel: 7, emoji: "🐇", title: "ぴょんウサギ" },
    { stage: 3, minLevel: 15, emoji: "🌙", title: "月光のムーンラビット" },
  ],
  fox: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "紅葉のタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🦊", title: "こギツネ" },
    { stage: 2, minLevel: 7, emoji: "🔥", title: "きつねび" },
    { stage: 3, minLevel: 15, emoji: "✨", title: "九尾の霊狐" },
  ],
  panda: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "白黒のタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🐼", title: "こパンダ" },
    { stage: 2, minLevel: 7, emoji: "🎋", title: "ささパンダ" },
    { stage: 3, minLevel: 15, emoji: "🥋", title: "カンフーパンダ大師" },
  ],
  owl: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "森のタマゴ" },
    { stage: 1, minLevel: 3, emoji: "🐣", title: "ヒナフクロウ" },
    { stage: 2, minLevel: 7, emoji: "🦉", title: "もりフクロウ" },
    { stage: 3, minLevel: 15, emoji: "🔮", title: "賢者アークオウル" },
  ],
  robot: [
    { stage: 0, minLevel: 1, emoji: "🥚", title: "メタルカプセル" },
    { stage: 1, minLevel: 3, emoji: "🤖", title: "プチボット" },
    { stage: 2, minLevel: 7, emoji: "🦾", title: "ギアロボ" },
    { stage: 3, minLevel: 15, emoji: "🚀", title: "銀河メカゴッド" },
  ],
};

// userCooldowns: `${guildId}:${userId}` -> lastCareAtMs
const userCareCooldowns = new Map<string, number>();

export function clearPetCooldownsForTest(): void {
  userCareCooldowns.clear();
}

export function clampStat(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function getPetLevelFromXp(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp));
  return Math.floor(Math.sqrt(safeXp / 25)) + 1;
}

export function getXpForPetLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return (safeLevel - 1) * (safeLevel - 1) * 25;
}

export function getPetStageInfo(
  species: GuildPetSpecies,
  level: number,
): PetStageInfo {
  const stages = PET_EVOLUTIONS[species] ?? PET_EVOLUTIONS.cat;
  let current = stages[0];
  for (const s of stages) {
    if (level >= s.minLevel) {
      current = s;
    }
  }
  return current;
}

export function getNextEvolutionLevel(
  species: GuildPetSpecies,
  level: number,
): number | null {
  const stages = PET_EVOLUTIONS[species] ?? PET_EVOLUTIONS.cat;
  const next = stages.find((s) => s.minLevel > level);
  return next ? next.minLevel : null;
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
    careCounts: {},
    createdAt: now,
  };
}

export function applyPetDecay(
  pet: GuildPetState,
  now = Date.now(),
): GuildPetState {
  const elapsedMs = Math.max(0, now - pet.lastDecayAt);
  const hours = Math.floor(elapsedMs / DECAY_INTERVAL_MS);
  if (hours <= 0) return pet;

  return {
    ...pet,
    hunger: clampStat(pet.hunger - hours * 3),
    happiness: clampStat(pet.happiness - hours * 2),
    cleanliness: clampStat(pet.cleanliness - hours * 2),
    lastDecayAt: pet.lastDecayAt + hours * DECAY_INTERVAL_MS,
  };
}

export interface PetCareResult {
  ok: boolean;
  pet: GuildPetState;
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

  if (action === "feed") {
    hunger = clampStat(hunger + 28);
    happiness = clampStat(happiness + 5);
    gainedXp = 15;
    actionLabel = "🍖 ごはんをあげた";
  } else if (action === "play") {
    happiness = clampStat(happiness + 28);
    hunger = clampStat(hunger - 5);
    gainedXp = 18;
    actionLabel = "🎾 いっしょに遊んだ";
  } else {
    cleanliness = clampStat(cleanliness + 32);
    happiness = clampStat(happiness + 6);
    gainedXp = 15;
    actionLabel = "🧹 お部屋をお掃除した";
  }

  const nextXp = decayed.xp + gainedXp;
  const nextLevel = getPetLevelFromXp(nextXp);
  const nextStage = getPetStageInfo(decayed.species, nextLevel);

  const careCounts = { ...decayed.careCounts };
  const prevCare = careCounts[userId];
  careCounts[userId] = {
    name: userName || prevCare?.name || userId,
    count: (prevCare?.count ?? 0) + 1,
  };

  const updated: GuildPetState = {
    ...decayed,
    xp: nextXp,
    level: nextLevel,
    hunger,
    happiness,
    cleanliness,
    lastActionBy: userName,
    lastActionText: `${actionLabel} (+${gainedXp} XP)`,
    lastActionAt: now,
    careCounts,
  };

  const leveledUp = nextLevel > prevLevel;
  const evolved = nextStage.stage > prevStage.stage;
  let eventMessage = `${userName} さんが ${actionLabel}！（+${gainedXp} XP）`;
  if (evolved) {
    eventMessage = `🎉 **進化！！** ${updated.name} は **${nextStage.emoji} ${nextStage.title}** に進化しました！（Lv.${nextLevel}）`;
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

function buildGauge(value: number, width = 10): string {
  const safe = clampStat(value);
  const filled = Math.round((safe / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)} ${String(safe).padStart(3)}/100`;
}

export function getPetMoodMessage(pet: GuildPetState): string {
  const stage = getPetStageInfo(pet.species, pet.level);
  if (stage.stage === 0) {
    return "「……ピキッ！ タマゴがあたたかく揺れている（Lv.3 で孵化！）」";
  }
  if (pet.hunger < 25) {
    return "「ぐぅ〜……お腹ぺこぺこだよぉ… 🍖 ちょうだい！」";
  }
  if (pet.cleanliness < 25) {
    return "「うぅ、お部屋がちょっぴり散らかってきたかも… 🧹」";
  }
  if (pet.happiness < 25) {
    return "「むぅ…最近かまってくれなくて拗ねてるよ… 🎾 遊ぼう！」";
  }
  if (pet.hunger >= 80 && pet.happiness >= 80 && pet.cleanliness >= 80) {
    return "「絶好調だよ！！ みんなありがとう〜！✨」";
  }
  return "「のんびり元気にしてるよ！よかったらお世話してね🐾」";
}

export function buildPetEmbed(
  pet: GuildPetState,
  notice?: string,
): EmbedBuilder {
  const stage = getPetStageInfo(pet.species, pet.level);
  const nextEvoLv = getNextEvolutionLevel(pet.species, pet.level);
  const curLvXp = getXpForPetLevel(pet.level);
  const nextLvXp = getXpForPetLevel(pet.level + 1);
  const xpProgress = Math.max(0, pet.xp - curLvXp);
  const xpNeeded = Math.max(1, nextLvXp - curLvXp);
  const xpRatio = Math.min(100, Math.round((xpProgress / xpNeeded) * 100));

  const topCarers = Object.values(pet.careCounts)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const medals = ["🥇", "🥈", "🥉"];
  const carerText =
    topCarers.length > 0
      ? topCarers
          .map((c, i) => `${medals[i]} **${c.name}** (${c.count}回)`)
          .join(" / ")
      : "まだ記録がありません";

  const evoText = nextEvoLv ? `次の進化: **Lv.${nextEvoLv}**` : "🌟 **最終進化達成！**";
  const lastActionLine =
    pet.lastActionBy && pet.lastActionText
      ? `• 最後のお世話: **${pet.lastActionBy}** さん（${pet.lastActionText}）`
      : "• まだお世話されていません。下のボタンでかわいがってね！";

  const color =
    pet.hunger < 25 || pet.happiness < 25 || pet.cleanliness < 25
      ? 0xe67e22
      : stage.stage === 3
        ? 0xf1c40f
        : 0x57f287;

  const shinyBadge = pet.isShiny ? " ✨色違い" : "";
  const roomLabel = PET_ROOM_LABELS[pet.roomTheme ?? "default"];
  const accLabel = PET_ACCESSORY_LABELS[pet.accessory ?? "none"];
  const decorLabel = PET_DECOR_LABELS[pet.decor ?? "none"];
  const seasonLabel = PET_SEASON_LABELS[pet.season ?? "auto"];
  const buddyLabel = PET_BUDDY_LABELS[pet.buddy ?? "none"];

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`${stage.emoji} ${pet.name}（${stage.title}）${shinyBadge}`)
    .setDescription(
      [
        notice ? `> ${notice}\n` : "",
        getPetMoodMessage(pet),
        "",
        `• **種族**: ${PET_SPECIES_LABELS[pet.species]}${shinyBadge} / **Lv.${pet.level}**（${evoText}）`,
        `• **お部屋**: ${roomLabel} / **家具**: ${decorLabel}`,
        `• **装備**: ${accLabel} / **おともだち**: ${buddyLabel} / **季節**: ${seasonLabel}`,
        `• **成長XP**: \`${buildGauge(xpRatio, 10).slice(0, 10)}\` ${pet.xp} XP（次まであと ${Math.max(0, nextLvXp - pet.xp)} XP）`,
        lastActionLine,
      ]
        .filter((line, idx) => !(idx === 0 && line === ""))
        .join("\n"),
    )
    .addFields(
      {
        name: "📊 コンディション",
        value: [
          `\`\`\`text`,
          `🍖 満腹度 : ${buildGauge(pet.hunger)}`,
          `🎾 ご機嫌 : ${buildGauge(pet.happiness)}`,
          `🧹 清潔さ : ${buildGauge(pet.cleanliness)}`,
          `\`\`\``,
        ].join("\n"),
      },
      {
        name: "🏅 お世話ランキング Top 3",
        value: carerText,
      },
    )
    .setFooter({
      text: "みんなで交代でお世話しよう！（1人あたり30秒クールダウン）",
    })
    .setImage("attachment://pet.gif")
    .setTimestamp();
}

export function buildPetMessagePayload(
  pet: GuildPetState,
  notice?: string,
  effect?: PetEffectKind,
): {
  embeds: EmbedBuilder[];
  files: AttachmentBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const gif = renderPetCardGif(pet, effect);
  const file = new AttachmentBuilder(gif, { name: "pet.gif" });
  return {
    embeds: [buildPetEmbed(pet, notice)],
    files: [file],
    components: buildPetComponents(),
  };
}

export function buildPetComponents(): ActionRowBuilder<ButtonBuilder>[] {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}feed`)
        .setLabel("🍖 餌やり")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}play`)
        .setLabel("🎾 遊ぶ")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}clean`)
        .setLabel("🧹 お掃除")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}refresh`)
        .setLabel("🔄 更新")
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

export async function handlePetButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(PET_BUTTON_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const action = interaction.customId.slice(
    PET_BUTTON_PREFIX.length,
  ) as PetActionType;
  const current = getGuildPet(interaction.guildId);
  if (!current) {
    await interaction.reply({
      content: "🐾 まだペットがいません。`/pet adopt` でお迎えしましょう！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "refresh") {
    const decayed = applyPetDecay(current);
    setGuildPet(decayed);
    await interaction.update({
      ...buildPetMessagePayload(decayed),
      attachments: [],
    });
    return true;
  }

  if (action !== "feed" && action !== "play" && action !== "clean") {
    return true;
  }

  const userName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;

  const result = performPetCareAction(
    current,
    action,
    interaction.user.id,
    userName,
  );

  if (!result.ok) {
    await interaction.reply({
      content: `⏳ 続けてお世話できるまであと **${result.cooldownRemainingSec} 秒** 待ってください（他のメンバーならすぐお世話できます！）`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  setGuildPet(result.pet);
  const effect: PetEffectKind = result.evolved ? "evolve" : action;
  await interaction.update({
    ...buildPetMessagePayload(result.pet, result.eventMessage, effect),
    attachments: [],
  });
  return true;
}
