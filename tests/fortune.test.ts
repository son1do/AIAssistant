import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFortuneEmbed, rollFortuneRank } from "../src/discord/fortune.js";
import {
  deleteUserDailyFortuneForTest,
  getUserDailyFortune,
  setUserDailyFortune,
  type DailyFortuneEntry,
} from "../src/state.js";

describe("daily fortune", () => {
  it("重み付き確率で超大吉〜大凶まで境界値どおりに抽選できる", () => {
    assert.equal(rollFortuneRank(0.0), "超大吉");
    assert.equal(rollFortuneRank(0.029), "超大吉");
    assert.equal(rollFortuneRank(0.03), "大吉");
    assert.equal(rollFortuneRank(0.979), "凶");
    assert.equal(rollFortuneRank(0.98), "大凶");
    assert.equal(rollFortuneRank(0.999), "大凶");
  });

  it("1日1回の結果を永続化し、日付が変わると未取得扱いになる", () => {
    const userId = "__test_fortune_user_999999__";
    const entry: DailyFortuneEntry = {
      dateKey: "2026-12-06",
      rank: "大吉",
      headline: "最高のアイデアが閃く日！",
      workOrStudy: "集中力抜群で一気に進む。",
      socialOrLove: "久しぶりの連絡に吉あり。",
      moneyOrLuck: "思わぬ掘り出し物に出会えそう。",
      luckyItem: "青いボールペン",
      luckyColor: "ロイヤルブルー",
      advice: "迷ったらワクワクする方を選ぼう！",
    };

    try {
      setUserDailyFortune(userId, entry);
      assert.deepEqual(getUserDailyFortune(userId, "2026-12-06"), entry);
      assert.equal(getUserDailyFortune(userId, "2026-12-07"), undefined);

      const firstEmbed = buildFortuneEmbed("太郎", entry, false).toJSON();
      assert.match(firstEmbed.title ?? "", /太郎/);
      assert.match(firstEmbed.description ?? "", /大吉/);
      assert.doesNotMatch(firstEmbed.footer?.text ?? "", /すでに引いています/);

      const secondEmbed = buildFortuneEmbed("太郎", entry, true).toJSON();
      assert.match(secondEmbed.footer?.text ?? "", /すでに引いています/);
    } finally {
      deleteUserDailyFortuneForTest(userId);
    }
  });
});
