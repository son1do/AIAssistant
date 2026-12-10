import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Message,
} from "discord.js";
import {
  addGuildCoins,
  getGuildCoinUser,
  getGuildCoinUsers,
  upsertGuildCoinUser,
} from "../state.js";
import type { GuildCoinUserEntry } from "../state/types.js";

export const GACHA_BUTTON_PREFIX = "gacha:";
export const GACHA_SINGLE_COST = 100;
export const GACHA_MULTI_COST = 900;
export const GACHA_PITY_MAX = 50;
export const CUSTOM_TITLE_PRICE = 3000;
export const CUSTOM_ROLE_PRICE = 5000;
export const CUSTOM_ROLE_EDIT_PRICE = 500;
export const DAILY_BASE_REWARD = 100;
export const DAILY_STREAK_STEP = 20;
export const DAILY_STREAK_BONUS_CAP = 140;

const COMMAND_COIN_REWARD = 10;
const COMMAND_COIN_COOLDOWN_MS = 60 * 1000;
const commandCoinCooldowns = new Map<string, number>();

const MESSAGE_COIN_MIN = 5;
const MESSAGE_COIN_MAX = 10;
const MESSAGE_COIN_COOLDOWN_MS = 60 * 1000;
const messageCoinCooldowns = new Map<string, number>();

export const COIN_WORK_COOLDOWN_MS = 30 * 60 * 1000; // 30分
const coinWorkCooldowns = new Map<string, number>();

export function clearCoinWorkCooldownsForTest(): void {
  coinWorkCooldowns.clear();
  messageCoinCooldowns.clear();
  commandCoinCooldowns.clear();
}

export function pruneCoinCooldowns(now = Date.now()): number {
  let removed = 0;
  for (const [key, lastAt] of commandCoinCooldowns) {
    if (now - lastAt >= COMMAND_COIN_COOLDOWN_MS) {
      commandCoinCooldowns.delete(key);
      removed++;
    }
  }
  for (const [key, lastAt] of messageCoinCooldowns) {
    if (now - lastAt >= MESSAGE_COIN_COOLDOWN_MS) {
      messageCoinCooldowns.delete(key);
      removed++;
    }
  }
  for (const [key, lastAt] of coinWorkCooldowns) {
    if (now - lastAt >= COIN_WORK_COOLDOWN_MS) {
      coinWorkCooldowns.delete(key);
      removed++;
    }
  }
  return removed;
}

export type GachaRarity = "R" | "SR" | "SSR" | "UR";

export interface GachaItem {
  id: string;
  name: string;
  emoji: string;
  rarity: GachaRarity;
  unlockTitle?: string;
}

export interface ShopTitleItem {
  id: string;
  title: string;
  price: number;
  description: string;
}

export const RARITY_META: Record<
  GachaRarity,
  { label: string; emoji: string; weight: number; dupRefund: number; color: number }
> = {
  UR: { label: "UR", emoji: "🌈", weight: 3, dupRefund: 200, color: 0xf1c40f },
  SSR: { label: "SSR", emoji: "✨", weight: 12, dupRefund: 80, color: 0xe67e22 },
  SR: { label: "SR", emoji: "💜", weight: 25, dupRefund: 35, color: 0x9b59b6 },
  R: { label: "R", emoji: "🟦", weight: 60, dupRefund: 15, color: 0x3498db },
};

export const GACHA_ITEMS: GachaItem[] = [
  // UR (3%)
  {
    id: "ur_galaxy",
    name: "銀河の星屑",
    emoji: "🌌",
    rarity: "UR",
    unlockTitle: "🌌 星屑の旅人",
  },
  {
    id: "ur_crown",
    name: "伝説の黄金冠",
    emoji: "👑",
    rarity: "UR",
    unlockTitle: "👑 黄金冠の継承者",
  },
  {
    id: "ur_dragon",
    name: "神話の竜玉",
    emoji: "🐉",
    rarity: "UR",
    unlockTitle: "🐉 竜玉に選ばれし者",
  },
  // SSR (12%)
  { id: "ssr_crystal", name: "輝くクリスタル", emoji: "💎", rarity: "SSR" },
  { id: "ssr_sword", name: "勇者の聖剣", emoji: "⚔️", rarity: "SSR" },
  { id: "ssr_orb", name: "運命の水晶球", emoji: "🔮", rarity: "SSR" },
  { id: "ssr_guitar", name: "伝説のギター", emoji: "🎸", rarity: "SSR" },
  // SR (25%)
  { id: "sr_clover", name: "四つ葉のしおり", emoji: "🍀", rarity: "SR" },
  { id: "sr_headphone", name: "プレミアムヘッドホン", emoji: "🎧", rarity: "SR" },
  { id: "sr_coffee", name: "特選ドリップ珈琲", emoji: "☕", rarity: "SR" },
  { id: "sr_cake", name: "幻のショートケーキ", emoji: "🍰", rarity: "SR" },
  { id: "sr_compass", name: "冒険者の羅針盤", emoji: "🧭", rarity: "SR" },
  // R (60%)
  { id: "r_coin", name: "幸運の古銭", emoji: "🪙", rarity: "R" },
  { id: "r_dango", name: "三色だんご", emoji: "🍡", rarity: "R" },
  { id: "r_dice", name: "サイコロキーホルダー", emoji: "🎲", rarity: "R" },
  { id: "r_book", name: "雑学ミニブック", emoji: "📘", rarity: "R" },
  { id: "r_paw", name: "肉球スタンプ", emoji: "🐾", rarity: "R" },
  { id: "r_note", name: "音の欠片", emoji: "🎵", rarity: "R" },
];

export const SHOP_TITLES: ShopTitleItem[] = [
  {
    id: "regular",
    title: "✨ サーバーの常連",
    price: 300,
    description: "いつも顔を出してくれる頼もしいメンバーの証",
  },
  {
    id: "gambler",
    title: "🎲 豪運の勝負師",
    price: 500,
    description: "ガチャもゲームも攻めるギャンブラー向け",
  },
  {
    id: "nightowl",
    title: "🌙 深夜の語り部",
    price: 700,
    description: "夜ふかし雑談・作業通話の常連に",
  },
  {
    id: "millionaire",
    title: "💰 ミリオネア候補",
    price: 1200,
    description: "サーバー随一の資産家を目指すあなたへ",
  },
  {
    id: "champion",
    title: "🏆 黄金の覇者",
    price: 3000,
    description: "富と栄光を極めたトップランカーの証",
  },
  {
    id: "collector",
    title: "📚 伝説のコレクター",
    price: 5000,
    description: "すべてのアイテムを愛する至高の称号",
  },
];

function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getOrCreateCoinProfile(
  guildId: string,
  userId: string,
  userName: string,
  now = Date.now(),
): GuildCoinUserEntry {
  return (
    getGuildCoinUser(guildId, userId) ?? {
      userId,
      userName,
      balance: 0,
      totalEarned: 0,
      dailyStreak: 0,
      ownedTitles: [],
      gachaPulls: 0,
      collection: {},
      updatedAt: now,
    }
  );
}

export function awardCommandCoins(
  interaction: ChatInputCommandInteraction,
  now = Date.now(),
): void {
  if (!interaction.guildId || interaction.user.bot) return;
  // /coin / /gacha 連打での稼ぎを防止
  if (
    interaction.commandName === "coin" ||
    interaction.commandName === "gacha"
  ) {
    return;
  }
  const key = `${interaction.guildId}:${interaction.user.id}`;
  const last = commandCoinCooldowns.get(key) ?? 0;
  if (now - last < COMMAND_COIN_COOLDOWN_MS) return;
  commandCoinCooldowns.set(key, now);

  const userName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;
  addGuildCoins(
    interaction.guildId,
    interaction.user.id,
    userName,
    COMMAND_COIN_REWARD,
    now,
  );
}

export function awardMessageCoins(
  message: Message,
  now = Date.now(),
  rng: () => number = Math.random,
): number {
  if (!message.guildId || message.author.bot) return 0;
  if (message.content.trim().length < 2) return 0;

  const key = `${message.guildId}:${message.author.id}`;
  const last = messageCoinCooldowns.get(key) ?? 0;
  if (now - last < MESSAGE_COIN_COOLDOWN_MS) return 0;
  messageCoinCooldowns.set(key, now);

  const reward =
    MESSAGE_COIN_MIN +
    Math.floor(rng() * (MESSAGE_COIN_MAX - MESSAGE_COIN_MIN + 1));
  const userName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;
  addGuildCoins(message.guildId, message.author.id, userName, reward, now);
  return reward;
}

export function getFortuneCoinReward(rank: string): number {
  if (rank === "超大吉") return 200;
  if (rank === "大吉") return 120;
  if (rank === "中吉") return 80;
  if (rank === "小吉") return 50;
  return 30;
}

const WORK_JOBS: Array<{ emoji: string; title: string; min: number; max: number }> = [
  { emoji: "☕", title: "カフェのバリスタ", min: 55, max: 110 },
  { emoji: "📦", title: "爆速デリバリー配達", min: 50, max: 120 },
  { emoji: "💻", title: "バグ修正アルバイト", min: 70, max: 140 },
  { emoji: "🎸", title: "駅前ストリートライブ", min: 50, max: 150 },
  { emoji: "🍰", title: "パティシエのお手伝い", min: 60, max: 120 },
  { emoji: "🗺️", title: "古地図の鑑定依頼", min: 65, max: 145 },
  { emoji: "🎣", title: "早朝マグロ漁のアシスタント", min: 75, max: 150 },
  { emoji: "🎧", title: "深夜ラジオのDJ代打", min: 60, max: 130 },
];

export interface CoinWorkResult {
  ok: boolean;
  reason?: string;
  cooldownRemainingSec?: number;
  jobEmoji?: string;
  jobTitle?: string;
  greatSuccess?: boolean;
  reward?: number;
  profile?: GuildCoinUserEntry;
}

export function performCoinWork(
  guildId: string,
  userId: string,
  userName: string,
  now = Date.now(),
  rng: () => number = Math.random,
): CoinWorkResult {
  const key = `${guildId}:${userId}`;
  const last = coinWorkCooldowns.get(key) ?? 0;
  const elapsed = now - last;
  if (elapsed < COIN_WORK_COOLDOWN_MS) {
    const remSec = Math.ceil((COIN_WORK_COOLDOWN_MS - elapsed) / 1000);
    const remMin = Math.ceil(remSec / 60);
    return {
      ok: false,
      cooldownRemainingSec: remSec,
      reason: `お仕事は休憩中です！あと **約 ${remMin} 分（${remSec} 秒）** 待ってから再挑戦してね。`,
    };
  }
  coinWorkCooldowns.set(key, now);

  const job = WORK_JOBS[Math.min(WORK_JOBS.length - 1, Math.floor(rng() * WORK_JOBS.length))];
  const base = job.min + Math.floor(rng() * (job.max - job.min + 1));
  const greatSuccess = rng() < 0.2;
  const reward = greatSuccess ? base * 2 : base;
  const profile = addGuildCoins(guildId, userId, userName, reward, now);

  return {
    ok: true,
    jobEmoji: job.emoji,
    jobTitle: job.title,
    greatSuccess,
    reward,
    profile,
  };
}

export type CoinFlipSide = "heads" | "tails";

export interface CoinFlipResult {
  ok: boolean;
  reason?: string;
  won?: boolean;
  rolled?: CoinFlipSide;
  bet?: number;
  payout?: number;
  netChange?: number;
  profile?: GuildCoinUserEntry;
}

export function playCoinFlip(
  guildId: string,
  userId: string,
  userName: string,
  bet: number,
  choice: CoinFlipSide,
  now = Date.now(),
  rng: () => number = Math.random,
): CoinFlipResult {
  const safeBet = Math.floor(bet);
  if (!Number.isFinite(safeBet) || safeBet < 10 || safeBet > 5000) {
    return { ok: false, reason: "掛け金は **10〜5,000 コイン** で指定してください。" };
  }
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  if (profile.balance < safeBet) {
    return {
      ok: false,
      reason: `コインが足りません（所持: **${profile.balance.toLocaleString()} C** / 掛け金: **${safeBet.toLocaleString()} C**）。`,
    };
  }

  const rolled: CoinFlipSide = rng() < 0.5 ? "heads" : "tails";
  const won = rolled === choice;
  const netChange = won ? safeBet : -safeBet;
  const updated = addGuildCoins(guildId, userId, userName, netChange, now);

  return {
    ok: true,
    won,
    rolled,
    bet: safeBet,
    payout: won ? safeBet * 2 : 0,
    netChange,
    profile: updated,
  };
}

const SLOT_SYMBOLS = ["🍒", "🍋", "🔔", "⭐", "💎", "7️⃣"] as const;

export interface CoinSlotResult {
  ok: boolean;
  reason?: string;
  reels?: [string, string, string];
  multiplier?: number;
  bet?: number;
  payout?: number;
  netChange?: number;
  tier?: "jackpot" | "triple" | "pair" | "miss";
  profile?: GuildCoinUserEntry;
}

export function playCoinSlot(
  guildId: string,
  userId: string,
  userName: string,
  bet: number,
  now = Date.now(),
  rng: () => number = Math.random,
): CoinSlotResult {
  const safeBet = Math.floor(bet);
  if (!Number.isFinite(safeBet) || safeBet < 10 || safeBet > 2000) {
    return { ok: false, reason: "掛け金は **10〜2,000 コイン** で指定してください。" };
  }
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  if (profile.balance < safeBet) {
    return {
      ok: false,
      reason: `コインが足りません（所持: **${profile.balance.toLocaleString()} C** / 掛け金: **${safeBet.toLocaleString()} C**）。`,
    };
  }

  const pick = () =>
    SLOT_SYMBOLS[
      Math.min(SLOT_SYMBOLS.length - 1, Math.floor(rng() * SLOT_SYMBOLS.length))
    ];
  const reels: [string, string, string] = [pick(), pick(), pick()];

  let tier: "jackpot" | "triple" | "pair" | "miss" = "miss";
  let multiplier = 0;
  if (reels[0] === "7️⃣" && reels[1] === "7️⃣" && reels[2] === "7️⃣") {
    tier = "jackpot";
    multiplier = 15;
  } else if (reels[0] === reels[1] && reels[1] === reels[2]) {
    tier = "triple";
    multiplier = 5;
  } else if (
    reels[0] === reels[1] ||
    reels[1] === reels[2] ||
    reels[0] === reels[2]
  ) {
    tier = "pair";
    multiplier = 1.5;
  }

  const payout = Math.round(safeBet * multiplier);
  const netChange = payout - safeBet;
  const updated = addGuildCoins(guildId, userId, userName, netChange, now);

  return {
    ok: true,
    reels,
    multiplier,
    bet: safeBet,
    payout,
    netChange,
    tier,
    profile: updated,
  };
}

export interface DailyClaimResult {
  ok: boolean;
  alreadyClaimed?: boolean;
  reward: number;
  streak: number;
  profile: GuildCoinUserEntry;
}

export function claimDailyCoinBonus(
  guildId: string,
  userId: string,
  userName: string,
  now: Date = new Date(),
): DailyClaimResult {
  const todayKey = formatDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = formatDateKey(yesterday);

  const profile = getOrCreateCoinProfile(
    guildId,
    userId,
    userName,
    now.getTime(),
  );

  if (profile.lastDailyDate === todayKey) {
    return {
      ok: false,
      alreadyClaimed: true,
      reward: 0,
      streak: profile.dailyStreak,
      profile,
    };
  }

  const nextStreak =
    profile.lastDailyDate === yesterdayKey ? profile.dailyStreak + 1 : 1;
  const streakBonus = Math.min(
    DAILY_STREAK_BONUS_CAP,
    (nextStreak - 1) * DAILY_STREAK_STEP,
  );
  const reward = DAILY_BASE_REWARD + streakBonus;

  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    balance: profile.balance + reward,
    totalEarned: profile.totalEarned + reward,
    lastDailyDate: todayKey,
    dailyStreak: nextStreak,
    updatedAt: now.getTime(),
  };
  upsertGuildCoinUser(guildId, updated);

  return {
    ok: true,
    reward,
    streak: nextStreak,
    profile: updated,
  };
}

export interface TransferResult {
  ok: boolean;
  reason?: string;
  fromProfile?: GuildCoinUserEntry;
  toProfile?: GuildCoinUserEntry;
}

export function transferGuildCoins(
  guildId: string,
  fromId: string,
  fromName: string,
  toId: string,
  toName: string,
  amount: number,
  now = Date.now(),
): TransferResult {
  const safeAmount = Math.floor(amount);
  if (safeAmount <= 0) {
    return { ok: false, reason: "送金額は 1 コイン以上で指定してください。" };
  }
  if (fromId === toId) {
    return { ok: false, reason: "自分自身には送金できません。" };
  }

  const sender = getOrCreateCoinProfile(guildId, fromId, fromName, now);
  if (sender.balance < safeAmount) {
    return {
      ok: false,
      reason: `残高不足です（現在 **${sender.balance.toLocaleString()} コイン** / 必要 **${safeAmount.toLocaleString()} コイン**）。`,
    };
  }

  const receiver = getOrCreateCoinProfile(guildId, toId, toName, now);
  const updatedSender: GuildCoinUserEntry = {
    ...sender,
    userName: fromName || sender.userName,
    balance: sender.balance - safeAmount,
    updatedAt: now,
  };
  const updatedReceiver: GuildCoinUserEntry = {
    ...receiver,
    userName: toName || receiver.userName,
    balance: receiver.balance + safeAmount,
    totalEarned: receiver.totalEarned + safeAmount,
    updatedAt: now,
  };

  upsertGuildCoinUser(guildId, updatedSender);
  upsertGuildCoinUser(guildId, updatedReceiver);

  return {
    ok: true,
    fromProfile: updatedSender,
    toProfile: updatedReceiver,
  };
}

export interface BuyTitleResult {
  ok: boolean;
  reason?: string;
  item?: ShopTitleItem;
  profile?: GuildCoinUserEntry;
}

export function buyShopTitle(
  guildId: string,
  userId: string,
  userName: string,
  titleId: string,
  now = Date.now(),
): BuyTitleResult {
  const item = SHOP_TITLES.find((t) => t.id === titleId);
  if (!item) {
    return { ok: false, reason: "指定された称号が見つかりません。" };
  }

  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  if (profile.ownedTitles.includes(item.title)) {
    return {
      ok: false,
      reason: `称号「**${item.title}**」はすでに所持しています。\`/coin equip\` で装備できます。`,
    };
  }
  if (profile.balance < item.price) {
    return {
      ok: false,
      reason: `コインが足りません（現在 **${profile.balance.toLocaleString()} コイン** / 価格 **${item.price.toLocaleString()} コイン**）。`,
    };
  }

  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    balance: profile.balance - item.price,
    ownedTitles: [...profile.ownedTitles, item.title],
    equippedTitle: item.title,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);

  return { ok: true, item, profile: updated };
}

export function equipOwnedTitle(
  guildId: string,
  userId: string,
  userName: string,
  title: string,
  now = Date.now(),
): { ok: boolean; reason?: string; profile?: GuildCoinUserEntry } {
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  if (!profile.ownedTitles.includes(title)) {
    return {
      ok: false,
      reason: `称号「${title}」は未所持です。\`/coin shop\` で購入するか UR ガチャで解放できます。`,
    };
  }
  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    equippedTitle: title,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);
  return { ok: true, profile: updated };
}

export function rollGachaRarity(
  guaranteeSrOrAbove = false,
  rng: () => number = Math.random,
): GachaRarity {
  const pool: GachaRarity[] = guaranteeSrOrAbove
    ? ["UR", "SSR", "SR"]
    : ["UR", "SSR", "SR", "R"];
  const totalWeight = pool.reduce((sum, r) => sum + RARITY_META[r].weight, 0);
  let roll = rng() * totalWeight;
  for (const r of pool) {
    roll -= RARITY_META[r].weight;
    if (roll < 0) return r;
  }
  return pool[pool.length - 1];
}

export function pickGachaItemByRarity(
  rarity: GachaRarity,
  rng: () => number = Math.random,
): GachaItem {
  const candidates = GACHA_ITEMS.filter((i) => i.rarity === rarity);
  const idx = Math.min(
    candidates.length - 1,
    Math.floor(rng() * candidates.length),
  );
  return candidates[idx];
}

export const CUSTOM_ROLE_COLOR_PRESETS: Record<string, number> = {
  赤: 0xe74c3c,
  red: 0xe74c3c,
  青: 0x3498db,
  blue: 0x3498db,
  緑: 0x2ecc71,
  green: 0x2ecc71,
  金: 0xf1c40f,
  gold: 0xf1c40f,
  黄: 0xfacc15,
  yellow: 0xfacc15,
  紫: 0x9b59b6,
  purple: 0x9b59b6,
  ピンク: 0xf472b6,
  桃: 0xf472b6,
  pink: 0xf472b6,
  水色: 0x38bdf8,
  cyan: 0x38bdf8,
  オレンジ: 0xf97316,
  橙: 0xf97316,
  orange: 0xf97316,
  白: 0xf8fafc,
  white: 0xf8fafc,
  黒: 0x1e293b,
  black: 0x1e293b,
};

export function parseCustomRoleColor(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const preset = CUSTOM_ROLE_COLOR_PRESETS[trimmed.toLowerCase()];
  if (preset !== undefined) return preset;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (!m) return null;
  const num = Number.parseInt(m[1], 16);
  // Discord は 0x000000 をデフォルト色扱いするため 0x010101 に寄せる
  return num === 0 ? 0x010101 : num;
}

export interface CustomTitlePurchaseResult {
  ok: boolean;
  reason?: string;
  title?: string;
  cost: number;
  profile?: GuildCoinUserEntry;
}

export function buyCustomTitle(
  guildId: string,
  userId: string,
  userName: string,
  rawTitle: string,
  now = Date.now(),
): CustomTitlePurchaseResult {
  const cleaned = rawTitle.replace(/[\r\n@`]/g, "").trim();
  if (cleaned.length < 2 || cleaned.length > 20) {
    return {
      ok: false,
      reason: "カスタム称号は **2〜20 文字** で入力してください。",
      cost: CUSTOM_TITLE_PRICE,
    };
  }
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  if (profile.ownedTitles.includes(cleaned)) {
    return {
      ok: false,
      reason: `称号「**${cleaned}**」はすでに所持しています（\`/coin equip\` で装備できます）。`,
      cost: CUSTOM_TITLE_PRICE,
      profile,
    };
  }
  if (profile.balance < CUSTOM_TITLE_PRICE) {
    return {
      ok: false,
      reason: `コインが足りません（現在 **${profile.balance.toLocaleString()} C** / 必要 **${CUSTOM_TITLE_PRICE.toLocaleString()} C**）。`,
      cost: CUSTOM_TITLE_PRICE,
      profile,
    };
  }
  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    balance: profile.balance - CUSTOM_TITLE_PRICE,
    ownedTitles: [...profile.ownedTitles, cleaned],
    equippedTitle: cleaned,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);
  return {
    ok: true,
    title: cleaned,
    cost: CUSTOM_TITLE_PRICE,
    profile: updated,
  };
}

export interface CustomRoleChargeResult {
  ok: boolean;
  reason?: string;
  cost: number;
  isEdit: boolean;
  profile: GuildCoinUserEntry;
}

export function chargeCustomRolePurchase(
  guildId: string,
  userId: string,
  userName: string,
  hasExistingRole: boolean,
  now = Date.now(),
): CustomRoleChargeResult {
  const cost = hasExistingRole ? CUSTOM_ROLE_EDIT_PRICE : CUSTOM_ROLE_PRICE;
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  if (profile.balance < cost) {
    return {
      ok: false,
      reason: `コインが足りません（現在 **${profile.balance.toLocaleString()} C** / 必要 **${cost.toLocaleString()} C**）。`,
      cost,
      isEdit: hasExistingRole,
      profile,
    };
  }
  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    balance: profile.balance - cost,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);
  return { ok: true, cost, isEdit: hasExistingRole, profile: updated };
}

export function saveUserCustomRoleId(
  guildId: string,
  userId: string,
  userName: string,
  roleId: string,
  now = Date.now(),
): GuildCoinUserEntry {
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    customRoleId: roleId,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);
  return updated;
}

export function refundCoinAmount(
  guildId: string,
  userId: string,
  userName: string,
  amount: number,
  now = Date.now(),
): GuildCoinUserEntry {
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);
  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    balance: profile.balance + Math.max(0, Math.floor(amount)),
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);
  return updated;
}

export interface GachaPullEntry {
  item: GachaItem;
  isNew: boolean;
  refundCoins: number;
  unlockedTitle?: string;
  isPity?: boolean;
}

export interface GachaDrawResult {
  ok: boolean;
  reason?: string;
  count: 1 | 10;
  cost: number;
  totalRefund: number;
  pityTriggered: boolean;
  pityCountAfter: number;
  pulls: GachaPullEntry[];
  profile: GuildCoinUserEntry;
}

export function executeGachaDraw(
  guildId: string,
  userId: string,
  userName: string,
  count: 1 | 10,
  now = Date.now(),
  rng: () => number = Math.random,
): GachaDrawResult {
  const cost = count === 10 ? GACHA_MULTI_COST : GACHA_SINGLE_COST;
  const profile = getOrCreateCoinProfile(guildId, userId, userName, now);

  if (profile.balance < cost) {
    return {
      ok: false,
      reason: `コインが足りません（現在 **${profile.balance.toLocaleString()} コイン** / 必要 **${cost.toLocaleString()} コイン**）。\`/coin daily\` で毎日コインをもらえます！`,
      count,
      cost,
      totalRefund: 0,
      pityTriggered: false,
      pityCountAfter: profile.gachaPityCount ?? 0,
      pulls: [],
      profile,
    };
  }

  const collection = { ...profile.collection };
  const ownedTitles = [...profile.ownedTitles];
  let equippedTitle = profile.equippedTitle;
  let totalRefund = 0;
  let pityCount = profile.gachaPityCount ?? 0;
  let pityTriggered = false;
  const pulls: GachaPullEntry[] = [];

  for (let i = 0; i < count; i++) {
    pityCount += 1;
    const hitPity = pityCount >= GACHA_PITY_MAX;
    const guaranteeSr = count === 10 && i === count - 1;
    const rarity: GachaRarity = hitPity
      ? "UR"
      : rollGachaRarity(guaranteeSr, rng);
    if (rarity === "UR") {
      pityCount = 0;
      if (hitPity) pityTriggered = true;
    }

    const item = pickGachaItemByRarity(rarity, rng);
    const prevCount = collection[item.id] ?? 0;
    const isNew = prevCount === 0;
    collection[item.id] = prevCount + 1;

    const refundCoins = isNew ? 0 : RARITY_META[item.rarity].dupRefund;
    totalRefund += refundCoins;

    let unlockedTitle: string | undefined;
    if (item.unlockTitle && !ownedTitles.includes(item.unlockTitle)) {
      ownedTitles.push(item.unlockTitle);
      unlockedTitle = item.unlockTitle;
      if (!equippedTitle) {
        equippedTitle = item.unlockTitle;
      }
    }

    pulls.push({ item, isNew, refundCoins, unlockedTitle, isPity: hitPity });
  }

  const updated: GuildCoinUserEntry = {
    ...profile,
    userName: userName || profile.userName,
    balance: profile.balance - cost + totalRefund,
    totalEarned: profile.totalEarned + totalRefund,
    gachaPulls: profile.gachaPulls + count,
    gachaPityCount: pityCount,
    collection,
    ownedTitles,
    equippedTitle,
    updatedAt: now,
  };
  upsertGuildCoinUser(guildId, updated);

  return {
    ok: true,
    count,
    cost,
    totalRefund,
    pityTriggered,
    pityCountAfter: pityCount,
    pulls,
    profile: updated,
  };
}

export function buildGachaResultEmbed(
  userName: string,
  result: GachaDrawResult,
): EmbedBuilder {
  const bestRarityOrder: GachaRarity[] = ["UR", "SSR", "SR", "R"];
  const bestRarity =
    bestRarityOrder.find((r) =>
      result.pulls.some((p) => p.item.rarity === r),
    ) ?? "R";

  const lines = result.pulls.map((p, idx) => {
    const meta = RARITY_META[p.item.rarity];
    const badge = p.isNew
      ? "🆕 NEW!"
      : `(+${p.refundCoins}C還元)`;
    const pityTag = p.isPity ? " 🌟**天井UR確定！**" : "";
    const titleNote = p.unlockedTitle ? ` 🎖️称号解放「${p.unlockedTitle}」` : "";
    const prefix = result.count === 10 ? `${String(idx + 1).padStart(2, " ")}. ` : "";
    return `${prefix}${meta.emoji} **[${meta.label}]** ${p.item.emoji} **${p.item.name}** ${badge}${pityTag}${titleNote}`;
  });

  const ownedUnique = Object.keys(result.profile.collection).length;
  const pityLeft = Math.max(0, GACHA_PITY_MAX - (result.pityCountAfter ?? 0));
  const refundNote =
    result.totalRefund > 0
      ? `（ダブり還元: +${result.totalRefund.toLocaleString()} コイン）`
      : "";

  return new EmbedBuilder()
    .setColor(RARITY_META[bestRarity].color)
    .setTitle(
      `🎰 ${userName} さんの${result.count === 10 ? "10連" : ""}ガチャ結果！`,
    )
    .setDescription(lines.join("\n").slice(0, 4000))
    .addFields({
      name: "💰 収支＆コレクション",
      value: [
        `• **残高**: **${result.profile.balance.toLocaleString()} コイン** ${refundNote}`,
        `• **図鑑コンプリート**: **${ownedUnique} / ${GACHA_ITEMS.length} 種**（累計 ${result.profile.gachaPulls} 回）`,
        `• **🎯 UR 天井カウンター**: あと **${pityLeft} 回** で UR 確定（${result.pityCountAfter ?? 0}/${GACHA_PITY_MAX}）`,
      ].join("\n"),
    })
    .setFooter({ text: "下のボタンから続けて引けます（本人のみ操作可能）" })
    .setTimestamp();
}

export function buildGachaComponents(
  ownerUserId: string,
): ActionRowBuilder<ButtonBuilder>[] {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${GACHA_BUTTON_PREFIX}single:${ownerUserId}`)
        .setLabel(`🎰 もう1回 (${GACHA_SINGLE_COST}C)`)
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${GACHA_BUTTON_PREFIX}multi:${ownerUserId}`)
        .setLabel(`✨ 10連を引く (${GACHA_MULTI_COST}C)`)
        .setStyle(ButtonStyle.Success),
    ),
  ];
}

export function buildCoinBalanceEmbed(
  profile: GuildCoinUserEntry,
  rankPosition?: number,
): EmbedBuilder {
  const ownedUnique = Object.keys(profile.collection).length;
  const compPct = Math.round((ownedUnique / GACHA_ITEMS.length) * 100);
  const rankText = rankPosition ? `（サーバー **#${rankPosition}**）` : "";

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`💰 ${profile.userName} のウォレット`)
    .setDescription(
      [
        `• **装備称号**: ${profile.equippedTitle ? `**${profile.equippedTitle}**` : "なし（`/coin shop` で購入できます）"}`,
        `• **所持コイン**: **${profile.balance.toLocaleString()} コイン** ${rankText}`,
        `• **累計獲得**: ${profile.totalEarned.toLocaleString()} コイン`,
        `• **連続ログイン**: **${profile.dailyStreak} 日**`,
        `• **ガチャ図鑑**: **${ownedUnique} / ${GACHA_ITEMS.length} 種**（${compPct}%・累計 ${profile.gachaPulls} 回）`,
        `• **所持称号数**: ${profile.ownedTitles.length} 個`,
      ].join("\n"),
    )
    .setFooter({
      text: "/coin daily で毎日ボーナス・/gacha single|multi でガチャに挑戦！",
    })
    .setTimestamp();
}

export function buildCoinLeaderboardEmbed(
  guildName: string,
  guildId: string,
): EmbedBuilder {
  const sorted = getGuildCoinUsers(guildId)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 10);
  const medals = ["🥇", "🥈", "🥉"];
  const lines =
    sorted.length > 0
      ? sorted.map((u, idx) => {
          const prefix = medals[idx] ?? `**${idx + 1}.**`;
          const titleBadge = u.equippedTitle ? ` 〔${u.equippedTitle}〕` : "";
          return `${prefix} **${u.userName}**${titleBadge} — **${u.balance.toLocaleString()} コイン**`;
        })
      : ["まだコインを持っているメンバーがいません。`/coin daily` で始めよう！"];

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🏆 ${guildName} 富豪ランキング Top 10`)
    .setDescription(lines.join("\n").slice(0, 4000))
    .setTimestamp();
}

export function buildGachaCollectionEmbed(
  profile: GuildCoinUserEntry,
): EmbedBuilder {
  const ownedUnique = Object.keys(profile.collection).length;
  const compPct = Math.round((ownedUnique / GACHA_ITEMS.length) * 100);
  const rarities: GachaRarity[] = ["UR", "SSR", "SR", "R"];

  const embed = new EmbedBuilder()
    .setColor(0x9b59b6)
    .setTitle(
      `📖 ${profile.userName} のガチャ図鑑（${ownedUnique}/${GACHA_ITEMS.length} 種・${compPct}%）`,
    )
    .setFooter({ text: `累計ガチャ回数: ${profile.gachaPulls} 回` })
    .setTimestamp();

  for (const r of rarities) {
    const meta = RARITY_META[r];
    const items = GACHA_ITEMS.filter((i) => i.rarity === r);
    const value = items
      .map((item) => {
        const cnt = profile.collection[item.id] ?? 0;
        return cnt > 0
          ? `${item.emoji} **${item.name}** ×${cnt}`
          : `⬛ ？？？`;
      })
      .join("\n");
    embed.addFields({
      name: `${meta.emoji} ${meta.label}（排出率 ${meta.weight}%）`,
      value,
      inline: true,
    });
  }

  return embed;
}

export async function handleGachaButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(GACHA_BUTTON_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const rest = interaction.customId.slice(GACHA_BUTTON_PREFIX.length);
  const [mode, ownerId] = rest.split(":");
  if (ownerId && ownerId !== interaction.user.id) {
    await interaction.reply({
      content:
        "🔐 このガチャボタンはコマンドを実行した本人のみ押せます。自分のガチャは `/gacha single` または `/gacha multi` で引いてください！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const count: 1 | 10 = mode === "multi" ? 10 : 1;
  const userName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;

  const result = executeGachaDraw(
    interaction.guildId,
    interaction.user.id,
    userName,
    count,
  );
  if (!result.ok) {
    await interaction.reply({
      content: `⚠️ ${result.reason}`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.update({
    embeds: [buildGachaResultEmbed(userName, result)],
    components: buildGachaComponents(interaction.user.id),
  });
  return true;
}

export function buildCoinGuideEmbed(balance?: number): EmbedBuilder {
  const earnLines = [
    "• **`/coin daily`** — 毎日ログイン報酬 **+100〜240 C**（連続ログインで増額）",
    "• **`/coin work`** — 30分おきのお仕事 **+50〜150 C**（20%で大成功 **2倍**）",
    "• **`/coin flip`** / **`/coin slot`** — コイントス（2倍）・スロット（最大 **15倍**）",
    "• **チャット発言 / コマンド利用** — 発言 **+5〜10 C** / コマンド **+10 C**（各1分CD）",
    "• **`/fortune`** — 毎日おみくじ連動 **+30〜200 C**（超大吉 200 C）",
    "• **`/rank` レベルアップ** — レベルアップ時に **Lv × 25 C** 自動付与",
    "• **`/quiz` / `/nazo`** — クイズ・謎解き正解で **+50 C**",
    "• **`/pet` 育成** — お世話 **+15 C** / 毎日ギフト **+40〜180 C** / ミニゲーム **+10〜90 C** / 冒険 **+80〜350 C**（大成功1.5倍）/ 風邪看病 **+50 C** / 記念日 **+150〜1,500 C**",
    "• **`/gacha` ダブり還元** — 所持済み排出で **+15〜200 C** 還元",
  ].join("\n");

  const spendLines = [
    `• **\`/gacha single\`** (${GACHA_SINGLE_COST} C) / **\`/gacha multi\`** (${GACHA_MULTI_COST} C・SR以上確定 / **${GACHA_PITY_MAX}連でUR天井確定**) — 全 18 種コレクション＆UR限定称号`,
    "• **`/coin shop` → `/coin buy`** (300〜5,000 C) — 称号を購入＆`/coin equip`で装備",
    `• **\`/coin custom-title\`** (${CUSTOM_TITLE_PRICE.toLocaleString()} C) — 好きな文字列で自分だけの専用カスタム称号を作成＆装備`,
    `• **\`/coin custom-role\`** (初回 ${CUSTOM_ROLE_PRICE.toLocaleString()} C / 色・名前変更 ${CUSTOM_ROLE_EDIT_PRICE.toLocaleString()} C) — 自分の好きな色の専用カスタムロールを作成＆付与`,
    "• **`/bet create`** — 試合・大会・イベントの結果にコインを賭ける勝敗予想（的中者で総プール山分け！）",
    "• **`/pet treat`** (50 / 150 / 300 / 600 C) — ペットへ高級おやつ（全回復＆大量XP）",
    "• **`/coin flip`** (10〜5,000 C) / **`/coin slot`** (10〜2,000 C) — 掛け金で勝負",
    "• **`/coin pay`** — サーバーメンバーへコインを送金・プレゼント",
  ].join("\n");

  const footerText =
    balance !== undefined
      ? `現在の所持残高: ${balance.toLocaleString()} コイン ／ 残高詳細: /coin balance ・ 順位: /coin top`
      : "残高確認: /coin balance ・ 富豪ランキング: /coin top";

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle("🪙 サーバーコイン 稼ぎ方＆使い道ガイド")
    .setDescription(
      "普段の会話・ゲーム・ペット育成で貯めたコインを使って、ガチャや称号・高級おやつを楽しめます！",
    )
    .addFields(
      { name: "💰 コインを稼ぐ手段", value: earnLines.slice(0, 1024) },
      { name: "🛒 コインを使う手段", value: spendLines.slice(0, 1024) },
    )
    .setFooter({ text: footerText })
    .setTimestamp();
}
