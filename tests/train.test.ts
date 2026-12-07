import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildTrainAlertChoices,
  buildTrainLineChoices,
} from "../src/commands/train.js";
import {
  buildTrainStatusEmbed,
  isWithinCommuteWindow,
  matchDelayedLines,
  parseTetsudoDelayJson,
  shouldNotifyTrainDelay,
} from "../src/discord/trainStatus.js";
import {
  getChannelTrainAlerts,
  removeTrainAlert,
  saveTrainAlert,
  type TrainAlertEntry,
} from "../src/state.js";

describe("trainStatus", () => {
  it("delay.json パース・路線マッチング・Embed 構築が正しく動く", () => {
    const raw = [
      { name: "山手線", company: "JR東日本", lastupdate_gmt: 1700000000 },
      { name: "中央線快速電車", company: "JR東日本", lastupdate_gmt: 1700000000 },
      { name: "御堂筋線", company: "Osaka Metro" },
    ];
    const items = parseTetsudoDelayJson(raw);
    assert.equal(items.length, 3);

    assert.equal(matchDelayedLines(items, "山手線").length, 1);
    assert.equal(matchDelayedLines(items, "JR山手線").length, 1);
    assert.equal(matchDelayedLines(items, "中央線").length, 1);
    assert.equal(matchDelayedLines(items, "東海道線").length, 0);

    const delayedEmbed = buildTrainStatusEmbed(
      "山手線",
      matchDelayedLines(items, "山手線"),
      3,
      true,
    ).toJSON();
    assert.match(delayedEmbed.title ?? "", /山手線/);
    assert.match(delayedEmbed.description ?? "", /遅延・運転見合わせ/);

    const normalEmbed = buildTrainStatusEmbed("東海道線", [], 3, false).toJSON();
    assert.match(normalEmbed.description ?? "", /平常運転/);
  });

  it("通勤時間帯判定と通知条件（正常→異常・クールダウン・終日モード）が正しく動く", () => {
    const morning = new Date(2026, 11, 7, 8, 15);
    const afternoon = new Date(2026, 11, 7, 14, 0);

    assert.equal(isWithinCommuteWindow(morning), true);
    assert.equal(isWithinCommuteWindow(afternoon), false);

    // 朝のみモード：朝に正常→遅延なら true、昼なら false
    assert.equal(
      shouldNotifyTrainDelay({ commuteOnly: true, wasDelayed: false }, true, morning),
      true,
    );
    assert.equal(
      shouldNotifyTrainDelay({ commuteOnly: true, wasDelayed: false }, true, afternoon),
      false,
    );
    // 終日モード：昼でも true
    assert.equal(
      shouldNotifyTrainDelay({ commuteOnly: false, wasDelayed: false }, true, afternoon),
      true,
    );
    // 遅延継続中＆クールダウン（2時間）以内なら false
    assert.equal(
      shouldNotifyTrainDelay(
        {
          commuteOnly: false,
          wasDelayed: true,
          lastNotifiedAt: afternoon.getTime() - 30 * 60 * 1000,
        },
        true,
        afternoon,
      ),
      false,
    );
    // 正常なら false
    assert.equal(
      shouldNotifyTrainDelay({ commuteOnly: false, wasDelayed: false }, false, morning),
      false,
    );
  });

  it("路線監視の永続化・削除・オートコンプリート候補構築が正しく動く", () => {
    const lineChoices = buildTrainLineChoices("山手");
    assert.equal(lineChoices.some((c) => c.value === "山手線"), true);

    const entry: TrainAlertEntry = {
      id: `__test_train_${Date.now()}`,
      channelId: "__test_train_ch__",
      userId: "u-train-1",
      lineName: "山手線",
      commuteOnly: true,
      createdAt: Date.now(),
    };
    try {
      saveTrainAlert(entry);
      const list = getChannelTrainAlerts("__test_train_ch__");
      assert.equal(list.some((t) => t.id === entry.id), true);

      const alertChoices = buildTrainAlertChoices("山手", list);
      assert.equal(alertChoices.some((c) => c.value === entry.id), true);

      assert.ok(removeTrainAlert(entry.id));
      assert.equal(
        getChannelTrainAlerts("__test_train_ch__").some((t) => t.id === entry.id),
        false,
      );
    } finally {
      removeTrainAlert(entry.id);
    }
  });
});
