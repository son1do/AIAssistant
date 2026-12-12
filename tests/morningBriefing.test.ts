import assert from "node:assert/strict";
import test from "node:test";
import {
  computeLifeIndices,
  isMorningBriefingDue,
  resetMorningBriefingForTests,
  updateMorningBriefingConfig,
} from "../src/discord/morningBriefing.js";

test("morningBriefing: 生活指数計算・配信スケジュール判定・都市プリセット設定が動作する", () => {
  resetMorningBriefingForTests();

  // 雨天・春花粉
  const rainy = computeLifeIndices(
    {
      weatherCode: 63,
      weatherLabel: "🌧️ 雨",
      tempMaxC: 16,
      tempMinC: 10,
      precipProbPct: 85,
      uvIndexMax: 2,
      windMaxKmh: 15,
    },
    3,
  );
  assert.ok(rainy.umbrella.includes("傘必須"));
  assert.ok(rainy.laundry.includes("部屋干し"));

  // 晴天・春強風 → 花粉非常に多い & 外干し日和
  const sunnySpring = computeLifeIndices(
    {
      weatherCode: 0,
      weatherLabel: "☀️ 快晴",
      tempMaxC: 21,
      tempMinC: 10,
      precipProbPct: 5,
      uvIndexMax: 6,
      windMaxKmh: 22,
    },
    3,
  );
  assert.ok(sunnySpring.umbrella.includes("傘は不要"));
  assert.ok(sunnySpring.laundry.includes("絶好の外干し"));
  assert.ok(sunnySpring.pollen.includes("非常に多い"));

  // 都市プリセット＆時刻判定
  const cfg = updateMorningBriefingConfig({
    enabled: true,
    channelId: "ch-morning",
    cityPreset: "osaka",
    hourJst: 7,
    minuteJst: 30,
  });
  assert.equal(cfg.cityName, "大阪");

  // 07:15 JST (22:15 UTC) -> まだ未発火
  assert.equal(
    isMorningBriefingDue(cfg, new Date(Date.UTC(2026, 2, 14, 22, 15, 0))).due,
    false,
  );
  // 07:35 JST (22:35 UTC) -> 発火
  const dueRes = isMorningBriefingDue(
    cfg,
    new Date(Date.UTC(2026, 2, 14, 22, 35, 0)),
  );
  assert.equal(dueRes.due, true);
  // 同日二重送信防止
  assert.equal(
    isMorningBriefingDue(
      { ...cfg, lastSentDateKey: dueRes.dateKey },
      new Date(Date.UTC(2026, 2, 15, 0, 0, 0)),
    ).due,
    false,
  );

  resetMorningBriefingForTests();
});
