import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildWeatherAreaChoices } from "../src/commands/weather.js";
import {
  buildMorningUmbrellaEmbed,
  describeWeatherCode,
  evaluateDailyUmbrellaForecast,
  evaluateUpcomingRain,
  extractActiveJmaWarnings,
  findWeatherArea,
  shouldSendMorningWeatherReport,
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

  it("毎朝の1日傘予報の送信タイミング判定とEmbed生成が正しく動く", () => {
    const before7 = new Date(2026, 11, 7, 6, 45);
    const at7 = new Date(2026, 11, 7, 7, 5);
    const nextDay7 = new Date(2026, 11, 8, 7, 0);

    assert.equal(
      shouldSendMorningWeatherReport(
        { morningReportEnabled: true, morningReportHour: 7 },
        before7,
      ),
      false,
    );
    assert.equal(
      shouldSendMorningWeatherReport(
        { morningReportEnabled: true, morningReportHour: 7 },
        at7,
      ),
      true,
    );
    // 同日送信済みなら再送しない
    assert.equal(
      shouldSendMorningWeatherReport(
        {
          morningReportEnabled: true,
          morningReportHour: 7,
          lastMorningReportDate: "2026-12-07",
        },
        at7,
      ),
      false,
    );
    // 翌日になれば再び送信対象
    assert.equal(
      shouldSendMorningWeatherReport(
        {
          morningReportEnabled: true,
          morningReportHour: 7,
          lastMorningReportDate: "2026-12-07",
        },
        nextDay7,
      ),
      true,
    );
    // OFF 設定なら送信しない
    assert.equal(
      shouldSendMorningWeatherReport(
        { morningReportEnabled: false, morningReportHour: 7 },
        at7,
      ),
      false,
    );

    const area = findWeatherArea("tokyo")!;
    const dailyUmbrella = evaluateDailyUmbrellaForecast(
      ["2026-12-07T08:00", "2026-12-07T14:00", "2026-12-07T20:00"],
      [20, 70, 50],
      [0, 2.0, 0.5],
    );
    const embed = buildMorningUmbrellaEmbed({
      area,
      temperatureC: 11.2,
      tempMaxC: 15.0,
      tempMinC: 7.5,
      weatherLabel: "☁️ くもり",
      rainSummary: { shouldAlert: false, maxProbability: 20, maxPrecipitationMm: 0 },
      dailyUmbrella,
      activeWarnings: [],
    }).toJSON();

    assert.match(embed.title ?? "", /おはよう天気・今日の傘予報/);
    assert.match(embed.description ?? "", /傘を持っていきましょう/);
    assert.match(embed.fields?.[2]?.value ?? "", /昼\(12-18時\) \*\*70%\*\*/);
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
