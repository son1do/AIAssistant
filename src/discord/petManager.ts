import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { generateWithRetry } from "../gemini.js";
import {
  addGuildCoins,
  addGuildPetHallOfFame,
  getChannelWeatherAlert,
  getGuildPet,
  getGuildPetHallOfFame,
  removeGuildPet,
  setGuildPet,
  upsertGuildCoinUser,
} from "../state.js";
import type {
  GuildPetAccessory,
  GuildPetAdventureCourse,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetEvolutionRoute,
  GuildPetFrame,
  GuildPetHallOfFameEntry,
  GuildPetHomecomingVisit,
  GuildPetPersonality,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
  GuildPetState,
  GuildPetWeatherCondition,
} from "../state/types.js";
import { getOrCreateCoinProfile } from "./coinManager.js";
import { renderPetCardGif, type PetEffectKind } from "./petRenderer.js";
import { formatErrorMessage } from "./stream.js";
import {
  fetchAreaWeatherSnapshot,
  findWeatherArea,
  WEATHER_AREAS,
  type AreaWeatherSnapshot,
  type WeatherAreaSpec,
} from "./weatherAlert.js";

export const PET_BUTTON_PREFIX = "pet:";
export const PET_SELECT_PREFIX = "pet:select:";
export const PET_TALK_MODAL_ID = "pet:talk_modal_submit";
export type PetActionType =
  | "feed"
  | "play"
  | "clean"
  | "refresh"
  | "gift"
  | "game"
  | "adv_quick"
  | "claim_adv"
  | "talk_modal"
  | "achievements"
  | "gallery"
  | "customize"
  | "heal";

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

export const PET_COLOR_LABELS: Record<GuildPetColorVariant, string> = {
  default: "元の毛色",
  sakura: "🌸 サクラピンク",
  mint: "🌿 チョコミント",
  midnight: "🌌 ミッドナイト",
  lemon: "🍋 レモンイエロー",
  lavender: "💜 ラベンダー",
  crimson: "🔥 クリムゾンレッド",
  snow: "❄️ スノーホワイト",
};

export const PET_FRAME_LABELS: Record<GuildPetFrame, string> = {
  none: "なし",
  handheld: "🎮 携帯育成ゲーム機風",
  polaroid: "📷 ポラロイド写真風",
  gold: "👑 豪華ゴールド額縁",
  neon: "🌃 サイバーネオン枠",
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

export interface PetAdventureCourseDef {
  id: GuildPetAdventureCourse;
  name: string;
  emoji: string;
  durationMs: number;
  durationLabel: string;
  baseXp: number;
  baseCoins: number;
  souvenirs: string[];
  episodes: string[];
}

export const PET_ADVENTURE_COURSES: Record<
  GuildPetAdventureCourse,
  PetAdventureCourseDef
> = {
  park: {
    id: "park",
    name: "近所の公園",
    emoji: "🌳",
    durationMs: 15 * 60 * 1000,
    durationLabel: "15分",
    baseXp: 40,
    baseCoins: 60,
    souvenirs: [
      "🍀 四つ葉のクローバー",
      "🌰 つやつやどんぐり",
      "🌸 きれいな押し花",
      "🪙 ピカピカの落とし物コイン",
    ],
    episodes: [
      "日向ぼっこをしていた近所の動物たちと仲良くなって、とっておきのお宝をもらいました！",
      "ベンチの下でキラキラ光るものを見つけて、得意げにくわえて帰ってきました！",
      "公園の噴水まわりを元気に駆け回り、みんなに可愛がられてお土産をもらいました！",
    ],
  },
  forest: {
    id: "forest",
    name: "魔法の森",
    emoji: "🌲",
    durationMs: 60 * 60 * 1000,
    durationLabel: "1時間",
    baseXp: 110,
    baseCoins: 160,
    souvenirs: [
      "🍄 光るきのこ",
      "💎 森のしずく石",
      "🪶 妖精の羽根",
      "🍯 黄金のはちみつ",
    ],
    episodes: [
      "森の奥で小さな妖精たちのお茶会に招待され、お礼に珍しいお宝を分けてもらいました！",
      "光るキノコの小道をたどった先で、キラキラ輝く秘密の宝箱を発見しました！",
      "迷子の小鳥を巣まで案内してあげたところ、森の精霊からご褒美を授かりました！",
    ],
  },
  ruins: {
    id: "ruins",
    name: "星空の遺跡",
    emoji: "🌌",
    durationMs: 3 * 60 * 60 * 1000,
    durationLabel: "3時間",
    baseXp: 260,
    baseCoins: 380,
    souvenirs: [
      "🌟 星のかけら",
      "🔮 古代のオーブ",
      "👑 遺跡のミニ王冠",
      "📜 謎の古文書",
    ],
    episodes: [
      "星明かりが差し込む古代の祭壇で、伝説のギミックを見事に解いて秘宝を手に入れました！",
      "流れ星が降り注ぐ遺跡の頂上に到達し、まばゆく輝く星のかけらを持ち帰りました！",
      "古代の守護ゴーレムと仲良くなり、隠し部屋のお宝をこっそり譲ってもらいました！",
    ],
  },
};

export type PetTreatId =
  | "snack"
  | "steak"
  | "rainbow_cake"
  | "legend_kibble";

export interface PetTreatItem {
  id: PetTreatId;
  name: string;
  emoji: string;
  price: number;
  xp: number;
  hungerDelta: number;
  happinessDelta: number;
  cleanlinessDelta: number;
  fullHunger?: boolean;
  fullHappiness?: boolean;
  fullCleanliness?: boolean;
  summary: string;
}

export const PET_TREAT_ITEMS: PetTreatItem[] = [
  {
    id: "snack",
    name: "プチおやつ",
    emoji: "🍪",
    price: 50,
    xp: 45,
    hungerDelta: 35,
    happinessDelta: 25,
    cleanlinessDelta: 0,
    summary: "満腹+35 / ご機嫌+25 / +45 XP",
  },
  {
    id: "steak",
    name: "特上ステーキ",
    emoji: "🥩",
    price: 150,
    xp: 130,
    hungerDelta: 100,
    happinessDelta: 40,
    cleanlinessDelta: 0,
    fullHunger: true,
    summary: "満腹全回復 / ご機嫌+40 / +130 XP",
  },
  {
    id: "rainbow_cake",
    name: "虹色ケーキ",
    emoji: "🎂",
    price: 300,
    xp: 280,
    hungerDelta: 100,
    happinessDelta: 100,
    cleanlinessDelta: 30,
    fullHunger: true,
    fullHappiness: true,
    summary: "満腹&ご機嫌全回復 / 清潔+30 / +280 XP",
  },
  {
    id: "legend_kibble",
    name: "伝説のカリカリ",
    emoji: "🌟",
    price: 600,
    xp: 650,
    hungerDelta: 100,
    happinessDelta: 100,
    cleanlinessDelta: 100,
    fullHunger: true,
    fullHappiness: true,
    fullCleanliness: true,
    summary: "全ステータス全回復 / +650 XP",
  },
];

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
  talkXpCooldowns.clear();
  petGameCooldowns.clear();
}

export function prunePetCooldowns(now = Date.now()): number {
  let removed = 0;
  for (const [key, lastAt] of userCareCooldowns) {
    if (now - lastAt >= CARE_COOLDOWN_MS) {
      userCareCooldowns.delete(key);
      removed++;
    }
  }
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

export interface PetEvolutionRouteMeta {
  emoji: string;
  name: string;
  titlePrefix: string;
  description: string;
  color: number;
}

export const PET_EVOLUTION_ROUTE_INFO: Record<
  GuildPetEvolutionRoute,
  PetEvolutionRouteMeta
> = {
  sun: {
    emoji: "☀️",
    name: "太陽ルート",
    titlePrefix: "陽光の",
    description: "愛情たっぷりのお世話で開花",
    color: 0xf39c12,
  },
  moon: {
    emoji: "🌙",
    name: "月ルート",
    titlePrefix: "蒼月の",
    description: "ミニゲームと遊び心で開花",
    color: 0x5865f2,
  },
  legend: {
    emoji: "🌟",
    name: "伝説ルート",
    titlePrefix: "天翔る",
    description: "冒険と万能育成で開花",
    color: 0xf1c40f,
  },
};

export function determinePetEvolutionRoute(
  pet: GuildPetState,
): GuildPetEvolutionRoute {
  const careCount = Object.values(pet.careCounts).reduce(
    (sum, c) => sum + c.count,
    0,
  );
  const careScore = careCount + (pet.treatCount ?? 0) * 2;
  const advCount = pet.adventureCount ?? 0;
  const advScore = advCount * 4;
  const gameCount = pet.miniGameCount ?? 0;
  const gameScore = gameCount * 3;

  // 冒険特化、またはお世話・冒険・ミニゲームがバランス良く高水準なら伝説ルート
  if (advScore > 0 && advScore >= careScore && advScore >= gameScore) {
    return "legend";
  }
  const maxScore = Math.max(careScore, advScore, gameScore);
  const minScore = Math.min(careScore, advScore, gameScore);
  if (
    careScore >= 6 &&
    advCount >= 2 &&
    gameCount >= 2 &&
    maxScore > 0 &&
    minScore >= maxScore * 0.4
  ) {
    return "legend";
  }

  // ミニゲーム・遊び心特化なら月ルート
  if (gameScore > careScore) {
    return "moon";
  }

  // お世話・愛情中心なら太陽ルート
  return "sun";
}

function resolveEvolutionRouteOnLevel(
  pet: GuildPetState,
  nextLevel: number,
): GuildPetEvolutionRoute | undefined {
  if (pet.evolutionRoute) return pet.evolutionRoute;
  if (nextLevel >= 15) return determinePetEvolutionRoute(pet);
  return undefined;
}

export interface PetPersonalityMeta {
  emoji: string;
  name: string;
  bonusSummary: string;
  talkStyle: string;
  triggerHint: string;
  color: number;
}

export const PET_PERSONALITY_INFO: Record<
  GuildPetPersonality,
  PetPersonalityMeta
> = {
  balanced: {
    emoji: "🌿",
    name: "のんびり屋",
    bonusSummary: "クセのない標準型（お世話傾向で専門ボーナスが開花！）",
    talkStyle: "穏やかでマイペース、みんなに優しく話しかける",
    triggerHint: "お迎え直後・バランス育成時",
    color: 0x57f287,
  },
  gourmet: {
    emoji: "🍖",
    name: "くいしんぼう",
    bonusSummary: "餌やり満腹+8＆XP+25% / 高級おやつXP+20%",
    talkStyle: "すぐ食べ物やおやつの話を混ぜて目を輝かせる食いしん坊な口調",
    triggerHint: "餌やり・高級おやつが多め",
    color: 0xe67e22,
  },
  playful: {
    emoji: "🎾",
    name: "やんちゃ",
    bonusSummary: "遊ぶご機嫌+8＆XP+25% / ミニゲームXP+25%",
    talkStyle: "元気いっぱいでテンション高め、すぐ遊びや勝負に誘ってくるやんちゃな口調",
    triggerHint: "遊ぶ・ミニゲームが多め",
    color: 0x3498db,
  },
  neat: {
    emoji: "✨",
    name: "きれい好き",
    bonusSummary: "お掃除清潔+8＆XP+25% / 看病XP+20%",
    talkStyle: "丁寧できちんとしていて、ピカピカのお部屋や整理整頓が大好きな口調",
    triggerHint: "お掃除・お薬看病が多め",
    color: 0x1abc9c,
  },
  adventurer: {
    emoji: "🧭",
    name: "ぼうけんか",
    bonusSummary: "冒険帰還 XP+20% ＆ コイン+15%",
    talkStyle: "好奇心旺盛で旅や未知の発見にワクワクしている勇敢な冒険家口調",
    triggerHint: "おさんぽ・冒険が多め",
    color: 0xf1c40f,
  },
  affectionate: {
    emoji: "💕",
    name: "あまえんぼう",
    bonusSummary: "毎日ギフト コイン+20%＆XP+5 / おしゃべりXP 2倍",
    talkStyle: "みんなにべったり甘えて「なでなでして〜」とデレデレな甘えん坊口調",
    triggerHint: "毎日ギフト・おしゃべりが多め",
    color: 0xe91e63,
  },
};

export interface PetPersonalityScores {
  gourmet: number;
  playful: number;
  neat: number;
  adventurer: number;
  affectionate: number;
}

export function getPetPersonalityScores(
  pet: GuildPetState,
): PetPersonalityScores {
  const s = pet.actionStats ?? {};
  return {
    gourmet: (s.feed ?? 0) + (pet.treatCount ?? 0) * 2,
    playful: (s.play ?? 0) + (pet.miniGameCount ?? 0) * 2,
    neat: (s.clean ?? 0) + (s.heal ?? 0) * 2,
    adventurer: (pet.adventureCount ?? 0) * 3,
    affectionate: (s.talk ?? 0) + (s.gift ?? 0) * 2,
  };
}

export function determinePetPersonality(
  pet: GuildPetState,
): GuildPetPersonality {
  const scores = getPetPersonalityScores(pet);
  const candidates: Array<[Exclude<GuildPetPersonality, "balanced">, number]> = [
    ["gourmet", scores.gourmet],
    ["playful", scores.playful],
    ["neat", scores.neat],
    ["adventurer", scores.adventurer],
    ["affectionate", scores.affectionate],
  ];
  candidates.sort((a, b) => b[1] - a[1]);
  const [topTrait, topScore] = candidates[0];
  if (topScore < 3) {
    return "balanced";
  }
  return topTrait;
}

export interface PetWeatherMeta {
  emoji: string;
  label: string;
  bonusSummary: string;
  talkHint: string;
}

export const PET_WEATHER_INFO: Record<GuildPetWeatherCondition, PetWeatherMeta> = {
  clear: {
    emoji: "☀️",
    label: "晴れ",
    bonusSummary: "冒険の大成功確率 +25% UP！",
    talkHint: "外は気持ちいい晴れ模様でお出かけや冒険にワクワクしている",
  },
  cloudy: {
    emoji: "☁️",
    label: "くもり",
    bonusSummary: "のんびり通常モード",
    talkHint: "曇り空の下でお部屋でのんびりくつろいでいる",
  },
  rain: {
    emoji: "🌧️",
    label: "雨",
    bonusSummary: "黄色いカッパ装備＆室内お世話 XP+25% / ご機嫌+5！",
    talkHint: "雨が降っているのでお気に入りの黄色いカッパを着て室内で遊んでいる",
  },
  snow: {
    emoji: "❄️",
    label: "雪",
    bonusSummary: "お部屋に雪だるま出現＆室内お世話 XP+15%！",
    talkHint: "雪が降ってお部屋に作った可愛い雪だるまを嬉しそうに眺めている",
  },
};

export function classifyPetWeatherFromCode(
  code?: number,
  precipitationMm?: number,
): GuildPetWeatherCondition {
  if (
    code !== undefined &&
    ((code >= 71 && code <= 77) || code === 85 || code === 86)
  ) {
    return "snow";
  }
  if (
    (code !== undefined &&
      ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95)) ||
    (precipitationMm !== undefined && precipitationMm >= 0.5)
  ) {
    return "rain";
  }
  if (code !== undefined && code >= 0 && code <= 2) {
    return "clear";
  }
  return "cloudy";
}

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

export function getPetStageInfo(
  species: GuildPetSpecies,
  level: number,
  route?: GuildPetEvolutionRoute,
): PetStageInfo {
  const stages = PET_EVOLUTIONS[species] ?? PET_EVOLUTIONS.cat;
  let current = stages[0];
  for (const s of stages) {
    if (level >= s.minLevel) {
      current = s;
    }
  }
  if (current.stage === 3 && route) {
    const info = PET_EVOLUTION_ROUTE_INFO[route];
    return {
      ...current,
      title: `${info.titlePrefix}${current.title}`,
    };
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
  if (pet.isSick) {
    return "「ごほっ…ちょっと風邪ひいちゃったみたい… 💊 `/pet heal` か下のボタンでお薬ちょうだい…」";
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
  const stage = getPetStageInfo(pet.species, pet.level, pet.evolutionRoute);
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

  const routeMeta = pet.evolutionRoute
    ? PET_EVOLUTION_ROUTE_INFO[pet.evolutionRoute]
    : null;
  const predictedRoute =
    stage.stage < 3
      ? PET_EVOLUTION_ROUTE_INFO[determinePetEvolutionRoute(pet)]
      : null;
  const evoText = nextEvoLv
    ? `次の進化: **Lv.${nextEvoLv}**`
    : routeMeta
      ? `${routeMeta.emoji} **最終進化（${routeMeta.name}）**`
      : "🌟 **最終進化達成！**";
  const lastActionLine =
    pet.lastActionBy && pet.lastActionText
      ? `• 最後のお世話: **${pet.lastActionBy}** さん（${pet.lastActionText}）`
      : "• まだお世話されていません。下のボタンでかわいがってね！";

  const color = pet.isSick
    ? 0x9b59b6
    : pet.hunger < 25 || pet.happiness < 25 || pet.cleanliness < 25
      ? 0xe67e22
      : stage.stage === 3
        ? (routeMeta?.color ?? 0xf1c40f)
        : 0x57f287;

  const personality = determinePetPersonality(pet);
  const personalityMeta = PET_PERSONALITY_INFO[personality];
  const shinyBadge = pet.isShiny ? " ✨色違い" : "";
  const sickBadge = pet.isSick ? " 🤒風邪気味" : "";
  const routeBadge =
    stage.stage === 3 && routeMeta
      ? ` ${routeMeta.emoji}${routeMeta.name}`
      : "";
  const routeLine =
    stage.stage === 3 && routeMeta
      ? `• **進化ルート**: ${routeMeta.emoji} **${routeMeta.name}**（${routeMeta.description}）`
      : predictedRoute
        ? `• **Lv.15 進化傾向**: 🔮 ${predictedRoute.emoji} **${predictedRoute.name}** 寄り（お世話＝☀️太陽 / ミニゲーム＝🌙月 / 冒険・万能＝🌟伝説）`
        : "";
  const personalityLine = `• **性格**: ${personalityMeta.emoji} **${personalityMeta.name}**（${personalityMeta.bonusSummary}・\`/pet personality\`）`;
  const weatherLine = pet.weatherCondition
    ? (() => {
        const w = PET_WEATHER_INFO[pet.weatherCondition];
        const areaName = pet.weatherAreaKey
          ? (findWeatherArea(pet.weatherAreaKey)?.name ?? pet.weatherAreaKey)
          : "連動地域";
        return `• **天気連動**: ${w.emoji} **${w.label}**（${areaName}）— ${w.bonusSummary}`;
      })()
    : "";
  const alumniLine =
    pet.visitingAlumni && Date.now() < pet.visitingAlumni.endsAt
      ? `• **🏡 お里帰り中**: 殿堂入り **第${pet.visitingAlumni.generation}世代 ${pet.visitingAlumni.name}** が隣に遊びに来ています！（<t:${Math.floor(pet.visitingAlumni.endsAt / 1000)}:R> まで滞在）`
      : "";
  const colorBadge =
    pet.colorVariant && pet.colorVariant !== "default"
      ? ` / ${PET_COLOR_LABELS[pet.colorVariant]}`
      : "";
  const roomLabel = PET_ROOM_LABELS[pet.roomTheme ?? "default"];
  const accLabel = PET_ACCESSORY_LABELS[pet.accessory ?? "none"];
  const decorLabel = PET_DECOR_LABELS[pet.decor ?? "none"];
  const seasonLabel = PET_SEASON_LABELS[pet.season ?? "auto"];
  const buddyLabel = PET_BUDDY_LABELS[pet.buddy ?? "none"];
  const souvenirTotal = Object.keys(pet.souvenirs ?? {}).length;
  const advLine = pet.activeAdventure
    ? (() => {
        const c = PET_ADVENTURE_COURSES[pet.activeAdventure.course];
        const unix = Math.floor(pet.activeAdventure.endsAt / 1000);
        const ready = Date.now() >= pet.activeAdventure.endsAt;
        return ready
          ? `• **🎒 冒険ステータス**: **${c.emoji} ${c.name}から帰還済み！** 下の「🎁 帰還を受け取る」ボタンを押してください`
          : `• **🎒 冒険中**: ${c.emoji} ${c.name}（帰還予定: <t:${unix}:R>）`;
      })()
    : `• **🎒 冒険記録**: 累計 **${pet.adventureCount ?? 0} 回** / お土産 **${souvenirTotal} 種**（\`/pet adventure\` で出発）`;

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`${stage.emoji} ${pet.name}（${stage.title}）${routeBadge}${shinyBadge}${sickBadge}`)
    .setDescription(
      [
        notice ? `> ${notice}\n` : "",
        getPetMoodMessage(pet),
        "",
        `• **種族**: ${PET_SPECIES_LABELS[pet.species]}${shinyBadge}${colorBadge} / **Lv.${pet.level}**（${evoText}）`,
        personalityLine,
        routeLine,
        weatherLine,
        alumniLine,
        `• **お部屋**: ${roomLabel} / **家具**: ${decorLabel}`,
        `• **装備**: ${accLabel} / **おともだち**: ${buddyLabel} / **季節**: ${seasonLabel}`,
        `• **成長XP**: \`${buildGauge(xpRatio, 10).slice(0, 10)}\` ${pet.xp} XP（次まであと ${Math.max(0, nextLvXp - pet.xp)} XP）`,
        advLine,
        lastActionLine,
      ]
        .filter((line, idx) => !(idx === 0 && line === "") && line !== "")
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
    components: buildPetComponents(pet),
  };
}

export function rememberPetPanelMessage(
  pet: GuildPetState,
  channelId: string,
  messageId: string,
): GuildPetState {
  if (pet.panelChannelId === channelId && pet.panelMessageId === messageId) {
    return pet;
  }
  const updated: GuildPetState = {
    ...pet,
    panelChannelId: channelId,
    panelMessageId: messageId,
  };
  setGuildPet(updated);
  return updated;
}

export async function replyOrUpdatePetPanel(
  interaction: ChatInputCommandInteraction,
  pet: GuildPetState,
  notice?: string,
  effect?: PetEffectKind,
): Promise<{ updatedExisting: boolean; pet: GuildPetState }> {
  const payload = buildPetMessagePayload(pet, notice, effect);

  if (pet.panelChannelId && pet.panelMessageId) {
    try {
      const channel = await interaction.client.channels.fetch(
        pet.panelChannelId,
      );
      if (channel && channel.isTextBased() && "messages" in channel) {
        const existingMsg = await channel.messages.fetch(pet.panelMessageId);
        await existingMsg.edit({
          ...payload,
          attachments: [],
        });
        const replyContent = notice
          ? `${notice}\n*(既存のペット画面を更新しました)*`
          : "✨ 既存のペット画面を更新しました！";
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content: replyContent });
        } else {
          await interaction.reply({
            content: replyContent,
            flags: MessageFlags.Ephemeral,
          });
        }
        return { updatedExisting: true, pet };
      }
    } catch {
      // 既存メッセージが削除済み・権限なし等の場合は新規返信にフォールバック
    }
  }

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.reply(payload);
  }
  const sent = await interaction.fetchReply().catch(() => null);
  if (sent) {
    const saved = rememberPetPanelMessage(pet, sent.channelId, sent.id);
    return { updatedExisting: false, pet: saved };
  }
  return { updatedExisting: false, pet };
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

export const PET_SPECIES_VOICE: Record<GuildPetSpecies, string> = {
  cat: "気まぐれで甘えん坊。語尾に「〜にゃ」「〜にゃん」を自然に混ぜる",
  dog: "元気いっぱいで人懐っこい。語尾に「〜ワン！」「〜だワン」を自然に混ぜる",
  dragon: "誇り高く元気。小さい頃は「ガオー！」「〜だぞ！」、最終進化は堂々と頼もしい口調",
  slime: "ぷるぷるマイペースで癒やし系。語尾に「〜ぷる」「〜だよぉ」を自然に混ぜる",
  penguin: "のんびり丁寧でちょっとおとぼけ。語尾に「〜ペン」「〜っぺ」を自然に混ぜる",
  rabbit: "ぴょんぴょん明るく優しい。語尾に「〜ぴょん」「〜だよっ」を自然に混ぜる",
  fox: "賢くて少しイタズラ好き。語尾に「〜コン」「〜じゃ」を自然に混ぜる",
  panda: "おっとり食いしん坊。語尾に「〜だパン」「〜のんびり」を自然に混ぜる",
  owl: "知的で穏やかな物知り。語尾に「〜ホー」「〜じゃな」を自然に混ぜる",
  robot: "律儀で可愛いAIロボ。「ピピッ！」「〜ロボ！」「〜デアリマス」を自然に混ぜる",
};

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

export interface PetAnniversaryMilestone {
  days: number;
  emoji: string;
  label: string;
  bonusXp: number;
  bonusCoins: number;
}

export const PET_ANNIVERSARY_MILESTONES: PetAnniversaryMilestone[] = [
  { days: 7, emoji: "🎉", label: "お迎え 1 週間記念", bonusXp: 100, bonusCoins: 150 },
  { days: 30, emoji: "🎂", label: "お迎え 1 ヶ月記念", bonusXp: 250, bonusCoins: 300 },
  { days: 100, emoji: "🌟", label: "お迎え 100 日記念", bonusXp: 500, bonusCoins: 600 },
  { days: 365, emoji: "👑", label: "お迎え 1 周年記念", bonusXp: 1200, bonusCoins: 1500 },
];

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

export const PET_GRADUATE_MIN_LEVEL = 15;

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

export function buildPetGalleryEmbed(
  guildName: string,
  guildId: string,
  currentPet?: GuildPetState,
): EmbedBuilder {
  const list = getGuildPetHallOfFame(guildId);
  const currentGen = list.length + 1;

  const lines =
    list.length > 0
      ? [...list]
          .reverse()
          .slice(0, 12)
          .map((e) => {
            const shiny = e.isShiny ? " ✨色違い" : "";
            const routeTag = e.evolutionRoute
              ? ` ${PET_EVOLUTION_ROUTE_INFO[e.evolutionRoute].emoji}${PET_EVOLUTION_ROUTE_INFO[e.evolutionRoute].name}`
              : "";
            const mvp = e.mvpCarerName
              ? ` / MVP: **${e.mvpCarerName}**(${e.mvpCarerCount ?? 0}回)`
              : "";
            const gradUnix = Math.floor(e.graduatedAt / 1000);
            return `🏆 **第${e.generation}世代** ${e.stageEmoji} **${e.name}**（${e.stageTitle}${routeTag}${shiny}）\n　└ Lv.${e.level} / ${e.daysTogether}日間 / お世話 ${e.totalCare}回 / 冒険 ${e.adventureCount}回${mvp}・<t:${gradUnix}:D>卒業`;
          })
      : [
          "まだ殿堂入りしたペットはいません。",
          `現在のペットを最終進化（**Lv.${PET_GRADUATE_MIN_LEVEL}**）まで育てると、\`/pet graduate\` で殿堂入り＆2代目へバトンタッチできます！`,
        ];

  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🏛️ ${guildName} 歴代ペット殿堂入りギャラリー（全 ${list.length} 世代）`)
    .setDescription(lines.join("\n\n").slice(0, 4000))
    .setTimestamp();

  if (currentPet) {
    const stage = getPetStageInfo(currentPet.species, currentPet.level);
    embed.addFields({
      name: `🐾 現在育成中（第${currentGen}世代）`,
      value: `${stage.emoji} **${currentPet.name}**（${stage.title}${currentPet.isShiny ? " ✨色違い" : ""} / **Lv.${currentPet.level}**・${currentPet.xp} XP）`,
    });
  } else {
    embed.addFields({
      name: `🥚 次の世代（第${currentGen}世代）`,
      value: "`/pet adopt` で新しいタマゴをお迎えできます！",
    });
  }

  return embed;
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

export function buildPetPersonalityEmbed(pet: GuildPetState): EmbedBuilder {
  const personality = determinePetPersonality(pet);
  const meta = PET_PERSONALITY_INFO[personality];
  const scores = getPetPersonalityScores(pet);
  const maxScore = Math.max(
    5,
    scores.gourmet,
    scores.playful,
    scores.neat,
    scores.adventurer,
    scores.affectionate,
  );
  const bar = (val: number) => {
    const pct = Math.round((val / maxScore) * 100);
    const filled = Math.round((pct / 100) * 10);
    return `${"█".repeat(filled)}${"░".repeat(10 - filled)} ${String(val).padStart(3)}pt`;
  };

  return new EmbedBuilder()
    .setColor(meta.color)
    .setTitle(`${meta.emoji} ${pet.name} の性格・気質：${meta.name}`)
    .setDescription(
      [
        `• **得意ボーナス**: ${meta.bonusSummary}`,
        `• **AIおしゃべり口調**: ${meta.talkStyle}`,
        `• **なりやすい育て方**: ${meta.triggerHint}`,
        "",
        "お世話や遊びの傾向（3pt 以上で最大項目）に応じて性格が自動で変化します！",
      ].join("\n"),
    )
    .addFields({
      name: "📊 育成傾向パラメータ",
      value: [
        "```text",
        `🍖 くいしんぼう (餌/おやつ) : ${bar(scores.gourmet)}`,
        `🎾 やんちゃ　　 (遊ぶ/ゲーム): ${bar(scores.playful)}`,
        `✨ きれい好き　 (掃除/看病) : ${bar(scores.neat)}`,
        `🧭 ぼうけんか　 (冒険)　　　: ${bar(scores.adventurer)}`,
        `💕 あまえんぼう (ギフト/会話): ${bar(scores.affectionate)}`,
        "```",
      ].join("\n"),
    })
    .setFooter({ text: "いろんなお世話でペットの個性を育てよう！" })
    .setTimestamp();
}

export function buildPetAchievementsEmbed(
  pet: GuildPetState,
  now = Date.now(),
): EmbedBuilder {
  const stage = getPetStageInfo(pet.species, pet.level, pet.evolutionRoute);
  const achievements = evaluatePetAchievements(pet);
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const pct = Math.round((unlockedCount / achievements.length) * 100);

  const totalCare = Object.values(pet.careCounts).reduce(
    (sum, c) => sum + c.count,
    0,
  );
  const sortedCarers = Object.values(pet.careCounts).sort(
    (a, b) => b.count - a.count,
  );
  const mvpText =
    sortedCarers.length > 0
      ? `🥇 **${sortedCarers[0].name}**（${sortedCarers[0].count}回）`
      : "まだいません";

  const daysTogether = Math.max(
    1,
    Math.floor((now - pet.createdAt) / (24 * 60 * 60 * 1000)) + 1,
  );
  const adoptedUnix = Math.floor(pet.createdAt / 1000);

  const souvenirEntries = Object.entries(pet.souvenirs ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const souvenirText =
    souvenirEntries.length > 0
      ? souvenirEntries.map(([name, cnt]) => `${name} ×${cnt}`).join(" / ")
      : "まだありません（`/pet adventure` で集めよう！）";

  const badgeLines = achievements.map((a) =>
    a.unlocked
      ? `✅ ${a.emoji} **${a.title}** — ${a.condition}`
      : `🔒 ${a.emoji} ~~${a.title}~~ — ${a.condition}`,
  );

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🏅 ${pet.name} の成長アルバム＆サーバー実績`)
    .setDescription(
      [
        `• **現在**: ${stage.emoji} **${stage.title}**（${PET_SPECIES_LABELS[pet.species]}${pet.isShiny ? " ✨色違い" : ""} / **Lv.${pet.level}**・${pet.xp} XP）`,
        `• **お迎え日**: <t:${adoptedUnix}:D>（一緒に過ごして **${daysTogether} 日目**）`,
        `• **実績達成率**: \`${buildGauge(pct, 10).slice(0, 10)}\` **${unlockedCount} / ${achievements.length}**（${pct}%）`,
      ].join("\n"),
    )
    .addFields(
      {
        name: "📔 育成ヒストリー",
        value: [
          `• **総お世話回数**: **${totalCare} 回** / **高級おやつ**: **${pet.treatCount ?? 0} 回** / **冒険帰還**: **${pet.adventureCount ?? 0} 回**`,
          `• **MVP 飼育員**: ${mvpText}`,
          `• **思い出のお土産**: ${souvenirText}`,
        ]
          .join("\n")
          .slice(0, 1020),
      },
      {
        name: `🎖️ サーバー実績バッジ（${unlockedCount}/${achievements.length}）`,
        value: badgeLines.join("\n").slice(0, 1020),
      },
    )
    .setFooter({ text: "みんなで育てて全 10 個の実績コンプリートを目指そう！" })
    .setTimestamp();
}

export function buildPetComponents(
  pet?: GuildPetState,
): ActionRowBuilder<ButtonBuilder>[] {
  const onAdventure = Boolean(pet?.activeAdventure);

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}feed`)
      .setLabel("🍖 餌やり")
      .setStyle(ButtonStyle.Success)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}play`)
      .setLabel("🎾 遊ぶ")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}clean`)
      .setLabel("🧹 お掃除")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}refresh`)
      .setLabel("🔄 更新")
      .setStyle(ButtonStyle.Secondary),
  );

  const advReady = Boolean(
    pet?.activeAdventure && Date.now() >= pet.activeAdventure.endsAt,
  );
  const advButton = advReady
    ? new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}claim_adv`)
        .setLabel("🎁 帰還受取")
        .setStyle(ButtonStyle.Success)
    : onAdventure
      ? new ButtonBuilder()
          .setCustomId(`${PET_BUTTON_PREFIX}adv_quick`)
          .setLabel("🎒 冒険中")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true)
      : new ButtonBuilder()
          .setCustomId(`${PET_BUTTON_PREFIX}adv_quick`)
          .setLabel("🎒 冒険へ")
          .setStyle(ButtonStyle.Primary);

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}gift`)
      .setLabel("🎁 毎日ギフト")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}game`)
      .setLabel("🎲 ミニゲーム")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(onAdventure),
    advButton,
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}talk_modal`)
      .setLabel("💬 おしゃべり")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}achievements`)
      .setLabel("🏅 実績")
      .setStyle(ButtonStyle.Secondary),
  );

  const row3Buttons: ButtonBuilder[] = [
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}customize`)
      .setLabel("🎨 着せ替え")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}gallery`)
      .setLabel("🏛️ 歴代")
      .setStyle(ButtonStyle.Secondary),
  ];
  if (pet?.isSick) {
    row3Buttons.unshift(
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}heal`)
        .setLabel("💊 お薬をあげる")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(onAdventure),
    );
  }
  const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...row3Buttons,
  );

  return [row1, row2, row3];
}

async function updatePetButtonMessage(
  interaction: ButtonInteraction,
  pet: GuildPetState,
  notice?: string,
  effect?: PetEffectKind,
): Promise<void> {
  const payload = {
    ...buildPetMessagePayload(pet, notice, effect),
    attachments: [],
  };
  // deferUpdate + editReply(files) は Discord クライアントでボタンが「...」のまま残る不具合があるため、
  // 高速な GIF 生成（約40ms）後に直接 interaction.update (Type 7 UPDATE_MESSAGE) で即確定させる
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.update(payload);
  }
}

export async function handlePetButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(PET_BUTTON_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const rawAction = interaction.customId.slice(PET_BUTTON_PREFIX.length);
  const loadedPet = getGuildPet(interaction.guildId);
  if (!loadedPet) {
    await interaction.reply({
      content: "🐾 まだペットがいません。`/pet adopt` でお迎えしましょう！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // 更新ボタンはネットワーク待ちを避け、同期処理＋GIF生成後に即 interaction.update で確定させる
  if (rawAction === "refresh") {
    const current = rememberPetPanelMessage(
      loadedPet,
      interaction.channelId,
      interaction.message.id,
    );
    const decayed = applyPetDecay(current);
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const anniv = checkAndCelebratePetAnniversary(
      decayed,
      interaction.user.id,
      userName,
    );
    if (!anniv.celebrated) {
      setGuildPet(decayed);
    }
    const homecoming = checkPetHomecomingVisit(anniv.pet);
    const noticeParts = [anniv.eventMessage, homecoming.eventMessage].filter(
      Boolean,
    );
    await updatePetButtonMessage(
      interaction,
      homecoming.pet,
      noticeParts.length > 0 ? noticeParts.join("\n\n") : undefined,
      anniv.celebrated ? "celebrate" : homecoming.justArrived ? "play" : undefined,
    );
    // 天気キャッシュが古い場合のみ裏で非同期更新（ボタン応答をブロックしない）
    void syncGuildPetWeather(homecoming.pet, interaction.channelId).catch(
      () => {},
    );
    return true;
  }

  const current =
    !rawAction.startsWith("rps:") && !rawAction.startsWith("treasure:")
      ? rememberPetPanelMessage(
          loadedPet,
          interaction.channelId,
          interaction.message.id,
        )
      : loadedPet;

  // ミニゲームボタン (pet:rps:<hand>:<ownerId> / pet:treasure:<idx>:<ownerId>)
  if (rawAction.startsWith("rps:") || rawAction.startsWith("treasure:")) {
    const parts = rawAction.split(":");
    const gameMode = parts[0];
    const choice = parts[1];
    const ownerId = parts[2];
    if (ownerId && ownerId !== interaction.user.id) {
      await interaction.reply({
        content:
          "🔐 このミニゲームはコマンドを実行した本人のみ操作できます。自分の勝負は `/pet game` で始めてね！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;

    const gameRes =
      gameMode === "rps"
        ? playPetRpsGame(
            current,
            choice as RpsHand,
            interaction.user.id,
            userName,
          )
        : playPetTreasureGame(
            current,
            Number(choice) || 0,
            interaction.user.id,
            userName,
          );

    if (!gameRes.ok || !gameRes.pet) {
      await interaction.reply({
        content: `⏳ ${gameRes.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    await updatePetButtonMessage(
      interaction,
      gameRes.pet,
      gameRes.eventMessage,
      gameRes.evolved ? "evolve" : "play",
    );
    return true;
  }

  const action = rawAction as PetActionType;

  if (action === "gift") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const res = claimDailyPetGift(current, interaction.user.id, userName);
    if (!res.ok || !res.pet) {
      await interaction.reply({
        content: `⏳ ${res.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await updatePetButtonMessage(
      interaction,
      res.pet,
      res.eventMessage,
      res.evolved ? "evolve" : "feed",
    );
    return true;
  }

  if (action === "game") {
    const advBlock = getActiveAdventureBlockReason(current);
    if (advBlock) {
      await interaction.reply({
        content: advBlock,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const decayed = applyPetDecay(current);
    setGuildPet(decayed);
    const payload = buildPetMessagePayload(
      decayed,
      `🎲 **${decayed.name}** とじゃんけん勝負！出す手を下のボタンから選んでね！（宝探しは \`/pet game mode:treasure\`）`,
    );
    await interaction.reply({
      embeds: payload.embeds,
      files: payload.files,
      components: buildPetGameComponents("rps", interaction.user.id),
    });
    return true;
  }

  if (action === "adv_quick") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    if (current.activeAdventure && Date.now() >= current.activeAdventure.endsAt) {
      const claimRes = claimPetAdventure(current, interaction.user.id, userName);
      if (claimRes.ok && claimRes.pet) {
        await updatePetButtonMessage(
          interaction,
          claimRes.pet,
          claimRes.eventMessage,
          claimRes.evolved ? "evolve" : "play",
        );
        return true;
      }
    }
    const startRes = startPetAdventure(
      current,
      "park",
      interaction.user.id,
      userName,
    );
    if (!startRes.ok || !startRes.pet || !startRes.course) {
      await interaction.reply({
        content: `⏳ ${startRes.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const returnUnix = Math.floor(startRes.pet.activeAdventure!.endsAt / 1000);
    await updatePetButtonMessage(
      interaction,
      startRes.pet,
      `🎒 **${userName}** さんが **${startRes.pet.name}** を **${startRes.course.emoji} ${startRes.course.name}（${startRes.course.durationLabel}）** へ送り出しました！（帰還予定: <t:${returnUnix}:R>）`,
      "play",
    );
    return true;
  }

  if (action === "talk_modal") {
    const modal = new ModalBuilder()
      .setCustomId(PET_TALK_MODAL_ID)
      .setTitle(`💬 ${current.name} に話しかける`);
    const input = new TextInputBuilder()
      .setCustomId("pet_talk_message")
      .setLabel("話しかける言葉")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("例: 今日も元気？おいしいもの食べたい？")
      .setMaxLength(300)
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (action === "achievements") {
    const decayed = applyPetDecay(current);
    setGuildPet(decayed);
    await interaction.reply({
      embeds: [buildPetAchievementsEmbed(decayed)],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "gallery") {
    await interaction.reply({
      embeds: [
        buildPetGalleryEmbed(
          interaction.guild?.name ?? "サーバー",
          interaction.guildId,
          current,
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "customize") {
    await interaction.reply({
      content: `🎨 **${current.name}** の着せ替えメニュー（選ぶとペット画面が自動で更新されます！）`,
      components: buildPetCustomizeComponents(current),
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "heal") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const healRes = healGuildPet(current, interaction.user.id, userName);
    if (!healRes.ok || !healRes.pet) {
      await interaction.reply({
        content: healRes.reason ?? "⚠️ お薬をあげられませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await updatePetButtonMessage(
      interaction,
      healRes.pet,
      healRes.eventMessage,
      healRes.evolved ? "evolve" : "clean",
    );
    return true;
  }

  if (action === "claim_adv") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const claimRes = claimPetAdventure(current, interaction.user.id, userName);
    if (!claimRes.ok || !claimRes.pet) {
      await interaction.reply({
        content: `⏳ ${claimRes.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await updatePetButtonMessage(
      interaction,
      claimRes.pet,
      claimRes.eventMessage,
      claimRes.evolved ? "evolve" : "play",
    );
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
      content:
        result.reason ??
        `⏳ 続けてお世話できるまであと **${result.cooldownRemainingSec} 秒** 待ってください（他のメンバーならすぐお世話できます！）`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  setGuildPet(result.pet);
  const anniv = checkAndCelebratePetAnniversary(
    result.pet,
    interaction.user.id,
    userName,
  );
  const homecoming = checkPetHomecomingVisit(anniv.pet);
  const finalPet = homecoming.pet;
  const combinedNotice = [
    result.eventMessage,
    anniv.celebrated ? anniv.eventMessage : undefined,
    homecoming.justArrived ? homecoming.eventMessage : undefined,
  ]
    .filter(Boolean)
    .join("\n\n");
  const effect: PetEffectKind = anniv.celebrated
    ? "celebrate"
    : result.evolved
      ? "evolve"
      : action;
  await updatePetButtonMessage(interaction, finalPet, combinedNotice, effect);
  return true;
}

export async function handlePetModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== PET_TALK_MODAL_ID) return false;
  if (!interaction.guildId) return true;

  const current = getGuildPet(interaction.guildId);
  if (!current) {
    await interaction.reply({
      content: "🐾 まだペットがいません。`/pet adopt` でお迎えしましょう！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userMessage = interaction.fields
    .getTextInputValue("pet_talk_message")
    .trim();
  const userName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;

  await interaction.deferReply();
  try {
    const res = await talkToGuildPet(
      current,
      interaction.user.id,
      userName,
      userMessage,
    );
    const xpNote = res.gainedXp > 0 ? ` *(+${res.gainedXp} XP / ご機嫌+4)*` : "";
    const notice = [
      `🗣️ **${userName}**: 「${userMessage.slice(0, 120)}」`,
      `💬 **${res.pet.name}**: ${res.replyText}${xpNote}`,
    ].join("\n");
    await interaction.editReply(buildPetMessagePayload(res.pet, notice));
  } catch (error) {
    console.error("Gemini API error (pet talk modal):", error);
    await interaction.editReply(formatErrorMessage(error));
  }
  return true;
}

export function buildPetCustomizeComponents(
  pet: GuildPetState,
): ActionRowBuilder<StringSelectMenuBuilder>[] {
  const curRoom = pet.roomTheme ?? "default";
  const curColor = pet.colorVariant ?? "default";
  const curAcc = pet.accessory ?? "none";
  const curBuddy = pet.buddy ?? "none";
  const curDecor = pet.decor ?? "none";
  const curFrame = pet.frame ?? "none";
  const curSeason = pet.season ?? "auto";

  const roomMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}room`)
    .setPlaceholder(`🏠 お部屋テーマ（現在: ${PET_ROOM_LABELS[curRoom]}）`)
    .addOptions(
      (Object.entries(PET_ROOM_LABELS) as Array<[GuildPetRoomTheme, string]>).map(
        ([value, label]) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(label.slice(0, 100))
            .setValue(value)
            .setDefault(value === curRoom),
      ),
    );

  const colorMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}color`)
    .setPlaceholder(`🎨 毛色カラー（現在: ${PET_COLOR_LABELS[curColor]}）`)
    .addOptions(
      (
        Object.entries(PET_COLOR_LABELS) as Array<[GuildPetColorVariant, string]>
      ).map(([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(label.slice(0, 100))
          .setValue(value)
          .setDefault(value === curColor),
      ),
    );

  const accMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}accessory`)
    .setPlaceholder(`✨ 装備アクセサリー（現在: ${PET_ACCESSORY_LABELS[curAcc]}）`)
    .addOptions(
      (
        Object.entries(PET_ACCESSORY_LABELS) as Array<[GuildPetAccessory, string]>
      ).map(([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(label.slice(0, 100))
          .setValue(value)
          .setDefault(value === curAcc),
      ),
    );

  const buddyMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}buddy`)
    .setPlaceholder(`🤝 おともだち（現在: ${PET_BUDDY_LABELS[curBuddy]}）`)
    .addOptions(
      (Object.entries(PET_BUDDY_LABELS) as Array<[GuildPetBuddy, string]>).map(
        ([value, label]) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(label.slice(0, 100))
            .setValue(value)
            .setDefault(value === curBuddy),
      ),
    );

  const extraOptions: StringSelectMenuOptionBuilder[] = [
    ...(Object.entries(PET_FRAME_LABELS) as Array<[GuildPetFrame, string]>).map(
      ([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`[枠] ${label}`.slice(0, 100))
          .setValue(`frame:${value}`)
          .setDescription(value === curFrame ? "現在選択中" : "フレームを変更"),
    ),
    ...(Object.entries(PET_DECOR_LABELS) as Array<[GuildPetDecor, string]>).map(
      ([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`[家具] ${label}`.slice(0, 100))
          .setValue(`decor:${value}`)
          .setDescription(value === curDecor ? "現在選択中" : "お部屋の家具を変更"),
    ),
    ...(Object.entries(PET_SEASON_LABELS) as Array<[GuildPetSeason, string]>).map(
      ([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`[季節] ${label}`.slice(0, 100))
          .setValue(`season:${value}`)
          .setDescription(value === curSeason ? "現在選択中" : "季節演出を変更"),
    ),
  ];

  const extraMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}extra`)
    .setPlaceholder("🖼️ フレーム / 🛋️ 家具 / 🗓️ 季節演出を変更")
    .addOptions(extraOptions.slice(0, 25));

  return [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(roomMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(colorMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(accMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(buddyMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(extraMenu),
  ];
}

export async function handlePetSelectMenu(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(PET_SELECT_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const current = getGuildPet(interaction.guildId);
  if (!current) {
    await interaction.reply({
      content: "🐾 まだペットがいません。`/pet adopt` でお迎えしましょう！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const category = interaction.customId.slice(PET_SELECT_PREFIX.length);
  const selected = interaction.values[0];
  if (!selected) return true;

  const decayed = applyPetDecay(current);
  let updated: GuildPetState = decayed;
  let note = "";
  let effect: PetEffectKind | undefined;

  if (category === "room") {
    const theme = selected as GuildPetRoomTheme;
    const unlockedRooms = Array.from(
      new Set([...(decayed.unlockedRooms ?? []), decayed.roomTheme ?? "default", theme]),
    );
    updated = { ...decayed, roomTheme: theme, unlockedRooms };
    note = `🏠 お部屋を **${PET_ROOM_LABELS[theme]}** に模様替えしました！`;
    effect = "clean";
  } else if (category === "color") {
    const variant = selected as GuildPetColorVariant;
    updated = { ...decayed, colorVariant: variant };
    note =
      variant === "default"
        ? "🎨 毛色を元のカラーに戻しました！"
        : `🎨 毛色を **${PET_COLOR_LABELS[variant]}** にチェンジしました！`;
    effect = "clean";
  } else if (category === "accessory") {
    const item = selected as GuildPetAccessory;
    const accList = [...(decayed.unlockedAccessories ?? [])];
    if (item !== "none" && !accList.includes(item)) {
      accList.push(item);
    }
    updated = { ...decayed, accessory: item, unlockedAccessories: accList };
    note =
      item === "none"
        ? "✨ アクセサリーを外しました。"
        : `✨ **${PET_ACCESSORY_LABELS[item]}** を装備しました！`;
  } else if (category === "buddy") {
    const buddy = selected as GuildPetBuddy;
    updated = { ...decayed, buddy };
    note =
      buddy === "none"
        ? "🤝 おともだちをお見送りしました。"
        : `🤝 **${PET_BUDDY_LABELS[buddy]}** がおともだちとして遊びに来ました！`;
  } else if (category === "extra") {
    const [kind, val] = selected.split(":");
    if (kind === "frame") {
      const style = val as GuildPetFrame;
      updated = { ...decayed, frame: style };
      note =
        style === "none"
          ? "🖼️ フレームを外しました。"
          : `🖼️ フレームを **${PET_FRAME_LABELS[style]}** に変更しました！`;
    } else if (kind === "decor") {
      const item = val as GuildPetDecor;
      updated = { ...decayed, decor: item };
      note =
        item === "none"
          ? "🛋️ お部屋の家具を片付けました。"
          : `🛋️ お部屋に **${PET_DECOR_LABELS[item]}** を飾りました！`;
    } else if (kind === "season") {
      const season = val as GuildPetSeason;
      updated = { ...decayed, season };
      note = `🗓️ 季節演出を **${PET_SEASON_LABELS[season]}** に変更しました！`;
    } else {
      return true;
    }
  } else {
    return true;
  }

  setGuildPet(updated);

  // 既存のペットパネルをその場で更新（更新完了後にメニュー自体も最新選択状態へ更新）
  let updatedPanel = false;
  if (updated.panelChannelId && updated.panelMessageId) {
    try {
      const channel = await interaction.client.channels.fetch(
        updated.panelChannelId,
      );
      if (channel && channel.isTextBased() && "messages" in channel) {
        const existingMsg = await channel.messages.fetch(
          updated.panelMessageId,
        );
        const payload = buildPetMessagePayload(updated, note, effect);
        await existingMsg.edit({ ...payload, attachments: [] });
        updatedPanel = true;
      }
    } catch {
      // 既存メッセージが見つからない場合は無視してメニューのみ更新
    }
  }

  const suffix = updatedPanel
    ? "\n*(ペット画面に反映しました！続けて他の項目も選べます)*"
    : "\n*(`/pet show` で反映後のペットを確認できます)*";
  await interaction.update({
    content: `${note}${suffix}`,
    components: buildPetCustomizeComponents(updated),
  });
  return true;
}
