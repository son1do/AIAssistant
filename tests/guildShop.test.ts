import assert from "node:assert/strict";
import test from "node:test";
import { refundCoinAmount } from "../src/discord/coinManager.js";
import {
  addGuildShopItem,
  listGuildShopItems,
  listUserShopPurchases,
  purchaseGuildShopItem,
  removeGuildShopItem,
  resetGuildShopForTests,
} from "../src/discord/guildShop.js";

test("guildShop: 出品・コイン不足拒否・購入＆在庫減算・売り切れ拒否・削除が動作する", () => {
  resetGuildShopForTests();
  const gid = `shop-g-${Date.now()}`;
  const uid = `shop-u-${Date.now()}`;

  const item = addGuildShopItem({
    guildId: gid,
    name: "限定VIPロール",
    price: 500,
    kind: "role",
    roleId: "role-123",
    stock: 1,
    description: "VIP カラーロール",
  });
  assert.equal(listGuildShopItems(gid).length, 1);

  // コイン不足で拒否
  const fail1 = purchaseGuildShopItem({
    guildId: gid,
    userId: uid,
    userName: "tester",
    itemIdOrName: item.id,
  });
  assert.equal(fail1.ok, false);

  // コイン付与後に購入成功
  refundCoinAmount(gid, uid, "tester", 800);
  const ok1 = purchaseGuildShopItem({
    guildId: gid,
    userId: uid,
    userName: "tester",
    itemIdOrName: item.id,
  });
  assert.equal(ok1.ok, true);
  assert.equal(ok1.remainingBalance, 300);
  assert.equal(listUserShopPurchases(gid, uid).length, 1);

  // 在庫切れで 2 回目は拒否
  refundCoinAmount(gid, uid, "tester", 500);
  const fail2 = purchaseGuildShopItem({
    guildId: gid,
    userId: uid,
    userName: "tester",
    itemIdOrName: item.id,
  });
  assert.equal(fail2.ok, false);

  assert.equal(removeGuildShopItem(gid, item.id), true);
  assert.equal(listGuildShopItems(gid).length, 0);
  resetGuildShopForTests();
});
