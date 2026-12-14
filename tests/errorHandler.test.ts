import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  appendCrashLog,
  ErrorNotifyRateLimiter,
  FatalErrorStormGuard,
  formatErrorDetails,
  isTransientDiscordGatewayError,
  sanitizeErrorText,
} from "../src/discord/errorHandler.js";

describe("errorHandler helpers", () => {
  it("エラーメッセージやスタックから秘密情報をマスクできる", () => {
    const masked = sanitizeErrorText(
      "auth failed with token=SUPER_SECRET_TOKEN_123 and key=API_KEY_99999",
      ["SUPER_SECRET_TOKEN_123", "API_KEY_99999"],
    );
    assert.equal(masked, "auth failed with token=[REDACTED] and key=[REDACTED]");
  });

  it("Error・文字列・オブジェクトを安全に整形できる", () => {
    const err = new TypeError("failed with SECRET_TOKEN_ABC");
    const formatted = formatErrorDetails(err, ["SECRET_TOKEN_ABC"]);
    assert.equal(formatted.name, "TypeError");
    assert.equal(formatted.message, "failed with [REDACTED]");
    assert.ok(formatted.stack && !formatted.stack.includes("SECRET_TOKEN_ABC"));

    assert.deepEqual(formatErrorDetails("plain failure"), {
      name: "Error",
      message: "plain failure",
    });

    assert.deepEqual(formatErrorDetails({ code: 500 }), {
      name: "UnknownError",
      message: '{"code":500}',
    });
  });

  it("同一エラーの連投とバースト通知をレートリミットできる", () => {
    const limiter = new ErrorNotifyRateLimiter(60_000, 3, 60_000);
    const t0 = 1_000_000;

    // 同一キーは60秒間1回のみ
    assert.equal(limiter.shouldNotify("errA", t0), true);
    assert.equal(limiter.shouldNotify("errA", t0 + 10_000), false);

    // 別キーは上限3件まで許可、4件目は抑制
    assert.equal(limiter.shouldNotify("errB", t0 + 1_000), true);
    assert.equal(limiter.shouldNotify("errC", t0 + 2_000), true);
    assert.equal(limiter.shouldNotify("errD", t0 + 3_000), false);

    // 60秒経過後は再び許可
    assert.equal(limiter.shouldNotify("errA", t0 + 61_000), true);
  });

  it("クラッシュログを JSONL 形式で追記保存し、致命的エラーストームを検知できる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crash-log-test-"));
    try {
      const logPath = path.join(tmpDir, "crash-reports.jsonl");
      const details = formatErrorDetails(
        new Error("boom with SECRET_XYZ_999"),
        ["SECRET_XYZ_999"],
      );
      assert.equal(appendCrashLog("uncaughtException", details, logPath), true);
      const raw = fs.readFileSync(logPath, "utf8").trim();
      const parsed = JSON.parse(raw);
      assert.equal(parsed.source, "uncaughtException");
      assert.equal(parsed.message, "boom with [REDACTED]");
      assert.ok(!raw.includes("SECRET_XYZ_999"));

      const guard = new FatalErrorStormGuard(3, 60_000);
      const t0 = 5_000_000;
      assert.equal(guard.recordAndShouldExit(t0), false);
      assert.equal(guard.recordAndShouldExit(t0 + 1_000), false);
      assert.equal(guard.recordAndShouldExit(t0 + 2_000), true);
      // ウィンドウ外になればリセット
      assert.equal(guard.recordAndShouldExit(t0 + 70_000), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Discord Gateway の一時的な 502/503/504 や瞬断エラーを判別できる", () => {
    assert.equal(
      isTransientDiscordGatewayError(new Error("Unexpected server response: 503")),
      true,
    );
    assert.equal(
      isTransientDiscordGatewayError(new Error("Unexpected server response: 502")),
      true,
    );
    assert.equal(
      isTransientDiscordGatewayError(new Error("Unexpected server response: 504")),
      true,
    );
    assert.equal(
      isTransientDiscordGatewayError(
        Object.assign(new Error("read error"), { code: "ECONNRESET" }),
      ),
      true,
    );
    assert.equal(
      isTransientDiscordGatewayError(new Error("Opening handshake has timed out")),
      true,
    );
    assert.equal(
      isTransientDiscordGatewayError(new Error("An invalid token was provided.")),
      false,
    );
    assert.equal(
      isTransientDiscordGatewayError(new TypeError("Cannot read properties of undefined")),
      false,
    );
  });
});
