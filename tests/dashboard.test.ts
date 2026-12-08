import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { externalApiBreaker } from "../src/discord/circuitBreaker.js";
import { createInitialGuildPet } from "../src/discord/petManager.js";
import {
  clearUsageBudgetConfig,
  removeGuildPet,
  removeWatchSubscription,
  saveWatchSubscription,
  setGuildPet,
} from "../src/state.js";
import { startDashboardServer } from "../src/web/dashboard.js";

describe("local web dashboard", () => {
  it("HTML配信・トークン認証・usage予算更新・ペット一覧・監視削除・サーキットブレーカーリセットが動作する", async () => {
    const guildId = `g-dash-${Date.now()}`;
    const watchId = `w-dash-${Date.now()}`;
    const pet = createInitialGuildPet(guildId, "タマ", "cat", Date.now());
    setGuildPet(pet);
    saveWatchSubscription({
      id: watchId,
      channelId: "ch-dash",
      platform: "youtube",
      targetId: "UC12345",
      displayName: "TestChannel",
      url: "https://www.youtube.com/channel/UC12345",
      createdAt: Date.now(),
    });
    externalApiBreaker.reset();
    externalApiBreaker.recordFailure("watch:youtube", new Error("503"), Date.now(), {
      failureThreshold: 1,
      baseBackoffMs: 60_000,
      maxBackoffMs: 60_000,
    });

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      token: "secret-123",
      getClientStats: () => ({ guilds: 2, pingMs: 42, botTag: "TestBot#0001" }),
    });

    const authHeaders = { Authorization: "Bearer secret-123" };

    try {
      // 1) HTML
      const htmlRes = await fetch(`${running.url}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /Discord Gemini Bot 管理ダッシュボード/);

      // 2) トークンなしは 401
      const unauth = await fetch(`${running.url}/api/overview`);
      assert.equal(unauth.status, 401);

      // 3) 概要 & サーキットブレーカー取得
      const ovRes = await fetch(`${running.url}/api/overview`, {
        headers: authHeaders,
      });
      assert.equal(ovRes.status, 200);
      const ov = (await ovRes.json()) as {
        client: { guilds: number; pingMs: number };
        circuitBreakers: Array<{ key: string; state: string }>;
      };
      assert.equal(ov.client.guilds, 2);
      assert.equal(ov.client.pingMs, 42);
      assert.ok(
        ov.circuitBreakers.some(
          (c) => c.key === "watch:youtube" && c.state === "open",
        ),
      );

      // 4) サーキットブレーカー手動リセット
      const resetRes = await fetch(`${running.url}/api/circuit-breaker/reset`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ key: "watch:youtube" }),
      });
      assert.equal(resetRes.status, 200);
      assert.equal(externalApiBreaker.getStatus("watch:youtube"), undefined);

      // 5) 使用量 & 予算設定・解除
      const budgetRes = await fetch(`${running.url}/api/usage/budget`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ monthlyBudgetJpy: 1500 }),
      });
      assert.equal(budgetRes.status, 200);
      const usageRes = await fetch(`${running.url}/api/usage`, {
        headers: authHeaders,
      });
      const usage = (await usageRes.json()) as {
        budgetJpy: number | null;
        trend: unknown[];
      };
      assert.equal(usage.budgetJpy, 1500);
      assert.equal(usage.trend.length, 6);

      // 6) ペット一覧
      const petsRes = await fetch(`${running.url}/api/pets`, {
        headers: authHeaders,
      });
      const pets = (await petsRes.json()) as Array<{ guildId: string; name: string }>;
      assert.ok(pets.some((p) => p.guildId === guildId && p.name === "タマ"));

      // 7) /monitor 一覧取得 & 削除
      const monRes = await fetch(`${running.url}/api/monitors`, {
        headers: authHeaders,
      });
      const monitors = (await monRes.json()) as {
        watch: Array<{ id: string }>;
      };
      assert.ok(monitors.watch.some((w) => w.id === watchId));

      const delRes = await fetch(
        `${running.url}/api/monitors/watch/${encodeURIComponent(watchId)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delRes.status, 200);

      // 8) SSE (/api/events) で状態変更時にリアルタイム update イベントが配信される
      const sseController = new AbortController();
      const sseRes = await fetch(`${running.url}/api/events`, {
        headers: authHeaders,
        signal: sseController.signal,
      });
      assert.equal(sseRes.status, 200);
      assert.match(sseRes.headers.get("content-type") ?? "", /text\/event-stream/);

      const reader = sseRes.body?.getReader();
      assert.ok(reader);
      const decoder = new TextDecoder();

      // 初回 connected イベントを受信
      const firstChunk = await reader.read();
      assert.match(decoder.decode(firstChunk.value), /event: connected/);

      // サーキットブレーカーへ変更を起こすと update イベントが飛んでくる
      externalApiBreaker.recordFailure("weather-alert", new Error("503"));
      const updateChunk = await reader.read();
      assert.match(decoder.decode(updateChunk.value), /event: update/);

      sseController.abort();
      await reader.cancel().catch(() => {});
    } finally {
      await running.close();
      removeGuildPet(guildId);
      removeWatchSubscription(watchId);
      clearUsageBudgetConfig();
      externalApiBreaker.reset();
    }
  });
});
