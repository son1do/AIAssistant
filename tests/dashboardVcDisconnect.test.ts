import assert from "node:assert/strict";
import test from "node:test";
import { startDashboardServer } from "../src/web/dashboard.js";

test("dashboardVcDisconnect: /api/ops/vc/disconnect と /api/guild-admin/vc-mixer/vc-control (leave) で確実に切断できる", async () => {
  const calls: Array<string | undefined> = [];
  const running = await startDashboardServer({
    port: 0,
    host: "127.0.0.1",
    token: "test-vc-token",
    onLeaveVoiceChannel: async (guildId?: string) => {
      calls.push(guildId);
      return { disconnectedGuildIds: [guildId || "g-all-1"] };
    },
  });

  try {
    // 1. 全サーバー一括 VC 切断
    const resAll = await fetch(`${running.url}/api/ops/vc/disconnect`, {
      method: "POST",
      headers: {
        Authorization: "Bearer test-vc-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(resAll.status, 200);
    const bodyAll = (await resAll.json()) as {
      ok: boolean;
      disconnectedGuildIds: string[];
    };
    assert.equal(bodyAll.ok, true);
    assert.deepEqual(bodyAll.disconnectedGuildIds, ["g-all-1"]);

    // 2. 特定サーバーの VC ミキサー leave
    const resGuild = await fetch(
      `${running.url}/api/guild-admin/vc-mixer/vc-control`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test-vc-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ guildId: "g-123", action: "leave" }),
      },
    );
    assert.equal(resGuild.status, 200);
    const bodyGuild = (await resGuild.json()) as {
      ok: boolean;
      disconnectedGuildIds: string[];
    };
    assert.equal(bodyGuild.ok, true);
    assert.deepEqual(bodyGuild.disconnectedGuildIds, ["g-123"]);
    assert.deepEqual(calls, [undefined, "g-123"]);
  } finally {
    await running.close();
  }
});
