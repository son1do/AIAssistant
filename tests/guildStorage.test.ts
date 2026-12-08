import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  extractGuildScopedState,
  getGuildStateFilePath,
  loadAllGuildStates,
  mergeGuildScopedState,
  migrateStateToGuildFiles,
  sanitizeGuildIdForFile,
  writeGuildStatesAsync,
} from "../src/state/guildStorage.js";
import { isGuildSplitPersistenceEnabled } from "../src/state/persistence.js";
import type { PersistedState } from "../src/state/types.js";

describe("guildStorage", () => {
  it("不正な guildId によるパストラバーサルを拒否し、安全なファイルパスのみ許可する", () => {
    assert.equal(sanitizeGuildIdForFile("123456789012345678"), "123456789012345678");
    assert.equal(sanitizeGuildIdForFile("guild_test-01"), "guild_test-01");
    assert.equal(sanitizeGuildIdForFile("../evil"), null);
    assert.equal(sanitizeGuildIdForFile("a/b"), null);
    assert.equal(sanitizeGuildIdForFile("a\\b"), null);
    assert.equal(sanitizeGuildIdForFile(""), null);
    assert.equal(getGuildStateFilePath("/tmp/guilds", "../evil"), null);
  });

  it("単一 PersistedState をグローバルとギルド別へ分離し、再統合で完全復元できる", () => {
    const original: PersistedState = {
      personas: { "ch-1": "丁寧語" },
      adminGuardGuilds: ["g1"],
      guildAuditLogs: {
        g1: { guildId: "g1", logChannelId: "ch-log-1", updatedAt: 1000 },
        g2: { guildId: "g2", logChannelId: "ch-log-2", updatedAt: 2000 },
      },
      guildCoins: {
        g1: {
          u1: {
            userId: "u1",
            userName: "Alice",
            balance: 500,
            totalEarned: 500,
            dailyStreak: 2,
            ownedTitles: ["✨ サーバーの常連"],
            gachaPulls: 1,
            collection: {},
            updatedAt: 1000,
          },
        },
      },
    };

    const { globalState, guildStates } = extractGuildScopedState(original, 9999);
    assert.deepEqual(globalState.personas, { "ch-1": "丁寧語" });
    assert.equal(globalState.guildAuditLogs, undefined);
    assert.equal(globalState.guildCoins, undefined);
    assert.equal(globalState.adminGuardGuilds, undefined);

    assert.equal(guildStates.size, 2);
    assert.equal(guildStates.get("g1")?.adminGuardEnabled, true);
    assert.equal(guildStates.get("g2")?.adminGuardEnabled, undefined);

    const restored = mergeGuildScopedState(globalState, guildStates);
    assert.deepEqual(restored.personas, original.personas);
    assert.deepEqual(restored.adminGuardGuilds, ["g1"]);
    assert.deepEqual(restored.guildAuditLogs, original.guildAuditLogs);
    assert.deepEqual(restored.guildCoins, original.guildCoins);
  });

  it("1サーバーのファイルが破損しても退避してスキップし、他サーバーのデータは無傷で読み込める", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guild-storage-"));
    try {
      const guildsDir = path.join(tmpDir, "guilds");
      const sample: PersistedState = {
        guildAuditLogs: {
          guildA: { guildId: "guildA", logChannelId: "ch-a", updatedAt: 1 },
          guildB: { guildId: "guildB", logChannelId: "ch-b", updatedAt: 2 },
        },
      };
      const { guildStates } = extractGuildScopedState(sample, 1000);
      const writeRes = await writeGuildStatesAsync(guildsDir, guildStates);
      assert.equal(writeRes.saved, 2);
      assert.equal(writeRes.errors.length, 0);

      // guildB のファイルだけ破損させる
      const badPath = path.join(guildsDir, "guildB.json");
      fs.writeFileSync(badPath, "{ corrupted json !!!", "utf-8");

      const loaded = loadAllGuildStates(guildsDir, new Date(2026, 11, 8, 9, 0, 0));
      assert.equal(loaded.corruptedFiles.length, 1);
      assert.ok(
        loaded.corruptedFiles[0].quarantinePath &&
          fs.existsSync(loaded.corruptedFiles[0].quarantinePath),
      );
      // guildA は無傷で復元される
      assert.equal(loaded.guildStates.size, 1);
      assert.deepEqual(loaded.guildStates.get("guildA")?.data.guildAuditLogs, {
        guildId: "guildA",
        logChannelId: "ch-a",
        updatedAt: 1,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("migrateStateToGuildFiles で単一 state.json をギルド別ファイルへ移行できる", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guild-migrate-"));
    try {
      const statePath = path.join(tmpDir, "state.json");
      const guildsDir = path.join(tmpDir, "guilds");
      const initial: PersistedState = {
        personas: { "ch-1": "関西弁" },
        guildAuditLogs: {
          g100: { guildId: "g100", logChannelId: "ch-100", updatedAt: 10 },
        },
      };
      fs.writeFileSync(statePath, JSON.stringify(initial), "utf-8");

      const res = migrateStateToGuildFiles(statePath, guildsDir, 5000);
      assert.equal(res.migratedGuilds, 1);
      assert.equal(res.errors.length, 0);
      assert.ok(fs.existsSync(path.join(guildsDir, "g100.json")));

      const afterGlobal = JSON.parse(
        fs.readFileSync(statePath, "utf-8"),
      ) as PersistedState;
      assert.deepEqual(afterGlobal.personas, { "ch-1": "関西弁" });
      assert.equal(afterGlobal.guildAuditLogs, undefined);

      assert.equal(isGuildSplitPersistenceEnabled({ STATE_SPLIT_BY_GUILD: "true" }), true);
      assert.equal(isGuildSplitPersistenceEnabled({}), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
