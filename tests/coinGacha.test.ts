import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { coinCommand } from "../src/commands/coin.js";
import {
  buildCoinBalanceEmbed,
  buildCoinLeaderboardEmbed,
  buildGachaCollectionEmbed,
  buildGachaComponents,
  buildGachaResultEmbed,
  buyShopTitle,
  claimDailyCoinBonus,
  equipOwnedTitle,
  executeGachaDraw,
  GACHA_MULTI_COST,
  GACHA_SINGLE_COST,
  rollGachaRarity,
  transferGuildCoins,
} from "../src/discord/coinManager.js";
import {
  addGuildCoins,
  clearGuildCoins,
  getGuildCoinUser,
} from "../src/state.js";

describe("coinManager & gacha", () => {
  it("デイリーログイン連続ボーナス・重複受取拒否・送金・称号購入＆装備が正しく動く", () => {
    const guildId = `guild-coin-test-${Date.now()}`;
    const day1 = new Date(2026, 11, 1, 10, 0, 0);
    const day2 = new Date(2026, 11, 2, 10, 0, 0);
    const day5 = new Date(2026, 11, 5, 10, 0, 0); // 連続途切れ

    try {
      clearGuildCoins(guildId);

      // 1日目: 100C
      const d1 = claimDailyCoinBonus(guildId, "u1", "Alice", day1);
      assert.equal(d1.ok, true);
      assert.equal(d1.reward, 100);
      assert.equal(d1.streak, 1);

      // 同日2回目は拒否
      const d1Dup = claimDailyCoinBonus(guildId, "u1", "Alice", day1);
      assert.equal(d1Dup.ok, false);
      assert.equal(d1Dup.alreadyClaimed, true);

      // 2日目（連続）: 120C
      const d2 = claimDailyCoinBonus(guildId, "u1", "Alice", day2);
      assert.equal(d2.ok, true);
      assert.equal(d2.reward, 120);
      assert.equal(d2.streak, 2);
      assert.equal(d2.profile.balance, 220);

      // 日が空くと連続リセット: 100C
      const d5 = claimDailyCoinBonus(guildId, "u1", "Alice", day5);
      assert.equal(d5.ok, true);
      assert.equal(d5.streak, 1);
      assert.equal(d5.profile.balance, 320);

      // 称号購入（300C）
      const buy = buyShopTitle(guildId, "u1", "Alice", "regular");
      assert.equal(buy.ok, true);
      assert.equal(buy.profile?.balance, 20);
      assert.equal(buy.profile?.equippedTitle, "✨ サーバーの常連");

      // 重複購入は拒否
      const buyDup = buyShopTitle(guildId, "u1", "Alice", "regular");
      assert.equal(buyDup.ok, false);

      // 装備切替
      const eq = equipOwnedTitle(guildId, "u1", "Alice", "✨ サーバーの常連");
      assert.equal(eq.ok, true);

      // 送金
      addGuildCoins(guildId, "u1", "Alice", 500);
      const pay = transferGuildCoins(guildId, "u1", "Alice", "u2", "Bob", 200);
      assert.equal(pay.ok, true);
      assert.equal(getGuildCoinUser(guildId, "u1")?.balance, 320);
      assert.equal(getGuildCoinUser(guildId, "u2")?.balance, 200);

      // 自分宛て送金は拒否
      const selfPay = transferGuildCoins(guildId, "u1", "Alice", "u1", "Alice", 10);
      assert.equal(selfPay.ok, false);

      const balEmbed = buildCoinBalanceEmbed(getGuildCoinUser(guildId, "u1")!, 1).toJSON();
      assert.ok(balEmbed.title?.includes("Alice"));
      const topEmbed = buildCoinLeaderboardEmbed("テストサーバー", guildId).toJSON();
      assert.ok(topEmbed.description?.includes("Alice"));
    } finally {
      clearGuildCoins(guildId);
    }
  });

  it("ガチャ確率・10連SR以上確定・ダブり還元・UR限定称号解放・Embed構築が正しく動く", () => {
    const guildId = `guild-gacha-test-${Date.now()}`;
    try {
      clearGuildCoins(guildId);

      // 残高不足
      const poor = executeGachaDraw(guildId, "u1", "Alice", 1);
      assert.equal(poor.ok, false);

      // 固定乱数で UR（rng = 0）を2回引いて初獲得＋ダブり還元＋UR称号解放を検証
      addGuildCoins(guildId, "u1", "Alice", 2000);
      const firstUr = executeGachaDraw(guildId, "u1", "Alice", 1, Date.now(), () => 0);
      assert.equal(firstUr.ok, true);
      assert.equal(firstUr.pulls[0].item.rarity, "UR");
      assert.equal(firstUr.pulls[0].isNew, true);
      assert.equal(firstUr.pulls[0].refundCoins, 0);
      assert.ok(firstUr.pulls[0].unlockedTitle);
      assert.equal(firstUr.profile.balance, 2000 - GACHA_SINGLE_COST);

      const dupUr = executeGachaDraw(guildId, "u1", "Alice", 1, Date.now(), () => 0);
      assert.equal(dupUr.ok, true);
      assert.equal(dupUr.pulls[0].isNew, false);
      assert.equal(dupUr.pulls[0].refundCoins, 200);
      assert.equal(dupUr.profile.balance, 2000 - GACHA_SINGLE_COST * 2 + 200);

      // 10連: 常に最大値 0.999 を返しても10枠目は SR 以上になること
      const multi = executeGachaDraw(guildId, "u1", "Alice", 10, Date.now(), () => 0.999);
      assert.equal(multi.ok, true);
      assert.equal(multi.pulls.length, 10);
      assert.equal(multi.cost, GACHA_MULTI_COST);
      assert.equal(multi.pulls[0].item.rarity, "R");
      assert.notEqual(multi.pulls[9].item.rarity, "R");
      assert.equal(rollGachaRarity(true, () => 0.999), "SR");

      const resEmbed = buildGachaResultEmbed("Alice", multi).toJSON();
      assert.ok(resEmbed.title?.includes("10連"));
      const colEmbed = buildGachaCollectionEmbed(multi.profile).toJSON();
      assert.equal(colEmbed.fields?.length, 4);
      for (const f of colEmbed.fields ?? []) {
        assert.ok(f.value.length <= 1024);
      }
      const rows = buildGachaComponents("u1");
      assert.equal(rows[0].components.length, 2);
    } finally {
      clearGuildCoins(guildId);
    }
  });

  it("/coin shop は interaction.guild が未キャッシュでも称号ショップ Embed を正常に開ける", async () => {
    const guildId = `guild-coin-shop-${Date.now()}`;
    try {
      clearGuildCoins(guildId);
      addGuildCoins(guildId, "u1", "Alice", 500);

      let replied: { embeds?: Array<{ toJSON(): { title?: string; description?: string } }> } | null =
        null;
      const mockInteraction = {
        guildId,
        guild: null,
        user: { id: "u1", displayName: "Alice", username: "alice" },
        member: { displayName: "Alice" },
        options: {
          getSubcommand: () => "shop",
        },
        reply: async (payload: typeof replied) => {
          replied = payload;
        },
      };

      await coinCommand.execute(
        mockInteraction as unknown as Parameters<typeof coinCommand.execute>[0],
      );
      assert.ok(replied?.embeds && replied.embeds.length === 1);
      const json = replied.embeds[0].toJSON();
      assert.match(json.title ?? "", /称号ショップ/);
      assert.match(json.description ?? "", /サーバーの常連/);
    } finally {
      clearGuildCoins(guildId);
    }
  });
});
