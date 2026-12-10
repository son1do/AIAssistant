import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  Client,
  GuildMember,
  Message,
  MessageReaction,
  User,
  VoiceState,
} from "discord.js";
import {
  expandAutomationTemplate,
  formatJstDateAndTime,
  handleAutomationMessageCreate,
  handleAutomationReactionAdd,
  handleAutomationRoleUpdate,
  handleAutomationVoiceStateUpdate,
  pollScheduledAutomationRules,
  resetAutomationCooldownsForTests,
} from "../src/discord/automationRuleEngine.js";
import {
  clearGuildCoins,
  getAutomationRuleById,
  getGuildCoinUser,
  resetCommunityExtrasForTests,
  upsertAutomationRule,
} from "../src/state.js";
import { startDashboardServer } from "../src/web/dashboard.js";

describe("ノーコード自動化ルール（簡易 IFTTT）", () => {
  it("テンプレート展開・ロール付与告知・VC人数到達告知・画像自動スレッド作成が動作する", async () => {
    resetCommunityExtrasForTests();
    resetAutomationCooldownsForTests();

    assert.equal(
      expandAutomationTemplate("🎉 {user} に {role} ({count}人)", {
        user: "<@u1>",
        role: "VIP",
        count: 3,
      }),
      "🎉 <@u1> に VIP (3人)",
    );

    const sentLogs: Array<{ ch: string; text: string }> = [];
    const fakeGuild = {
      id: "g-ifttt-1",
      name: "テスト鯖",
      channels: {
        cache: new Map(),
        fetch: async (id: string) => ({
          isTextBased: () => true,
          send: async (text: string) => {
            sentLogs.push({ ch: id, text });
          },
        }),
      },
    };

    // 1. ロール付与 -> 告知
    upsertAutomationRule({
      id: "r-role",
      guildId: "g-ifttt-1",
      name: "VIPロール通知",
      enabled: true,
      triggerType: "role_added",
      triggerRoleId: "role-vip",
      actionType: "send_message",
      actionChannelId: "ch-announce",
      actionMessage: "🎉 {user} さんが {role} になりました！",
      cooldownSec: 60,
      hitCount: 0,
      createdAt: Date.now(),
    });

    const oldMember = {
      id: "u-1",
      roles: { cache: new Map() },
    } as unknown as GuildMember;
    const newMember = {
      id: "u-1",
      displayName: "Alice",
      user: { id: "u-1", bot: false, username: "alice" },
      guild: fakeGuild,
      roles: { cache: new Map([["role-vip", { id: "role-vip", name: "VIP" }]]) },
    } as unknown as GuildMember;

    const now = 1_700_000_000_000;
    const roleHits = await handleAutomationRoleUpdate(oldMember, newMember, now);
    assert.equal(roleHits, 1);
    assert.equal(sentLogs[0]?.ch, "ch-announce");
    assert.ok(sentLogs[0]?.text.includes("VIP"));
    assert.equal(getAutomationRuleById("r-role")?.hitCount, 1);
    // クールダウン中は再発火しない
    assert.equal(await handleAutomationRoleUpdate(oldMember, newMember, now + 5_000), 0);

    // 2. VC 3人集合 -> 募集告知
    upsertAutomationRule({
      id: "r-vc",
      guildId: "g-ifttt-1",
      name: "VC3人募集",
      enabled: true,
      triggerType: "vc_threshold",
      triggerCount: 3,
      actionType: "send_message",
      actionChannelId: "ch-recruit",
      actionMessage: "🎙️ {channel} に {count}人 集合！",
      cooldownSec: 120,
      hitCount: 0,
      createdAt: Date.now(),
    });
    const fakeVc = {
      isVoiceBased: () => true,
      members: {
        filter: (fn: (m: { user: { bot: boolean } }) => boolean) => {
          const list = [
            { user: { bot: false } },
            { user: { bot: false } },
            { user: { bot: false } },
          ].filter(fn);
          return { size: list.length };
        },
      },
    };
    const vcHits = await handleAutomationVoiceStateUpdate(
      { guild: fakeGuild, channelId: null } as unknown as VoiceState,
      {
        id: "u-3",
        guild: fakeGuild,
        channelId: "vc-1",
        channel: fakeVc,
        member: { displayName: "Carol", user: { bot: false } },
      } as unknown as VoiceState,
      now,
    );
    assert.equal(vcHits, 1);
    assert.equal(sentLogs[1]?.ch, "ch-recruit");
    assert.ok(sentLogs[1]?.text.includes("3人"));

    // 3. 画像投稿 -> 自動スレッド作成
    upsertAutomationRule({
      id: "r-img",
      guildId: "g-ifttt-1",
      name: "画像スレッド",
      enabled: true,
      triggerType: "image_posted",
      triggerChannelId: "ch-art",
      actionType: "create_thread",
      actionThreadName: "🖼️ {userName}の作品",
      actionMessage: "感想はこちらへ！",
      cooldownSec: 10,
      hitCount: 0,
      createdAt: Date.now(),
    });
    let createdThreadName = "";
    let threadIntro = "";
    const fakeMsg = {
      guildId: "g-ifttt-1",
      guild: fakeGuild,
      channelId: "ch-art",
      content: "描きました",
      system: false,
      hasThread: false,
      author: { id: "u-1", bot: false, displayName: "Alice", username: "alice" },
      member: { displayName: "Alice" },
      attachments: new Map([["a1", { contentType: "image/png", name: "art.png" }]]),
      startThread: async ({ name }: { name: string }) => {
        createdThreadName = name;
        return {
          send: async (txt: string) => {
            threadIntro = txt;
          },
        };
      },
    } as unknown as Message;
    const msgHits = await handleAutomationMessageCreate(fakeMsg, now);
    assert.equal(msgHits, 1);
    assert.equal(createdThreadName, "🖼️ Aliceの作品");
    assert.equal(threadIntro, "感想はこちらへ！");
  });

  it("ダッシュボード API で自動化ルールの作成・一覧・ON/OFF・削除が一貫動作する", async () => {
    resetCommunityExtrasForTests();
    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 12,
        guildNames: { "g-ifttt-api": "API鯖" },
      }),
    });
    try {
      const createRes = await fetch(`${running.url}/api/guild-admin/automation-rules`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId: "g-ifttt-api",
          name: "画像自動スレッド",
          triggerType: "image_posted",
          triggerChannelId: "ch-art",
          actionType: "create_thread",
          actionThreadName: "{userName}の投稿",
          cooldownSec: 30,
        }),
      });
      assert.equal(createRes.status, 200);
      const created = (await createRes.json()) as { ok: boolean; rule: { id: string } };
      assert.equal(created.ok, true);

      const listRes = await fetch(`${running.url}/api/guild-admin`);
      const listJson = (await listRes.json()) as { automationRules: Array<{ id: string; enabled: boolean }> };
      assert.ok(listJson.automationRules.some((r) => r.id === created.rule.id && r.enabled));

      const toggleRes = await fetch(`${running.url}/api/guild-admin/automation-rules/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: created.rule.id, enabled: false }),
      });
      assert.equal(toggleRes.status, 200);
      assert.equal(getAutomationRuleById(created.rule.id)?.enabled, false);

      const delRes = await fetch(
        `${running.url}/api/guild-admin/automation-rules/${encodeURIComponent(created.rule.id)}`,
        { method: "DELETE" },
      );
      assert.equal(delRes.status, 200);
      assert.equal(getAutomationRuleById(created.rule.id), undefined);

      // schedule_time の不正時刻は 400 で拒否される
      const badScheduleRes = await fetch(
        `${running.url}/api/guild-admin/automation-rules`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: "g-ifttt-api",
            name: "不正時刻ルール",
            triggerType: "schedule_time",
            triggerTimeJst: "25:99",
            actionType: "send_message",
            actionChannelId: "ch-daily",
            actionMessage: "おはよう",
          }),
        },
      );
      assert.equal(badScheduleRes.status, 400);

      // schedule_time の正常登録
      const okScheduleRes = await fetch(
        `${running.url}/api/guild-admin/automation-rules`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: "g-ifttt-api",
            name: "毎日09:00告知",
            triggerType: "schedule_time",
            triggerTimeJst: "09:00",
            actionType: "send_message",
            actionChannelId: "ch-daily",
            actionMessage: "☀️ {date} おはようございます！",
          }),
        },
      );
      assert.equal(okScheduleRes.status, 200);
      const okScheduleJson = (await okScheduleRes.json()) as {
        ok: boolean;
        rule: { triggerTimeJst?: string };
      };
      assert.equal(okScheduleJson.ok, true);
      assert.equal(okScheduleJson.rule.triggerTimeJst, "09:00");
    } finally {
      await running.close();
    }
  });

  it("リアクション件数到達でコイン付与・DM送信・ロール剥奪が動作し、定時実行は同日二重実行されない", async () => {
    resetCommunityExtrasForTests();
    resetAutomationCooldownsForTests();
    clearGuildCoins("g-ifttt-ext");

    const dmLogs: string[] = [];
    const removedRoles: string[] = [];
    const sentLogs: Array<{ ch: string; text: string }> = [];

    const fakeGuild = {
      id: "g-ifttt-ext",
      name: "拡張テスト鯖",
      channels: {
        cache: new Map(),
        fetch: async (id: string) => ({
          isTextBased: () => true,
          send: async (text: string) => {
            sentLogs.push({ ch: id, text });
          },
        }),
      },
    };

    // 1. ⭐リアクション3件 -> コイン付与 +50C
    upsertAutomationRule({
      id: "r-react-coins",
      guildId: "g-ifttt-ext",
      name: "スター3件コイン",
      enabled: true,
      triggerType: "reaction_count",
      triggerEmoji: "⭐",
      triggerCount: 3,
      actionType: "grant_coins",
      actionCoins: 50,
      actionChannelId: "ch-log",
      actionMessage: "🪙 {user} さんに {coins}C を付与しました！",
      cooldownSec: 60,
      hitCount: 0,
      createdAt: Date.now(),
    });

    // 2. ⭐リアクション3件 -> DM送信
    upsertAutomationRule({
      id: "r-react-dm",
      guildId: "g-ifttt-ext",
      name: "スター3件DM",
      enabled: true,
      triggerType: "reaction_count",
      triggerEmoji: "⭐",
      triggerCount: 3,
      actionType: "send_dm",
      actionMessage: "⭐ {guild} で {count} 件のリアクションがつきました！",
      cooldownSec: 60,
      hitCount: 0,
      createdAt: Date.now(),
    });

    // 3. ⭐リアクション3件 -> ロール剥奪
    upsertAutomationRule({
      id: "r-react-unrole",
      guildId: "g-ifttt-ext",
      name: "スター3件ロール剥奪",
      enabled: true,
      triggerType: "reaction_count",
      triggerEmoji: "⭐",
      triggerCount: 3,
      actionType: "remove_role",
      actionRoleId: "role-trial",
      cooldownSec: 60,
      hitCount: 0,
      createdAt: Date.now(),
    });

    const fakeAuthor = {
      id: "u-author",
      bot: false,
      displayName: "Bob",
      username: "bob",
      send: async (txt: string) => {
        dmLogs.push(txt);
      },
    };
    const fakeMember = {
      id: "u-author",
      displayName: "Bob",
      roles: {
        cache: new Map([["role-trial", { id: "role-trial", name: "体験中" }]]),
        remove: async (roleId: string) => {
          removedRoles.push(roleId);
        },
      },
    };
    const fakeReaction = {
      partial: false,
      count: 3,
      emoji: { name: "⭐" },
      message: {
        id: "m-1",
        partial: false,
        guildId: "g-ifttt-ext",
        guild: fakeGuild,
        channelId: "ch-general",
        author: fakeAuthor,
        member: fakeMember,
      },
    } as unknown as MessageReaction;
    const reactor = { id: "u-reactor", bot: false } as unknown as User;

    const now = Date.UTC(2026, 11, 11, 0, 0, 0); // JST 2026-12-11 09:00
    assert.deepEqual(formatJstDateAndTime(now), {
      dateJst: "2026-12-11",
      timeJst: "09:00",
    });

    const reactHits = await handleAutomationReactionAdd(fakeReaction, reactor, now);
    assert.equal(reactHits, 3);
    assert.equal(getGuildCoinUser("g-ifttt-ext", "u-author")?.balance, 50);
    assert.equal(sentLogs.length, 1);
    assert.ok(sentLogs[0]?.text.includes("50C"));
    assert.equal(dmLogs.length, 1);
    assert.ok(dmLogs[0]?.includes("3 件"));
    assert.deepEqual(removedRoles, ["role-trial"]);

    // 4. schedule_time（毎日 JST 09:00）-> 告知送信 & 同日二重実行防止
    upsertAutomationRule({
      id: "r-sched",
      guildId: "g-ifttt-ext",
      name: "朝9時告知",
      enabled: true,
      triggerType: "schedule_time",
      triggerTimeJst: "09:00",
      actionType: "send_message",
      actionChannelId: "ch-daily",
      actionMessage: "☀️ {date} の定時お知らせ！",
      cooldownSec: 0,
      hitCount: 0,
      createdAt: Date.now(),
    });

    const fakeClient = {
      guilds: {
        cache: new Map([["g-ifttt-ext", fakeGuild]]),
        fetch: async () => fakeGuild,
      },
    } as unknown as Client;

    const firstPoll = await pollScheduledAutomationRules(fakeClient, now);
    assert.equal(firstPoll, 1);
    assert.equal(sentLogs[1]?.ch, "ch-daily");
    assert.ok(sentLogs[1]?.text.includes("2026-12-11"));
    assert.equal(getAutomationRuleById("r-sched")?.lastRunDateJst, "2026-12-11");

    // 同日同じ時刻の2回目ポーリングは二重実行されない
    const secondPoll = await pollScheduledAutomationRules(fakeClient, now + 10_000);
    assert.equal(secondPoll, 0);

    // 翌日の 09:00 なら再実行される
    const nextDay = now + 24 * 60 * 60 * 1000;
    const thirdPoll = await pollScheduledAutomationRules(fakeClient, nextDay);
    assert.equal(thirdPoll, 1);
    assert.equal(getAutomationRuleById("r-sched")?.lastRunDateJst, "2026-12-12");
  });
});
