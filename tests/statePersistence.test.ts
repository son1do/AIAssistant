import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  ensureDailyBackup,
  listStateBackups,
  readJsonStateWithRecovery,
  writeJsonAtomically,
} from "../src/statePersistence.js";

describe("statePersistence", () => {
  it("一時ファイル経由でアトミック保存し、一時ファイルを残さない", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "state-atomic-"));
    try {
      const filePath = path.join(tmpDir, "state.json");
      const json = writeJsonAtomically(filePath, { hello: "world", count: 42 });
      assert.deepEqual(JSON.parse(json), { hello: "world", count: 42 });
      assert.deepEqual(JSON.parse(fs.readFileSync(filePath, "utf-8")), {
        hello: "world",
        count: 42,
      });

      const leftoverTmp = fs
        .readdirSync(tmpDir)
        .filter((f) => f.endsWith(".tmp"));
      assert.equal(leftoverTmp.length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("日次バックアップを作成し、指定世代数（7世代）を超える古いものを自動削除できる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "state-backup-"));
    try {
      const backupDir = path.join(tmpDir, "backups");
      for (let day = 1; day <= 9; day++) {
        ensureDailyBackup(backupDir, JSON.stringify({ day }), {
          now: new Date(2026, 11, day),
          maxGenerations: 7,
        });
      }

      const backups = listStateBackups(backupDir);
      assert.equal(backups.length, 7);
      assert.equal(path.basename(backups[0]), "state-2026-12-09.json");
      assert.equal(path.basename(backups[6]), "state-2026-12-03.json");

      // 同日の2回目呼び出しでは既存バックアップを上書きせず null を返す
      const second = ensureDailyBackup(backupDir, JSON.stringify({ day: 99 }), {
        now: new Date(2026, 11, 9),
        maxGenerations: 7,
      });
      assert.equal(second, null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("メインの state.json が破損していた場合、退避した上で最新バックアップから自動復旧できる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "state-recover-"));
    try {
      const filePath = path.join(tmpDir, "state.json");
      const backupDir = path.join(tmpDir, "backups");

      ensureDailyBackup(backupDir, JSON.stringify({ version: 1 }), {
        now: new Date(2026, 11, 5),
      });
      ensureDailyBackup(backupDir, JSON.stringify({ version: 2 }), {
        now: new Date(2026, 11, 6),
      });

      // メインファイルを破損させる
      fs.writeFileSync(filePath, "{ broken json !!!", "utf-8");

      const result = readJsonStateWithRecovery<{ version: number }>(
        filePath,
        backupDir,
        new Date(2026, 11, 6, 19, 0, 0),
      );
      assert.deepEqual(result.data, { version: 2 });
      assert.ok(result.recoveredFrom?.endsWith("state-2026-12-06.json"));
      assert.ok(
        result.corruptedQuarantinePath &&
          fs.existsSync(result.corruptedQuarantinePath),
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
