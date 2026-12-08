import type {
  GuildPetAccessory,
  GuildPetAdventureCourse,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetEvolutionRoute,
  GuildPetFrame,
  GuildPetPersonality,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
  GuildPetState,
  GuildPetWeatherCondition,
} from "../../state/types.js";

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

export const CARE_COOLDOWN_MS = 30 * 1000;
export const DECAY_INTERVAL_MS = 60 * 60 * 1000; // 1時間ごとに自然減少

export interface PetStageInfo {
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

export const PET_EVOLUTIONS: Record<GuildPetSpecies, PetStageInfo[]> = {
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

export function resolveEvolutionRouteOnLevel(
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


export const PET_GRADUATE_MIN_LEVEL = 15;
