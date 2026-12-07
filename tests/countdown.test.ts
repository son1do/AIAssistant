import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCountdownChoices } from "../src/commands/countdown.js";
import {
  buildCountdownEmbed,
  calculateDaysRemaining,
  parseTargetDateInput,
  shouldNotifyCountdown,
} from "../src/discord/countdownManager.js";
import {
  getChannelCountdowns,
  removeCountdown,
  saveCountdown,
  type CountdownEntry,
} from "../src/state.js";

describe("countdownManager", () => {
  it("日付入力パース（YYYY-MM-DD / MM/DD 年跨ぎ / 不正日付拒否）が正しく動く", () => {
    const now = new Date(2026, 11, 7); // 2026-12-07
    assert.equal(parseTargetDateInput("2026-12-25", now), "2026-12-25");
    assert.equal(parseTargetDateInput("2027/1/5", now), "2027-01-05");
    assert.equal(parseTargetDateInput("12/25", now), "2026-12-25");
    // 過去の日付は来年として解釈
    assert.equal(parseTargetDateInput("01/10", now), "2027-01-10");
    // 存在しない日付は null
    assert.equal(parseTargetDateInput("2026-02-30", now), null);
    assert.equal(parseTargetDateInput("invalid", now), null);
  });

  it("残り日数と節目・毎日モードの通知判定が正しく動く", () => {
    const target = "2026-12-14";
    assert.equal(calculateDaysRemaining(target, new Date(2026, 11, 7)), 7);
    assert.equal(calculateDaysRemaining(target, new Date(2026, 11, 14)), 0);
    assert.equal(calculateDaysRemaining(target, new Date(2026, 11, 15)), -1);

    // 7日前の朝7時（通知時刻8時前）→ まだ発火しない
    assert.equal(
      shouldNotifyCountdown(
        { targetDate: target, mode: "milestones", hour: 8 },
        new Date(2026, 11, 7, 7, 30),
      ).due,
      false,
    );
    // 7日前の朝8時 → 節目なので発火
    assert.equal(
      shouldNotifyCountdown(
        { targetDate: target, mode: "milestones", hour: 8 },
        new Date(2026, 11, 7, 8, 5),
      ).due,
      true,
    );
    // 5日前（節目外）→ milestones なら発火しない、daily なら発火する
    assert.equal(
      shouldNotifyCountdown(
        { targetDate: target, mode: "milestones", hour: 8 },
        new Date(2026, 11, 9, 8, 5),
      ).due,
      false,
    );
    assert.equal(
      shouldNotifyCountdown(
        { targetDate: target, mode: "daily", hour: 8 },
        new Date(2026, 11, 9, 8, 5),
      ).due,
      true,
    );
    // 同日通知済みなら再発火しない
    assert.equal(
      shouldNotifyCountdown(
        {
          targetDate: target,
          mode: "daily",
          hour: 8,
          lastNotifiedDate: "2026-12-09",
        },
        new Date(2026, 11, 9, 9, 0),
      ).due,
      false,
    );
  });

  it("Embed 構築・永続化・削除・オートコンプリート候補構築が正しく動く", () => {
    const entry: CountdownEntry = {
      id: `__test_cd_${Date.now()}`,
      channelId: "__test_cd_ch__",
      userId: "u-cd-1",
      title: "新作ゲーム発売日",
      targetDate: "2026-12-25",
      mode: "milestones",
      hour: 8,
      note: "予約済み",
      createdAt: Date.now(),
    };

    const embed = buildCountdownEmbed(entry, 1).toJSON();
    assert.match(embed.title ?? "", /新作ゲーム発売日/);
    assert.match(embed.description ?? "", /いよいよ明日/);

    try {
      saveCountdown(entry);
      const list = getChannelCountdowns("__test_cd_ch__");
      assert.equal(list.some((c) => c.id === entry.id), true);

      const choices = buildCountdownChoices("新作", list);
      assert.equal(choices.some((c) => c.value === entry.id), true);

      assert.ok(removeCountdown(entry.id));
      assert.equal(
        getChannelCountdowns("__test_cd_ch__").some((c) => c.id === entry.id),
        false,
      );
    } finally {
      removeCountdown(entry.id);
    }
  });
});
