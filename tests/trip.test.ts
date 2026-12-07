import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildTripPrompt, tripCommand } from "../src/commands/trip.js";

describe("/trip command", () => {
  it("行き先・日数・予算・テーマ・移動手段に応じて構造化プロンプトを構築できる", () => {
    const dayTrip = buildTripPrompt({
      destination: "鎌倉",
      days: 1,
      style: "gourmet",
      transport: "walk",
    });
    assert.ok(dayTrip.includes("鎌倉"));
    assert.ok(dayTrip.includes("日帰り（1日間）"));
    assert.ok(dayTrip.includes("グルメ・食べ歩き重視"));
    assert.ok(dayTrip.includes("徒歩・自転車中心"));
    assert.ok(dayTrip.includes("## 📅 時間割モデルコース"));
    assert.ok(dayTrip.includes("## 💰 概算予算の内訳"));

    const multiDay = buildTripPrompt({
      destination: "金沢",
      days: 3,
      budget: "1人5万円",
      companions: "友人3人",
      notes: "海鮮丼と兼六園は必須",
    });
    assert.ok(multiDay.includes("2泊3日"));
    assert.ok(multiDay.includes("1人5万円"));
    assert.ok(multiDay.includes("友人3人"));
    assert.ok(multiDay.includes("海鮮丼と兼六園は必須"));
  });

  it("/trip コマンド定義に必須オプション destination と主要任意オプションが含まれる", () => {
    const json = tripCommand.data.toJSON() as {
      name: string;
      options?: Array<{ name: string; required?: boolean }>;
    };
    assert.equal(json.name, "trip");
    const optionNames = (json.options ?? []).map((o) => o.name);
    for (const expected of [
      "destination",
      "days",
      "budget",
      "style",
      "companions",
      "transport",
      "notes",
    ]) {
      assert.ok(optionNames.includes(expected), `missing option: ${expected}`);
    }
    const destOpt = json.options?.find((o) => o.name === "destination");
    assert.equal(destOpt?.required, true);
  });
});
