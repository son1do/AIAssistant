import assert from "node:assert/strict";
import test from "node:test";
import type { Client } from "discord.js";
import {
  collectHostResourceSample,
  evaluateHostResourceAlerts,
  getHostResourceAlertConfig,
  getHostResourceStatus,
  type HostResourceAlertConfig,
  type HostResourceSample,
  resetHostResourceMonitorForTests,
  runHostResourceCheck,
  updateHostResourceAlertConfig,
} from "../src/discord/hostResourceMonitor.js";

test("hostResourceMonitor: サンプル収集・アラート評価・設定更新・クールダウン通知", async () => {
  resetHostResourceMonitorForTests();

  const sample = collectHostResourceSample();
  assert.ok(sample.cpuPct >= 0 && sample.cpuPct <= 100);
  assert.ok(sample.memTotalGb > 0);
  assert.ok(sample.memUsedPct >= 0 && sample.memUsedPct <= 100);
  assert.ok(sample.diskTotalGb >= 0);

  const cfg: HostResourceAlertConfig = {
    enabled: true,
    channelId: "ch-alert",
    notifyOwnerDm: false,
    cpuThresholdPct: 85,
    memoryThresholdPct: 85,
    diskFreeMinGb: 10,
    diskUsedThresholdPct: 90,
    cooldownMinutes: 30,
    diskPath: sample.diskMount,
  };

  // 正常値
  const okSample: HostResourceSample = {
    ts: Date.now(),
    cpuPct: 35.2,
    memUsedGb: 8.0,
    memTotalGb: 16.0,
    memUsedPct: 50.0,
    diskFreeGb: 120.5,
    diskUsedGb: 379.5,
    diskTotalGb: 500.0,
    diskUsedPct: 75.9,
    diskMount: "C:\\",
  };
  const okEval = evaluateHostResourceAlerts(okSample, cfg);
  assert.equal(okEval.cpu, false);
  assert.equal(okEval.memory, false);
  assert.equal(okEval.disk, false);
  assert.equal(okEval.triggered.length, 0);

  // CPU・メモリ・SSD すべて異常
  const badSample: HostResourceSample = {
    ...okSample,
    cpuPct: 92.4,
    memUsedGb: 14.8,
    memUsedPct: 92.5,
    diskFreeGb: 6.2,
    diskUsedGb: 493.8,
    diskUsedPct: 98.8,
  };
  const badEval = evaluateHostResourceAlerts(badSample, cfg);
  assert.equal(badEval.cpu, true);
  assert.equal(badEval.memory, true);
  assert.equal(badEval.disk, true);
  assert.equal(badEval.triggered.length, 3);

  // 設定のクランプ＆取得
  const saved = updateHostResourceAlertConfig({
    enabled: true,
    channelId: "ch-test-1",
    notifyOwnerDm: false,
    cpuThresholdPct: 120, // 99 にクランプ
    memoryThresholdPct: 10, // 50 にクランプ
    diskFreeMinGb: 25,
    diskUsedThresholdPct: 88,
    cooldownMinutes: 15,
  });
  assert.equal(saved.cpuThresholdPct, 99);
  assert.equal(saved.memoryThresholdPct, 50);
  assert.equal(saved.diskFreeMinGb, 25);
  assert.equal(getHostResourceAlertConfig().channelId, "ch-test-1");

  // ステータス取得（履歴が記録されていること）
  const status = getHostResourceStatus();
  assert.ok(status.host.hostname.length > 0);
  assert.ok(status.host.cpuCores >= 1);
  assert.ok(status.history.length >= 1);

  // モック Client での通知＋クールダウン検証（ディスクしきい値を極端に大きくして発火）
  const sentEmbeds: unknown[] = [];
  const fakeClient = {
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        send: async (payload: unknown) => {
          sentEmbeds.push(payload);
        },
      }),
    },
    users: {
      fetch: async () => ({
        send: async () => {},
      }),
    },
  } as unknown as Client;

  updateHostResourceAlertConfig({
    enabled: true,
    channelId: "ch-test-1",
    notifyOwnerDm: false,
    cpuThresholdPct: 85,
    memoryThresholdPct: 85,
    diskFreeMinGb: 500,
    diskUsedThresholdPct: 50,
    cooldownMinutes: 30,
  });

  const t0 = 1_800_000_000_000;
  const diskOnlyBadSample = (ts: number): HostResourceSample => ({
    ts,
    cpuPct: 20.0,
    memUsedGb: 6.4,
    memTotalGb: 16.0,
    memUsedPct: 40.0,
    diskFreeGb: 5.0,
    diskUsedGb: 495.0,
    diskTotalGb: 500.0,
    diskUsedPct: 99.0,
    diskMount: sample.diskMount,
  });

  const r1 = await runHostResourceCheck(fakeClient, t0, diskOnlyBadSample(t0));
  assert.ok(r1.notifiedKinds.includes("disk"));
  assert.equal(sentEmbeds.length, 1);

  // クールダウン中（5分後）は再通知されない
  const t1 = t0 + 5 * 60 * 1000;
  const r2 = await runHostResourceCheck(fakeClient, t1, diskOnlyBadSample(t1));
  assert.equal(r2.notifiedKinds.includes("disk"), false);
  assert.equal(sentEmbeds.length, 1);

  // クールダウン経過後（31分後）は再通知される
  const t2 = t0 + 31 * 60 * 1000;
  const r3 = await runHostResourceCheck(fakeClient, t2, diskOnlyBadSample(t2));
  assert.ok(r3.notifiedKinds.includes("disk"));
  assert.equal(sentEmbeds.length, 2);

  resetHostResourceMonitorForTests();
});
