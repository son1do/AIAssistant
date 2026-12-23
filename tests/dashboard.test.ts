import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import {
  clearActivityFeedForTest,
  recordActivityEvent,
} from "../src/discord/activityFeed.js";
import { externalApiBreaker } from "../src/discord/circuitBreaker.js";
import {
  registerPendingMemorySuggestion,
  resetPendingMemorySuggestionsForTests,
} from "../src/discord/memorySuggest.js";
import { evaluateChannelPermissions } from "../src/discord/permissionCheck.js";
import {
  buildExternalWebhookPayload,
  dispatchExternalWebhookEvent,
  signWebhookPayload,
} from "../src/discord/externalWebhookHub.js";
import { resetCommunityExtrasForTests } from "../src/state.js";
import { PermissionFlagsBits } from "discord.js";
import { createInitialGuildPet } from "../src/discord/petManager.js";
import { calculatePriceAlertProgress } from "../src/discord/priceAlert.js";
import {
  getRegisteredSchedulers,
  registerInterval,
  runSchedulerNow,
  unregisterScheduler,
} from "../src/discord/schedulerRegistry.js";
import { buildSuggestionEmbed } from "../src/discord/suggestManager.js";
import {
  assertGeminiBillingEnabled,
  GeminiApiDisabledError,
} from "../src/gemini/core.js";
import { appendLogLine, summarizeRecentErrors } from "../src/logger.js";
import {
  addGuildCoins,
  addTrackedTempVc,
  clearGuildCoins,
  clearGuildQuotesForTest,
  clearGuildUserXpForTest,
  clearUsageBudgetConfig,
  muteChannel,
  recordCommandExecution,
  recordOgiriRoundStats,
  removeGuildPet,
  removeGuildSuggestion,
  removeTrackedTempVc,
  removeWatchSubscription,
  saveHistory,
  saveSchedulePoll,
  saveWatchSubscription,
  setBotPresenceConfig,
  setGeminiBillingConfig,
  setGuildPet,
  setGuildUserXp,
  unmuteChannel,
  upsertGuildQuote,
  upsertGuildSuggestion,
} from "../src/state.js";
import { runWithUsageUser } from "../src/usageContext.js";
import {
  buildBirthdayCalendar,
  buildCommandTrends,
  buildRankCurveSummary,
  buildSuggestionStats,
  buildUserDetailResponse,
  computeStateBackupDiff,
  evaluateUsageTokenAlerts,
  isTailscaleIpv4,
  startDashboardServer,
} from "../src/web/dashboard.js";
import { DASHBOARD_HTML } from "../src/web/dashboardHtml.js";

describe("local web dashboard", () => {
  it("HTML配信・認証・usage詳細・ペットGIF・ランキング・監視・タスク解除・ログ・SSEが動作する", async () => {
    const guildId = `g-dash-${Date.now()}`;
    const watchId = `w-dash-${Date.now()}`;
    const mutedChId = `ch-muted-${Date.now()}`;
    const pet = createInitialGuildPet(guildId, "タマ", "cat", Date.now());
    setGuildPet(pet);
    addGuildCoins(guildId, "u-rich", "Alice", 500);
    setGuildUserXp(guildId, {
      userId: "u-rich",
      userName: "Alice",
      xp: 350,
      messages: 10,
      updatedAt: Date.now(),
    });
    muteChannel(mutedChId);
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
    externalApiBreaker.recordFailure(
      "watch:youtube",
      new Error("503"),
      Date.now(),
      {
        failureThreshold: 1,
        baseBackoffMs: 60_000,
        maxBackoffMs: 60_000,
      },
    );

    const pollCalls: string[] = [];
    const announced: Array<{
      channelId: string;
      content?: string;
      embedTitle?: string;
    }> = [];
    let resyncCount = 0;
    const playgroundCalls: Array<{
      prompt: string;
      model?: string;
      systemInstruction?: string;
      thinkingLevel?: string;
    }> = [];
    const suggestionSyncCalls: Array<{
      id: string;
      status: string;
      reviewNote?: string;
      notifyDiscord?: boolean;
    }> = [];
    const rolePanelPosts: Array<{
      channelId: string;
      title: string;
      roleCount: number;
    }> = [];
    const verifyPanelPosts: Array<{
      channelId: string;
      roleId: string;
      challenge: boolean;
    }> = [];
    const stickyRefreshes: string[] = [];
    const welcomeTests: Array<{
      channelId: string;
      welcomeMessage?: string;
      sendLeave: boolean;
    }> = [];
    const eventReminds: Array<{
      eventId: string;
      message?: string;
      mentionJoined: boolean;
      mentionMaybe: boolean;
    }> = [];
    const usageNotifyTests: Array<{
      id: string;
      targetType: string;
      targetId: string;
    }> = [];
    const deletedTempVcs: string[] = [];
    let cleanupTempVcCalls = 0;
    const recapPublishes: Array<{
      guildId: string;
      channelId: string;
      monthKey: string;
      useAi: boolean;
      customEditorial?: string;
    }> = [];
    saveHistory("ch-hist-dash", [], "hi", [], "hello");

    clearActivityFeedForTest();
    recordActivityEvent({
      kind: "command",
      guildName: "テストサーバー",
      channelName: "general",
      userName: "Alice",
      summary: "/pet show",
    });

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      token: "secret-123",
      getClientStats: () => ({
        guilds: 2,
        pingMs: 42,
        botTag: "TestBot#0001",
        guildNames: { [guildId]: "テストサーバー" },
        permissionChecks: [
          { guildId, guildName: "テストサーバー", missing: [] },
        ],
        textChannels: [
          {
            id: "ch-general",
            name: "general",
            guildId,
            guildName: "テストサーバー",
          },
        ],
        roles: [
          {
            id: "role-notify",
            name: "配信通知",
            guildId,
            guildName: "テストサーバー",
          },
        ],
      }),
      onTriggerMonitorPoll: async (kind) => {
        pollCalls.push(kind);
        return { checked: 3, notified: 1, errors: 0 };
      },
      onSendAnnouncement: async ({ channelId, content, embed }) => {
        announced.push({
          channelId,
          content,
          embedTitle: embed?.title,
        });
      },
      onResyncCommands: async () => {
        resyncCount += 1;
        return { guildCount: 2, commandCount: 67 };
      },
      onRunPlayground: async (input) => {
        playgroundCalls.push(input);
        return {
          text: `echo:${input.prompt}`,
          usedModel: input.model ?? "gemini-2.5-flash",
          latencyMs: 123,
        };
      },
      resolveWatchTargetFn: async (platform, rawInput) => ({
        targetId:
          platform === "youtube"
            ? "UC1234567890123456789012"
            : rawInput.replace(/^@/, "").toLowerCase(),
        displayName: platform === "youtube" ? "テストYouTube" : "テストTwitch",
        url:
          platform === "youtube"
            ? "https://www.youtube.com/channel/UC1234567890123456789012"
            : `https://www.twitch.tv/${rawInput.replace(/^@/, "").toLowerCase()}`,
        lastItemId: platform === "youtube" ? "INIT_VID_01" : undefined,
        isLive: platform === "twitch" ? false : undefined,
      }),
      onSuggestionUpdated: async (entry, opts) => {
        suggestionSyncCalls.push({
          id: entry.id,
          status: entry.status,
          reviewNote: entry.reviewNote,
          notifyDiscord: opts?.notifyDiscord,
        });
        const embed = buildSuggestionEmbed(entry).toJSON();
        assert.ok(
          embed.fields?.some((f) =>
            entry.reviewNote ? f.value.includes(entry.reviewNote) : true,
          ),
        );
        return { messageUpdated: true, notified: Boolean(opts?.notifyDiscord) };
      },
      onPostRolePanel: async ({ channelId, title, roles }) => {
        rolePanelPosts.push({ channelId, title, roleCount: roles.length });
        return { messageId: "msg-rp-001", roleCount: roles.length };
      },
      onPostVerifyPanel: async ({ channelId, roleId, challenge }) => {
        verifyPanelPosts.push({ channelId, roleId, challenge });
        return { messageId: "msg-vp-001", roleName: "認証済み" };
      },
      onRefreshSticky: async (channelId) => {
        stickyRefreshes.push(channelId);
      },
      onTestWelcome: async ({ channelId, welcomeMessage, sendLeave }) => {
        welcomeTests.push({ channelId, welcomeMessage, sendLeave });
        return { messageId: "msg-wel-001", embedCount: sendLeave ? 2 : 1 };
      },
      onRemindEvent: async ({
        event,
        message,
        mentionJoined,
        mentionMaybe,
      }) => {
        eventReminds.push({
          eventId: event.id,
          message,
          mentionJoined,
          mentionMaybe,
        });
        return { messageId: "msg-evrem-001", mentionedCount: 2 };
      },
      fetchPriceQuoteFn: async (symbol) => ({
        price: symbol === "USDJPY=X" ? 152 : 100,
        currency: "JPY",
      }),
      onTestUsageNotify: async (cfg) => {
        usageNotifyTests.push({
          id: cfg.id,
          targetType: cfg.targetType,
          targetId: cfg.targetId,
        });
        return "sent";
      },
      getActiveTempVcs: () => [
        {
          channelId: "tvc-active-1",
          channelName: "Aliceの部屋",
          guildId,
          guildName: "テストサーバー",
          ownerId: "u1",
          ownerName: "Alice",
          createdAt: Date.now() - 120_000,
          humanCount: 2,
          botCount: 0,
          totalMembers: 2,
          userLimit: 5,
          isEmpty: false,
          exists: true,
        },
        {
          channelId: "tvc-empty-2",
          channelName: "Bobの部屋",
          guildId,
          guildName: "テストサーバー",
          ownerId: "u2",
          ownerName: "Bob",
          createdAt: Date.now() - 600_000,
          humanCount: 0,
          botCount: 0,
          totalMembers: 0,
          userLimit: null,
          isEmpty: true,
          exists: true,
        },
      ],
      onDeleteTempVc: async (channelId) => {
        deletedTempVcs.push(channelId);
        removeTrackedTempVc(channelId);
        return { deletedDiscord: true, removedTracking: true };
      },
      onCleanupEmptyTempVcs: async () => {
        cleanupTempVcCalls += 1;
        return { checked: 2, deleted: 1, removedStale: 0, skippedActive: 1 };
      },
      onPublishRecap: async (input) => {
        recapPublishes.push({
          guildId: input.guildId,
          channelId: input.channelId,
          monthKey: input.monthKey,
          useAi: input.useAi,
          customEditorial: input.customEditorial,
        });
        return { messageId: "msg-recap-001", monthLabel: "2026年12月号" };
      },
    });

    const authHeaders = { Authorization: "Bearer secret-123" };

    try {
      // 1) HTML
      const htmlRes = await fetch(`${running.url}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /Sonido Bot 管理ダッシュボード/);
      assert.match(html, /tab-logs/);

      // 2) トークンなしは 401
      const unauth = await fetch(`${running.url}/api/overview`);
      assert.equal(unauth.status, 401);

      // 3) 概要 & サーキットブレーカー取得・リセット
      const ovRes = await fetch(`${running.url}/api/overview`, {
        headers: authHeaders,
      });
      assert.equal(ovRes.status, 200);
      const ov = (await ovRes.json()) as {
        client: { guilds: number; pingMs: number };
        environment: {
          geminiModel: string;
          splitByGuild: boolean;
          checklist: Array<{
            key: string;
            secret: boolean;
            configured: boolean;
            displayValue: string;
          }>;
        };
        permissionChecks: Array<{ guildId: string; missing: string[] }>;
        textChannels: Array<{ id: string; name: string }>;
        recentActivities: Array<{ kind: string; summary: string }>;
        metricsHistory: Array<{
          rssMb: number;
          heapMb: number;
          pingMs: number;
        }>;
        circuitBreakers: Array<{ key: string; state: string }>;
      };
      assert.equal(ov.client.guilds, 2);
      assert.ok(ov.environment.geminiModel.length > 0);
      assert.ok(ov.environment.checklist.length >= 10);
      for (const item of ov.environment.checklist) {
        if (item.secret) {
          assert.ok(
            item.displayValue === "••••••••" || item.displayValue === "未設定",
            `Secret env ${item.key} must be masked`,
          );
        }
      }
      assert.equal(ov.permissionChecks[0]?.guildId, guildId);
      assert.equal(ov.textChannels[0]?.id, "ch-general");
      assert.equal(ov.recentActivities[0]?.summary, "/pet show");
      assert.ok(ov.metricsHistory.length >= 1);

      // 3b) 全スラッシュコマンド一覧 API & 30日間利用ランキング・未使用コマンド分析
      recordCommandExecution("pet");
      recordCommandExecution("pet");
      recordCommandExecution("monitor");
      const cmdRes = await fetch(`${running.url}/api/commands`, {
        headers: authHeaders,
      });
      assert.equal(cmdRes.status, 200);
      const cmds = (await cmdRes.json()) as Array<{
        name: string;
        subcommands: Array<{ path: string }>;
      }>;
      assert.ok(cmds.length >= 60);

      // 60日前のコマンド実行は直近30日ランキングには含まれず、累計ランキングに含まれる
      const oldCmdDate = new Date();
      oldCmdDate.setDate(oldCmdDate.getDate() - 60);
      recordCommandExecution("dice", oldCmdDate);

      const cmdAnRes = await fetch(`${running.url}/api/commands/analytics`, {
        headers: authHeaders,
      });
      assert.equal(cmdAnRes.status, 200);
      const cmdAn = (await cmdAnRes.json()) as {
        windowDays: number;
        totalExecutions30d: number;
        totalExecutionsAllTime: number;
        coveragePercent30d: number;
        dormantCount: number;
        neverUsedCount: number;
        ranking: Array<{ feature: string; count: number }>;
        rankingAllTime: Array<{ feature: string; count: number }>;
        unused30d: Array<{
          name: string;
          neverUsed: boolean;
          lastUsedDate: string | null;
        }>;
        unusedAllTime: Array<{ name: string }>;
        trends: {
          totalCurrent7d: number;
          dailySeries14d: Array<{ date: string; count: number }>;
          risingTop: Array<{ feature: string; delta: number }>;
        };
      };
      assert.equal(cmdAn.windowDays, 30);
      assert.ok(cmdAn.totalExecutions30d >= 3);
      assert.ok(cmdAn.totalExecutionsAllTime > cmdAn.totalExecutions30d);
      assert.ok(cmdAn.coveragePercent30d > 0);
      assert.ok(cmdAn.dormantCount >= 1);
      assert.equal(cmdAn.neverUsedCount, cmdAn.unusedAllTime.length);
      assert.equal(cmdAn.trends.dailySeries14d.length, 14);
      assert.ok(cmdAn.trends.totalCurrent7d >= 3);
      assert.ok(cmdAn.trends.risingTop.some((t) => t.feature === "/pet"));
      const dormantDice = cmdAn.unused30d.find((u) => u.name === "dice");
      assert.ok(
        dormantDice &&
          dormantDice.neverUsed === false &&
          Boolean(dormantDice.lastUsedDate),
      );
      assert.ok(
        cmdAn.ranking.some((r) => r.feature === "/pet" && r.count >= 2),
      );
      assert.ok(!cmdAn.ranking.some((r) => r.feature === "/dice"));
      assert.ok(
        cmdAn.rankingAllTime.some((r) => r.feature === "/dice" && r.count >= 1),
      );
      assert.ok(!cmdAn.unused30d.some((u) => u.name === "pet"));
      assert.ok(!cmdAn.unusedAllTime.some((u) => u.name === "dice"));
      assert.ok(
        cmds.some(
          (c) =>
            c.name === "monitor" &&
            c.subcommands.some((s) => s.path === "/monitor weather now"),
        ),
      );
      assert.ok(
        ov.circuitBreakers.some(
          (c) => c.key === "watch:youtube" && c.state === "open",
        ),
      );
      const resetRes = await fetch(`${running.url}/api/circuit-breaker/reset`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ key: "watch:youtube" }),
      });
      assert.equal(resetRes.status, 200);

      // 4) 使用量詳細 & 予算設定 & Gemini API 課金トグル・オートストップ
      await fetch(`${running.url}/api/usage/budget`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ monthlyBudgetJpy: 1500 }),
      });
      const billingOffRes = await fetch(`${running.url}/api/gemini/billing`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: false,
          reason: "ダッシュボードから一時停止",
          autoStopOnBudget100: true,
        }),
      });
      assert.equal(billingOffRes.status, 200);
      const usageRes = await fetch(`${running.url}/api/usage`, {
        headers: authHeaders,
      });
      const usage = (await usageRes.json()) as {
        budgetJpy: number | null;
        geminiBilling: {
          enabled: boolean;
          reason?: string;
          autoStopOnBudget100?: boolean;
        };
        ioRatio: { inputPercent: number; outputPercent: number };
        trend: unknown[];
      };
      assert.equal(usage.geminiBilling.enabled, false);
      assert.equal(usage.geminiBilling.reason, "ダッシュボードから一時停止");
      assert.equal(usage.geminiBilling.autoStopOnBudget100, true);
      await fetch(`${running.url}/api/gemini/billing`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true, autoStopOnBudget100: false }),
      });

      // 4a) 特定サーバーのみ課金機能を停止・ガード検証・再開
      const guildStopRes = await fetch(
        `${running.url}/api/gemini/billing/guild`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            enabled: false,
            reason: "このサーバーのテスト節約",
          }),
        },
      );
      assert.equal(guildStopRes.status, 200);
      const guildStopData = (await guildStopRes.json()) as {
        ok: boolean;
        guildId: string;
        enabled: boolean;
        geminiBilling: {
          enabled: boolean;
          disabledGuilds?: Record<string, { reason?: string }>;
        };
      };
      assert.equal(guildStopData.ok, true);
      assert.equal(guildStopData.enabled, false);
      assert.equal(guildStopData.geminiBilling.enabled, true);
      assert.equal(
        guildStopData.geminiBilling.disabledGuilds?.[guildId]?.reason,
        "このサーバーのテスト節約",
      );

      // 停止対象サーバーのコンテキストではブロックされ、別サーバーでは通過する
      await runWithUsageUser(
        { userId: "u1", userName: "Alice", guildId },
        async () => {
          assert.throws(
            () => assertGeminiBillingEnabled(),
            (err) => err instanceof GeminiApiDisabledError,
          );
        },
      );
      await runWithUsageUser(
        { userId: "u1", userName: "Alice", guildId: "other-guild-999" },
        async () => {
          assert.doesNotThrow(() => assertGeminiBillingEnabled());
        },
      );

      // 再開して解除確認
      const guildResumeRes = await fetch(
        `${running.url}/api/gemini/billing/guild`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ guildId, enabled: true }),
        },
      );
      assert.equal(guildResumeRes.status, 200);
      const guildResumeData = (await guildResumeRes.json()) as {
        geminiBilling: { disabledGuilds?: Record<string, unknown> };
      };
      assert.equal(
        guildResumeData.geminiBilling.disabledGuilds?.[guildId],
        undefined,
      );
      await runWithUsageUser(
        { userId: "u1", userName: "Alice", guildId },
        async () => {
          assert.doesNotThrow(() => assertGeminiBillingEnabled());
        },
      );
      assert.equal(usage.budgetJpy, 1500);
      assert.equal(usage.trend.length, 6);
      assert.equal(typeof usage.ioRatio.inputPercent, "number");

      // 4b) 使用量定期通知 (/usage notify) の追加・バリデーション・テスト送信・削除
      const badUnRes = await fetch(`${running.url}/api/usage/notifies`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: "channel",
          targetId: "ch-un",
          frequency: "daily",
          time: "25:99",
        }),
      });
      assert.equal(badUnRes.status, 400);

      const addUnRes = await fetch(`${running.url}/api/usage/notifies`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: "channel",
          targetId: "ch-un",
          frequency: "weekly",
          time: "08:30",
          skipIfEmpty: true,
        }),
      });
      assert.equal(addUnRes.status, 200);
      const addUnData = (await addUnRes.json()) as {
        ok: boolean;
        entry: {
          id: string;
          frequency: string;
          time: string;
          skipIfEmpty: boolean;
        };
      };
      assert.equal(addUnData.ok, true);
      assert.equal(addUnData.entry.id, "channel:ch-un");
      assert.equal(addUnData.entry.frequency, "weekly");
      assert.equal(addUnData.entry.time, "08:30");
      assert.equal(addUnData.entry.skipIfEmpty, true);

      const usageWithNotify = (await (
        await fetch(`${running.url}/api/usage`, { headers: authHeaders })
      ).json()) as {
        usageNotifies: Array<{
          id: string;
          frequency: string;
          skipIfEmpty: boolean;
        }>;
      };
      assert.ok(
        usageWithNotify.usageNotifies.some(
          (n) =>
            n.id === "channel:ch-un" &&
            n.frequency === "weekly" &&
            n.skipIfEmpty,
        ),
      );

      const testUnRes = await fetch(
        `${running.url}/api/usage/notifies/${encodeURIComponent("channel:ch-un")}/test`,
        { method: "POST", headers: authHeaders },
      );
      assert.equal(testUnRes.status, 200);
      const testUnData = (await testUnRes.json()) as {
        ok: boolean;
        outcome: string;
      };
      assert.equal(testUnData.ok, true);
      assert.equal(testUnData.outcome, "sent");
      assert.equal(usageNotifyTests.length, 1);
      assert.equal(usageNotifyTests[0]?.targetId, "ch-un");

      const delUnRes = await fetch(
        `${running.url}/api/usage/notifies/${encodeURIComponent("channel:ch-un")}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delUnRes.status, 200);

      // 4c) サーバー別・ユーザー別トークン消費上限アラートの追加・一覧・削除
      const badTaRes = await fetch(`${running.url}/api/usage/token-alerts`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "guild",
          targetId: guildId,
          period: "daily",
          maxTokens: 500,
        }),
      });
      assert.equal(badTaRes.status, 400);

      const addTaRes = await fetch(`${running.url}/api/usage/token-alerts`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "guild",
          targetId: guildId,
          period: "monthly",
          maxTokens: 50000,
        }),
      });
      assert.equal(addTaRes.status, 200);
      const addTaData = (await addTaRes.json()) as {
        ok: boolean;
        rule: { id: string; maxTokens: number };
      };
      assert.equal(addTaData.ok, true);
      assert.equal(addTaData.rule.id, `guild:monthly:${guildId}`);
      assert.equal(addTaData.rule.maxTokens, 50000);

      const usageWithTa = (await (
        await fetch(`${running.url}/api/usage`, { headers: authHeaders })
      ).json()) as {
        tokenAlerts: {
          rules: Array<{ id: string; targetName: string; maxTokens: number }>;
          triggered: unknown[];
        };
      };
      assert.ok(
        usageWithTa.tokenAlerts.rules.some(
          (r) =>
            r.id === `guild:monthly:${guildId}` &&
            r.targetName === "テストサーバー",
        ),
      );

      const delTaRes = await fetch(
        `${running.url}/api/usage/token-alerts/${encodeURIComponent(`guild:monthly:${guildId}`)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delTaRes.status, 200);

      // 5) ペット一覧 & 動くドット絵 GIF 配信
      const petsRes = await fetch(`${running.url}/api/pets`, {
        headers: authHeaders,
      });
      const petsData = (await petsRes.json()) as {
        active: Array<{
          guildId: string;
          guildName: string | null;
          name: string;
        }>;
        hallOfFame: unknown[];
      };
      assert.ok(
        petsData.active.some(
          (p) =>
            p.guildId === guildId &&
            p.guildName === "テストサーバー" &&
            p.name === "タマ",
        ),
      );
      const gifRes = await fetch(
        `${running.url}/api/pets/${encodeURIComponent(guildId)}/gif`,
        { headers: authHeaders },
      );
      assert.equal(gifRes.status, 200);
      assert.equal(gifRes.headers.get("content-type"), "image/gif");
      const gifBuf = Buffer.from(await gifRes.arrayBuffer());
      assert.equal(gifBuf.subarray(0, 6).toString("ascii"), "GIF89a");

      // 6) コミュニティランキング & 14日間アクティビティ
      const commRes = await fetch(
        `${running.url}/api/community?guildId=${encodeURIComponent(guildId)}`,
        { headers: authHeaders },
      );
      const comm = (await commRes.json()) as {
        topCoins: Array<{ userId: string; balance: number }>;
        topXp: Array<{ userId: string; level: number }>;
        activity14d: unknown[];
      };
      assert.equal(comm.topCoins[0]?.userId, "u-rich");
      assert.equal(comm.topCoins[0]?.balance, 500);
      assert.equal(comm.topXp[0]?.userId, "u-rich");
      assert.ok((comm.topXp[0]?.level ?? 0) >= 3);
      assert.equal(comm.activity14d.length, 14);

      // 6a-2) メンバー横断プロフィール検索
      const memSearchRes = await fetch(
        `${running.url}/api/community/members?q=Alice`,
        { headers: authHeaders },
      );
      assert.equal(memSearchRes.status, 200);
      const memSearch = (await memSearchRes.json()) as {
        matchedCount: number;
        members: Array<{
          userId: string;
          name: string;
          totalCoins: number;
          maxLevel: number;
          gachaTotal: number;
          games: { totalPlays: number };
        }>;
      };
      assert.ok(memSearch.matchedCount >= 1);
      const aliceProf = memSearch.members.find((m) => m.userId === "u-rich");
      assert.ok(aliceProf);
      assert.equal(aliceProf.name, "Alice");
      assert.equal(aliceProf.totalCoins, 500);
      assert.ok(aliceProf.maxLevel >= 3);
      assert.ok(aliceProf.gachaTotal > 0);
      assert.equal(typeof aliceProf.games.totalPlays, "number");

      // 6b) コイン・XP・レベルの手動付与／調整（監査メモ付き）
      const adjRes = await fetch(`${running.url}/api/community/adjust`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId,
          userId: "u-rich",
          coinDelta: 250,
          xpDelta: 150,
          memo: "週末イベント優勝賞品",
        }),
      });
      assert.equal(adjRes.status, 200);
      const adjData = (await adjRes.json()) as {
        ok: boolean;
        entry: {
          beforeBalance: number;
          afterBalance: number;
          xpDelta: number;
          memo: string;
        };
      };
      assert.equal(adjData.ok, true);
      assert.equal(adjData.entry.beforeBalance, 500);
      assert.equal(adjData.entry.afterBalance, 750);
      assert.equal(adjData.entry.xpDelta, 150);
      assert.equal(adjData.entry.memo, "週末イベント優勝賞品");

      // レベル直接指定＆減算
      const adjLvRes = await fetch(`${running.url}/api/community/adjust`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId,
          userId: "u-rich",
          coinDelta: -100,
          setLevel: 5,
          memo: "レベル補正",
        }),
      });
      assert.equal(adjLvRes.status, 200);
      const adjLvData = (await adjLvRes.json()) as {
        entry: { afterBalance: number; afterLevel: number };
      };
      assert.equal(adjLvData.entry.afterBalance, 650);
      assert.equal(adjLvData.entry.afterLevel, 5);

      const commAfterAdj = (await (
        await fetch(
          `${running.url}/api/community?guildId=${encodeURIComponent(guildId)}`,
          { headers: authHeaders },
        )
      ).json()) as {
        knownUsers: Array<{ userId: string }>;
        adjustmentLogs: Array<{ memo: string }>;
      };
      assert.ok(commAfterAdj.knownUsers.some((u) => u.userId === "u-rich"));
      assert.equal(commAfterAdj.adjustmentLogs[0]?.memo, "レベル補正");

      // 6c) ロール報酬（レベル達成ロール）直接編集
      const rrUpsertRes = await fetch(
        `${running.url}/api/community/rank-rewards`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            action: "upsert",
            level: 5,
            roleId: "role-notify",
          }),
        },
      );
      assert.equal(rrUpsertRes.status, 200);
      const rrNotifyRes = await fetch(
        `${running.url}/api/community/rank-rewards`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            action: "notify",
            notifyLevelUp: true,
            notifyChannelId: "ch-general",
          }),
        },
      );
      assert.equal(rrNotifyRes.status, 200);
      const rrNotifyData = (await rrNotifyRes.json()) as {
        rankConfig: {
          notifyLevelUp: boolean;
          notifyChannelId: string | null;
          roleRewards: Array<{ level: number; roleId: string }>;
        };
      };
      assert.equal(rrNotifyData.rankConfig.notifyLevelUp, true);
      assert.equal(rrNotifyData.rankConfig.notifyChannelId, "ch-general");
      assert.deepEqual(rrNotifyData.rankConfig.roleRewards, [
        { level: 5, roleId: "role-notify" },
      ]);

      // ランク曲線＆報酬マイルストーンの確認
      const commWithCurve = (await (
        await fetch(
          `${running.url}/api/community?guildId=${encodeURIComponent(guildId)}`,
          { headers: authHeaders },
        )
      ).json()) as {
        rankCurve: {
          maxLevel: number;
          highestMemberLevel: number;
          points: Array<{
            level: number;
            requiredXp: number;
            roleId: string | null;
          }>;
          rewardMilestones: Array<{
            level: number;
            roleId: string;
            requiredXp: number;
            achievedUsers: number;
          }>;
        };
      };
      assert.ok(commWithCurve.rankCurve.maxLevel >= 20);
      assert.equal(commWithCurve.rankCurve.points[4]?.level, 5);
      assert.equal(commWithCurve.rankCurve.points[4]?.requiredXp, 700);
      assert.equal(commWithCurve.rankCurve.points[4]?.roleId, "role-notify");
      assert.equal(
        commWithCurve.rankCurve.rewardMilestones[0]?.achievedUsers,
        1,
      );

      const rrRemoveRes = await fetch(
        `${running.url}/api/community/rank-rewards`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ guildId, action: "remove", level: 5 }),
        },
      );
      assert.equal(rrRemoveRes.status, 200);
      const rrAfterRemove = (await rrRemoveRes.json()) as {
        rankConfig: { roleRewards: unknown[] };
      };
      assert.equal(rrAfterRemove.rankConfig.roleRewards.length, 0);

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

      // 7b) 監視登録フル対応 (watch / steam / price / quake)
      for (const item of [
        {
          kind: "watch",
          payload: {
            kind: "watch",
            channelId: "ch-mon-full",
            platform: "youtube",
            target: "@TestYouTubeChannel",
            mentionRoleId: "role-notify",
            includeShorts: false,
            includeLive: false,
          },
        },
        {
          kind: "steam",
          payload: {
            kind: "steam",
            channelId: "ch-mon-full",
            appId: "1245620",
            name: "ELDEN RING",
          },
        },
        {
          kind: "price",
          payload: {
            kind: "price",
            channelId: "ch-mon-full",
            symbol: "BTC-USD",
            direction: "above",
            targetPrice: 100000,
            currency: "USD",
          },
        },
        {
          kind: "quake",
          payload: {
            kind: "quake",
            channelId: "ch-mon-full",
            minScale: 40,
            prefectureFilter: "東京都",
          },
        },
      ]) {
        const createRes = await fetch(`${running.url}/api/monitors`, {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify(item.payload),
        });
        assert.equal(createRes.status, 200);
        const created = (await createRes.json()) as { ok: boolean; id: string };
        assert.equal(created.ok, true);
        if (item.kind === "watch") {
          // 重複登録は 409 を返す
          const dupRes = await fetch(`${running.url}/api/monitors`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify(item.payload),
          });
          assert.equal(dupRes.status, 409);

          // 詳細設定（表示名・通知先チャンネル・ロール解除・Shorts/配信トグル）の更新
          const optRes = await fetch(
            `${running.url}/api/monitors/watch/options`,
            {
              method: "POST",
              headers: { ...authHeaders, "Content-Type": "application/json" },
              body: JSON.stringify({
                id: created.id,
                channelId: "ch-general",
                displayName: "更新後チャンネル名",
                mentionRoleId: null,
                includeShorts: true,
                includeLive: false,
              }),
            },
          );
          assert.equal(optRes.status, 200);
          const optData = (await optRes.json()) as {
            ok: boolean;
            channelId: string;
            displayName: string;
            mentionRoleId: string | null;
            includeShorts: boolean;
            includeLive: boolean;
          };
          assert.equal(optData.ok, true);
          assert.equal(optData.channelId, "ch-general");
          assert.equal(optData.displayName, "更新後チャンネル名");
          assert.equal(optData.mentionRoleId, null);
          assert.equal(optData.includeShorts, true);
          assert.equal(optData.includeLive, false);
        }
        const rmRes = await fetch(
          `${running.url}/api/monitors/${item.kind}/${encodeURIComponent(created.id)}`,
          { method: "DELETE", headers: authHeaders },
        );
        assert.equal(rmRes.status, 200);
      }

      // 8) タスク・ミュート一覧 & ミュート解除
      const tasksRes = await fetch(`${running.url}/api/tasks`, {
        headers: authHeaders,
      });
      const tasks = (await tasksRes.json()) as { mutedChannels: string[] };
      assert.ok(tasks.mutedChannels.includes(mutedChId));
      const unmuteRes = await fetch(
        `${running.url}/api/tasks/mute/${encodeURIComponent(mutedChId)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(unmuteRes.status, 200);

      // 8b) リマインダー＆デイリーダイジェスト新規作成＆削除
      const remRes = await fetch(`${running.url}/api/tasks/reminders`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-general",
          message: "定例ミーティング開始",
          remindAt: new Date(Date.now() + 3_600_000).toISOString(),
          repeat: "weekly",
        }),
      });
      assert.equal(remRes.status, 200);
      const remCreated = (await remRes.json()) as {
        id: string;
        repeat: string;
      };
      assert.equal(remCreated.repeat, "weekly");
      const remDelRes = await fetch(
        `${running.url}/api/tasks/reminder/${encodeURIComponent(remCreated.id)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(remDelRes.status, 200);

      const digRes = await fetch(`${running.url}/api/tasks/digests`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-general",
          time: "07:30",
          topic: "AI最新ニュース",
        }),
      });
      assert.equal(digRes.status, 200);
      const digDelRes = await fetch(
        `${running.url}/api/tasks/digest/ch-general`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(digDelRes.status, 200);

      // 9) ログビューア API
      const logsRes = await fetch(
        `${running.url}/api/logs?level=ALL&lines=20`,
        {
          headers: authHeaders,
        },
      );
      assert.equal(logsRes.status, 200);
      const logs = (await logsRes.json()) as {
        files: unknown[];
        lines: unknown[];
        errorSummary: {
          scannedFiles: number;
          totalErrors: number;
          topErrors: unknown[];
        };
      };
      assert.ok(Array.isArray(logs.files));
      assert.ok(Array.isArray(logs.lines));
      assert.ok(Array.isArray(logs.errorSummary.topErrors));

      // 10) CSV ダウンロード
      const csvRes = await fetch(`${running.url}/api/usage/csv?type=daily`, {
        headers: authHeaders,
      });
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.headers.get("content-type") ?? "", /text\/csv/);
      const csvText = await csvRes.text();
      assert.match(csvText, /date,requests,prompt_tokens/);

      // 11) AI設定 & 記憶メモ CRUD
      const addMemRes = await fetch(`${running.url}/api/memories`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-mem-test",
          text: "ルール: 挨拶を大切に",
        }),
      });
      assert.equal(addMemRes.status, 200);
      const addedMem = (await addMemRes.json()) as { entry: { id: string } };
      const aiRes = await fetch(`${running.url}/api/ai-settings`, {
        headers: authHeaders,
      });
      const aiData = (await aiRes.json()) as {
        memories: Array<{ id: string; text: string }>;
        personaPresets: Array<{
          key: string;
          label: string;
          instruction: string;
        }>;
      };
      assert.ok(aiData.memories.some((m) => m.id === addedMem.entry.id));
      assert.ok(aiData.personaPresets.length > 0);

      // 記憶メモ インライン編集・別チャンネルコピー・エクスポート・インポート
      const updMemRes = await fetch(`${running.url}/api/memories/update`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-mem-test",
          id: addedMem.entry.id,
          text: "ルール: 挨拶と感謝を大切に",
        }),
      });
      assert.equal(updMemRes.status, 200);
      const updMemData = (await updMemRes.json()) as {
        entry: { text: string };
      };
      assert.equal(updMemData.entry.text, "ルール: 挨拶と感謝を大切に");

      const copyMemRes = await fetch(`${running.url}/api/memories/copy`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          fromChannelId: "ch-mem-test",
          id: addedMem.entry.id,
          toChannelId: "ch-mem-copy",
        }),
      });
      assert.equal(copyMemRes.status, 200);
      const copiedMem = (await copyMemRes.json()) as { entry: { id: string } };

      const expMemRes = await fetch(
        `${running.url}/api/memories/export?channelId=ch-mem-test`,
        { headers: authHeaders },
      );
      assert.equal(expMemRes.status, 200);
      const expData = (await expMemRes.json()) as {
        count: number;
        items: Array<{ channelId: string; text: string }>;
      };
      assert.equal(expData.count, 1);

      const impMemRes = await fetch(`${running.url}/api/memories/import`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            { channelId: "ch-mem-test", text: "ルール: 挨拶と感謝を大切に" }, // 重複スキップ
            { channelId: "ch-mem-imp", text: "新規インポートメモ" },
          ],
        }),
      });
      assert.equal(impMemRes.status, 200);
      const impData = (await impMemRes.json()) as {
        imported: number;
        skipped: number;
      };
      assert.equal(impData.imported, 1);
      assert.equal(impData.skipped, 1);

      await fetch(
        `${running.url}/api/memories/ch-mem-copy/${copiedMem.entry.id}`,
        { method: "DELETE", headers: authHeaders },
      );
      const impAfterAi = (await (
        await fetch(`${running.url}/api/ai-settings`, { headers: authHeaders })
      ).json()) as { memories: Array<{ channelId: string; id: string }> };
      const impEntry = impAfterAi.memories.find(
        (m) => m.channelId === "ch-mem-imp",
      );
      if (impEntry) {
        await fetch(`${running.url}/api/memories/ch-mem-imp/${impEntry.id}`, {
          method: "DELETE",
          headers: authHeaders,
        });
      }

      const delMemRes = await fetch(
        `${running.url}/api/memories/ch-mem-test/${addedMem.entry.id}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delMemRes.status, 200);

      // 11b) ペルソナ直接編集 (カスタム & プリセット) + AI プレイグラウンド + 日別ヒートマップ
      const personaCustomRes = await fetch(
        `${running.url}/api/ai-settings/persona`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            channelId: "ch-pg-test",
            customInstruction: "関西弁で短く答えて",
          }),
        },
      );
      assert.equal(personaCustomRes.status, 200);
      const pgRes = await fetch(`${running.url}/api/ai/playground`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-pg-test",
          prompt: "こんにちは",
          thinkingLevel: "low",
        }),
      });
      assert.equal(pgRes.status, 200);
      const pgData = (await pgRes.json()) as {
        ok: boolean;
        text: string;
        usedModel: string;
        latencyMs: number;
        appliedThinkingLevel: string;
      };
      assert.equal(pgData.ok, true);
      assert.equal(pgData.text, "echo:こんにちは");
      assert.equal(pgData.latencyMs, 123);
      assert.equal(pgData.appliedThinkingLevel, "low");
      assert.equal(playgroundCalls[0]?.systemInstruction, "関西弁で短く答えて");

      // A/B 左右比較モード (Flash vs Pro)
      const cmpRes = await fetch(`${running.url}/api/ai/playground/compare`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "比較テスト",
          modelA: "gemini-2.5-flash",
          modelB: "gemini-2.5-pro",
          thinkingLevel: "medium",
        }),
      });
      assert.equal(cmpRes.status, 200);
      const cmpData = (await cmpRes.json()) as {
        ok: boolean;
        resultA: { ok: boolean; usedModel: string; text: string };
        resultB: { ok: boolean; usedModel: string; text: string };
      };
      assert.equal(cmpData.ok, true);
      assert.equal(cmpData.resultA.ok, true);
      assert.equal(cmpData.resultA.usedModel, "gemini-2.5-flash");
      assert.equal(cmpData.resultB.ok, true);
      assert.equal(cmpData.resultB.usedModel, "gemini-2.5-pro");

      const personaResetRes = await fetch(
        `${running.url}/api/ai-settings/persona`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            channelId: "ch-pg-test",
            presetKey: "default",
          }),
        },
      );
      assert.equal(personaResetRes.status, 200);

      const usageHmRes = await fetch(`${running.url}/api/usage`, {
        headers: authHeaders,
      });
      const usageHm = (await usageHmRes.json()) as {
        dailyHeatmap: Array<{
          date: string;
          day: number;
          weekday: number;
          intensity: number;
        }>;
      };
      assert.ok(
        usageHm.dailyHeatmap.length >= 28 && usageHm.dailyHeatmap.length <= 31,
      );
      assert.equal(usageHm.dailyHeatmap[0]?.day, 1);
      assert.ok(
        usageHm.dailyHeatmap.every(
          (d) =>
            d.weekday >= 0 &&
            d.weekday <= 6 &&
            d.intensity >= 0 &&
            d.intensity <= 4,
        ),
      );

      // 12) サーバー管理・意見箱ステータス更新・集計・名言削除
      const sugId = `sug-dash-${Date.now()}`;
      const sugId2 = `sug-dash-2-${Date.now()}`;
      const sugId3 = `sug-dash-3-${Date.now()}`;
      upsertGuildSuggestion({
        id: sugId,
        guildId,
        channelId: "ch-sug",
        messageId: "msg-sug",
        number: 1,
        title: "テスト要望",
        body: "詳細内容",
        authorId: "u1",
        authorName: "Alice",
        anonymous: false,
        status: "open",
        upvotes: ["u1", "u2", "u3"],
        downvotes: [],
        createdAt: Date.now(),
      });
      upsertGuildSuggestion({
        id: sugId2,
        guildId,
        channelId: "ch-sug",
        messageId: "msg-sug-2",
        number: 2,
        title: "検討中の要望",
        body: "投票多め",
        authorId: "u2",
        authorName: "Bob",
        anonymous: false,
        status: "reviewing",
        upvotes: ["u1", "u2", "u3", "u4", "u5"],
        downvotes: ["u6"],
        createdAt: Date.now() - 1000,
      });
      upsertGuildSuggestion({
        id: sugId3,
        guildId,
        channelId: "ch-sug",
        messageId: "msg-sug-3",
        number: 3,
        title: "見送り要望",
        body: "今回は見送り",
        authorId: "u3",
        authorName: "Carol",
        anonymous: false,
        status: "declined",
        upvotes: ["u1"],
        downvotes: ["u2", "u3"],
        createdAt: Date.now() - 2000,
      });
      const quoteEntry = upsertGuildQuote(guildId, {
        id: `q-dash-${Date.now()}`,
        messageId: `mq-${Date.now()}`,
        channelId: "ch-q",
        authorId: "u1",
        authorName: "Alice",
        content: "歴史的名言",
        messageUrl: "https://discord.com/channels/1/2/3",
        stars: 3,
        savedAt: Date.now(),
      });
      const gaRes = await fetch(`${running.url}/api/guild-admin`, {
        headers: authHeaders,
      });
      const gaData = (await gaRes.json()) as {
        suggestions: Array<{ id: string; score: number }>;
        suggestionStats: {
          total: number;
          openCount: number;
          reviewingCount: number;
          pendingCount: number;
          acceptedCount: number;
          declinedCount: number;
          decidedCount: number;
          acceptanceRate: number | null;
          topRated: Array<{ id: string; score: number }>;
        };
        quotes: Array<{ id: string }>;
      };
      assert.ok(gaData.suggestions.some((s) => s.id === sugId));
      assert.ok(gaData.suggestionStats.total >= 3);
      assert.ok(gaData.suggestionStats.pendingCount >= 2);
      assert.equal(gaData.suggestionStats.topRated[0]?.id, sugId2);
      assert.equal(gaData.suggestionStats.topRated[0]?.score, 4);
      assert.ok(gaData.quotes.some((q) => q.id === quoteEntry.entry.id));

      const sugUpdRes = await fetch(
        `${running.url}/api/suggestions/${encodeURIComponent(sugId)}/status`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "accepted",
            reviewNote:
              "素晴らしいアイデアなので次回アップデートで採用します！",
            notifyDiscord: true,
          }),
        },
      );
      assert.equal(sugUpdRes.status, 200);
      const sugUpdData = (await sugUpdRes.json()) as {
        ok: boolean;
        status: string;
        reviewNote: string | null;
        discordSync: { messageUpdated: boolean; notified: boolean };
      };
      assert.equal(sugUpdData.ok, true);
      assert.equal(sugUpdData.status, "accepted");
      assert.equal(
        sugUpdData.reviewNote,
        "素晴らしいアイデアなので次回アップデートで採用します！",
      );
      assert.equal(sugUpdData.discordSync.messageUpdated, true);
      assert.equal(sugUpdData.discordSync.notified, true);
      assert.equal(suggestionSyncCalls.length, 1);
      assert.equal(
        suggestionSyncCalls[0]?.reviewNote,
        "素晴らしいアイデアなので次回アップデートで採用します！",
      );

      // 採用後に acceptanceRate が更新されることを確認
      const gaAfterAccept = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        suggestionStats: {
          acceptedCount: number;
          declinedCount: number;
          acceptanceRate: number | null;
        };
      };
      assert.ok(gaAfterAccept.suggestionStats.acceptedCount >= 1);
      assert.ok(gaAfterAccept.suggestionStats.declinedCount >= 1);
      assert.notEqual(gaAfterAccept.suggestionStats.acceptanceRate, null);

      const delQuoteRes = await fetch(
        `${running.url}/api/quotes/${encodeURIComponent(guildId)}/${encodeURIComponent(quoteEntry.entry.id)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delQuoteRes.status, 200);
      removeGuildSuggestion(sugId);
      removeGuildSuggestion(sugId2);
      removeGuildSuggestion(sugId3);

      // 12b) サーバー別機能 ON/OFF マトリクス一括トグル
      for (const reqBody of [
        { guildId, feature: "guard", enabled: true },
        { guildId, feature: "automod", enabled: true },
        { guildId, feature: "ticket", enabled: true },
        { guildId, feature: "audit", enabled: true, channelId: "ch-audit-mx" },
        { guildId, feature: "welcome", enabled: true, channelId: "ch-wel-mx" },
        { guildId, feature: "tempvc", enabled: true, channelId: "vc-lobby-mx" },
      ]) {
        const res = await fetch(
          `${running.url}/api/guild-admin/matrix-toggle`,
          {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify(reqBody),
          },
        );
        assert.equal(res.status, 200);
      }
      const gaAfterOn = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        guilds: Array<{
          guildId: string;
          adminGuard: boolean;
          autoModEnabled: boolean;
          auditLogChannelId: string | null;
          welcomeChannelId: string | null;
          ticketEnabled: boolean;
          tempVcLobbyId: string | null;
        }>;
      };
      const mxGuild = gaAfterOn.guilds.find((x) => x.guildId === guildId);
      assert.equal(mxGuild?.adminGuard, true);
      assert.equal(mxGuild?.autoModEnabled, true);
      assert.equal(mxGuild?.auditLogChannelId, "ch-audit-mx");
      assert.equal(mxGuild?.welcomeChannelId, "ch-wel-mx");
      assert.equal(mxGuild?.ticketEnabled, true);
      assert.equal(mxGuild?.tempVcLobbyId, "vc-lobby-mx");

      // チャンネル必須機能で channelId 欠落は 400
      const badAudit = await fetch(
        `${running.url}/api/guild-admin/matrix-toggle`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ guildId, feature: "audit", enabled: true }),
        },
      );
      assert.equal(badAudit.status, 400);

      // すべて OFF に戻す
      for (const feature of [
        "guard",
        "automod",
        "ticket",
        "audit",
        "welcome",
        "tempvc",
      ]) {
        const offRes = await fetch(
          `${running.url}/api/guild-admin/matrix-toggle`,
          {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ guildId, feature, enabled: false }),
          },
        );
        assert.equal(offRes.status, 200);
      }

      // 12c) イベント・誕生日・カウントダウンの登録・締切切替・削除
      const evCreateRes = await fetch(`${running.url}/api/guild-admin/events`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-general",
          title: "週末ゲーム大会",
          eventAt: new Date(Date.now() + 86_400_000).toISOString(),
          capacity: 16,
          description: "参加自由",
        }),
      });
      assert.equal(evCreateRes.status, 200);
      const evCreated = (await evCreateRes.json()) as { id: string };
      const evToggleRes = await fetch(
        `${running.url}/api/guild-admin/events/${encodeURIComponent(evCreated.id)}/toggle`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ closed: true }),
        },
      );
      assert.equal(evToggleRes.status, 200);
      assert.equal(
        ((await evToggleRes.json()) as { closed: boolean }).closed,
        true,
      );
      const evRemRes = await fetch(
        `${running.url}/api/guild-admin/events/${encodeURIComponent(evCreated.id)}/remind`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            message: "まもなく開始します！",
            mentionJoined: true,
            mentionMaybe: true,
          }),
        },
      );
      assert.equal(evRemRes.status, 200);
      assert.equal(eventReminds.length, 1);
      assert.equal(eventReminds[0]?.eventId, evCreated.id);
      assert.equal(eventReminds[0]?.mentionMaybe, true);
      const gaWithEv = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        events: Array<{
          id: string;
          rsvps: { joined: unknown[]; maybe: unknown[]; declined: unknown[] };
        }>;
      };
      const foundEv = gaWithEv.events.find((e) => e.id === evCreated.id);
      assert.ok(foundEv && Array.isArray(foundEv.rsvps.joined));
      const evDelRes = await fetch(
        `${running.url}/api/guild-admin/events/${encodeURIComponent(evCreated.id)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(evDelRes.status, 200);

      const bdCreateRes = await fetch(
        `${running.url}/api/guild-admin/birthdays`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            userId: "u-bday",
            userName: "Bob",
            month: 7,
            day: 14,
            repeat: "once",
          }),
        },
      );
      assert.equal(bdCreateRes.status, 200);
      const gaAfterBd = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        birthdays: Array<{ userId: string; repeat: string }>;
        birthdayCalendar: {
          currentMonth: number;
          nextMonth: number;
          months: Array<{
            month: number;
            count: number;
            entries: Array<{ userId: string; day: number }>;
          }>;
        };
      };
      assert.equal(
        gaAfterBd.birthdays.find((b) => b.userId === "u-bday")?.repeat,
        "once",
      );
      assert.equal(gaAfterBd.birthdayCalendar.months.length, 12);
      const julyMonth = gaAfterBd.birthdayCalendar.months[6];
      assert.equal(julyMonth?.month, 7);
      assert.ok(
        julyMonth?.entries.some((e) => e.userId === "u-bday" && e.day === 14),
      );

      // 稼働中 TempVC 一覧・個別削除・空室一括クリーンアップ
      addTrackedTempVc("tvc-empty-2", {
        guildId,
        ownerId: "u2",
        ownerName: "Bob",
        createdAt: Date.now() - 600_000,
      });
      const gaTempVc = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        activeTempVcs: Array<{
          channelId: string;
          ownerName: string | null;
          humanCount: number;
          isEmpty: boolean;
        }>;
      };
      assert.equal(gaTempVc.activeTempVcs.length, 2);
      assert.equal(gaTempVc.activeTempVcs[0]?.ownerName, "Alice");
      assert.equal(gaTempVc.activeTempVcs[0]?.humanCount, 2);
      assert.equal(gaTempVc.activeTempVcs[1]?.isEmpty, true);

      const tvcCleanupRes = await fetch(
        `${running.url}/api/guild-admin/tempvcs/cleanup`,
        { method: "POST", headers: authHeaders },
      );
      assert.equal(tvcCleanupRes.status, 200);
      const tvcCleanupData = (await tvcCleanupRes.json()) as {
        ok: boolean;
        deleted: number;
        skippedActive: number;
      };
      assert.equal(tvcCleanupData.ok, true);
      assert.equal(tvcCleanupData.deleted, 1);
      assert.equal(tvcCleanupData.skippedActive, 1);
      assert.equal(cleanupTempVcCalls, 1);

      const delTvcRes = await fetch(
        `${running.url}/api/guild-admin/tempvcs/${encodeURIComponent("tvc-empty-2")}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delTvcRes.status, 200);
      assert.deepEqual(deletedTempVcs, ["tvc-empty-2"]);

      // 誕生日の頻度切替 (once -> yearly) & メモ編集
      const bdPatchRes = await fetch(
        `${running.url}/api/guild-admin/birthdays/${encodeURIComponent(guildId)}/u-bday`,
        {
          method: "PATCH",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            repeat: "yearly",
            note: "ショートケーキ好き",
          }),
        },
      );
      assert.equal(bdPatchRes.status, 200);
      const gaAfterPatch = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        birthdays: Array<{
          userId: string;
          repeat: string;
          note: string | null;
        }>;
      };
      const patchedBd = gaAfterPatch.birthdays.find(
        (b) => b.userId === "u-bday",
      );
      assert.equal(patchedBd?.repeat, "yearly");
      assert.equal(patchedBd?.note, "ショートケーキ好き");

      // 自動お祝い設定 (/birthday config) の保存・取得・OFF
      const bdcSaveRes = await fetch(
        `${running.url}/api/guild-admin/birthday-config`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            enabled: true,
            channelId: "ch-bday",
            hour: 9,
            mentionRoleId: "role-bday",
          }),
        },
      );
      assert.equal(bdcSaveRes.status, 200);
      const gaAfterBdc = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        birthdayConfigs: Array<{
          guildId: string;
          channelId: string;
          hour: number;
          mentionRoleId: string | null;
        }>;
      };
      const savedBdc = gaAfterBdc.birthdayConfigs.find(
        (c) => c.guildId === guildId,
      );
      assert.equal(savedBdc?.channelId, "ch-bday");
      assert.equal(savedBdc?.hour, 9);
      assert.equal(savedBdc?.mentionRoleId, "role-bday");
      const bdcOffRes = await fetch(
        `${running.url}/api/guild-admin/birthday-config`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ guildId, enabled: false }),
        },
      );
      assert.equal(bdcOffRes.status, 200);

      // 名言クリップしきい値 (/quote config)・月間新聞 (/recap)・電車遅延アラート (/train)
      const qcRes = await fetch(`${running.url}/api/guild-admin/quote-config`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ guildId, threshold: 4 }),
      });
      assert.equal(qcRes.status, 200);
      const rcRes = await fetch(`${running.url}/api/guild-admin/recap-config`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId,
          enabled: true,
          channelId: "ch-recap",
          hour: 10,
        }),
      });
      assert.equal(rcRes.status, 200);

      // 月間ハイライト新聞プレビュー＆手動即時発行
      const rcPrevRes = await fetch(
        `${running.url}/api/guild-admin/recap/preview?guildId=${encodeURIComponent(guildId)}&month=2026-12`,
        { headers: authHeaders },
      );
      assert.equal(rcPrevRes.status, 200);
      const rcPrevData = (await rcPrevRes.json()) as {
        guildId: string;
        monthKey: string;
        monthLabel: string;
        defaultEditorial: string;
        data: { totalRequests: number; topFeatures: unknown[] };
      };
      assert.equal(rcPrevData.monthKey, "2026-12");
      assert.equal(rcPrevData.monthLabel, "2026年12月号");
      assert.ok(rcPrevData.defaultEditorial.includes("2026年12月号"));
      assert.equal(typeof rcPrevData.data.totalRequests, "number");

      const rcPubBad = await fetch(
        `${running.url}/api/guild-admin/recap/publish`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            channelId: "ch-recap",
            monthKey: "bad",
          }),
        },
      );
      assert.equal(rcPubBad.status, 400);

      const rcPubRes = await fetch(
        `${running.url}/api/guild-admin/recap/publish`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            channelId: "ch-recap",
            monthKey: "2026-12",
            useAi: false,
            customEditorial: "今月の特別号です！",
          }),
        },
      );
      assert.equal(rcPubRes.status, 200);
      const rcPubData = (await rcPubRes.json()) as {
        ok: boolean;
        messageId: string;
        monthLabel: string;
      };
      assert.equal(rcPubData.ok, true);
      assert.equal(rcPubData.messageId, "msg-recap-001");
      assert.equal(recapPublishes.length, 1);
      assert.equal(recapPublishes[0]?.customEditorial, "今月の特別号です！");
      const trAddRes = await fetch(
        `${running.url}/api/guild-admin/train-alerts`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            channelId: "ch-train",
            lineName: "山手線",
            commuteOnly: false,
          }),
        },
      );
      assert.equal(trAddRes.status, 200);
      const trAdded = (await trAddRes.json()) as { id: string };
      const trPatchRes = await fetch(
        `${running.url}/api/guild-admin/train-alerts/${encodeURIComponent(trAdded.id)}`,
        {
          method: "PATCH",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ commuteOnly: true }),
        },
      );
      assert.equal(trPatchRes.status, 200);
      const gaAfterDirect = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        guilds: Array<{ guildId: string; quoteThreshold: number }>;
        recapConfigs: Array<{
          guildId: string;
          channelId: string;
          hour: number;
        }>;
        trainAlerts: Array<{
          id: string;
          lineName: string;
          commuteOnly: boolean;
        }>;
      };
      assert.equal(
        gaAfterDirect.guilds.find((g) => g.guildId === guildId)?.quoteThreshold,
        4,
      );
      assert.equal(
        gaAfterDirect.recapConfigs.find((r) => r.guildId === guildId)?.hour,
        10,
      );
      assert.equal(
        gaAfterDirect.trainAlerts.find((t) => t.id === trAdded.id)?.commuteOnly,
        true,
      );
      await fetch(`${running.url}/api/guild-admin/recap-config`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ guildId, enabled: false }),
      });
      await fetch(
        `${running.url}/api/guild-admin/train-alerts/${encodeURIComponent(trAdded.id)}`,
        { method: "DELETE", headers: authHeaders },
      );

      // サーバー設定 JSON エクスポート → 別サーバーへ複製インポート
      const expRes = await fetch(
        `${running.url}/api/guild-admin/export?guildId=${encodeURIComponent(guildId)}`,
        { headers: authHeaders },
      );
      assert.equal(expRes.status, 200);
      const exported = (await expRes.json()) as {
        version: number;
        sourceGuildId: string;
        birthdays: Array<{ userId: string }>;
      };
      assert.equal(exported.version, 1);
      assert.equal(exported.sourceGuildId, guildId);
      assert.ok(exported.birthdays.some((b) => b.userId === "u-bday"));

      const cloneGuildId = `g-clone-${Date.now()}`;
      const impRes = await fetch(`${running.url}/api/guild-admin/import`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          targetGuildId: cloneGuildId,
          targetMemoryChannelId: "ch-clone-mem",
          config: {
            ...exported,
            adminGuard: true,
            autoMod: {
              blockInvites: true,
              blockSpam: true,
              spamMaxMessages: 6,
              spamWindowSec: 10,
              deleteOffending: true,
            },
            memoriesByChannel: {
              "ch-src": [{ text: "複製テスト用メモ", addedBy: "tester" }],
            },
          },
        }),
      });
      assert.equal(impRes.status, 200);
      const impJson = (await impRes.json()) as {
        ok: boolean;
        applied: {
          adminGuard: boolean;
          autoMod: boolean;
          birthdays: number;
          memories: number;
        };
      };
      assert.equal(impJson.ok, true);
      assert.equal(impJson.applied.adminGuard, true);
      assert.equal(impJson.applied.autoMod, true);
      assert.ok(impJson.applied.birthdays >= 1);
      assert.equal(impJson.applied.memories, 1);
      await fetch(
        `${running.url}/api/guild-admin/birthdays/${encodeURIComponent(cloneGuildId)}/u-bday`,
        { method: "DELETE", headers: authHeaders },
      );

      const bdDelRes = await fetch(
        `${running.url}/api/guild-admin/birthdays/${encodeURIComponent(guildId)}/u-bday`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(bdDelRes.status, 200);

      // 日程調整投票 (/schedule) 集計ビューア＆締切・削除
      const pollId = `poll-dash-${Date.now()}`;
      saveSchedulePoll({
        id: pollId,
        guildId,
        channelId: "ch-general",
        creatorId: "u-creator",
        title: "忘年会の日程調整",
        note: "20時開始予定",
        candidates: ["12/18(金)", "12/19(土)"],
        responses: {
          u1: {
            userId: "u1",
            name: "Alice",
            marks: { "0": "maybe", "1": "ok" },
          },
          u2: { userId: "u2", name: "Bob", marks: { "0": "ng", "1": "ok" } },
        },
        closed: false,
        createdAt: Date.now(),
      });
      const gaWithPoll = (await (
        await fetch(`${running.url}/api/guild-admin`, { headers: authHeaders })
      ).json()) as {
        schedulePolls: Array<{
          id: string;
          respondentCount: number;
          bestCandidates: string[];
          closed: boolean;
          candidates: Array<{
            label: string;
            okCount: number;
            isAllOk: boolean;
            isBest: boolean;
          }>;
        }>;
      };
      const foundPoll = gaWithPoll.schedulePolls.find((p) => p.id === pollId);
      assert.ok(foundPoll);
      assert.equal(foundPoll.respondentCount, 2);
      assert.deepEqual(foundPoll.bestCandidates, ["12/19(土)"]);
      assert.equal(foundPoll.candidates[1]?.okCount, 2);
      assert.equal(foundPoll.candidates[1]?.isAllOk, true);

      const pollCloseRes = await fetch(
        `${running.url}/api/guild-admin/schedule-polls/${encodeURIComponent(pollId)}/toggle-close`,
        { method: "POST", headers: authHeaders },
      );
      assert.equal(pollCloseRes.status, 200);
      const pollDelRes = await fetch(
        `${running.url}/api/guild-admin/schedule-polls/${encodeURIComponent(pollId)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(pollDelRes.status, 200);

      const cdCreateRes = await fetch(
        `${running.url}/api/guild-admin/countdowns`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            channelId: "ch-general",
            title: "周年イベント",
            targetDate: "2027-01-01",
            mode: "daily",
            hour: 9,
          }),
        },
      );
      assert.equal(cdCreateRes.status, 200);
      const cdCreated = (await cdCreateRes.json()) as { id: string };
      const cdDelRes = await fetch(
        `${running.url}/api/guild-admin/countdowns/${encodeURIComponent(cdCreated.id)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(cdDelRes.status, 200);

      // 13) 運用コントロール (Presence 切替 & 手動バックアップ)
      const presRes = await fetch(`${running.url}/api/ops/presence`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "manual",
          kind: "watching",
          text: "ダッシュボード",
        }),
      });
      assert.equal(presRes.status, 200);
      const bkRes = await fetch(`${running.url}/api/ops/backup`, {
        method: "POST",
        headers: authHeaders,
      });
      assert.equal(bkRes.status, 200);
      const opsRes = await fetch(`${running.url}/api/ops`, {
        headers: authHeaders,
      });
      const opsData = (await opsRes.json()) as {
        presence: { mode: string; text?: string };
        backups: Array<{ fileName: string }>;
        storage: {
          totalBytes: number;
          totalKb: number;
          sectionCount: number;
          warningLevel: string;
          sections: Array<{ key: string; bytes: number; sizeKb: number }>;
        };
      };
      assert.equal(opsData.presence.mode, "manual");
      assert.equal(opsData.presence.text, "ダッシュボード");
      assert.ok(opsData.backups.length >= 1);
      assert.ok(opsData.storage.totalBytes >= 0);
      assert.ok(Array.isArray(opsData.storage.sections));
      assert.equal(
        opsData.storage.sectionCount,
        opsData.storage.sections.length,
      );
      assert.ok(["ok", "warn", "high"].includes(opsData.storage.warningLevel));

      // 14) ゲーム・ガチャ・おみくじ API & 大喜利殿堂入りギャラリー & 会話履歴リセット & 手動チェック & アナウンス
      recordOgiriRoundStats(
        guildId,
        [
          {
            userId: "u-ogiri-1",
            author: "大喜利太郎",
            answer: "冷蔵庫を開けたら上司がいた",
            score: 96,
            tsukkomi: "冷や汗が止まらないやつ！",
            isMvp: true,
          },
        ],
        { topic: "こんな朝は嫌だ", judgeLabel: "関西弁審査員" },
      );
      const gamesRes = await fetch(`${running.url}/api/games`, {
        headers: authHeaders,
      });
      assert.equal(gamesRes.status, 200);
      const gamesData = (await gamesRes.json()) as {
        leaderboard: unknown[];
        gachaCollections: unknown[];
        coinEconomy: {
          totalCirculatingCoins: number;
          totalHolders: number;
          byGuild: Array<{ guildId: string; circulatingCoins: number }>;
        };
        todayFortunes: unknown[];
        ogiriHallOfFame: Array<{
          scopeId: string;
          author: string;
          userId: string;
          answer: string;
          score: number;
          createdAt: number;
        }>;
      };
      assert.ok(gamesData.coinEconomy.totalCirculatingCoins >= 500);
      assert.ok(gamesData.coinEconomy.totalHolders >= 1);
      assert.ok(
        gamesData.coinEconomy.byGuild.some((g) => g.guildId === guildId),
      );
      const hofHit = gamesData.ogiriHallOfFame.find(
        (h) => h.scopeId === guildId && h.userId === "u-ogiri-1",
      );
      assert.ok(hofHit);
      assert.equal(hofHit.score, 96);
      assert.equal(hofHit.answer, "冷蔵庫を開けたら上司がいた");
      const delHofRes = await fetch(
        `${running.url}/api/games/ogiri-hof/${encodeURIComponent(guildId)}/${hofHit.createdAt}/${encodeURIComponent(hofHit.userId)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delHofRes.status, 200);
      assert.ok(Array.isArray(gamesData.leaderboard));
      assert.ok(Array.isArray(gamesData.gachaCollections));
      assert.ok(Array.isArray(gamesData.todayFortunes));

      const clearHistRes = await fetch(
        `${running.url}/api/history/ch-hist-dash`,
        {
          method: "DELETE",
          headers: authHeaders,
        },
      );
      assert.equal(clearHistRes.status, 200);

      const pollRes = await fetch(`${running.url}/api/ops/poll`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "watch" }),
      });
      assert.equal(pollRes.status, 200);
      assert.deepEqual(pollCalls, ["watch"]);

      const batchPollRes = await fetch(`${running.url}/api/ops/poll-batch`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ kinds: ["watch", "rss"] }),
      });
      assert.equal(batchPollRes.status, 200);
      const batchJson = (await batchPollRes.json()) as {
        ok: boolean;
        results: Array<{ kind: string; checked: number }>;
      };
      assert.equal(batchJson.ok, true);
      assert.equal(batchJson.results.length, 2);
      const monAfterBatch = (await (
        await fetch(`${running.url}/api/monitors`, { headers: authHeaders })
      ).json()) as {
        health: Array<{
          kind: string;
          lastCheckAt: number | null;
          lastCheckSummary: { checked: number } | null;
        }>;
      };
      assert.equal(monAfterBatch.health.length, 8);
      const rssHealth = monAfterBatch.health.find((h) => h.kind === "rss");
      assert.ok(rssHealth?.lastCheckAt && rssHealth.lastCheckSummary);

      // 価格アラート目標到達ゲージ＆現在価格更新 API
      const progAbove = calculatePriceAlertProgress(150, 160, "above");
      assert.equal(progAbove.reached, false);
      assert.equal(progAbove.progressPercent, 94);
      assert.ok(
        progAbove.remainingPercent > 6 && progAbove.remainingPercent < 7,
      );
      const progBelow = calculatePriceAlertProgress(100, 100, "below");
      assert.equal(progBelow.reached, true);
      assert.equal(progBelow.progressPercent, 100);

      const priceAddRes = await fetch(`${running.url}/api/monitors`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "price",
          channelId: "ch-price",
          symbol: "USDJPY=X",
          displayName: "ドル円",
          targetPrice: 160,
          direction: "above",
          currency: "JPY",
        }),
      });
      assert.equal(priceAddRes.status, 200);
      const priceAdded = (await priceAddRes.json()) as { id: string };
      const priceRefRes = await fetch(
        `${running.url}/api/monitors/price/refresh`,
        {
          method: "POST",
          headers: authHeaders,
        },
      );
      assert.equal(priceRefRes.status, 200);
      const monWithPrice = (await (
        await fetch(`${running.url}/api/monitors`, { headers: authHeaders })
      ).json()) as {
        price: Array<{
          id: string;
          lastPrice: number | null;
          progress: {
            progressPercent: number;
            remainingPercent: number;
            reached: boolean;
          } | null;
        }>;
      };
      const foundPrice = monWithPrice.price.find((p) => p.id === priceAdded.id);
      assert.equal(foundPrice?.lastPrice, 152);
      assert.equal(foundPrice?.progress?.progressPercent, 95);
      await fetch(
        `${running.url}/api/monitors/price/${encodeURIComponent(priceAdded.id)}`,
        { method: "DELETE", headers: authHeaders },
      );

      const annRes = await fetch(`${running.url}/api/ops/announce`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-ann",
          message: "テスト告知",
          embed: { title: "お知らせ", description: "詳細", color: "#3fb950" },
        }),
      });
      assert.equal(annRes.status, 200);
      assert.deepEqual(announced, [
        { channelId: "ch-ann", content: "テスト告知", embedTitle: "お知らせ" },
      ]);

      // 14a) 予約投稿登録＆取消・コマンド再登録・ミュート/翻訳ブリッジ/スティッキー/AutoMod/ウェルカム直接編集
      const schedRes = await fetch(`${running.url}/api/ops/announce`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-ann",
          embed: { title: "予約お知らせ", description: "未来送信" },
          sendAt: Date.now() + 60 * 60_000,
        }),
      });
      assert.equal(schedRes.status, 200);
      const schedData = (await schedRes.json()) as {
        scheduled: boolean;
        id: string;
      };
      assert.equal(schedData.scheduled, true);

      // 予約投稿の本文・Embed・時刻を編集して即時送信
      const editSchedRes = await fetch(
        `${running.url}/api/tasks/scheduled/${encodeURIComponent(schedData.id)}`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            content: "編集後の本文",
            embedTitle: "編集後タイトル",
            embedDescription: "編集後説明",
            sendAt: Date.now() + 120 * 60_000,
          }),
        },
      );
      assert.equal(editSchedRes.status, 200);

      const sendNowRes = await fetch(
        `${running.url}/api/tasks/scheduled/${encodeURIComponent(schedData.id)}/send-now`,
        { method: "POST", headers: authHeaders },
      );
      assert.equal(sendNowRes.status, 200);
      assert.deepEqual(announced[announced.length - 1], {
        channelId: "ch-ann",
        content: "編集後の本文",
        embedTitle: "編集後タイトル",
      });
      // 即時送信後は予約一覧から消えているため DELETE は 404
      const delSchedRes = await fetch(
        `${running.url}/api/tasks/scheduled/${encodeURIComponent(schedData.id)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delSchedRes.status, 404);

      const resyncBefore = resyncCount;
      const resyncRes = await fetch(`${running.url}/api/ops/resync-commands`, {
        method: "POST",
        headers: authHeaders,
      });
      assert.equal(resyncRes.status, 200);
      assert.equal(resyncCount, resyncBefore + 1);

      // 認証パネル (/verify) ビルダー投稿テスト
      const welTestBad = await fetch(
        `${running.url}/api/guild-admin/welcome/test`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      assert.equal(welTestBad.status, 400);
      const welTestRes = await fetch(
        `${running.url}/api/guild-admin/welcome/test`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            channelId: "ch-welcome",
            welcomeMessage: "ようこそ {user} さん！{server} へ！",
            sendLeave: true,
          }),
        },
      );
      assert.equal(welTestRes.status, 200);
      assert.equal(welcomeTests.length, 1);
      assert.equal(welcomeTests[0]?.channelId, "ch-welcome");
      assert.equal(welcomeTests[0]?.sendLeave, true);
      const vpBadRes = await fetch(`${running.url}/api/ops/verify-panel`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: "ch-general" }),
      });
      assert.equal(vpBadRes.status, 400);
      const vpRes = await fetch(`${running.url}/api/ops/verify-panel`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-general",
          roleId: "role-member",
          title: "参加ルール同意",
          description: "マナーを守って楽しく話しましょう",
          challenge: true,
        }),
      });
      assert.equal(vpRes.status, 200);
      assert.equal(verifyPanelPosts.length, 1);
      assert.equal(verifyPanelPosts[0]?.roleId, "role-member");
      assert.equal(verifyPanelPosts[0]?.challenge, true);

      // ロールパネルビルダー投稿テスト
      const rpRes = await fetch(`${running.url}/api/ops/role-panel`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-general",
          title: "ゲーム役割パネル",
          description: "参加するゲームのロールを選んでください",
          roles: [
            { id: "role-notify", label: "通知ON" },
            { id: "role-gamer", label: "ゲーマー" },
          ],
        }),
      });
      assert.equal(rpRes.status, 200);
      const rpData = (await rpRes.json()) as {
        ok: boolean;
        messageId: string;
        roleCount: number;
      };
      assert.equal(rpData.ok, true);
      assert.equal(rpData.messageId, "msg-rp-001");
      assert.equal(rpData.roleCount, 2);
      assert.deepEqual(rolePanelPosts, [
        { channelId: "ch-general", title: "ゲーム役割パネル", roleCount: 2 },
      ]);

      // チケット＆TempVC 直接編集テスト
      const tkRes = await fetch(`${running.url}/api/guild-admin/ticket`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId,
          enabled: true,
          supportRoleId: "role-notify",
          logChannelId: "ch-general",
        }),
      });
      assert.equal(tkRes.status, 200);
      const tkData = (await tkRes.json()) as {
        enabled: boolean;
        supportRoleId: string | null;
        logChannelId: string | null;
      };
      assert.equal(tkData.enabled, true);
      assert.equal(tkData.supportRoleId, "role-notify");
      assert.equal(tkData.logChannelId, "ch-general");
      assert.equal(
        (
          await fetch(`${running.url}/api/guild-admin/ticket`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ guildId, enabled: false }),
          })
        ).status,
        200,
      );

      const tvcRes = await fetch(`${running.url}/api/guild-admin/tempvc`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId,
          enabled: true,
          lobbyChannelId: "vc-lobby-1",
          nameTemplate: "🎮 {user} の作業部屋",
          userLimit: 6,
        }),
      });
      assert.equal(tvcRes.status, 200);
      const tvcData = (await tvcRes.json()) as {
        enabled: boolean;
        lobbyChannelId: string;
        nameTemplate: string;
        userLimit: number | null;
      };
      assert.equal(tvcData.enabled, true);
      assert.equal(tvcData.lobbyChannelId, "vc-lobby-1");
      assert.equal(tvcData.nameTemplate, "🎮 {user} の作業部屋");
      assert.equal(tvcData.userLimit, 6);
      assert.equal(
        (
          await fetch(`${running.url}/api/guild-admin/tempvc`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ guildId, enabled: false }),
          })
        ).status,
        200,
      );

      assert.equal(
        (
          await fetch(`${running.url}/api/ai-settings/mute`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ channelId: "ch-direct", muted: true }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/ai-settings/mute`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ channelId: "ch-direct", muted: false }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/ai-settings/translate-bridge`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ channelId: "ch-direct", pair: "ja-en" }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/ai-settings/translate-bridge`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ channelId: "ch-direct", pair: "off" }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/ai-settings/sticky`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({
              channelId: "ch-direct",
              enabled: true,
              title: "案内",
              content: "ルールを守ろう",
              cooldownSec: 25,
              postNow: true,
            }),
          })
        ).status,
        200,
      );
      assert.equal(stickyRefreshes.includes("ch-direct"), true);
      const aiAfterSticky = (await (
        await fetch(`${running.url}/api/ai-settings`, { headers: authHeaders })
      ).json()) as {
        channels: Array<{
          channelId: string;
          stickyTitle: string | null;
          stickyContent: string | null;
          stickyCooldownSec: number | null;
        }>;
      };
      const stickyCh = aiAfterSticky.channels.find(
        (c) => c.channelId === "ch-direct",
      );
      assert.equal(stickyCh?.stickyContent, "ルールを守ろう");
      assert.equal(stickyCh?.stickyCooldownSec, 25);
      assert.equal(
        (
          await fetch(`${running.url}/api/ai-settings/sticky`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ channelId: "ch-direct", enabled: false }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/guild-admin/automod`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({
              guildId,
              enabled: true,
              spamMaxMessages: 6,
              spamWindowSec: 10,
            }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/guild-admin/automod`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ guildId, enabled: false }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/guild-admin/welcome`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({
              guildId,
              enabled: true,
              channelId: "ch-general",
              welcomeMessage: "ようこそ {user}!",
            }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${running.url}/api/guild-admin/welcome`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ guildId, enabled: false }),
          })
        ).status,
        200,
      );

      // 14b) インメモリ掃除 & ブラウザからの監視新規登録 (GitHub / 天気)
      const cleanupRes = await fetch(`${running.url}/api/ops/cleanup`, {
        method: "POST",
        headers: authHeaders,
      });
      assert.equal(cleanupRes.status, 200);
      const cleanupData = (await cleanupRes.json()) as { totalRemoved: number };
      assert.equal(typeof cleanupData.totalRemoved, "number");

      const addGhRes = await fetch(`${running.url}/api/monitors`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "github",
          channelId: "ch-gh-new",
          repo: "owner/repo",
          mode: "releases",
        }),
      });
      assert.equal(addGhRes.status, 200);
      const addedGh = (await addGhRes.json()) as { id: string };
      const delGhRes = await fetch(
        `${running.url}/api/monitors/github/${encodeURIComponent(addedGh.id)}`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delGhRes.status, 200);

      const addWeatherRes = await fetch(`${running.url}/api/monitors`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "weather",
          channelId: "ch-weather-new",
          areaKey: "tokyo",
        }),
      });
      assert.equal(addWeatherRes.status, 200);
      const delWeatherRes = await fetch(
        `${running.url}/api/monitors/weather/ch-weather-new`,
        { method: "DELETE", headers: authHeaders },
      );
      assert.equal(delWeatherRes.status, 200);

      // 14c) チャンネル AI 設定直接編集・管理者ガード切替・バックアップ DL & 復元・パストラバーサル拒否
      const aiChRes = await fetch(`${running.url}/api/ai-settings/channel`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-ai-edit",
          model: "gemini-2.5-flash",
          thinkingLevel: "low",
        }),
      });
      assert.equal(aiChRes.status, 200);
      const aiChReset = await fetch(`${running.url}/api/ai-settings/channel`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-ai-edit",
          model: "default",
          thinkingLevel: "high",
        }),
      });
      assert.equal(aiChReset.status, 200);

      const guardOnRes = await fetch(`${running.url}/api/guild-admin/guard`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ guildId, enabled: true }),
      });
      assert.equal(guardOnRes.status, 200);
      const guardOffRes = await fetch(`${running.url}/api/guild-admin/guard`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ guildId, enabled: false }),
      });
      assert.equal(guardOffRes.status, 200);

      const stateDlRes = await fetch(
        `${running.url}/api/ops/backup/download?file=state.json`,
        { headers: authHeaders },
      );
      assert.equal(stateDlRes.status, 200);
      assert.match(
        stateDlRes.headers.get("content-type") ?? "",
        /application\/json/,
      );

      const badDlRes = await fetch(
        `${running.url}/api/ops/backup/download?file=..%2F.env`,
        { headers: authHeaders },
      );
      assert.equal(badDlRes.status, 400);

      const bkFileName = opsData.backups[0]?.fileName;
      assert.ok(bkFileName);

      // スケジューラー稼働モニター＆手動即時実行
      let schTickCount = 0;
      const testSchName = `test-sch-${Date.now()}`;
      registerInterval(testSchName, 60_000, () => {
        schTickCount += 1;
      });
      try {
        const missingSchRes = await fetch(
          `${running.url}/api/ops/schedulers/no-such-job/run`,
          { method: "POST", headers: authHeaders },
        );
        assert.equal(missingSchRes.status, 404);

        const runSchRes = await fetch(
          `${running.url}/api/ops/schedulers/${encodeURIComponent(testSchName)}/run`,
          { method: "POST", headers: authHeaders },
        );
        assert.equal(runSchRes.status, 200);
        const runSchData = (await runSchRes.json()) as {
          ok: boolean;
          name: string;
          durationMs: number;
        };
        assert.equal(runSchData.ok, true);
        assert.equal(runSchData.name, testSchName);
        assert.equal(schTickCount, 1);

        const ovWithSch = (await (
          await fetch(`${running.url}/api/overview`, { headers: authHeaders })
        ).json()) as {
          schedulers: Array<{
            name: string;
            status: string;
            runCount: number;
            errorCount: number;
            lastRunAt: number | null;
          }>;
        };
        const foundSch = ovWithSch.schedulers.find(
          (s) => s.name === testSchName,
        );
        assert.ok(foundSch);
        assert.equal(foundSch.status, "ok");
        assert.equal(foundSch.runCount, 1);
        assert.equal(foundSch.errorCount, 0);
        assert.ok(typeof foundSch.lastRunAt === "number");
      } finally {
        unregisterScheduler(testSchName);
      }

      // バックアップ自動ローテーション世代数設定＆復元前差分プレビュー
      const badGenRes = await fetch(`${running.url}/api/ops/backup/config`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ maxGenerations: 0 }),
      });
      assert.equal(badGenRes.status, 400);

      const setGenRes = await fetch(`${running.url}/api/ops/backup/config`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ maxGenerations: 14 }),
      });
      assert.equal(setGenRes.status, 200);
      const setGenData = (await setGenRes.json()) as {
        ok: boolean;
        maxGenerations: number;
      };
      assert.equal(setGenData.ok, true);
      assert.equal(setGenData.maxGenerations, 14);
      const opsAfterGen = (await (
        await fetch(`${running.url}/api/ops`, { headers: authHeaders })
      ).json()) as { backupMaxGenerations: number };
      assert.equal(opsAfterGen.backupMaxGenerations, 14);

      const badDiffRes = await fetch(
        `${running.url}/api/ops/backup/diff?file=..%2Fsecret.json`,
        { headers: authHeaders },
      );
      assert.equal(badDiffRes.status, 400);

      const diffRes = await fetch(
        `${running.url}/api/ops/backup/diff?file=${encodeURIComponent(bkFileName)}`,
        { headers: authHeaders },
      );
      assert.equal(diffRes.status, 200);
      const diffData = (await diffRes.json()) as {
        fileName: string;
        currentTotalKb: number;
        backupTotalKb: number;
        sections: Array<{ key: string; delta: number }>;
      };
      assert.equal(diffData.fileName, bkFileName);
      assert.equal(typeof diffData.currentTotalKb, "number");
      assert.equal(typeof diffData.backupTotalKb, "number");
      assert.ok(Array.isArray(diffData.sections));

      await fetch(`${running.url}/api/ops/backup/config`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ maxGenerations: 7 }),
      });

      const restoreRes = await fetch(`${running.url}/api/ops/backup/restore`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: bkFileName }),
      });
      assert.equal(restoreRes.status, 200);
      const restoreData = (await restoreRes.json()) as {
        ok: boolean;
        preRestoreBackup: string;
      };
      assert.equal(restoreData.ok, true);
      assert.match(restoreData.preRestoreBackup, /^state-pre-restore-/);

      // 14c) ダッシュボード操作監査ログの自動記録＆クリア
      const auditRes = await fetch(`${running.url}/api/audit-log`, {
        headers: authHeaders,
      });
      assert.equal(auditRes.status, 200);
      const auditData = (await auditRes.json()) as {
        total: number;
        items: Array<{ path: string; category: string; ok: boolean }>;
      };
      assert.ok(auditData.total > 0);
      assert.ok(
        auditData.items.some(
          (i) => i.path === "/api/ops/backup/restore" && i.category === "復元",
        ),
      );
      const clearAuditRes = await fetch(`${running.url}/api/audit-log`, {
        method: "DELETE",
        headers: authHeaders,
      });
      assert.equal(clearAuditRes.status, 200);
      const auditAfterClear = (await (
        await fetch(`${running.url}/api/audit-log`, { headers: authHeaders })
      ).json()) as { total: number };
      assert.equal(auditAfterClear.total, 0);

      // 15) SSE (/api/events) リアルタイム配信
      const sseController = new AbortController();
      const sseRes = await fetch(`${running.url}/api/events`, {
        headers: authHeaders,
        signal: sseController.signal,
      });
      assert.equal(sseRes.status, 200);
      const reader = sseRes.body?.getReader();
      assert.ok(reader);
      const decoder = new TextDecoder();
      const firstChunk = await reader.read();
      assert.match(decoder.decode(firstChunk.value), /event: connected/);

      externalApiBreaker.recordFailure("weather-alert", new Error("503"));
      const updateChunk = await reader.read();
      assert.match(decoder.decode(updateChunk.value), /event: update/);

      // リアルタイムログ配信 (event: log) とエラーサマリー集計の検証
      const tmpLogDir = fs.mkdtempSync(path.join(os.tmpdir(), "dash-log-"));
      try {
        appendLogLine(
          tmpLogDir,
          "ERROR",
          "[Quake] ポーリングエラー: AbortError",
        );
        const logChunk = await reader.read();
        const logText = decoder.decode(logChunk.value);
        assert.match(logText, /event: log/);
        assert.match(logText, /\[Quake\]/);

        appendLogLine(
          tmpLogDir,
          "ERROR",
          "[Quake] ポーリングエラー: AbortError",
        );
        appendLogLine(tmpLogDir, "ERROR", "[RSS] タイムアウト 504");
        const summary = summarizeRecentErrors({
          logDir: tmpLogDir,
          maxFiles: 7,
          topN: 5,
        });
        assert.equal(summary.scannedFiles, 1);
        assert.equal(summary.totalErrors, 3);
        assert.equal(summary.topErrors[0]?.count, 2);
        assert.match(summary.topErrors[0]?.signature ?? "", /\[Quake\]/);

        // sinceMs を現在時刻 + 1秒にすると過去エラーが 0 件にリセットされる
        const resetSummary = summarizeRecentErrors({
          logDir: tmpLogDir,
          maxFiles: 7,
          topN: 5,
          sinceMs: Date.now() + 1000,
        });
        assert.equal(resetSummary.totalErrors, 0);
        assert.deepEqual(resetSummary.topErrors, []);
        assert.ok(typeof resetSummary.resetAt === "number");

        // API 経由のエラーサマリーリセット＆解除
        const resetApiRes = await fetch(
          `${running.url}/api/logs/error-summary/reset`,
          {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({}),
          },
        );
        assert.equal(resetApiRes.status, 200);
        const resetApiData = (await resetApiRes.json()) as {
          ok: boolean;
          resetAt: number | null;
        };
        assert.equal(resetApiData.ok, true);
        assert.ok(typeof resetApiData.resetAt === "number");

        const logsAfterReset = (await (
          await fetch(`${running.url}/api/logs`, { headers: authHeaders })
        ).json()) as { errorSummary: { resetAt: number | null } };
        assert.equal(logsAfterReset.errorSummary.resetAt, resetApiData.resetAt);

        const clearResetRes = await fetch(
          `${running.url}/api/logs/error-summary/reset`,
          {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ clear: true }),
          },
        );
        assert.equal(clearResetRes.status, 200);
        const clearResetData = (await clearResetRes.json()) as {
          resetAt: number | null;
        };
        assert.equal(clearResetData.resetAt, null);
      } finally {
        fs.rmSync(tmpLogDir, { recursive: true, force: true });
      }

      sseController.abort();
      await reader.cancel().catch(() => {});
    } finally {
      await running.close();
      removeGuildPet(guildId);
      clearGuildCoins(guildId);
      clearGuildUserXpForTest(guildId);
      clearGuildQuotesForTest(guildId);
      setBotPresenceConfig({ mode: "auto", updatedAt: Date.now() });
      unmuteChannel(mutedChId);
      removeWatchSubscription(watchId);
      clearUsageBudgetConfig();
      setGeminiBillingConfig({
        enabled: true,
        autoStopOnBudget100: false,
        disabledGuilds: {},
      });
      externalApiBreaker.reset();
    }
  });

  it("buildSuggestionStats が採用率・対応待ち件数・高評価 Top 5 を集計できる", () => {
    const empty = buildSuggestionStats([]);
    assert.equal(empty.total, 0);
    assert.equal(empty.pendingCount, 0);
    assert.equal(empty.acceptanceRate, null);
    assert.equal(empty.overallAcceptanceRate, 0);
    assert.deepEqual(empty.topRated, []);

    const stats = buildSuggestionStats([
      {
        id: "s1",
        guildId: "g1",
        guildName: "G",
        number: 1,
        content: "A",
        authorName: "U1",
        status: "accepted",
        upvotes: 5,
        downvotes: 1,
        score: 4,
        createdAt: 100,
      },
      {
        id: "s2",
        guildId: "g1",
        guildName: "G",
        number: 2,
        content: "B",
        authorName: "U2",
        status: "accepted",
        upvotes: 8,
        downvotes: 0,
        score: 8,
        createdAt: 200,
      },
      {
        id: "s3",
        guildId: "g1",
        guildName: "G",
        number: 3,
        content: "C",
        authorName: "U3",
        status: "declined",
        upvotes: 1,
        downvotes: 3,
        score: -2,
        createdAt: 300,
      },
      {
        id: "s4",
        guildId: "g1",
        guildName: "G",
        number: 4,
        content: "D",
        authorName: "U4",
        status: "open",
        upvotes: 6,
        downvotes: 2,
        score: 4,
        createdAt: 400,
      },
      {
        id: "s5",
        guildId: "g1",
        guildName: "G",
        number: 5,
        content: "E",
        authorName: "U5",
        status: "reviewing",
        upvotes: 3,
        downvotes: 0,
        score: 3,
        createdAt: 500,
      },
      {
        id: "s6",
        guildId: "g1",
        guildName: "G",
        number: 6,
        content: "F",
        authorName: "U6",
        status: "open",
        upvotes: 0,
        downvotes: 0,
        score: 0,
        createdAt: 600,
      },
    ]);
    assert.equal(stats.total, 6);
    assert.equal(stats.openCount, 2);
    assert.equal(stats.reviewingCount, 1);
    assert.equal(stats.pendingCount, 3);
    assert.equal(stats.acceptedCount, 2);
    assert.equal(stats.declinedCount, 1);
    assert.equal(stats.decidedCount, 3);
    assert.equal(stats.acceptanceRate, 66.7);
    assert.equal(stats.overallAcceptanceRate, 33.3);
    assert.equal(stats.totalUpvotes, 23);
    assert.equal(stats.totalDownvotes, 6);
    assert.equal(stats.topRated.length, 5);
    assert.deepEqual(
      stats.topRated.map((t) => t.id),
      ["s2", "s4", "s1", "s5", "s6"],
    );
  });

  it("buildBirthdayCalendar が 12 ヶ月分類・年またぎの今月/来月・直近予定を算出できる", () => {
    // 2026-12-20 12:00 JST (= 2026-12-20T03:00:00Z)
    const now = new Date("2026-12-20T03:00:00Z");
    const cal = buildBirthdayCalendar(
      [
        {
          guildId: "g1",
          guildName: "G1",
          userId: "u1",
          userName: "Alice",
          month: 12,
          day: 25,
          repeat: "yearly",
          note: null,
        },
        {
          guildId: "g1",
          guildName: "G1",
          userId: "u2",
          userName: "Bob",
          month: 12,
          day: 20,
          repeat: "once",
          note: "今日",
        },
        {
          guildId: "g1",
          guildName: "G1",
          userId: "u3",
          userName: "Carol",
          month: 1,
          day: 5,
          repeat: "yearly",
          note: null,
        },
        {
          guildId: "g2",
          guildName: "G2",
          userId: "u4",
          userName: "Dave",
          month: 12,
          day: 1,
          repeat: "yearly",
          note: null,
        },
      ],
      now,
    );
    assert.equal(cal.currentMonth, 12);
    assert.equal(cal.currentDay, 20);
    assert.equal(cal.nextMonth, 1);
    assert.equal(cal.months.length, 12);
    assert.equal(cal.thisMonthCount, 3);
    assert.equal(cal.nextMonthCount, 1);
    assert.equal(cal.months[11]?.isCurrentMonth, true);
    assert.equal(cal.months[0]?.isNextMonth, true);
    // 12月は日付昇順 (1, 20, 25)
    assert.deepEqual(
      cal.months[11]?.entries.map((e) => e.day),
      [1, 20, 25],
    );
    assert.equal(cal.months[11]?.entries[1]?.isToday, true);
    assert.equal(cal.months[11]?.entries[1]?.daysUntil, 0);
    // 直近順: Bob(0日) -> Alice(5日) -> Carol(16日) -> Dave(来年12/1)
    assert.deepEqual(
      cal.upcoming.map((e) => e.userId),
      ["u2", "u1", "u3", "u4"],
    );
    assert.equal(cal.upcoming[2]?.daysUntil, 16);
  });

  it("buildCommandTrends が直近7日 vs 前7日の成長トレンドと14日推移を算出できる", () => {
    const now = new Date(2026, 11, 9, 12, 0, 0); // 2026-12-09
    const perDay = new Map<string, Map<string, number>>([
      // 直近7日 (12/03 - 12/09)
      [
        "2026-12-09",
        new Map([
          ["/pet", 10],
          ["/newcmd", 4],
        ]),
      ],
      [
        "2026-12-08",
        new Map([
          ["/pet", 5],
          ["/oldcmd", 1],
        ]),
      ],
      // 前7日 (11/26 - 12/02)
      [
        "2026-12-01",
        new Map([
          ["/pet", 5],
          ["/oldcmd", 6],
        ]),
      ],
    ]);
    const tr = buildCommandTrends(perDay, now);
    assert.equal(tr.dailySeries14d.length, 14);
    assert.equal(tr.totalCurrent7d, 20);
    assert.equal(tr.totalPrevious7d, 11);
    assert.equal(tr.overallDelta, 9);
    assert.equal(tr.overallGrowthPercent, 81.8);
    assert.equal(tr.risingTop[0]?.feature, "/pet");
    assert.equal(tr.risingTop[0]?.delta, 10);
    assert.equal(tr.risingTop[0]?.growthPercent, 200);
    assert.equal(tr.risingTop[1]?.feature, "/newcmd");
    assert.equal(tr.risingTop[1]?.status, "new");
    assert.equal(tr.fallingTop[0]?.feature, "/oldcmd");
    assert.equal(tr.fallingTop[0]?.delta, -5);
  });

  it("buildRankCurveSummary がレベル曲線・報酬マイルストーン・到達人数を算出できる", () => {
    const curve = buildRankCurveSummary(
      [
        { level: 5, roleId: "role-lv5" },
        { level: 10, roleId: "role-lv10" },
      ],
      [{ xp: 0 }, { xp: 750 }, { xp: 2800 }],
      12,
    );
    assert.equal(curve.maxLevel, 12);
    assert.equal(curve.totalXpMembers, 3);
    assert.equal(curve.highestMemberLevel, 10);
    assert.equal(curve.points[0]?.requiredXp, 0);
    assert.equal(curve.points[1]?.requiredXp, 100);
    assert.equal(curve.points[4]?.requiredXp, 700);
    assert.equal(curve.points[4]?.roleId, "role-lv5");
    assert.equal(curve.points[4]?.achievedUsers, 2);
    assert.equal(curve.rewardMilestones.length, 2);
    assert.equal(curve.rewardMilestones[0]?.achievedUsers, 2);
    assert.equal(curve.rewardMilestones[1]?.requiredXp, 2700);
    assert.equal(curve.rewardMilestones[1]?.achievedUsers, 1);
  });

  it("computeStateBackupDiff が現在とバックアップの件数・容量差分を算出できる", () => {
    const diff = computeStateBackupDiff(
      {
        reminders: [{ id: "r1" }, { id: "r2" }],
        mutedChannels: ["ch1"],
        histories: { ch1: [{ role: "user", text: "hi" }] },
      },
      {
        reminders: [{ id: "r1" }],
        mutedChannels: ["ch1"],
        rssSubscriptions: [{ id: "rss1" }, { id: "rss2" }, { id: "rss3" }],
      },
    );
    assert.equal(diff.changedCount, 3);
    assert.equal(diff.unchangedCount, 1);
    assert.equal(diff.addedSections, 1);
    assert.equal(diff.removedSections, 2);
    const rss = diff.sections.find((s) => s.key === "rssSubscriptions");
    assert.equal(rss?.currentCount, 0);
    assert.equal(rss?.backupCount, 3);
    assert.equal(rss?.delta, 3);
    const rem = diff.sections.find((s) => s.key === "reminders");
    assert.equal(rem?.delta, -1);
  });

  it("evaluateUsageTokenAlerts がサーバー別・ユーザー別の日次/月次上限超過を判定できる", () => {
    const emptyBucket = {
      requests: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
    };
    const daily = {
      ...emptyBucket,
      byGuild: {
        g1: {
          name: "MainServer",
          requests: 10,
          promptTokens: 0,
          candidatesTokens: 0,
          thoughtsTokens: 0,
          totalTokens: 12000,
        },
      },
      byUser: {
        u1: {
          name: "Alice",
          requests: 5,
          promptTokens: 0,
          candidatesTokens: 0,
          thoughtsTokens: 0,
          totalTokens: 8500,
        },
      },
    };
    const monthly = {
      ...emptyBucket,
      byGuild: {
        g1: {
          name: "MainServer",
          requests: 40,
          promptTokens: 0,
          candidatesTokens: 0,
          thoughtsTokens: 0,
          totalTokens: 30000,
        },
      },
    };
    const res = evaluateUsageTokenAlerts(
      [
        {
          id: "guild:daily:g1",
          scope: "guild",
          targetId: "g1",
          period: "daily",
          maxTokens: 10000,
          createdAt: 1,
        },
        {
          id: "user:daily:u1",
          scope: "user",
          targetId: "u1",
          period: "daily",
          maxTokens: 10000,
          createdAt: 2,
        },
        {
          id: "guild:monthly:g1",
          scope: "guild",
          targetId: "g1",
          period: "monthly",
          maxTokens: 100000,
          createdAt: 3,
        },
      ],
      daily,
      monthly,
      { g1: "MainServer" },
    );
    assert.equal(res.rules.length, 3);
    assert.equal(res.triggered.length, 2);
    assert.equal(res.triggered[0]?.id, "guild:daily:g1");
    assert.equal(res.triggered[0]?.status, "exceeded");
    assert.equal(res.triggered[0]?.usagePercent, 120);
    assert.equal(res.triggered[1]?.id, "user:daily:u1");
    assert.equal(res.triggered[1]?.status, "warning");
    assert.equal(res.triggered[1]?.usagePercent, 85);
    assert.equal(res.rules[2]?.status, "ok");
  });

  it("schedulerRegistry が実行回数・エラー記録・連続エラーリセットを追跡できる", async () => {
    let shouldFail = true;
    const name = `unit-sch-${Date.now()}`;
    registerInterval(name, 60_000, async () => {
      if (shouldFail) throw new Error("boom");
    });
    try {
      const before = getRegisteredSchedulers().find((s) => s.name === name);
      assert.equal(before?.status, "idle");
      assert.equal(before?.runCount, 0);

      const errRes = await runSchedulerNow(name);
      assert.equal(errRes?.ok, false);
      assert.equal(errRes?.error, "boom");
      const afterErr = getRegisteredSchedulers().find((s) => s.name === name);
      assert.equal(afterErr?.status, "error");
      assert.equal(afterErr?.errorCount, 1);
      assert.equal(afterErr?.consecutiveErrors, 1);
      assert.equal(afterErr?.lastErrorMessage, "boom");

      shouldFail = false;
      const okRes = await runSchedulerNow(name);
      assert.equal(okRes?.ok, true);
      const afterOk = getRegisteredSchedulers().find((s) => s.name === name);
      assert.equal(afterOk?.status, "ok");
      assert.equal(afterOk?.runCount, 2);
      assert.equal(afterOk?.errorCount, 1);
      assert.equal(afterOk?.consecutiveErrors, 0);
    } finally {
      unregisterScheduler(name);
    }
  });

  it("buildUserDetailResponse がランク・コイン・ペット・API利用・未登録ユーザーを横断集計できる", async () => {
    const guildId = `g-ud-${Date.now()}`;
    const userId = `u-ud-${Date.now()}`;
    const pet = createInitialGuildPet(guildId, "モカ", "dog", Date.now());
    setGuildPet(pet);
    addGuildCoins(guildId, userId, "Kenji", 1200);
    setGuildUserXp(guildId, {
      userId,
      userName: "Kenji",
      xp: 600,
      messages: 25,
      updatedAt: Date.now(),
    });

    const detail = buildUserDetailResponse(userId, {
      [guildId]: "横断テスト鯖",
    });
    assert.equal(detail.found, true);
    assert.equal(detail.name, "Kenji");
    assert.equal(detail.summary.totalCoins, 1200);
    assert.equal(detail.summary.totalXp, 600);
    assert.ok(detail.summary.maxLevel >= 1);
    assert.equal(detail.guildStats.length, 1);
    assert.equal(detail.guildStats[0]?.guildName, "横断テスト鯖");
    assert.equal(detail.pets.length, 1);
    assert.equal(detail.pets[0]?.name, "モカ");

    const missing = buildUserDetailResponse("non-existent-user-xyz", {});
    assert.equal(missing.found, false);
    assert.equal(missing.summary.totalCoins, 0);

    // HTTP エンドポイント疎通確認
    const running = await startDashboardServer({
      port: 0,
      getClientStats: () => ({
        guilds: 1,
        pingMs: 10,
        guildNames: { [guildId]: "横断テスト鯖" },
      }),
    });
    try {
      const res = await fetch(
        `${running.url}/api/users/${encodeURIComponent(userId)}/detail`,
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        found: boolean;
        name: string;
        summary: { totalCoins: number };
      };
      assert.equal(body.found, true);
      assert.equal(body.name, "Kenji");
      assert.equal(body.summary.totalCoins, 1200);

      // /api/ops に Tailscale ネットワークアクセス情報が含まれること
      const opsNetRes = await fetch(`${running.url}/api/ops`);
      assert.equal(opsNetRes.status, 200);
      const opsNetData = (await opsNetRes.json()) as {
        networkAccess?: {
          tailscaleUrls: string[];
          tailscaleServeCmd: string;
        };
      };
      assert.ok(Array.isArray(opsNetData.networkAccess?.tailscaleUrls));
      assert.match(
        opsNetData.networkAccess?.tailscaleServeCmd ?? "",
        /tailscale serve --bg/,
      );

      // /api/guild-admin/birthday-config/channel が既存時刻・ロールを維持してチャンネル変更できること
      const setCfgRes = await fetch(
        `${running.url}/api/guild-admin/birthday-config`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId,
            enabled: true,
            channelId: "ch-bd-1",
            hour: 10,
            mentionRoleId: "role-bd-1",
          }),
        },
      );
      assert.equal(setCfgRes.status, 200);

      const moveChRes = await fetch(
        `${running.url}/api/guild-admin/birthday-config/channel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId, channelId: "ch-bd-2" }),
        },
      );
      assert.equal(moveChRes.status, 200);
      const moveChData = (await moveChRes.json()) as {
        ok: boolean;
        previousChannelId: string | null;
        channelId: string;
        hour: number;
        mentionRoleId: string | null;
      };
      assert.equal(moveChData.ok, true);
      assert.equal(moveChData.previousChannelId, "ch-bd-1");
      assert.equal(moveChData.channelId, "ch-bd-2");
      assert.equal(moveChData.hour, 10);
      assert.equal(moveChData.mentionRoleId, "role-bd-1");

      // OFF でクリーンアップ
      await fetch(`${running.url}/api/guild-admin/birthday-config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId, enabled: false }),
      });
    } finally {
      await running.close();
      clearGuildCoins(guildId);
      clearGuildUserXpForTest(guildId);
    }
  });

  it("isTailscaleIpv4 とダッシュボードの Cookie 認証が正しく動作する", async () => {
    assert.equal(isTailscaleIpv4("100.64.0.1"), true);
    assert.equal(isTailscaleIpv4("100.100.42.7"), true);
    assert.equal(isTailscaleIpv4("100.127.255.254"), true);
    assert.equal(isTailscaleIpv4("100.63.255.255"), false);
    assert.equal(isTailscaleIpv4("100.128.0.1"), false);
    assert.equal(isTailscaleIpv4("192.168.11.22"), false);
    assert.equal(isTailscaleIpv4("not-an-ip"), false);

    const secret = "tailscale-test-token-12345";
    const running = await startDashboardServer({
      port: 0,
      token: secret,
    });
    try {
      // 未認証は 401
      const unauth = await fetch(`${running.url}/api/overview`);
      assert.equal(unauth.status, 401);

      // /?token=... で Set-Cookie (HttpOnly) が返る
      const htmlRes = await fetch(
        `${running.url}/?token=${encodeURIComponent(secret)}`,
      );
      assert.equal(htmlRes.status, 200);
      const setCookie = htmlRes.headers.get("set-cookie") ?? "";
      assert.match(setCookie, /dashboard_token=/);
      assert.match(setCookie, /HttpOnly/i);

      // Cookie だけで /api/overview に認証できる
      const cookiePair = setCookie.split(";")[0] ?? "";
      const cookieAuthed = await fetch(`${running.url}/api/overview`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(cookieAuthed.status, 200);

      // PWA マニフェスト・Service Worker・アイコンが認証なしで配信されること
      const manifestRes = await fetch(`${running.url}/manifest.webmanifest`);
      assert.equal(manifestRes.status, 200);
      assert.match(
        manifestRes.headers.get("content-type") ?? "",
        /application\/manifest\+json/,
      );
      const manifest = (await manifestRes.json()) as {
        display: string;
        icons: Array<{ src: string; sizes: string; type: string }>;
      };
      assert.equal(manifest.display, "standalone");
      assert.ok(manifest.icons.some((i) => i.sizes === "192x192"));
      assert.ok(manifest.icons.some((i) => i.sizes === "512x512"));

      const swRes = await fetch(`${running.url}/sw.js`);
      assert.equal(swRes.status, 200);
      assert.match(
        swRes.headers.get("content-type") ?? "",
        /application\/javascript/,
      );
      assert.match(await swRes.text(), /addEventListener\("fetch"/);

      const icon192Res = await fetch(`${running.url}/icon-192.png`);
      assert.equal(icon192Res.status, 200);
      assert.equal(icon192Res.headers.get("content-type"), "image/png");
      const pngBytes = new Uint8Array(await icon192Res.arrayBuffer());
      // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
      assert.deepEqual(
        Array.from(pngBytes.slice(0, 8)),
        [137, 80, 78, 71, 13, 10, 26, 10],
      );

      const icon512Res = await fetch(`${running.url}/icon-512.png`);
      assert.equal(icon512Res.status, 200);
      assert.equal(icon512Res.headers.get("content-type"), "image/png");

      const svgRes = await fetch(`${running.url}/icon.svg`);
      assert.equal(svgRes.status, 200);
      assert.match(svgRes.headers.get("content-type") ?? "", /image\/svg\+xml/);
    } finally {
      await running.close();
    }
  });

  it("DASHBOARD_HTML 内のインライン <script> に JavaScript 構文エラーがない", () => {
    const sStart = DASHBOARD_HTML.indexOf("<script>");
    const sEnd = DASHBOARD_HTML.indexOf("</script>", sStart);
    const scriptBody = sStart >= 0 && sEnd > sStart ? DASHBOARD_HTML.slice(sStart + "<script>".length, sEnd) : "";
    assert.ok(scriptBody, "<script> ブロックが存在すること");
    const match = [null, scriptBody] as const;
    assert.match(DASHBOARD_HTML, /id="cmd-palette-backdrop"/);
    assert.match(DASHBOARD_HTML, /id="drawer-toggle-btn"/);
    assert.match(DASHBOARD_HTML, /id="global-guild-select"/);
    assert.doesNotMatch(DASHBOARD_HTML, /id="pinned-bar"/);
    assert.match(DASHBOARD_HTML, /id="alert-bell-btn"/);
    assert.match(DASHBOARD_HTML, /id="alert-center-backdrop"/);
    assert.match(DASHBOARD_HTML, /id="user-detail-backdrop"/);
    assert.match(match[1], /function openCommandPalette\(\)/);
    assert.match(match[1], /function toggleDrawer\(\)/);
    assert.match(match[1], /async function onGlobalGuildFilterChange\(/);
    assert.match(match[1], /function renderGlobalGuildBanner\(\)/);
    assert.match(match[1], /function collectDashboardAlerts\(\)/);
    assert.match(match[1], /function toggleAlertCenter\(\)/);
    assert.match(match[1], /function renderUserLink\(/);
    assert.match(match[1], /async function openUserDetailModal\(/);
    assert.match(match[1], /async function updateBirthdayChannelDirect\(/);
    assert.match(match[1], /function setGuildAdminSubTab\(/);
    assert.match(match[1], /function openGuildAdminSubTab\(/);
    assert.match(match[1], /id="guildadmin-subtabs"/);
    assert.match(match[1], /function enhanceCardsAndToc\(/);
    assert.match(match[1], /function toggleCardCollapse\(/);
    assert.match(match[1], /function jumpToSectionCard\(/);
    assert.match(match[1], /function setAllVisibleCardsCollapsed\(/);
    assert.match(match[1], /function enhanceFormDrawers\(/);
    assert.match(match[1], /function toggleFormDrawer\(/);
    assert.match(match[1], /function enhanceTables\(/);
    assert.match(match[1], /function enhanceEmptyStates\(/);
    assert.match(DASHBOARD_HTML, /\.table-wrap\.table-tall thead th/);
    assert.match(DASHBOARD_HTML, /\.empty-state-icon/);
    assert.match(
      DASHBOARD_HTML,
      /rel="manifest" href="\/manifest\.webmanifest"/,
    );
    assert.match(DASHBOARD_HTML, /id="chart-tooltip"/);
    assert.match(DASHBOARD_HTML, /id="toast-container"/);
    assert.match(DASHBOARD_HTML, /id="shortcuts-backdrop"/);
    assert.match(DASHBOARD_HTML, /id="settings-backdrop"/);
    assert.match(DASHBOARD_HTML, /id="mobile-tabbar"/);
    assert.match(DASHBOARD_HTML, /id="top-progress-bar"/);
    assert.match(DASHBOARD_HTML, /\.hero-banner/);
    assert.match(match[1], /serviceWorker\.register\("\/sw\.js"\)/);
    assert.match(match[1], /function buildDonutChartSvg\(/);
    assert.match(match[1], /function buildMonthlyComboChartSvg\(/);
    assert.match(match[1], /function showToast\(/);
    assert.match(match[1], /function renderLoadingSkeleton\(/);
    assert.match(match[1], /function openShortcutsModal\(/);
    assert.match(match[1], /function openSettingsModal\(/);
    assert.match(match[1], /function highlightChangedKpis\(/);
    assert.match(match[1], /function toggleSidebarMini\(/);
    assert.match(match[1], /function toggleDensity\(/);
    assert.match(match[1], /function setAccentTheme\(/);
    assert.match(match[1], /function copyTextWithToast\(/);
    assert.match(match[1], /function calcBotHealthScore\(/);
    assert.doesNotThrow(() => {
      new vm.Script(match[1], { filename: "dashboard-inline.js" });
    });
  });

  it("DASHBOARD_HTML のインラインスクリプトが実行時に全14タブと全サブタブを例外なく描画できる", async () => {
    const sStart = DASHBOARD_HTML.indexOf("<script>");
    const sEnd = DASHBOARD_HTML.indexOf("</script>", sStart);
    const scriptBody = sStart >= 0 && sEnd > sStart ? DASHBOARD_HTML.slice(sStart + "<script>".length, sEnd) : "";
    assert.ok(scriptBody);
    const match = [null, scriptBody] as const;
    const running = await startDashboardServer({
      port: 0,
      getClientStats: () => ({
        guilds: 1,
        pingMs: 12,
        botTag: "TestBot#0001",
        guildNames: { g1: "テスト鯖" },
        textChannels: [
          { id: "ch1", name: "general", guildId: "g1", guildName: "テスト鯖" },
        ],
        voiceChannels: [],
        roles: [
          { id: "r1", name: "Member", guildId: "g1", guildName: "テスト鯖" },
        ],
      }),
    });
    try {
      const makeEl = (id = "") => ({
        id,
        tagName: "DIV",
        innerHTML: "",
        textContent: "",
        value: "",
        style: {},
        className: "",
        children: [],
        firstElementChild: null,
        classList: {
          add() {},
          remove() {},
          toggle() {},
          contains() {
            return false;
          },
        },
        setAttribute() {},
        getAttribute() {
          return "";
        },
        querySelector() {
          return null;
        },
        querySelectorAll() {
          return [];
        },
        addEventListener() {},
        appendChild() {},
        insertBefore() {},
        insertAdjacentElement() {},
        remove() {},
      });
      const els = new Map<string, ReturnType<typeof makeEl>>();
      const getEl = (id: string) => {
        let el = els.get(id);
        if (!el) {
          el = makeEl(id);
          els.set(id, el);
        }
        return el;
      };
      const storage = new Map<string, string>();
      const sandbox: Record<string, unknown> = {
        console,
        URLSearchParams,
        setTimeout,
        clearTimeout,
        setInterval: () => 0,
        clearInterval: () => {},
        encodeURIComponent,
        decodeURIComponent,
        JSON,
        Math,
        Date,
        Number,
        String,
        Boolean,
        Array,
        Object,
        Set,
        Map,
        RegExp,
        Error,
        Promise,
        location: { search: "" },
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => storage.set(k, String(v)),
        },
        window: {
          addEventListener() {},
          matchMedia: () => ({ matches: false }),
        },
        document: {
          documentElement: makeEl("html"),
          activeElement: null,
          getElementById: getEl,
          querySelector: () => null,
          querySelectorAll: () => [],
          addEventListener() {},
          createElement: (tag: string) => ({
            ...makeEl(),
            tagName: tag.toUpperCase(),
          }),
        },
        EventSource: class {
          addEventListener() {}
          close() {}
        },
        fetch: async (url: string) => {
          const full = url.startsWith("http") ? url : running.url + url;
          const r = await fetch(full);
          const t = await r.text();
          return {
            ok: r.ok,
            status: r.status,
            text: async () => t,
            json: async () => JSON.parse(t),
          };
        },
        alert: () => {},
        confirm: () => true,
      };
      (sandbox.window as Record<string, unknown>).document = sandbox.document;
      sandbox.globalThis = sandbox;

      const ctx = vm.createContext(sandbox);
      vm.runInContext(match[1], ctx, { filename: "dashboard-inline.js" });
      await vm.runInContext("refreshAll()", ctx);

      const tabs = [
        "overview",
        "usage",
        "logs",
        "audit",
        "pets",
        "community",
        "members",
        "vcstats",
        "games",
        "gallery",
        "webdj",
        "monitors",
        "tasks",
        "smarthome",
        "ai",
        "playground",
        "guildsettings",
        "guildadmin",
        "commands",
        "ops",
      ];
      for (const tab of tabs) {
        vm.runInContext(`activeTab = "${tab}"; render();`, ctx);
        assert.ok(
          getEl("app").innerHTML.length > 0,
          `tab ${tab} should render non-empty HTML`,
        );
      }
      vm.runInContext(`activeTab = "members"; render();`, ctx);
      assert.ok(
        getEl("app").innerHTML.includes("メンバー横断プロフィール検索"),
        "members tab should render member profile search",
      );
      vm.runInContext(`activeTab = "vcstats"; render();`, ctx);
      assert.ok(
        getEl("app").innerHTML.includes("通話（VC）統計＆月間 MVP レポート"),
        "vcstats tab should render VC stats report",
      );
      vm.runInContext(`activeTab = "gallery"; render();`, ctx);
      assert.ok(
        getEl("app").innerHTML.includes("サーバー画像ギャラリー"),
        "gallery tab should render image gallery album",
      );
      vm.runInContext(`activeTab = "smarthome"; render();`, ctx);
      assert.ok(
        getEl("app").innerHTML.includes("Wake-on-LAN"),
        "smarthome tab should render WOL and smart home webhooks",
      );
      vm.runInContext(`activeTab = "webdj"; render();`, ctx);
      assert.ok(
        getEl("app").innerHTML.includes("Web DJ ブース"),
        "webdj tab should render Web DJ booth",
      );
      assert.ok(
        getEl("app").innerHTML.includes("VC・オーディオ Web ミキサー＆リモコン"),
        "webdj tab should render VC mixer section below Web DJ booth",
      );
      vm.runInContext(`activeTab = "guildsettings"; render();`, ctx);
      assert.ok(
        getEl("app").innerHTML.includes("サーバー別機能 ON/OFF マトリクス"),
        "guildsettings tab should render server settings and permissions",
      );
      for (const sub of ["calendar", "community", "events", "all"]) {
        vm.runInContext(
          `activeTab = "guildadmin"; setGuildAdminSubTab("${sub}");`,
          ctx,
        );
        assert.ok(
          getEl("app").innerHTML.includes("guildadmin-subtabs"),
          `guildadmin sub-tab ${sub} should render`,
        );
      }
    } finally {
      await running.close();
    }
  });

  it("POST /api/guild-admin/leave-guild で指定サーバーからの Bot 脱退を実行できる", async () => {
    const leftGuilds: string[] = [];
    const running = await startDashboardServer({
      port: 0,
      onLeaveGuild: async (guildId) => {
        if (guildId === "missing-guild") {
          throw new Error("指定されたサーバーに参加していません");
        }
        leftGuilds.push(guildId);
        return { guildId, guildName: "テスト脱退サーバー" };
      },
    });
    try {
      const bad = await fetch(`${running.url}/api/guild-admin/leave-guild`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: "" }),
      });
      assert.equal(bad.status, 400);

      const okRes = await fetch(`${running.url}/api/guild-admin/leave-guild`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: "g-leave-1" }),
      });
      assert.equal(okRes.status, 200);
      const data = (await okRes.json()) as {
        ok: boolean;
        guildId: string;
        guildName: string;
      };
      assert.equal(data.ok, true);
      assert.equal(data.guildId, "g-leave-1");
      assert.equal(data.guildName, "テスト脱退サーバー");
      assert.deepEqual(leftGuilds, ["g-leave-1"]);

      const errRes = await fetch(`${running.url}/api/guild-admin/leave-guild`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: "missing-guild" }),
      });
      assert.equal(errRes.status, 500);
    } finally {
      await running.close();
    }
  });

  it("POST /api/games/ogiri/preview と /api/games/ogiri/publish で大喜利ネタをプレビュー後に投稿できる", async () => {
    const published: Array<{
      channelId: string;
      mode: string;
      topic: string;
      photoUrl?: string;
    }> = [];
    const running = await startDashboardServer({
      port: 0,
      onGenerateOgiriPreview: async ({ mode, theme }) =>
        mode === "photo"
          ? {
              mode: "photo",
              topic: "この写真で一言！",
              photoUrl: "https://oogiri.pakutaso.com/images/sample.jpg",
              photoAlt: "テスト写真",
              photoPageUrl: "https://oogiri.pakutaso.com/post/1",
              photoPreviewDataUrl: "data:image/jpeg;base64,AAAA",
            }
          : {
              mode: "text",
              topic: `AI生成テストお題(${theme ?? "全般"})`,
              theme,
            },
      onPublishOgiri: async (input) => {
        published.push({
          channelId: input.channelId,
          mode: input.mode,
          topic: input.topic,
          photoUrl: input.photoUrl,
        });
        return {
          messageId: "msg-ogiri-1",
          channelId: input.channelId,
          guildId: "g-1",
          endUnix: Math.floor(Date.now() / 1000) + 3600,
          topic: input.topic,
          mode: input.mode,
        };
      },
    });
    try {
      // テキストお題プレビュー
      const textPrev = await fetch(`${running.url}/api/games/ogiri/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "text", theme: "学校" }),
      });
      assert.equal(textPrev.status, 200);
      const textJson = (await textPrev.json()) as { ok: boolean; topic: string };
      assert.equal(textJson.ok, true);
      assert.equal(textJson.topic, "AI生成テストお題(学校)");

      // 写真お題プレビュー
      const photoPrev = await fetch(`${running.url}/api/games/ogiri/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "photo" }),
      });
      assert.equal(photoPrev.status, 200);
      const photoJson = (await photoPrev.json()) as {
        ok: boolean;
        photoUrl: string;
        photoPreviewDataUrl: string;
      };
      assert.equal(photoJson.ok, true);
      assert.equal(
        photoJson.photoUrl,
        "https://oogiri.pakutaso.com/images/sample.jpg",
      );
      assert.ok(photoJson.photoPreviewDataUrl.startsWith("data:image/jpeg;base64,"));

      // バリデーションエラー（写真モードで画像URLなし）
      const badPub = await fetch(`${running.url}/api/games/ogiri/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-1",
          mode: "photo",
          topic: "この写真で一言！",
          timeInput: "30m",
        }),
      });
      assert.equal(badPub.status, 400);

      // 本番投稿成功
      const okPub = await fetch(`${running.url}/api/games/ogiri/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: "ch-1",
          mode: "photo",
          topic: "この写真で一言！",
          judgeStyle: "kansai",
          timeInput: "30m",
          photoUrl: photoJson.photoUrl,
          photoAlt: "テスト写真",
        }),
      });
      assert.equal(okPub.status, 200);
      const pubJson = (await okPub.json()) as {
        ok: boolean;
        messageId: string;
      };
      assert.equal(pubJson.ok, true);
      assert.equal(pubJson.messageId, "msg-ogiri-1");
      assert.equal(published.length, 1);
      assert.equal(published[0].channelId, "ch-1");
    } finally {
      await running.close();
    }
  });

  it("チャンネル別 /memory 提案の承認インボックス（スキャン・個別承認/編集・却下・一括処理）が動作する", async () => {
    resetPendingMemorySuggestionsForTests();
    const running = await startDashboardServer({
      port: 0,
      onScanChannelMemorySuggestions: async ({ channelId }) => {
        const entry = registerPendingMemorySuggestion(channelId, [
          "毎週金曜21時に定例通話を行う",
          "雑談チャンネルのルールを更新する",
          "次回イベントは土曜日開催",
        ]);
        return {
          channelId,
          suggestionId: entry.id,
          candidates: entry.items.map((i) => i.text),
        };
      },
    });
    try {
      // 1. 会話スキャン API で候補をインボックスへ登録
      const scanRes = await fetch(
        `${running.url}/api/ai/memory-suggestions/scan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channelId: "ch-memsug-1" }),
        },
      );
      assert.equal(scanRes.status, 200);
      const scanJson = (await scanRes.json()) as {
        ok: boolean;
        suggestionId: string;
        candidates: string[];
      };
      assert.equal(scanJson.ok, true);
      assert.equal(scanJson.candidates.length, 3);
      const sugId = scanJson.suggestionId;

      // 2. GET /api/ai/memory-suggestions で未処理 3 件を確認
      const listRes = await fetch(`${running.url}/api/ai/memory-suggestions`);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as {
        pendingCount: number;
        suggestions: Array<{ id: string; items: Array<{ text: string; saved: boolean; dismissed: boolean }> }>;
      };
      assert.equal(listJson.pendingCount, 3);

      // 3. 1 件目を編集付きで承認保存
      const appRes = await fetch(
        `${running.url}/api/ai/memory-suggestions/${encodeURIComponent(sugId)}/0/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "毎週金曜21:30に定例通話を行う" }),
        },
      );
      assert.equal(appRes.status, 200);
      const appJson = (await appRes.json()) as { ok: boolean; text: string };
      assert.equal(appJson.ok, true);
      assert.equal(appJson.text, "毎週金曜21:30に定例通話を行う");

      // 4. 2 件目を却下
      const disRes = await fetch(
        `${running.url}/api/ai/memory-suggestions/${encodeURIComponent(sugId)}/1/dismiss`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      assert.equal(disRes.status, 200);

      // 5. 残りの未処理 1 件をバッチ一括承認
      const bulkRes = await fetch(
        `${running.url}/api/ai/memory-suggestions/${encodeURIComponent(sugId)}/bulk`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve" }),
        },
      );
      assert.equal(bulkRes.status, 200);
      const bulkJson = (await bulkRes.json()) as { ok: boolean; count: number };
      assert.equal(bulkJson.ok, true);
      assert.equal(bulkJson.count, 1);

      // 6. GET /api/ai-settings で記憶メモに 2 件保存され未処理が 0 件になっていること
      const aiRes = await fetch(`${running.url}/api/ai-settings`);
      assert.equal(aiRes.status, 200);
      const aiJson = (await aiRes.json()) as {
        pendingMemorySuggestionCount: number;
        memories: Array<{ channelId: string; text: string }>;
      };
      assert.equal(aiJson.pendingMemorySuggestionCount, 0);
      const chMems = aiJson.memories.filter((m) => m.channelId === "ch-memsug-1");
      assert.ok(chMems.some((m) => m.text === "毎週金曜21:30に定例通話を行う"));
      assert.ok(chMems.some((m) => m.text === "次回イベントは土曜日開催"));
      assert.equal(
        chMems.some((m) => m.text === "雑談チャンネルのルールを更新する"),
        false,
      );
    } finally {
      resetPendingMemorySuggestionsForTests();
      await running.close();
    }
  });

  it("Bot 権限マトリクス診断（チャンネル別チェッカー）がテキスト・VC の権限不足と影響機能を検出し /api/overview へ返す", async () => {
    const textEval = evaluateChannelPermissions("text", {
      has: (flag) =>
        flag === PermissionFlagsBits.ViewChannel ||
        flag === PermissionFlagsBits.SendMessages,
    });
    assert.equal(textEval.checks.view, true);
    assert.equal(textEval.checks.send, true);
    assert.equal(textEval.checks.embed, false);
    assert.equal(textEval.checks.attach, false);
    assert.equal(textEval.checks.thread, false);
    assert.equal(textEval.checks.connect, null);
    assert.deepEqual(textEval.missing, ["Embed", "ファイル添付", "スレッド作成"]);

    const voiceEval = evaluateChannelPermissions("voice", {
      has: (flag) =>
        flag === PermissionFlagsBits.ViewChannel ||
        flag === PermissionFlagsBits.Connect ||
        flag === PermissionFlagsBits.Speak ||
        flag === PermissionFlagsBits.SendMessages,
    });
    assert.equal(voiceEval.checks.connect, true);
    assert.equal(voiceEval.checks.speak, true);
    assert.equal(voiceEval.checks.move, false);
    assert.equal(voiceEval.checks.embed, null);
    assert.deepEqual(voiceEval.missing, ["メンバー移動"]);

    const running = await startDashboardServer({
      port: 0,
      getClientStats: () => ({
        guilds: 1,
        pingMs: 12,
        guildNames: { "g-perm": "権限テスト鯖" },
        channelPermissionChecks: [
          {
            guildId: "g-perm",
            guildName: "権限テスト鯖",
            channelId: "ch-t1",
            channelName: "general",
            channelKind: "text",
            ...textEval,
          },
          {
            guildId: "g-perm",
            guildName: "権限テスト鯖",
            channelId: "ch-v1",
            channelName: "通話1",
            channelKind: "voice",
            ...voiceEval,
          },
        ],
      }),
    });
    try {
      const res = await fetch(`${running.url}/api/overview`);
      assert.equal(res.status, 200);
      const json = (await res.json()) as {
        channelPermissionChecks: Array<{
          channelId: string;
          channelKind: string;
          missing: string[];
        }>;
      };
      assert.equal(json.channelPermissionChecks.length, 2);
      assert.deepEqual(json.channelPermissionChecks[0].missing, [
        "Embed",
        "ファイル添付",
        "スレッド作成",
      ]);
      assert.deepEqual(json.channelPermissionChecks[1].missing, ["メンバー移動"]);
    } finally {
      await running.close();
    }
  });

  it("GET /api/live-tail と SSE activity ストリームで VC/IFTTT/コマンドイベントをリアルタイム取得できる", async () => {
    clearActivityFeedForTest();
    recordActivityEvent({
      kind: "command",
      guildName: "テスト鯖",
      userName: "Alice",
      summary: "/ogiri start を実行",
    });
    recordActivityEvent({
      kind: "vc",
      guildName: "テスト鯖",
      channelName: "通話1",
      userName: "Bob",
      summary: "VC 入室: #通話1",
    });
    recordActivityEvent({
      kind: "ifttt",
      guildName: "テスト鯖",
      summary: "IFTTT 発火: 「画像スレッド化」 (image_posted → create_thread)",
    });

    const running = await startDashboardServer({ port: 0 });
    try {
      const allRes = await fetch(`${running.url}/api/live-tail?limit=20`);
      assert.equal(allRes.status, 200);
      const allJson = (await allRes.json()) as {
        ok: boolean;
        events: Array<{ kind: string; summary: string }>;
      };
      assert.equal(allJson.ok, true);
      assert.equal(allJson.events.length, 3);

      const vcRes = await fetch(`${running.url}/api/live-tail?kind=vc`);
      assert.equal(vcRes.status, 200);
      const vcJson = (await vcRes.json()) as {
        events: Array<{ kind: string; summary: string }>;
      };
      assert.equal(vcJson.events.length, 1);
      assert.equal(vcJson.events[0].kind, "vc");

      // SSE でリアルタイム activity イベントが配信されること
      const ac = new AbortController();
      const sseRes = await fetch(`${running.url}/api/events`, {
        signal: ac.signal,
      });
      assert.equal(sseRes.status, 200);
      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();
      let received = "";
      const readLoop = (async () => {
        while (!received.includes("event: activity")) {
          const { value, done } = await reader.read();
          if (done) break;
          received += decoder.decode(value, { stream: true });
        }
      })();
      await new Promise((r) => setTimeout(r, 30));
      recordActivityEvent({
        kind: "ifttt",
        guildName: "テスト鯖",
        summary: "リアルタイム発火テスト",
      });
      await Promise.race([
        readLoop,
        new Promise((_, rej) =>
          setTimeout(() => rej(new Error("SSE activity timeout")), 2000),
        ),
      ]);
      ac.abort();
      assert.ok(received.includes("event: activity"));
      assert.ok(received.includes("リアルタイム発火テスト"));
    } finally {
      clearActivityFeedForTest();
      await running.close();
    }
  });

  it("外部 Webhook 転送ハブの登録・切替・削除・Slack/JSON 整形・HMAC 署名付き転送が動作する", async () => {
    resetCommunityExtrasForTests();
    const slackPayload = buildExternalWebhookPayload("slack", "monitor", {
      title: "新着テスト",
      message: "監視ターゲットが更新されました",
    });
    assert.ok(typeof slackPayload.text === "string");
    assert.ok(Array.isArray(slackPayload.blocks));

    const sig = signWebhookPayload("my-secret", '{"hello":"world"}');
    assert.ok(sig.startsWith("sha256="));

    const running = await startDashboardServer({ port: 0 });
    try {
      // 1. 不正 URL は 400
      const bad = await fetch(`${running.url}/api/ops/external-webhooks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "bad", url: "ftp://example.com" }),
      });
      assert.equal(bad.status, 400);

      // 2. 登録成功
      const addRes = await fetch(`${running.url}/api/ops/external-webhooks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "n8n 運用ハブ",
          url: "https://example.invalid/webhook/abc123456789",
          format: "generic",
          secret: "top-secret-key",
          events: ["anomaly", "budget", "monitor"],
        }),
      });
      assert.equal(addRes.status, 200);
      const addJson = (await addRes.json()) as {
        ok: boolean;
        webhook: { id: string; maskedUrl: string; secretConfigured: boolean };
      };
      assert.equal(addJson.ok, true);
      assert.equal(addJson.webhook.secretConfigured, true);
      assert.ok(!addJson.webhook.maskedUrl.includes("abc123456789"));
      const whId = addJson.webhook.id;

      // 3. dispatchExternalWebhookEvent で署名付き JSON が POST されること
      const captured: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
      const mockFetch = (async (url: string | URL, init?: RequestInit) => {
        captured.push({
          url: String(url),
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: String(init?.body ?? ""),
        });
        return new Response("ok", { status: 200 });
      }) as unknown as typeof fetch;

      const dispatched = await dispatchExternalWebhookEvent(
        "budget",
        { title: "予算 80%", message: "¥800 / ¥1,000" },
        { fetchFn: mockFetch },
      );
      assert.equal(dispatched.delivered, 1);
      assert.equal(captured.length, 1);
      assert.equal(captured[0].headers["X-Webhook-Event"], "budget");
      assert.equal(
        captured[0].headers["X-Webhook-Signature"],
        signWebhookPayload("top-secret-key", captured[0].body),
      );

      // 4. OFF にすると配信対象から外れる
      const offRes = await fetch(
        `${running.url}/api/ops/external-webhooks/${encodeURIComponent(whId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        },
      );
      assert.equal(offRes.status, 200);
      const skipped = await dispatchExternalWebhookEvent(
        "budget",
        { title: "予算 100%", message: "¥1,000 / ¥1,000" },
        { fetchFn: mockFetch },
      );
      assert.equal(skipped.attempted, 0);

      // 5. 削除
      const delRes = await fetch(
        `${running.url}/api/ops/external-webhooks/${encodeURIComponent(whId)}`,
        { method: "DELETE" },
      );
      assert.equal(delRes.status, 200);
    } finally {
      resetCommunityExtrasForTests();
      await running.close();
    }
  });
});
