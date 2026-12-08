import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  pruneAutoModTrackers,
  recordAndCheckSpam,
  resetSpamTrackerForTest,
} from "../src/discord/autoMod.js";
import {
  clearCoinWorkCooldownsForTest,
  performCoinWork,
  pruneCoinCooldowns,
} from "../src/discord/coinManager.js";
import {
  runInMemoryCleanup,
  startMemoryCleanupScheduler,
} from "../src/discord/memoryCleanup.js";
import {
  clearPetCooldownsForTest,
  createInitialGuildPet,
  performPetCareAction,
  prunePetCooldowns,
} from "../src/discord/petManager.js";
import {
  clearReplyActionContextsForTest,
  getReplyActionContext,
  registerReplyActionContext,
} from "../src/discord/replyActions.js";
import {
  getRegisteredSchedulers,
  stopAllSchedulers,
} from "../src/discord/schedulerRegistry.js";
import { createGracefulShutdown } from "../src/discord/shutdown.js";

describe("memoryCleanup & gracefulShutdown", () => {
  it("prunePetCooldowns は期限切れのお世話クールダウンのみ削除し有効期限内は保持する", () => {
    const guildId = `g-cleanup-pet-${Date.now()}`;
    const baseNow = 1_700_000_000_000;
    clearPetCooldownsForTest();
    try {
      const pet = createInitialGuildPet(guildId, "cat", "ミケ", baseNow);
      const res1 = performPetCareAction(pet, "feed", "u1", "Alice", baseNow);
      assert.equal(res1.ok, true);

      // 期限内（10秒後）は削除されずクールダウンが有効なまま
      assert.equal(prunePetCooldowns(baseNow + 10_000), 0);
      const resBlocked = performPetCareAction(
        pet,
        "feed",
        "u1",
        "Alice",
        baseNow + 10_000,
      );
      assert.equal(resBlocked.ok, false);

      // 期限切れ（35秒後）は削除される
      assert.equal(prunePetCooldowns(baseNow + 35_000), 1);
      assert.equal(prunePetCooldowns(baseNow + 35_000), 0);
    } finally {
      clearPetCooldownsForTest();
    }
  });

  it("pruneCoinCooldowns は期限切れのコイン系クールダウンのみ削除する", () => {
    const guildId = `g-cleanup-coin-${Date.now()}`;
    const baseNow = 1_700_000_000_000;
    clearCoinWorkCooldownsForTest();
    try {
      const res = performCoinWork(guildId, "u-work", "Alice", baseNow);
      assert.equal(res.ok, true);

      // 10分後はまだ期限内（30分クールダウン）なので残る
      assert.equal(pruneCoinCooldowns(baseNow + 10 * 60_000), 0);
      const blocked = performCoinWork(
        guildId,
        "u-work",
        "Alice",
        baseNow + 10 * 60_000,
      );
      assert.equal(blocked.ok, false);

      // 31分後は削除される
      assert.equal(pruneCoinCooldowns(baseNow + 31 * 60_000), 1);
    } finally {
      clearCoinWorkCooldownsForTest();
    }
  });

  it("runInMemoryCleanup は AutoMod・ReplyActions などの期限切れエントリを一括掃除する", () => {
    const guildId = `g-cleanup-all-${Date.now()}`;
    const baseNow = 1_700_000_000_000;
    clearReplyActionContextsForTest();
    resetSpamTrackerForTest(guildId, "u-spam");
    try {
      recordAndCheckSpam(guildId, "u-spam", baseNow, 2, 10);
      recordAndCheckSpam(guildId, "u-spam", baseNow + 1000, 2, 10);

      registerReplyActionContext(
        "msg-cleanup-1",
        {
          channelId: "ch-1",
          prompt: "hello",
          replyText: "world",
          authorId: "u1",
        },
        baseNow,
      );

      // 5秒後: 空のタイムスタンプ配列だけ掃除され、スパム警告クールダウン(10秒)と ReplyActionContext(6時間)は保持される
      assert.equal(pruneAutoModTrackers(baseNow + 5_000), 1);
      assert.equal(
        recordAndCheckSpam(guildId, "u-spam", baseNow + 5_000, 1, 10),
        false,
      );
      assert.ok(getReplyActionContext("msg-cleanup-1", baseNow + 5_000));

      // 7時間後: AutoMod も ReplyActionContext も期限切れで一括削除される
      const summary = runInMemoryCleanup(baseNow + 7 * 60 * 60_000);
      assert.ok(summary.autoModTrackers >= 1);
      assert.equal(summary.replyContexts, 1);
      assert.equal(
        summary.totalRemoved,
        summary.petCooldowns +
          summary.coinCooldowns +
          summary.rankCooldowns +
          summary.autoModTrackers +
          summary.replyContexts,
      );
      assert.equal(
        getReplyActionContext("msg-cleanup-1", baseNow + 7 * 60 * 60_000),
        undefined,
      );
    } finally {
      clearReplyActionContextsForTest();
      resetSpamTrackerForTest(guildId, "u-spam");
    }
  });

  it("startMemoryCleanupScheduler は schedulerRegistry に登録され stopAllSchedulers で停止できる", () => {
    stopAllSchedulers();
    startMemoryCleanupScheduler(60_000);
    const registered = getRegisteredSchedulers();
    assert.ok(registered.some((s) => s.name === "memory-cleanup"));
    const stopped = stopAllSchedulers();
    assert.ok(stopped >= 1);
    assert.equal(getRegisteredSchedulers().length, 0);
  });

  it("createGracefulShutdown は全スケジューラ停止→タイマー解除→ステートフラッシュ→クライアント切断→ロック解放→終了を順に実行する", async () => {
    const events: string[] = [];
    let exitCode: number | null = null;

    const shutdown = createGracefulShutdown({
      stopAllSchedulers: () => {
        events.push("stopAllSchedulers");
        return 3;
      },
      clearPendingTimers: () => {
        events.push("clearPendingTimers");
        return 2;
      },
      flushPersistStateSync: () => {
        events.push("flushPersistStateSync");
        return true;
      },
      destroyClient: async () => {
        events.push("destroyClient");
      },
      releaseSingleInstanceLock: () => {
        events.push("releaseSingleInstanceLock");
      },
      exit: (code) => {
        exitCode = code;
        events.push(`exit:${code}`);
      },
      log: () => {},
      logError: () => {},
    });

    // 二重呼び出ししても 1 回しか実行されない
    await Promise.all([shutdown("SIGINT"), shutdown("SIGTERM")]);

    assert.deepEqual(events, [
      "stopAllSchedulers",
      "clearPendingTimers",
      "flushPersistStateSync",
      "destroyClient",
      "flushPersistStateSync",
      "releaseSingleInstanceLock",
      "exit:0",
    ]);
    assert.equal(exitCode, 0);
  });

  it("createGracefulShutdown は client.destroy() が失敗しても最終フラッシュとロック解放を実行する", async () => {
    const events: string[] = [];
    const errors: unknown[] = [];

    const shutdown = createGracefulShutdown({
      stopAllSchedulers: () => {
        events.push("stop");
        return 1;
      },
      flushPersistStateSync: () => {
        events.push("flush");
        return true;
      },
      destroyClient: async () => {
        events.push("destroy");
        throw new Error("disconnect failed");
      },
      releaseSingleInstanceLock: () => {
        events.push("unlock");
      },
      exit: (code) => {
        events.push(`exit:${code}`);
      },
      log: () => {},
      logError: (_msg, err) => {
        errors.push(err);
      },
    });

    await shutdown("SIGTERM");

    assert.equal(errors.length, 1);
    assert.deepEqual(events, ["stop", "flush", "destroy", "flush", "unlock", "exit:0"]);
  });
});
