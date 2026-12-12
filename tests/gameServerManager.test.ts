import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import {
  addGameServer,
  getGameServerSnapshot,
  queryMinecraftStatus,
  removeGameServer,
  resetGameServersForTests,
  sendRconCommand,
} from "../src/discord/gameServerManager.js";

function encodeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

test("gameServerManager: RCON 認証＆コマンド・Minecraft SLP 人数取得・CRUD が動作する", async () => {
  resetGameServersForTests();

  // 1. モック RCON サーバー
  const rconServer = net.createServer((sock) => {
    sock.on("data", (buf) => {
      if (buf.length < 12) return;
      const reqId = buf.readInt32LE(4);
      const type = buf.readInt32LE(8);
      const body = buf
        .subarray(12, buf.length - 2)
        .toString("utf8")
        .replace(/\0+$/, "");

      const reply = (id: number, rType: number, text: string) => {
        const b = Buffer.from(text, "utf8");
        const len = 4 + 4 + b.length + 2;
        const out = Buffer.alloc(4 + len);
        out.writeInt32LE(len, 0);
        out.writeInt32LE(id, 4);
        out.writeInt32LE(rType, 8);
        b.copy(out, 12);
        sock.write(out);
      };

      if (type === 3) {
        // AUTH
        reply(body === "secret123" ? reqId : -1, 2, "");
      } else if (type === 2) {
        // EXEC
        reply(reqId, 0, `OK:${body}`);
      }
    });
  });
  await new Promise<void>((resolve) =>
    rconServer.listen(0, "127.0.0.1", resolve),
  );
  const rconAddr = rconServer.address();
  assert.ok(rconAddr && typeof rconAddr === "object");

  // 2. モック Minecraft SLP サーバー
  const mcServer = net.createServer((sock) => {
    sock.once("data", () => {
      const json = JSON.stringify({
        version: { name: "1.21.4" },
        players: { online: 3, max: 20 },
        description: { text: "Test Craft" },
      });
      const jsonBuf = Buffer.from(json, "utf8");
      const body = Buffer.concat([
        encodeVarInt(0x00),
        encodeVarInt(jsonBuf.length),
        jsonBuf,
      ]);
      sock.write(Buffer.concat([encodeVarInt(body.length), body]));
    });
  });
  await new Promise<void>((resolve) => mcServer.listen(0, "127.0.0.1", resolve));
  const mcAddr = mcServer.address();
  assert.ok(mcAddr && typeof mcAddr === "object");

  try {
    const rconRes = await sendRconCommand(
      "127.0.0.1",
      rconAddr.port,
      "secret123",
      "list",
    );
    assert.equal(rconRes, "OK:list");

    await assert.rejects(() =>
      sendRconCommand("127.0.0.1", rconAddr.port, "wrong-pass", "list"),
    );

    const mcStatus = await queryMinecraftStatus("127.0.0.1", mcAddr.port);
    assert.equal(mcStatus.online, true);
    assert.equal(mcStatus.playersOnline, 3);
    assert.equal(mcStatus.playersMax, 20);
    assert.equal(mcStatus.version, "1.21.4");
    assert.equal(mcStatus.motd, "Test Craft");

    // CRUD & パスワードマスク
    const entry = addGameServer({
      name: "テストマイクラ",
      kind: "minecraft",
      workDir: process.cwd(),
      startCommand: "echo hello",
      host: "127.0.0.1",
      port: mcAddr.port,
      rconPort: rconAddr.port,
      rconPassword: "secret123",
    });
    const view = getGameServerSnapshot().servers.find((s) => s.id === entry.id);
    assert.ok(view);
    assert.equal(view.rconPasswordConfigured, true);
    assert.equal("rconPassword" in view, false);
    assert.equal(removeGameServer(entry.id), true);
  } finally {
    await new Promise<void>((resolve) => rconServer.close(() => resolve()));
    await new Promise<void>((resolve) => mcServer.close(() => resolve()));
    resetGameServersForTests();
  }
});
