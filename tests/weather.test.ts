import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildWeatherAreaChoices } from "../src/commands/weather.js";
import {
  describeWeatherCode,
  evaluateDailyUmbrellaForecast,
  evaluateUpcomingRain,
  extractActiveJmaWarnings,
  findWeatherArea,
} from "../src/discord/weatherAlert.js";
import {
  getChannelWeatherAlert,
  removeChannelWeatherAlert,
  setChannelWeatherAlert,
} from "../src/state.js";

describe("weatherAlert", () => {
  it("地域検索・オートコンプリート・天気コード変換が正しく動く", () => {
    assert.equal(findWeatherArea("tokyo")?.jmaCode, "130000");
    assert.equal(findWeatherArea("大阪")?.key, "osaka");
    assert.equal(findWeatherArea("存在しない地域"), undefined);

    const choices = buildWeatherAreaChoices("福岡");
    assert.equal(choices.length, 1);
    assert.equal(choices[0].value, "fukuoka");

    assert.match(describeWeatherCode(0), /快晴/);
    assert.match(describeWeatherCode(63), /雨/);
    assert.match(describeWeatherCode(95), /雷雨/);
  });

  it("気象庁 JSON から解除済み以外の警報・特別警報を抽出できる", () => {
    const sampleJma = {
      areaTypes: [
        {
          areas: [
            {
              warnings: [
                { code: "03", status: "発表" }, // 大雨警報
                { code: "05", status: "解除" }, // 解除済みは除外
                { code: "33", status: "継続" }, // 大雨特別警報
                { code: "10", status: "発表" }, // 注意報コードは除外
              ],
            },
          ],
        },
      ],
    };

    const warnings = extractActiveJmaWarnings(sampleJma);
    assert.deepEqual(warnings.sort(), ["大雨特別警報", "大雨警報"]);
  });

  it("直近3時間以内の雨雲接近（傘アラート）を正しく判定できる", () => {
    const now = new Date("2026-12-07T09:00:00+09:00");
    const times = [
      "2026-12-07T09:00:00+09:00",
      "2026-12-07T10:00:00+09:00",
      "2026-12-07T11:00:00+09:00",
      "2026-12-07T15:00:00+09:00", // 3時間より先は無視
    ];

    const rainy = evaluateUpcomingRain(
      times,
      [20, 75, 40, 100],
      [0.0, 2.5, 0.2, 10.0],
      now,
    );
    assert.equal(rainy.shouldAlert, true);
    assert.equal(rainy.maxProbability, 75);
    assert.equal(rainy.maxPrecipitationMm, 2.5);
    assert.equal(rainy.firstRainHourLabel, "10:00");

    const clear = evaluateUpcomingRain(
      times,
      [10, 20, 30, 90],
      [0.0, 0.0, 0.1, 5.0],
      now,
    );
    assert.equal(clear.shouldAlert, false);
    assert.equal(clear.maxProbability, 30);
  });

  it("朝〜夜の1日傘予報を時間帯別に集計し3段階で判定できる", () => {
    const times = [
      "2026-12-07T03:00", // 深夜は対象外
      "2026-12-07T08:00",
      "2026-12-07T14:00",
      "2026-12-07T20:00",
    ];

    const nightRain = evaluateDailyUmbrellaForecast(
      times,
      [90, 10, 40, 80],
      [5.0, 0.0, 0.3, 2.0],
    );
    assert.equal(nightRain.umbrellaLevel, "needed");
    assert.equal(nightRain.firstRainHourLabel, "20:00");
    assert.deepEqual(
      nightRain.slots.map((s) => s.maxProbability),
      [10, 40, 80],
    );

    const folding = evaluateDailyUmbrellaForecast(
      times,
      [0, 10, 35, 20],
      [0, 0, 0.1, 0],
    );
    assert.equal(folding.umbrellaLevel, "folding");

    const sunny = evaluateDailyUmbrellaForecast(
      times,
      [0, 10, 20, 10],
      [0, 0, 0, 0],
    );
    assert.equal(sunny.umbrellaLevel, "none");
  });

  it("天気アラート設定の永続化と解除が正しく動く", () => {
    const chId = "__test_weather_ch__";
    try {
      removeChannelWeatherAlert(chId);
      setChannelWeatherAlert({
        channelId: chId,
        areaKey: "tokyo",
        areaName: "東京都（東京）",
      });
      assert.equal(getChannelWeatherAlert(chId)?.areaKey, "tokyo");
      assert.equal(removeChannelWeatherAlert(chId), true);
      assert.equal(getChannelWeatherAlert(chId), undefined);
    } finally {
      removeChannelWeatherAlert(chId);
    }
  });
});
