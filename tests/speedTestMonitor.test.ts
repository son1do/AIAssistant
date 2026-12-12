import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import {
  evaluateSpeedTestDegradation,
  getSpeedTestSnapshot,
  resetSpeedTestForTests,
  runSpeedTestNow,
  updateSpeedTestConfig,
} from "../src/discord/speedTestMonitor.js";

test("speedTestMonitor: ローカル計測・回線低下評価・設定クランプが動作する", async () => {
  resetSpeedTestForTests();

  const payload = Buffer.alloc(256 * 1024, 0x41); // 256 KB
  const srv = http.createServer((req, res) => {
    if (req.url === "/ping") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end(payload);
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const addr = srv.address();
  assert.ok(addr && typeof addr === "object");
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const cfg = updateSpeedTestConfig({
      enabled: true,
      intervalMinutes: 5, // 15 にクランプ
      minDownloadMbps: 25,
      maxLatencyMs: 120,
    });
    assert.equal(cfg.intervalMinutes, 15);

    const sample = await runSpeedTestNow(null, {
      pingUrl: `${base}/ping`,
      downloadUrl: `${base}/dl`,
    });
    assert.ok(sample.downloadMbps > 0);
    assert.ok(sample.latencyMs > 0);
    assert.equal(sample.bytesTransferred, payload.length);
    assert.equal(getSpeedTestSnapshot().history.length, 1);

    const bad = evaluateSpeedTestDegradation(
      { downloadMbps: 8.5, latencyMs: 240 },
      cfg,
    );
    assert.equal(bad.degraded, true);
    assert.ok(bad.reason?.includes("下り速度低下"));
    assert.ok(bad.reason?.includes("高遅延"));
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    resetSpeedTestForTests();
  }
});
