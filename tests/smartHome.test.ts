import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import {
  buildWolMagicPacket,
  maskSmartHomeHeaders,
  normalizeMacAddress,
} from "../src/discord/smartHomeManager.js";
import {
  resetAccessControlForTests,
  startDashboardServer,
} from "../src/web/dashboard.js";

describe("Wake-on-LAN & Smart Home Webhook integration", () => {
  it("MACアドレス正規化・102バイトWOLマジックパケット・機密ヘッダマスクが正しく動作する", () => {
    assert.equal(
      normalizeMacAddress("aa-bb-cc-dd-ee-ff"),
      "AA:BB:CC:DD:EE:FF",
    );
    assert.equal(normalizeMacAddress("112233445566"), "11:22:33:44:55:66");
    assert.equal(normalizeMacAddress("invalid-mac"), null);

    const pkt = buildWolMagicPacket("AA:BB:CC:DD:EE:FF");
    assert.equal(pkt.length, 102);
    // 先頭 6 バイトは 0xFF
    for (let i = 0; i < 6; i += 1) {
      assert.equal(pkt[i], 0xff);
    }
    // 残りは MAC 6 バイトの 16 回繰り返し
    const expectedMac = Buffer.from([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
    for (let rep = 0; rep < 16; rep += 1) {
      assert.deepEqual(pkt.subarray(6 + rep * 6, 6 + (rep + 1) * 6), expectedMac);
    }

    const masked = maskSmartHomeHeaders({
      Authorization: "Bearer super-secret-token",
      "Content-Type": "application/json",
    });
    assert.equal(masked.Authorization, "Bear***");
    assert.equal(masked["Content-Type"], "application/json");
  });

  it("ダッシュボード /api/smarthome で WOL PC 登録・Webhook 登録/実行・削除が一貫動作する", async () => {
    resetAccessControlForTests();

    // ローカルの疑似 SwitchBot Webhook 受信サーバー
    let receivedBody = "";
    let receivedAuth = "";
    const mockHook = http.createServer((req, res) => {
      receivedAuth = String(req.headers.authorization ?? "");
      let raw = "";
      req.on("data", (c) => {
        raw += c;
      });
      req.on("end", () => {
        receivedBody = raw;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ statusCode: 100, message: "success" }));
      });
    });
    await new Promise<void>((resolve) =>
      mockHook.listen(0, "127.0.0.1", () => resolve()),
    );
    const mockAddr = mockHook.address();
    const mockUrl =
      typeof mockAddr === "object" && mockAddr
        ? `http://127.0.0.1:${mockAddr.port}/switchbot`
        : "http://127.0.0.1:0/switchbot";

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      token: "admin-secret",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 10,
        guildNames: { "g-sh-1": "自宅鯖" },
      }),
    });

    try {
      const headers = {
        Authorization: "Bearer admin-secret",
        "Content-Type": "application/json",
      };

      // 1. WOL PC 登録
      const wolRes = await fetch(`${running.url}/api/smarthome/wol`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          guildId: "g-sh-1",
          name: "メインPC",
          macAddress: "aa-bb-cc-11-22-33",
          broadcastIp: "192.168.11.255",
          port: 9,
        }),
      });
      assert.equal(wolRes.status, 200);
      const wolData = (await wolRes.json()) as {
        ok: boolean;
        device: { id: string; macAddress: string };
      };
      assert.equal(wolData.device.macAddress, "AA:BB:CC:11:22:33");

      // 2. スマートホーム Webhook 登録＆実行
      const actRes = await fetch(`${running.url}/api/smarthome/actions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          guildId: "g-sh-1",
          emoji: "💡",
          name: "リビング照明 ON",
          method: "POST",
          url: mockUrl,
          headersJson: JSON.stringify({ Authorization: "Bearer sb-secret-999" }),
          bodyJson: JSON.stringify({ command: "turnOn" }),
        }),
      });
      assert.equal(actRes.status, 200);
      const actData = (await actRes.json()) as {
        ok: boolean;
        action: { id: string; headers: Record<string, string> };
      };
      assert.equal(actData.action.headers.Authorization, "Bear***");

      const runRes = await fetch(
        `${running.url}/api/smarthome/actions/${actData.action.id}/run`,
        { method: "POST", headers },
      );
      assert.equal(runRes.status, 200);
      assert.equal(receivedAuth, "Bearer sb-secret-999");
      assert.equal(receivedBody, '{"command":"turnOn"}');

      // 3. 削除
      const delWol = await fetch(
        `${running.url}/api/smarthome/wol/${wolData.device.id}`,
        { method: "DELETE", headers },
      );
      assert.equal(delWol.status, 200);
      const delAct = await fetch(
        `${running.url}/api/smarthome/actions/${actData.action.id}`,
        { method: "DELETE", headers },
      );
      assert.equal(delAct.status, 200);
    } finally {
      await running.close();
      await new Promise<void>((resolve) => mockHook.close(() => resolve()));
    }
  });
});
