import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import {
  buildBetV2Payload,
  cancelBetEvent,
  computeBetPoolStats,
  createBetEvent,
  placeBetWager,
  resolveBetEvent,
} from "../src/discord/betManager.js";
import {
  buyCustomTitle,
  chargeCustomRolePurchase,
  CUSTOM_ROLE_EDIT_PRICE,
  CUSTOM_ROLE_PRICE,
  CUSTOM_TITLE_PRICE,
  executeGachaDraw,
  GACHA_PITY_MAX,
  parseCustomRoleColor,
  refundCoinAmount,
} from "../src/discord/coinManager.js";
import {
  addGuildCoins,
  clearGuildCoins,
  getGuildCoinUser,
  resetCommunityExtrasForTests,
} from "../src/state.js";

describe("コイン経済拡張（カスタム称号・カスタムロール・ガチャ天井・/bet）", () => {
  it("ガチャ 50 連天井で必ず UR が排出されカウントがリセットされる", () => {
    const gid = "g-pity-1";
    clearGuildCoins(gid);
    addGuildCoins(gid, "u-pity", "PityUser", 10_000);

    // 常に最下位レアが出る RNG で 40 回（10連×4）回す
    for (let i = 0; i < 4; i++) {
      const r = executeGachaDraw(gid, "u-pity", "PityUser", 10, Date.now(), () => 0.99);
      assert.equal(r.ok, true);
      assert.equal(r.pityTriggered, false);
      assert.equal(r.pityCountAfter, (i + 1) * 10);
    }

    // 5回目の10連（累計50回目）で天井 UR が発動し、カウントが 0 に戻る
    const fifth = executeGachaDraw(gid, "u-pity", "PityUser", 10, Date.now(), () => 0.99);
    assert.equal(fifth.ok, true);
    assert.equal(fifth.pityTriggered, true);
    assert.equal(fifth.pityCountAfter, 0);
    assert.equal(fifth.pulls[9]?.item.rarity, "UR");
    assert.equal(fifth.pulls[9]?.isPity, true);
    assert.equal(GACHA_PITY_MAX, 50);
  });

  it("専用カスタム称号を購入・装備でき、残高不足や重複を拒否する", () => {
    const gid = "g-ctitle-1";
    clearGuildCoins(gid);
    addGuildCoins(gid, "u-1", "Alice", 1000);

    const failLow = buyCustomTitle(gid, "u-1", "Alice", "伝説の猫");
    assert.equal(failLow.ok, false);

    addGuildCoins(gid, "u-1", "Alice", CUSTOM_TITLE_PRICE);
    const ok = buyCustomTitle(gid, "u-1", "Alice", "伝説の猫");
    assert.equal(ok.ok, true);
    assert.equal(ok.title, "伝説の猫");
    assert.equal(ok.profile?.equippedTitle, "伝説の猫");
    assert.equal(ok.profile?.balance, 1000);

    const dup = buyCustomTitle(gid, "u-1", "Alice", "伝説の猫");
    assert.equal(dup.ok, false);
  });

  it("カスタムロールの色パースと初回購入・変更課金・返金が正しく動作する", () => {
    assert.equal(parseCustomRoleColor("#ff66aa"), 0xff66aa);
    assert.equal(parseCustomRoleColor("赤"), 0xe74c3c);
    assert.equal(parseCustomRoleColor("gold"), 0xf1c40f);
    assert.equal(parseCustomRoleColor("not-a-color"), null);

    const gid = "g-crole-1";
    clearGuildCoins(gid);
    addGuildCoins(gid, "u-2", "Bob", CUSTOM_ROLE_PRICE + CUSTOM_ROLE_EDIT_PRICE);

    const first = chargeCustomRolePurchase(gid, "u-2", "Bob", false);
    assert.equal(first.ok, true);
    assert.equal(first.cost, CUSTOM_ROLE_PRICE);
    assert.equal(first.profile.balance, CUSTOM_ROLE_EDIT_PRICE);

    const edit = chargeCustomRolePurchase(gid, "u-2", "Bob", true);
    assert.equal(edit.ok, true);
    assert.equal(edit.cost, CUSTOM_ROLE_EDIT_PRICE);
    assert.equal(edit.profile.balance, 0);

    const refunded = refundCoinAmount(gid, "u-2", "Bob", CUSTOM_ROLE_EDIT_PRICE);
    assert.equal(refunded.balance, CUSTOM_ROLE_EDIT_PRICE);
  });

  it("/bet の作成・ベット・オッズ計算・勝者配当・中止返金・V2 パネルが正しく動作する", () => {
    const gid = "g-bet-1";
    clearGuildCoins(gid);
    resetCommunityExtrasForTests();
    addGuildCoins(gid, "u-a", "Alice", 1000);
    addGuildCoins(gid, "u-b", "Bob", 1000);

    const ev = createBetEvent({
      guildId: gid,
      channelId: "ch-1",
      title: "週末スプラ決勝",
      options: ["チームA", "チームB"],
      creatorId: "u-host",
      creatorName: "Host",
    });

    const b1 = placeBetWager({
      betId: ev.id,
      userId: "u-a",
      userName: "Alice",
      optionIndex: 0,
      amount: 300,
    });
    assert.equal(b1.ok, true);

    const b2 = placeBetWager({
      betId: ev.id,
      userId: "u-b",
      userName: "Bob",
      optionIndex: 1,
      amount: 700,
    });
    assert.equal(b2.ok, true);

    // 別選択肢への乗り換えは不可
    const bSwitch = placeBetWager({
      betId: ev.id,
      userId: "u-a",
      userName: "Alice",
      optionIndex: 1,
      amount: 100,
    });
    assert.equal(bSwitch.ok, false);

    const stats = computeBetPoolStats(b2.event!);
    assert.equal(stats.totalPool, 1000);
    assert.equal(stats.perOption[0]?.odds, 3.33);
    assert.equal(stats.perOption[1]?.odds, 1.43);

    const payload = buildBetV2Payload(b2.event!);
    assert.equal(payload.flags, MessageFlags.IsComponentsV2);

    const resolved = resolveBetEvent(ev.id, 0);
    assert.equal(resolved.ok, true);
    assert.equal(resolved.refundedAll, false);
    assert.equal(resolved.payouts[0]?.payout, 1000);
    // Alice: 1000 - 300 + 1000 = 1700 / Bob: 1000 - 700 = 300
    assert.equal(getGuildCoinUser(gid, "u-a")?.balance, 1700);
    assert.equal(getGuildCoinUser(gid, "u-b")?.balance, 300);

    // 中止時の全額返金テスト
    const ev2 = createBetEvent({
      guildId: gid,
      channelId: "ch-1",
      title: "中止テスト",
      options: ["勝ち", "負け"],
      creatorId: "u-host",
      creatorName: "Host",
    });
    placeBetWager({
      betId: ev2.id,
      userId: "u-b",
      userName: "Bob",
      optionIndex: 0,
      amount: 200,
    });
    assert.equal(getGuildCoinUser(gid, "u-b")?.balance, 100);
    const cancelled = cancelBetEvent(ev2.id);
    assert.equal(cancelled.ok, true);
    assert.equal(cancelled.refundedTotal, 200);
    assert.equal(getGuildCoinUser(gid, "u-b")?.balance, 300);
  });
});
