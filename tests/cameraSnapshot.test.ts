import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import {
  addCameraSource,
  captureCameraSnapshot,
  listCameraSourcesPublic,
  maskCameraUrl,
  removeCameraSource,
  resetCameraSourcesForTests,
} from "../src/discord/cameraSnapshot.js";
import { generateQrPngBuffer } from "../src/discord/qrCodeGenerator.js";

test("cameraSnapshot: HTTP 画像取得・認証URLマスク・CRUD が動作する", async () => {
  resetCameraSourcesForTests();

  // RTSP 認証情報マスク
  const masked = maskCameraUrl("rtsp://admin:supersecret@192.168.1.50:554/stream1");
  assert.equal(masked.includes("supersecret"), false);
  assert.ok(masked.includes("192.168.1.50"));

  const samplePng = generateQrPngBuffer("camera-test");
  const srv = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(samplePng);
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const addr = srv.address();
  assert.ok(addr && typeof addr === "object");

  try {
    const src = addCameraSource({
      name: "テストHTTPカメラ",
      kind: "http_image",
      url: `http://127.0.0.1:${addr.port}/snap.png`,
    });
    assert.ok(listCameraSourcesPublic().some((c) => c.id === src.id));

    const snap = await captureCameraSnapshot(src);
    assert.equal(snap.contentType, "image/png");
    assert.equal(snap.ext, "png");
    assert.equal(snap.buffer.length, samplePng.length);

    assert.equal(removeCameraSource(src.id), true);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    resetCameraSourcesForTests();
  }
});
