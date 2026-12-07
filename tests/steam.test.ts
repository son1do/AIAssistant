import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSteamWatchChoices } from "../src/commands/steam.js";
import {
  buildSteamGameEmbed,
  evaluateSteamPriceChange,
  parseSteamAppDetailsJson,
  parseSteamAppId,
} from "../src/discord/steamWatcher.js";
import {
  getChannelSteamWatches,
  removeSteamWatch,
  saveSteamWatch,
  type SteamWatchEntry,
} from "../src/state.js";

describe("steamWatcher", () => {
  it("AppID・ストアURLのパースと appdetails JSON 解析が正しく動く", () => {
    assert.equal(parseSteamAppId("1245620"), "1245620");
    assert.equal(
      parseSteamAppId("https://store.steampowered.com/app/1245620/ELDEN_RING/"),
      "1245620",
    );
    assert.equal(parseSteamAppId("Elden Ring"), null);

    const sampleJson = {
      "1245620": {
        success: true,
        data: {
          name: "ELDEN RING",
          is_free: false,
          header_image: "https://cdn.example.com/elden.jpg",
          price_overview: {
            currency: "JPY",
            initial: 924000,
            final: 554400,
            discount_percent: 40,
            initial_formatted: "¥ 9,240",
            final_formatted: "¥ 5,544",
          },
        },
      },
    };

    const snap = parseSteamAppDetailsJson("1245620", sampleJson);
    assert.ok(snap);
    assert.equal(snap.name, "ELDEN RING");
    assert.equal(snap.initialPriceJpy, 9240);
    assert.equal(snap.finalPriceJpy, 5544);
    assert.equal(snap.discountPercent, 40);

    const embed = buildSteamGameEmbed(snap, "sale_started").toJSON();
    assert.match(embed.title ?? "", /セール開始！.*ELDEN RING/);
    assert.match(embed.fields?.[0]?.value ?? "", /-40%/);
  });

  it("無料配布(100% OFF)・最安値更新・セール開始・変化なしを正しく判定できる", () => {
    // 無料配布開始
    assert.equal(
      evaluateSteamPriceChange(
        { lastPriceJpy: 3000, lastDiscountPercent: 0, lowestPriceJpy: 3000 },
        { finalPriceJpy: 0, discountPercent: 100, isFree: false },
      ),
      "free_giveaway",
    );
    // 最安値更新
    assert.equal(
      evaluateSteamPriceChange(
        { lastPriceJpy: 5000, lastDiscountPercent: 0, lowestPriceJpy: 3500 },
        { finalPriceJpy: 2500, discountPercent: 50, isFree: false },
      ),
      "new_lowest",
    );
    // セール開始（最安値ではない）
    assert.equal(
      evaluateSteamPriceChange(
        { lastPriceJpy: 5000, lastDiscountPercent: 0, lowestPriceJpy: 2500 },
        { finalPriceJpy: 3500, discountPercent: 30, isFree: false },
      ),
      "sale_started",
    );
    // セール継続中（変化なし）→ null
    assert.equal(
      evaluateSteamPriceChange(
        { lastPriceJpy: 3500, lastDiscountPercent: 30, lowestPriceJpy: 2500 },
        { finalPriceJpy: 3500, discountPercent: 30, isFree: false },
      ),
      null,
    );
  });

  it("Steam 監視リストの永続化・削除とオートコンプリート候補構築が正しく動く", () => {
    const entry: SteamWatchEntry = {
      id: `__test_steam_${Date.now()}`,
      channelId: "__test_steam_ch__",
      userId: "u-steam-1",
      appId: "1245620",
      name: "ELDEN RING",
      lastPriceJpy: 9240,
      lastDiscountPercent: 0,
      lowestPriceJpy: 9240,
      createdAt: Date.now(),
    };
    try {
      saveSteamWatch(entry);
      const list = getChannelSteamWatches("__test_steam_ch__");
      assert.equal(list.some((w) => w.id === entry.id), true);

      const choices = buildSteamWatchChoices("elden", list);
      assert.equal(choices.some((c) => c.value === entry.id), true);

      assert.ok(removeSteamWatch(entry.id));
      assert.equal(
        getChannelSteamWatches("__test_steam_ch__").some((w) => w.id === entry.id),
        false,
      );
    } finally {
      removeSteamWatch(entry.id);
    }
  });
});
