import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { qrCommand } from "../src/commands/qr.js";
import {
  generateQrMatrix,
  generateQrPngBuffer,
} from "../src/discord/qrCodeGenerator.js";
import { createShortLink, getShortLink } from "../src/state.js";
import {
  resetAccessControlForTests,
  startDashboardServer,
} from "../src/web/dashboard.js";

describe("QR code generator & short link redirect (/qr)", () => {
  it("オフライン QR マトリクスと有効な PNG 画像を生成できる", () => {
    const shortMatrix = generateQrMatrix("https://example.com/s/Ab12Cd");
    assert.ok(shortMatrix.version >= 2);
    assert.equal(shortMatrix.size, shortMatrix.version * 4 + 17);
    // 左上 Finder pattern の中央 3x3 が黒（true）であること
    assert.equal(shortMatrix.modules[3][3], true);

    const png = generateQrPngBuffer("https://example.com/s/Ab12Cd");
    // PNG シグネチャ検証
    assert.deepEqual(
      png.subarray(0, 8),
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    assert.ok(png.length > 100);

    // 長めの URL（バージョン 5〜7 相当）もエラーなく PNG 生成できる
    const longUrl =
      "https://sonido-sv.tailed5295.ts.net/dj/972218093491339324?token=dj_gRebU62IfuHhqCWuK84Rp73-2tsp-dO3";
    const longPng = generateQrPngBuffer(longUrl);
    assert.deepEqual(
      longPng.subarray(0, 8),
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
  });

  it("短縮リンク /s/:code が 302 リダイレクトしクリック数を記録する", async () => {
    resetAccessControlForTests();
    const targetUrl = "https://example.com/events/summer-party";
    const entry = createShortLink({
      targetUrl,
      label: "夏イベント",
      guildId: "g-qr-1",
    });
    assert.equal(entry.code.length, 6);

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      token: "admin-secret",
    });
    try {
      const res = await fetch(`${running.url}/s/${entry.code}`, {
        redirect: "manual",
      });
      assert.equal(res.status, 302);
      assert.equal(res.headers.get("location"), targetUrl);
      assert.equal(getShortLink(entry.code)?.clicks, 1);

      const notFound = await fetch(`${running.url}/s/NOPE99`, {
        redirect: "manual",
      });
      assert.equal(notFound.status, 404);
      assert.equal(qrCommand.data.name, "qr");
    } finally {
      await running.close();
    }
  });
});
