import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCommandPayloadForGuild,
  getCommandCatalogForDashboard,
} from "../src/commands/index.js";
import {
  getGuildDisabledCommands,
  isCommandDisabledForGuild,
  resetCommunityExtrasForTests,
  setGuildCommandDisabled,
  setGuildCommandsDisabledBulk,
} from "../src/state.js";
import { startDashboardServer } from "../src/web/dashboard.js";

describe("コマンド単位・カテゴリ別のサーバー別 ON/OFF 管理", () => {
  it("単体・カテゴリ一括トグル・保護コマンド保護・ギルド同期ペイロード除外が正しく動作する", () => {
    resetCommunityExtrasForTests();
    const gid = "g-cmd-ctrl-1";

    const catalog = getCommandCatalogForDashboard();
    assert.ok(catalog.length >= 5);
    const gamesCat = catalog.find((c) => c.id === "games");
    assert.ok(gamesCat && gamesCat.commands.length >= 5);

    // /bet 単体 OFF -> buildCommandPayloadForGuild から除外される
    setGuildCommandDisabled(gid, "bet", true);
    assert.equal(isCommandDisabledForGuild(gid, "bet"), true);
    assert.equal(isCommandDisabledForGuild("other-guild", "bet"), false);

    const payloadOff = buildCommandPayloadForGuild(gid) as Array<{ name: string }>;
    assert.equal(payloadOff.some((c) => c.name === "bet"), false);
    assert.equal(payloadOff.some((c) => c.name === "help"), true);

    // 保護コマンド (/admin, /help, /status) は無効化できない
    setGuildCommandDisabled(gid, "admin", true);
    setGuildCommandDisabled(gid, "help", true);
    assert.equal(isCommandDisabledForGuild(gid, "admin"), false);
    assert.equal(isCommandDisabledForGuild(gid, "help"), false);

    // カテゴリ一括 OFF -> ON
    const gameNames = gamesCat.commands.map((c) => c.name);
    setGuildCommandsDisabledBulk(gid, gameNames, true);
    assert.equal(isCommandDisabledForGuild(gid, "quiz"), true);
    assert.equal(isCommandDisabledForGuild(gid, "ogiri"), true);

    setGuildCommandsDisabledBulk(gid, gameNames, false);
    assert.equal(isCommandDisabledForGuild(gid, "quiz"), false);
    assert.deepEqual(getGuildDisabledCommands(gid), ["bet"]);
  });

  it("POST /api/guild-admin/commands/toggle で単体・カテゴリ切替と同期コールバックが動作する", async () => {
    resetCommunityExtrasForTests();
    const gid = "g-cmd-api";
    const syncedGuilds: string[] = [];

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 11,
        guildNames: { [gid]: "コマンド管理鯖" },
      }),
      onSyncGuildCommands: async (targetGid) => {
        syncedGuilds.push(targetGid);
        return { commandCount: 40, aiHidden: false };
      },
    });
    try {
      // 1. /bet を OFF
      const res1 = await fetch(`${running.url}/api/guild-admin/commands/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: gid, commandName: "bet", enabled: false }),
      });
      assert.equal(res1.status, 200);
      const j1 = (await res1.json()) as {
        ok: boolean;
        disabledCommands: string[];
        synced: boolean;
      };
      assert.equal(j1.ok, true);
      assert.equal(j1.synced, true);
      assert.ok(j1.disabledCommands.includes("bet"));
      assert.deepEqual(syncedGuilds, [gid]);

      // 2. games カテゴリを一括 OFF
      const res2 = await fetch(`${running.url}/api/guild-admin/commands/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: gid, categoryId: "games", enabled: false }),
      });
      assert.equal(res2.status, 200);
      const j2 = (await res2.json()) as { disabledCommands: string[] };
      assert.ok(j2.disabledCommands.includes("quiz"));
      assert.ok(j2.disabledCommands.includes("ogiri"));

      // 3. games カテゴリを一括 ON
      const res3 = await fetch(`${running.url}/api/guild-admin/commands/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: gid, categoryId: "games", enabled: true }),
      });
      assert.equal(res3.status, 200);
      const j3 = (await res3.json()) as { disabledCommands: string[] };
      assert.equal(j3.disabledCommands.includes("quiz"), false);
      assert.ok(j3.disabledCommands.includes("bet"));
    } finally {
      await running.close();
    }
  });
});
