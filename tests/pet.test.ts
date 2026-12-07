import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyPetDecay,
  buildPetComponents,
  buildPetEmbed,
  clearPetCooldownsForTest,
  createInitialGuildPet,
  getNextEvolutionLevel,
  getPetLevelFromXp,
  getPetStageInfo,
  performPetCareAction,
} from "../src/discord/petManager.js";
import { getGuildPet, removeGuildPet, setGuildPet } from "../src/state.js";

describe("petManager", () => {
  it("レベル計算と4段階進化テーブルが正しく動作する", () => {
    assert.equal(getPetLevelFromXp(0), 1);
    assert.equal(getPetLevelFromXp(25), 2);
    assert.equal(getPetLevelFromXp(100), 3);

    assert.equal(getPetStageInfo("cat", 1).stage, 0);
    assert.equal(getPetStageInfo("cat", 3).stage, 1);
    assert.equal(getPetStageInfo("cat", 7).stage, 2);
    assert.equal(getPetStageInfo("cat", 15).stage, 3);
    assert.equal(getNextEvolutionLevel("cat", 1), 3);
    assert.equal(getNextEvolutionLevel("cat", 15), null);
  });

  it("時間経過による自然減少とお世話アクション・クールダウン・進化・永続化が正しく動く", () => {
    const guildId = `guild-pet-test-${Date.now()}`;
    const t0 = 1_700_000_000_000;
    clearPetCooldownsForTest();

    try {
      removeGuildPet(guildId);
      const initial = createInitialGuildPet(guildId, "たまごっち", "dragon", t0);
      setGuildPet(initial);
      assert.equal(getGuildPet(guildId)?.name, "たまごっち");

      // 5時間経過: hunger -15, happiness -10, cleanliness -10
      const decayed = applyPetDecay(initial, t0 + 5 * 60 * 60 * 1000);
      assert.equal(decayed.hunger, 65);
      assert.equal(decayed.happiness, 70);
      assert.equal(decayed.cleanliness, 80);

      // 餌やり
      const feedRes = performPetCareAction(
        decayed,
        "feed",
        "u1",
        "Alice",
        t0 + 5 * 60 * 60 * 1000,
      );
      assert.equal(feedRes.ok, true);
      assert.equal(feedRes.pet.hunger, 93);
      assert.equal(feedRes.pet.xp, 15);
      assert.equal(feedRes.pet.careCounts["u1"].count, 1);

      // 同一ユーザー連続お世話はクールダウンで拒否
      const blocked = performPetCareAction(
        feedRes.pet,
        "play",
        "u1",
        "Alice",
        t0 + 5 * 60 * 60 * 1000 + 5_000,
      );
      assert.equal(blocked.ok, false);
      assert.ok((blocked.cooldownRemainingSec ?? 0) > 0);

      // 別ユーザーなら即お世話可能＆Lv.3 到達で進化する
      const almostEvo = { ...feedRes.pet, xp: 90, level: 2 };
      const evoRes = performPetCareAction(
        almostEvo,
        "play",
        "u2",
        "Bob",
        t0 + 5 * 60 * 60 * 1000 + 5_000,
      );
      assert.equal(evoRes.ok, true);
      assert.equal(evoRes.leveledUp, true);
      assert.equal(evoRes.evolved, true);
      assert.equal(evoRes.pet.level, 3);
      assert.ok(evoRes.eventMessage?.includes("進化"));

      const embed = buildPetEmbed(evoRes.pet, evoRes.eventMessage).toJSON();
      assert.ok(embed.title?.includes("たまごっち"));
      for (const f of embed.fields ?? []) {
        assert.ok(f.value.length <= 1024);
      }
      const rows = buildPetComponents();
      assert.equal(rows[0].components.length, 4);

      assert.equal(removeGuildPet(guildId), true);
      assert.equal(getGuildPet(guildId), undefined);
    } finally {
      removeGuildPet(guildId);
      clearPetCooldownsForTest();
    }
  });
});
