import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildBirthdayCelebrateEmbed,
  daysUntilBirthday,
  isBirthdayToday,
  isValidBirthdayDate,
} from "../src/discord/birthdayManager.js";
import {
  getGuildBirthdayConfig,
  getGuildBirthdays,
  removeGuildBirthday,
  removeGuildBirthdayConfig,
  setGuildBirthday,
  setGuildBirthdayConfig,
} from "../src/state.js";

describe("birthdayManager", () => {
  it("有効・無効な月日とうるう年を含む当日判定・残り日数計算が正しく動く", () => {
    assert.equal(isValidBirthdayDate(1, 31), true);
    assert.equal(isValidBirthdayDate(2, 29), true);
    assert.equal(isValidBirthdayDate(2, 30), false);
    assert.equal(isValidBirthdayDate(4, 31), false);
    assert.equal(isValidBirthdayDate(13, 1), false);

    // 通常日
    assert.equal(
      isBirthdayToday({ month: 12, day: 7 }, new Date(2026, 11, 7)),
      true,
    );
    assert.equal(
      isBirthdayToday({ month: 12, day: 8 }, new Date(2026, 11, 7)),
      false,
    );

    // 2/29 生まれ：平年（2026）は 2/28 にお祝い、うるう年（2028）は 2/29
    assert.equal(
      isBirthdayToday({ month: 2, day: 29 }, new Date(2026, 1, 28)),
      true,
    );
    assert.equal(
      isBirthdayToday({ month: 2, day: 29 }, new Date(2028, 1, 28)),
      false,
    );
    assert.equal(
      isBirthdayToday({ month: 2, day: 29 }, new Date(2028, 1, 29)),
      true,
    );

    // 残り日数
    assert.equal(
      daysUntilBirthday({ month: 12, day: 7 }, new Date(2026, 11, 7)),
      0,
    );
    assert.equal(
      daysUntilBirthday({ month: 12, day: 10 }, new Date(2026, 11, 7)),
      3,
    );
    // 年跨ぎ（12/31 -> 1/2 は 2 日後）
    assert.equal(
      daysUntilBirthday({ month: 1, day: 2 }, new Date(2026, 11, 31)),
      2,
    );
  });

  it("お祝い Embed 構築と誕生日・サーバー設定の永続化が正しく動く", () => {
    const guildId = `__test_bday_guild_${Date.now()}__`;
    const userId = "u-bday-1";
    const entry = {
      userId,
      userName: "太郎",
      month: 5,
      day: 12,
      note: "ラーメンが好き",
      updatedAt: Date.now(),
    };

    const embed = buildBirthdayCelebrateEmbed(
      entry,
      "太郎さん、お誕生日おめでとうございます！",
    ).toJSON();
    assert.match(embed.title ?? "", /太郎/);
    assert.match(embed.description ?? "", /おめでとうございます/);

    try {
      setGuildBirthday(guildId, entry);
      setGuildBirthdayConfig({
        guildId,
        channelId: "ch-bday-1",
        hour: 9,
        updatedAt: Date.now(),
      });

      assert.equal(getGuildBirthdays(guildId).length, 1);
      assert.equal(getGuildBirthdayConfig(guildId)?.hour, 9);

      assert.equal(removeGuildBirthday(guildId, userId), true);
      assert.equal(getGuildBirthdays(guildId).length, 0);
      assert.equal(removeGuildBirthdayConfig(guildId), true);
      assert.equal(getGuildBirthdayConfig(guildId), undefined);
    } finally {
      removeGuildBirthday(guildId, userId);
      removeGuildBirthdayConfig(guildId);
    }
  });
});
