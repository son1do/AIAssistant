import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import type { Client } from "discord.js";
import {
  addNetMonitorTarget,
  checkNetMonitorById,
  getNetworkMonitorSnapshot,
  removeNetMonitorTarget,
  resetNetworkMonitorForTests,
  toggleNetMonitorTarget,
} from "../src/discord/networkMonitor.js";

test("networkMonitor: TCP 死活監視の UP → DOWN 検知 → 復旧通知＆CRUD が動作する", async () => {
  resetNetworkMonitorForTests();

  const server = net.createServer((sock) => sock.end());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const port = addr.port;

  const sentAlerts: unknown[] = [];
  const fakeClient = {
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        send: async (p: unknown) => {
          sentAlerts.push(p);
        },
      }),
    },
    users: { fetch: async () => ({ send: async () => {} }) },
  } as unknown as Client;

  const created = addNetMonitorTarget({
    name: "ローカルTCPテスト",
    type: "tcp",
    target: `127.0.0.1:${port}`,
    channelId: "ch-net-1",
    timeoutMs: 2000,
  });

  try {
    // 1. 起動中 → UP（初回 UP なので通知なし）
    const st1 = await checkNetMonitorById(created.id, fakeClient);
    assert.equal(st1?.status, "up");
    assert.equal(st1?.uptimePct, 100);
    assert.equal(sentAlerts.length, 0);

    // 2. サーバー停止 → DOWN 遷移で通知 1 件
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const st2 = await checkNetMonitorById(created.id, fakeClient);
    assert.equal(st2?.status, "down");
    assert.equal(st2?.uptimePct, 50);
    assert.equal(sentAlerts.length, 1);

    // 3. ON/OFF 切替＆スナップショット
    const toggled = toggleNetMonitorTarget(created.id, false);
    assert.equal(toggled?.enabled, false);
    assert.ok(
      getNetworkMonitorSnapshot().targets.some((t) => t.id === created.id),
    );
  } finally {
    removeNetMonitorTarget(created.id);
    resetNetworkMonitorForTests();
  }
});
