import assert from "node:assert/strict";
import test from "node:test";
import {
  buildZipBuffer,
  extractZipBuffer,
  getLastBackupHealthCheck,
  resetRemoteBackupForTests,
  runBackupHealthCheck,
  verifyBackupZipBuffer,
} from "../src/discord/backupExporter.js";

test("backupVerification: 正常 ZIP・CRC 破損・不正 JSON・ヘルスチェックを検証できる", () => {
  resetRemoteBackupForTests();

  // 正常なバックアップ ZIP
  const goodZip = buildZipBuffer([
    {
      name: "state.json",
      data: Buffer.from(
        JSON.stringify({ version: 1, coins: { u1: 100 }, pets: {} }),
        "utf8",
      ),
    },
    {
      name: "backup-meta.json",
      data: Buffer.from(JSON.stringify({ createdAt: "2026-12-12" }), "utf8"),
    },
  ]);

  const extracted = extractZipBuffer(goodZip);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].crcOk, true);

  const okRes = verifyBackupZipBuffer(goodZip);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.stateSectionCount, 3);
  assert.equal(okRes.errors.length, 0);

  // CRC 破損 ZIP（local file header の CRC バイトを 1bit 反転）
  const corruptedCrc = Buffer.from(goodZip);
  corruptedCrc[14] ^= 0xff;
  const crcRes = verifyBackupZipBuffer(corruptedCrc);
  assert.equal(crcRes.ok, false);
  assert.ok(crcRes.errors.some((e) => e.includes("CRC32")));

  // 不正 JSON を含む ZIP
  const badJsonZip = buildZipBuffer([
    { name: "state.json", data: Buffer.from("{broken-json", "utf8") },
  ]);
  const badJsonRes = verifyBackupZipBuffer(badJsonZip);
  assert.equal(badJsonRes.ok, false);
  assert.ok(badJsonRes.errors.some((e) => e.includes("JSON")));

  // state.db の SQLite ヘッダ検証
  const badSqliteZip = buildZipBuffer([
    { name: "state.json", data: Buffer.from("{}", "utf8") },
    { name: "state.db", data: Buffer.from("NOT_A_SQLITE_FILE", "utf8") },
  ]);
  const badSqlRes = verifyBackupZipBuffer(badSqliteZip);
  assert.equal(badSqlRes.ok, false);
  assert.equal(badSqlRes.sqliteValid, false);

  // 現在の環境に対する実ヘルスチェック
  const liveRes = runBackupHealthCheck();
  assert.equal(liveRes.ok, true);
  assert.ok(getLastBackupHealthCheck()?.ok === true);
});
