import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { upsertGuildCoinUser } from "../state.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { getOrCreateCoinProfile, refundCoinAmount } from "./coinManager.js";

export type GuildShopItemKind =
  | "role"
  | "nickname_ticket"
  | "dj_priority"
  | "custom";

export interface GuildShopItem {
  id: string;
  guildId: string;
  name: string;
  description: string;
  price: number;
  kind: GuildShopItemKind;
  roleId?: string;
  stock: number | null; // null = 無制限
  soldCount: number;
  createdAt: number;
}

export interface GuildShopPurchaseRecord {
  id: string;
  guildId: string;
  userId: string;
  userName: string;
  itemId: string;
  itemName: string;
  kind: GuildShopItemKind;
  price: number;
  purchasedAt: number;
  note?: string;
}

interface PersistedShopStore {
  items: GuildShopItem[];
  purchases: GuildShopPurchaseRecord[];
}

const MAX_PURCHASE_HISTORY = 500;
let cachedStore: PersistedShopStore | null = null;
let cachedPath = "";

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "guild-shop.json");
}

function loadStore(): PersistedShopStore {
  const fp = getStorePath();
  if (cachedStore && cachedPath === fp) return cachedStore;
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(
        fs.readFileSync(fp, "utf8"),
      ) as Partial<PersistedShopStore>;
      cachedStore = {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      };
      return cachedStore;
    }
  } catch {
    // ignore
  }
  cachedStore = { items: [], purchases: [] };
  return cachedStore;
}

function saveStore(store: PersistedShopStore): void {
  const fp = getStorePath();
  cachedPath = fp;
  cachedStore = store;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(store, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
}

export function listGuildShopItems(guildId: string): GuildShopItem[] {
  return loadStore()
    .items.filter((i) => i.guildId === guildId)
    .map((i) => ({ ...i }));
}

export function addGuildShopItem(input: {
  guildId: string;
  name: string;
  description?: string;
  price: number;
  kind: GuildShopItemKind;
  roleId?: string;
  stock?: number | null;
}): GuildShopItem {
  const name = input.name.trim();
  if (!name) throw new Error("商品名を入力してください");
  const price = Math.max(1, Math.min(1_000_000, Math.round(input.price)));
  if (input.kind === "role" && !input.roleId?.trim()) {
    throw new Error("ロール景品には付与するロールを指定してください");
  }
  const stock =
    typeof input.stock === "number" && Number.isFinite(input.stock) && input.stock >= 1
      ? Math.round(input.stock)
      : null;

  const item: GuildShopItem = {
    id: `item-${crypto.randomBytes(3).toString("hex")}`,
    guildId: input.guildId,
    name: name.slice(0, 60),
    description: (input.description?.trim() || "サーバー限定カスタム景品").slice(
      0,
      160,
    ),
    price,
    kind: input.kind,
    ...(input.roleId?.trim() ? { roleId: input.roleId.trim() } : {}),
    stock,
    soldCount: 0,
    createdAt: Date.now(),
  };
  const store = loadStore();
  store.items.push(item);
  saveStore(store);
  return { ...item };
}

export function removeGuildShopItem(guildId: string, itemIdOrName: string): boolean {
  const q = itemIdOrName.trim().toLowerCase();
  const store = loadStore();
  const before = store.items.length;
  store.items = store.items.filter(
    (i) =>
      !(
        i.guildId === guildId &&
        (i.id.toLowerCase() === q || i.name.toLowerCase() === q)
      ),
  );
  if (store.items.length === before) return false;
  saveStore(store);
  return true;
}

export function purchaseGuildShopItem(input: {
  guildId: string;
  userId: string;
  userName: string;
  itemIdOrName: string;
  note?: string;
  now?: number;
}): {
  ok: boolean;
  reason?: string;
  item?: GuildShopItem;
  purchase?: GuildShopPurchaseRecord;
  remainingBalance?: number;
} {
  const now = input.now ?? Date.now();
  const q = input.itemIdOrName.trim().toLowerCase();
  const store = loadStore();
  const item = store.items.find(
    (i) =>
      i.guildId === input.guildId &&
      (i.id.toLowerCase() === q || i.name.toLowerCase().includes(q)),
  );
  if (!item) {
    return { ok: false, reason: `該当する商品が見つかりません: \`${input.itemIdOrName}\`` };
  }
  if (item.stock !== null && item.stock <= 0) {
    return { ok: false, reason: `「${item.name}」は売り切れです。` };
  }

  const profile = getOrCreateCoinProfile(
    input.guildId,
    input.userId,
    input.userName,
    now,
  );
  if (profile.balance < item.price) {
    return {
      ok: false,
      reason: `コインが足りません（現在 **${profile.balance.toLocaleString()} C** / 必要 **${item.price.toLocaleString()} C**）。`,
    };
  }

  const remainingBalance = profile.balance - item.price;
  upsertGuildCoinUser(input.guildId, {
    ...profile,
    userName: input.userName || profile.userName,
    balance: remainingBalance,
    updatedAt: now,
  });

  if (item.stock !== null) item.stock -= 1;
  item.soldCount += 1;

  const purchase: GuildShopPurchaseRecord = {
    id: `buy-${crypto.randomBytes(4).toString("hex")}`,
    guildId: input.guildId,
    userId: input.userId,
    userName: input.userName,
    itemId: item.id,
    itemName: item.name,
    kind: item.kind,
    price: item.price,
    purchasedAt: now,
    ...(input.note ? { note: input.note.slice(0, 120) } : {}),
  };
  store.purchases.unshift(purchase);
  if (store.purchases.length > MAX_PURCHASE_HISTORY) {
    store.purchases = store.purchases.slice(0, MAX_PURCHASE_HISTORY);
  }
  saveStore(store);

  return {
    ok: true,
    item: { ...item },
    purchase,
    remainingBalance,
  };
}

export function refundFailedShopPurchase(
  guildId: string,
  userId: string,
  userName: string,
  itemId: string,
  price: number,
): void {
  refundCoinAmount(guildId, userId, userName, price);
  const store = loadStore();
  const item = store.items.find((i) => i.guildId === guildId && i.id === itemId);
  if (item) {
    if (item.stock !== null) item.stock += 1;
    item.soldCount = Math.max(0, item.soldCount - 1);
    saveStore(store);
  }
}

export function listUserShopPurchases(
  guildId: string,
  userId: string,
): GuildShopPurchaseRecord[] {
  return loadStore()
    .purchases.filter((p) => p.guildId === guildId && p.userId === userId)
    .slice(0, 20);
}

export function resetGuildShopForTests(): void {
  cachedStore = null;
  cachedPath = "";
}
