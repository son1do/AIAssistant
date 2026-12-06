import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  releaseSingleInstanceLock,
  tryAcquireSingleInstanceLock,
} from "../src/singleInstance.js";

describe("singleInstance lock", () => {
  it("生存中PIDのロックがあると二重起動をブロックし、解放後は再取得できる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-lock-test-"));
    const lockPath = path.join(tmpDir, "bot.lock");

    try {
      // 1つ目（現在の生存プロセス PID でロック作成）
      const first = tryAcquireSingleInstanceLock(lockPath, process.pid);
      assert.equal(first.acquired, true);

      // 別PIDとして再取得を試みるとブロックされる
      const second = tryAcquireSingleInstanceLock(lockPath, process.pid + 1);
      assert.equal(second.acquired, false);
      assert.equal(second.existingPid, process.pid);

      // ロック解放後は取得できる
      releaseSingleInstanceLock(lockPath, process.pid);
      const third = tryAcquireSingleInstanceLock(lockPath, process.pid);
      assert.equal(third.acquired, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("存在しないPIDの古いロックファイルは自動掃除して取得できる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-lock-stale-"));
    const lockPath = path.join(tmpDir, "bot.lock");

    try {
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ pid: 99999999, startedAt: "2020-01-01T00:00:00Z" }),
        "utf-8",
      );
      const result = tryAcquireSingleInstanceLock(lockPath, process.pid);
      assert.equal(result.acquired, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
