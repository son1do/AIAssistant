import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  cleanupTempFiles,
  getMaintenanceState,
  isValidMaintenanceAction,
  resetMaintenanceForTests,
  runMaintenanceAction,
} from "../src/discord/remoteMaintenance.js";

test("remoteMaintenance: 一時ファイル掃除・dryRun再起動・バリデーションが動作する", async () => {
  resetMaintenanceForTests();

  assert.equal(isValidMaintenanceAction("cleanup_temp"), true);
  assert.equal(isValidMaintenanceAction("restart_bot"), true);
  assert.equal(isValidMaintenanceAction("rm_rf"), false);

  // 一時ディレクトリを作成し、古い aiassistant-* ファイルだけ掃除されることを確認
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mnt-test-"));
  try {
    const oldTarget = path.join(tmpDir, "aiassistant-old.tmp");
    const unrelated = path.join(tmpDir, "keep-me.txt");
    fs.writeFileSync(oldTarget, "hello".repeat(100), "utf8");
    fs.writeFileSync(unrelated, "keep", "utf8");
    const past = new Date(Date.now() - 20 * 60 * 1000);
    fs.utimesSync(oldTarget, past, past);

    const cleanRes = cleanupTempFiles(tmpDir);
    assert.equal(cleanRes.removedEntries, 1);
    assert.equal(cleanRes.removedFiles, 1);
    assert.equal(fs.existsSync(oldTarget), false);
    assert.equal(fs.existsSync(unrelated), true);

    const rec1 = await runMaintenanceAction("cleanup_temp", {
      tmpDirOverride: tmpDir,
    });
    assert.equal(rec1.ok, true);

    const rec2 = await runMaintenanceAction("restart_bot", {
      dryRunRestart: true,
    });
    assert.equal(rec2.ok, true);
    assert.equal(getMaintenanceState().history.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    resetMaintenanceForTests();
  }
});
