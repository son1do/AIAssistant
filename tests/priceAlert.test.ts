import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPriceAlertChoices,
  buildPriceSymbolChoices,
} from "../src/commands/price.js";
import {
  formatPriceValue,
  isPriceAlertTriggered,
  resolvePriceSymbol,
} from "../src/discord/priceAlert.js";
import {
  getUserPriceAlerts,
  removePriceAlert,
  savePriceAlert,
  type PriceAlertEntry,
} from "../src/state.js";

describe("priceAlert", () => {
  it("日本語エイリアス・4桁日本株・米国株・仮想通貨シンボルを正しく解決できる", () => {
    assert.equal(resolvePriceSymbol("ドル円")?.symbol, "USDJPY=X");
    assert.equal(resolvePriceSymbol("日経平均")?.symbol, "^N225");
    assert.equal(resolvePriceSymbol("btc")?.symbol, "BTC-JPY");
    assert.equal(resolvePriceSymbol("7203")?.symbol, "7203.T");
    assert.equal(resolvePriceSymbol("9984")?.symbol, "9984.T");
    assert.equal(resolvePriceSymbol("msft")?.symbol, "MSFT");
    assert.equal(resolvePriceSymbol("無効な 文字列!!!"), null);

    const choices = buildPriceSymbolChoices("ビット");
    assert.ok(choices.some((c) => c.value === "BTC-JPY"));
  });

  it("しきい値到達判定（以上 / 以下）と通貨別フォーマットが正しく動く", () => {
    assert.equal(isPriceAlertTriggered(155.0, "above", 155.0), true);
    assert.equal(isPriceAlertTriggered(154.9, "above", 155.0), false);
    assert.equal(isPriceAlertTriggered(149.5, "below", 150.0), true);
    assert.equal(isPriceAlertTriggered(150.1, "below", 150.0), false);

    assert.equal(formatPriceValue(150.25, "JPY"), "¥150.25");
    assert.equal(formatPriceValue(38500, "JPY"), "¥38,500");
    assert.equal(formatPriceValue(195.5, "USD"), "$195.50");
  });

  it("価格アラートの永続化・削除・オートコンプリート候補構築が正しく動く", () => {
    const entry: PriceAlertEntry = {
      id: "__test_price_01__",
      channelId: "ch1",
      userId: "__test_price_user__",
      symbol: "USDJPY=X",
      displayName: "💱 ドル円 (USD/JPY)",
      direction: "above",
      targetPrice: 155,
      currency: "JPY",
      createdAt: 1_700_000_000_000,
    };

    try {
      savePriceAlert(entry);
      const list = getUserPriceAlerts("__test_price_user__");
      assert.equal(list.length, 1);

      const choices = buildPriceAlertChoices("USD", list);
      assert.equal(choices.length, 1);
      assert.equal(choices[0].value, "__test_price_01__");

      const removed = removePriceAlert("__test_price_01__");
      assert.equal(removed?.id, "__test_price_01__");
      assert.equal(getUserPriceAlerts("__test_price_user__").length, 0);
    } finally {
      removePriceAlert("__test_price_01__");
    }
  });
});
