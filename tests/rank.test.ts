import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildRankCardEmbed,
  buildXpProgressBar,
  calculateLevelFromXp,
  getRankTitleForLevel,
  MAX_RANK_LEVEL,
  xpRequiredForLevel,
} from "../src/discord/rankSystem.js";
import {
  clearGuildUserXpForTest,
  getAllGuildUserXp,
  getGuildRankConfig,
  removeGuildRankConfig,
  setGuildRankConfig,
  setGuildUserXp,
} from "../src/state.js";

describe("rankSystem", () => {
  it("XP からレベル・進捗率・称号・プログレスバーを正しく計算できる", () => {
    assert.equal(xpRequiredForLevel(1), 0);
    assert.equal(xpRequiredForLevel(2), 100);
    assert.equal(xpRequiredForLevel(3), 250);

    const lv1 = calculateLevelFromXp(50);
    assert.equal(lv1.level, 1);
    assert.equal(lv1.currentLevelXp, 50);
    assert.equal(lv1.nextLevelXp, 100);
    assert.equal(lv1.progressRatio, 0.5);

    const lv2 = calculateLevelFromXp(100);
    assert.equal(lv2.level, 2);
    assert.equal(lv2.currentLevelXp, 0);

    const lv3 = calculateLevelFromXp(250);
    assert.equal(lv3.level, 3);

    assert.match(getRankTitleForLevel(1), /ルーキー/);
    assert.match(getRankTitleForLevel(5), /常連/);
    assert.match(getRankTitleForLevel(50), /神話級マスター/);
    assert.match(getRankTitleForLevel(75), /星界の覇者/);
    assert.match(getRankTitleForLevel(100), /世紀の英雄/);
    assert.match(getRankTitleForLevel(150), /永遠の超越者/);
    assert.match(getRankTitleForLevel(200), /龍神クラス/);
    assert.match(getRankTitleForLevel(300), /天界の創造主/);
    assert.match(getRankTitleForLevel(500), /宇宙の絶対神/);
    assert.equal(MAX_RANK_LEVEL, 500);
    assert.equal(calculateLevelFromXp(xpRequiredForLevel(500)).level, 500);

    assert.match(buildXpProgressBar(0.5, 10), /█████░░░░░.*50%/);
  });

  it("ランクカード Embed・ユーザーXPランキング・報酬ロール設定の永続化が正しく動く", () => {
    const guildId = `__test_rank_guild_${Date.now()}__`;
    const entry1 = {
      userId: "u1",
      userName: "太郎",
      xp: 300,
      level: 3,
      messages: 10,
      commands: 5,
      updatedAt: Date.now(),
    };
    const entry2 = {
      userId: "u2",
      userName: "花子",
      xp: 800,
      level: 5,
      messages: 30,
      commands: 12,
      updatedAt: Date.now(),
    };

    const card = buildRankCardEmbed(entry2, 1, 2).toJSON();
    assert.match(card.title ?? "", /花子/);
    assert.match(card.description ?? "", /常連/);
    assert.match(card.fields?.[0]?.value ?? "", /#1/);

    try {
      setGuildUserXp(guildId, entry1);
      setGuildUserXp(guildId, entry2);
      const ranking = getAllGuildUserXp(guildId);
      assert.equal(ranking.length, 2);
      assert.equal(ranking[0].userId, "u2");

      setGuildRankConfig({
        guildId,
        notifyLevelUp: true,
        notifyChannelId: "ch-lvl",
        roleRewards: { 5: "role-5" },
        updatedAt: Date.now(),
      });
      const cfg = getGuildRankConfig(guildId);
      assert.equal(cfg.notifyLevelUp, true);
      assert.equal(cfg.roleRewards[5], "role-5");
    } finally {
      clearGuildUserXpForTest(guildId);
      removeGuildRankConfig(guildId);
    }
    assert.equal(getAllGuildUserXp(guildId).length, 0);
  });
});
