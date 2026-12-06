import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildQuakeEmbed,
  formatQuakeScale,
  formatTsunamiStatus,
  matchesQuakeAlert,
  parseP2PQuakeRecords,
} from "../src/discord/quakeAlert.js";
import {
  getChannelQuakeAlert,
  removeChannelQuakeAlert,
  setChannelQuakeAlert,
} from "../src/state.js";

describe("quakeAlert", () => {
  it("震度コード・津波ステータス・P2P地震情報JSONを正しくパースできる", () => {
    assert.equal(formatQuakeScale(30), "震度3");
    assert.equal(formatQuakeScale(45), "震度5弱");
    assert.equal(formatQuakeScale(70), "震度7");
    assert.match(formatTsunamiStatus("None"), /心配はありません/);
    assert.match(formatTsunamiStatus("Warning"), /津波警報/);

    const sample = [
      {
        id: "q-001",
        code: 551,
        earthquake: {
          time: "2026/12/07 07:10:00",
          maxScale: 40,
          domesticTsunami: "None",
          hypocenter: {
            name: "茨城県南部",
            magnitude: 4.8,
            depth: 50,
          },
        },
        points: [
          { pref: "茨城県", addr: "水戸市", scale: 40 },
          { pref: "東京都", addr: "千代田区", scale: 30 },
          { pref: "千葉県", addr: "千葉市", scale: 20 },
        ],
      },
      { id: "ignored", code: 552 }, // 地震情報以外はスキップ
    ];

    const parsed = parseP2PQuakeRecords(sample);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].hypocenterName, "茨城県南部");
    assert.equal(parsed[0].maxScale, 40);
    assert.equal(parsed[0].points.length, 3);

    const embed = buildQuakeEmbed(parsed[0], false).toJSON();
    assert.match(embed.title ?? "", /茨城県南部/);
    assert.match(embed.title ?? "", /震度4/);
    assert.match(embed.fields?.[4]?.value ?? "", /茨城県（震度4）/);
  });

  it("震度しきい値と都道府県フィルタによる通知判定が正しく動く", () => {
    const [quake] = parseP2PQuakeRecords([
      {
        id: "q-002",
        code: 551,
        earthquake: {
          time: "2026/12/07 07:15:00",
          maxScale: 40,
          domesticTsunami: "None",
          hypocenter: { name: "千葉県東方沖", magnitude: 5.1, depth: 30 },
        },
        points: [
          { pref: "千葉県", addr: "銚子市", scale: 40 },
          { pref: "東京都", addr: "新宿区", scale: 20 },
        ],
      },
    ]);

    // 全国・震度3以上 → マッチ
    assert.equal(matchesQuakeAlert(quake, { minScale: 30 }), true);
    // 全国・震度5弱以上 → 不一致
    assert.equal(matchesQuakeAlert(quake, { minScale: 45 }), false);
    // 千葉県・震度4以上 → マッチ
    assert.equal(
      matchesQuakeAlert(quake, { minScale: 40, prefectureFilter: "千葉県" }),
      true,
    );
    // 東京都・震度3以上（東京は震度2のみ）→ 不一致
    assert.equal(
      matchesQuakeAlert(quake, { minScale: 30, prefectureFilter: "東京都" }),
      false,
    );
  });

  it("チャンネル別地震アラート設定の永続化と解除が正しく動く", () => {
    const chId = `__test_quake_ch_${Date.now()}__`;
    try {
      removeChannelQuakeAlert(chId);
      setChannelQuakeAlert({
        channelId: chId,
        minScale: 30,
        prefectureFilter: "東京都",
        updatedAt: Date.now(),
      });
      const loaded = getChannelQuakeAlert(chId);
      assert.ok(loaded);
      assert.equal(loaded.minScale, 30);
      assert.equal(loaded.prefectureFilter, "東京都");

      assert.equal(removeChannelQuakeAlert(chId), true);
      assert.equal(getChannelQuakeAlert(chId), undefined);
    } finally {
      removeChannelQuakeAlert(chId);
    }
  });
});
