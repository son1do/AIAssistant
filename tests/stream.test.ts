import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatErrorMessage,
  isLongQuotaLimit,
  parseRetryDelaySeconds,
} from "../src/discord/stream.js";

function makeApiError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

describe("stream error helpers", () => {
  it("retryDelay の JSON 形式から秒数を抽出できる", () => {
    const err = makeApiError(429, '{"retryDelay":"20588s"}');
    assert.equal(parseRetryDelaySeconds(err), 20588);
  });

  it("Please retry in 形式（時分秒 / 秒）から秒数を抽出できる", () => {
    assert.equal(
      parseRetryDelaySeconds(new Error("Please retry in 5h43m8.86s.")),
      5 * 3600 + 43 * 60 + 9,
    );
    assert.equal(
      parseRetryDelaySeconds(new Error("Please retry in 45.2s.")),
      46,
    );
  });

  it("長時間制限（limit:0 / PerDay / 60秒以上）を正しく判定できる", () => {
    assert.equal(isLongQuotaLimit(makeApiError(429, "limit: 0")), true);
    assert.equal(isLongQuotaLimit(makeApiError(429, "PerDay exceeded")), true);
    assert.equal(
      isLongQuotaLimit(makeApiError(429, '{"retryDelay":"120s"}')),
      true,
    );
    assert.equal(
      isLongQuotaLimit(makeApiError(429, '{"retryDelay":"30s"}')),
      false,
    );
  });

  it("429 / 503 / AbortError を分かりやすい日本語メッセージに整形できる", () => {
    const dailyMsg = formatErrorMessage(
      makeApiError(429, 'PerDay {"retryDelay":"7200s"}'),
    );
    assert.match(dailyMsg, /1日のリクエスト上限/);
    assert.match(dailyMsg, /約 2 時間後/);

    const limitZeroMsg = formatErrorMessage(makeApiError(429, "limit: 0"));
    assert.match(limitZeroMsg, /無料枠の上限が 0 回/);

    const busyMsg = formatErrorMessage(makeApiError(503, "UNAVAILABLE"));
    assert.match(busyMsg, /混雑/);

    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";
    assert.match(formatErrorMessage(abortErr), /タイムアウト/);
  });
});
