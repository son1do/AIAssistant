import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CircuitBreakerRegistry,
  formatCircuitBreakerSummary,
} from "../src/discord/circuitBreaker.js";

describe("CircuitBreakerRegistry", () => {
  it("閾値未満の単発失敗ではオープンせず、閾値到達で指数バックオフ（上限キャップ付き）が発動する", () => {
    const breaker = new CircuitBreakerRegistry();
    const opts = {
      failureThreshold: 2,
      baseBackoffMs: 60_000, // 1分
      maxBackoffMs: 180_000, // 3分上限
    };
    const t0 = 1_700_000_000_000;

    // 初期状態は試行可能
    assert.equal(breaker.canAttempt("watch:youtube", t0, opts), true);

    // 1回目の失敗: 閾値(2)未満なのでオープンしない
    const f1 = breaker.recordFailure("watch:youtube", new Error("503"), t0, opts);
    assert.equal(f1.opened, false);
    assert.equal(f1.backoffMs, 0);
    assert.equal(breaker.canAttempt("watch:youtube", t0 + 1000, opts), true);

    // 2回目の失敗: 初回オープン（baseBackoffMs = 60_000）
    const f2 = breaker.recordFailure(
      "watch:youtube",
      new Error("503"),
      t0 + 1000,
      opts,
    );
    assert.equal(f2.opened, true);
    assert.equal(f2.backoffMs, 60_000);
    assert.equal(breaker.canAttempt("watch:youtube", t0 + 30_000, opts), false);
    assert.equal(breaker.getStatus("watch:youtube", t0 + 30_000)?.totalSkipped, 1);

    // 待機解除後は再試行許可
    assert.equal(breaker.canAttempt("watch:youtube", t0 + 62_000, opts), true);

    // 3回目の失敗: 2倍（120_000）
    const f3 = breaker.recordFailure(
      "watch:youtube",
      new Error("timeout"),
      t0 + 62_000,
      opts,
    );
    assert.equal(f3.backoffMs, 120_000);

    // 4回目の失敗: 4倍(240_000)だが上限 180_000 にキャップされる
    const f4 = breaker.recordFailure(
      "watch:youtube",
      new Error("timeout"),
      t0 + 200_000,
      opts,
    );
    assert.equal(f4.backoffMs, 180_000);
  });

  it("成功を記録すると即座にクローズへ復帰し、別キーとは互いに独立して動作する", () => {
    const breaker = new CircuitBreakerRegistry();
    const opts = { failureThreshold: 2, baseBackoffMs: 60_000, maxBackoffMs: 300_000 };
    const t0 = 1_700_000_000_000;

    breaker.recordFailure("watch:youtube", new Error("err1"), t0, opts);
    breaker.recordFailure("watch:youtube", new Error("err2"), t0 + 1000, opts);

    // YouTube はオープン中だが Twitch は影響を受けない
    assert.equal(breaker.canAttempt("watch:youtube", t0 + 5_000, opts), false);
    assert.equal(breaker.canAttempt("watch:twitch", t0 + 5_000, opts), true);

    // 復旧成功で即座にリセット
    const recovered = breaker.recordSuccess("watch:youtube", t0 + 70_000);
    assert.equal(recovered, true);
    const status = breaker.getStatus("watch:youtube", t0 + 70_000);
    assert.equal(status?.state, "closed");
    assert.equal(status?.consecutiveFailures, 0);
    assert.equal(breaker.canAttempt("watch:youtube", t0 + 70_000, opts), true);

    // 正常時の成功は recovered=false
    assert.equal(breaker.recordSuccess("watch:youtube", t0 + 80_000), false);
  });

  it("formatCircuitBreakerSummary は正常時・バックオフ発生時を /admin diag 向けに整形する", () => {
    assert.equal(formatCircuitBreakerSummary([]).hasOpen, false);

    const breaker = new CircuitBreakerRegistry();
    const opts = { failureThreshold: 2, baseBackoffMs: 120_000, maxBackoffMs: 600_000 };
    const t0 = 1_700_000_000_000;
    breaker.recordSuccess("weather-alert", t0);
    breaker.recordFailure("watch:youtube", new Error("503 Service Unavailable"), t0, opts);
    breaker.recordFailure("watch:youtube", new Error("503 Service Unavailable"), t0 + 1000, opts);
    breaker.canAttempt("watch:youtube", t0 + 5000, opts); // skip 1

    const summary = formatCircuitBreakerSummary(breaker.getAllStatuses(t0 + 5000));
    assert.equal(summary.hasOpen, true);
    assert.match(summary.text, /🔴 `watch:youtube`/);
    assert.match(summary.text, /スキップ 1回/);
    assert.match(summary.text, /503 Service Unavailable/);
    assert.match(summary.text, /その他正常: \*\*1件\*\*/);
  });
});

