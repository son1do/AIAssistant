import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  appendLogLine,
  listLogFiles,
  pruneOldLogFiles,
  readRecentLogLines,
} from "../src/logger.js";

describe("daily file logger", () => {
  it("日別ファイル logs/YYYY-MM-DD.log にタイムスタンプ付き・秘密情報マスク済みで追記できる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-logger-"));
    try {
      const filePath = appendLogLine(
        tmpDir,
        "ERROR",
        "failed with SECRET_TOKEN_XYZ",
        {
          now: new Date(2026, 11, 6, 20, 5, 9),
          secrets: ["SECRET_TOKEN_XYZ"],
        },
      );
      assert.equal(path.basename(filePath), "2026-12-06.log");
      const content = fs.readFileSync(filePath, "utf-8");
      assert.equal(
        content,
        "[2026-12-06 20:05:09] [ERROR] failed with [REDACTED]\n",
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("保持日数を超える古い日別ログだけを自動削除し、対象外ファイルは残す", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-logger-prune-"));
    try {
      for (let day = 1; day <= 6; day++) {
        const dd = String(day).padStart(2, "0");
        fs.writeFileSync(path.join(tmpDir, `2026-12-${dd}.log`), "log\n");
      }
      fs.writeFileSync(path.join(tmpDir, "notes.txt"), "keep me\n");

      const removed = pruneOldLogFiles(tmpDir, 4);
      assert.equal(removed.length, 2);

      const remaining = fs.readdirSync(tmpDir).sort();
      assert.deepEqual(remaining, [
        "2026-12-03.log",
        "2026-12-04.log",
        "2026-12-05.log",
        "2026-12-06.log",
        "notes.txt",
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("最新ログからレベル別（ERROR / WARN / ALL）かつ行数上限付きで読み取れる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-logger-read-"));
    try {
      const d = new Date(2026, 11, 6, 21, 0, 0);
      appendLogLine(tmpDir, "INFO", "boot ok", { now: d });
      appendLogLine(tmpDir, "WARN", "rate limit soon", { now: d });
      appendLogLine(tmpDir, "ERROR", "first error", { now: d });
      appendLogLine(tmpDir, "ERROR", "second error", { now: d });

      assert.deepEqual(listLogFiles(tmpDir), ["2026-12-06.log"]);

      const errOnly = readRecentLogLines({
        logDir: tmpDir,
        level: "ERROR",
        limit: 1,
      });
      assert.equal(errOnly.fileName, "2026-12-06.log");
      assert.equal(errOnly.totalMatched, 2);
      assert.equal(errOnly.errorCount, 2);
      assert.equal(errOnly.warnCount, 1);
      assert.equal(errOnly.lines.length, 1);
      assert.match(errOnly.lines[0], /second error/);

      const warnUp = readRecentLogLines({
        logDir: tmpDir,
        level: "WARN",
        limit: 10,
      });
      assert.equal(warnUp.lines.length, 3);

      const all = readRecentLogLines({
        logDir: tmpDir,
        level: "ALL",
        limit: 10,
      });
      assert.equal(all.lines.length, 4);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
