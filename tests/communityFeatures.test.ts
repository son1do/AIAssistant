import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags, type VoiceState } from "discord.js";
import {
  buildEventIcsContent,
  buildEventV2Payload,
  buildGoogleCalendarUrl,
} from "../src/discord/eventManager.js";
import { buildOnboardingV2Payload } from "../src/discord/onboardingManager.js";
import { collectMonthlyRecapData } from "../src/discord/recapGenerator.js";
import {
  buildRecruitV2Payload,
  createRecruitEntry,
} from "../src/discord/recruitManager.js";
import {
  buildGuildVcStatsSummary,
  flushAllActiveVcSessions,
  formatVcDurationJp,
  formatVcMonthKey,
  formatVcStatsReportText,
  handleVcStatsVoiceStateUpdate,
  resetActiveVcRoomsForTests,
  syncActiveVcRoomsFromClient,
} from "../src/discord/vcStatsManager.js";
import {
  addKeptThread,
  findGuildRecruitTemplateByName,
  getGuildThreadKeeperConfig,
  isThreadKept,
  removeKeptThread,
  removeThreadAutoCloseRule,
  resetCommunityExtrasForTests,
  setChannelTranslateBridge,
  setThreadAutoCloseRule,
  upsertGuildRecruitTemplate,
} from "../src/state.js";
import { startDashboardServer } from "../src/web/dashboard.js";

describe("community & utility features (recruit VC/templates, VC stats, event calendar, onboarding, thread keeper, webhook translate)", () => {
  it("/recruit テンプレート保存・検索・V2パネルの専用VCボタンが正しく構築される", () => {
    resetCommunityExtrasForTests();
    upsertGuildRecruitTemplate({
      id: "rtpl_1",
      guildId: "g-comm-1",
      name: "apex",
      title: "Apex カジュアル",
      need: 2,
      note: "ランク帯不問",
      autoCreateVc: true,
      createdAt: Date.now(),
    });
    const found = findGuildRecruitTemplateByName("g-comm-1", "APEX");
    assert.ok(found);
    assert.equal(found?.title, "Apex カジュアル");
    assert.equal(found?.autoCreateVc, true);

    const entry = createRecruitEntry({
      guildId: "g-comm-1",
      channelId: "ch-1",
      title: found.title,
      need: found.need,
      hostId: "u-host",
      hostName: "Host",
      autoCreateVc: true,
    });
    const payload = buildRecruitV2Payload(entry);
    assert.equal(payload.flags, MessageFlags.IsComponentsV2);
    const json = JSON.stringify(payload.components[0].toJSON());
    assert.ok(json.includes("recruit:createvc:"));
    assert.ok(json.includes("専用VC"));
  });

  it("/event の Google カレンダー URL と .ics ファイルが RFC 5545 形式で生成される", () => {
    const ev = {
      id: "abcd1234",
      guildId: "g-comm-1",
      channelId: "ch-1",
      creatorId: "u-1",
      title: "週末スプラ大会",
      eventAt: Date.UTC(2026, 11, 20, 12, 0, 0),
      description: "楽しく遊ぼう！\nVC集合",
      rsvps: {},
      reminded24h: false,
      reminded1h: false,
      closed: false,
      createdAt: Date.now(),
    };
    const url = buildGoogleCalendarUrl(ev);
    assert.ok(url.startsWith("https://calendar.google.com/calendar/render?"));
    assert.ok(url.includes("20261220T120000Z%2F20261220T140000Z"));

    const ics = buildEventIcsContent(ev);
    assert.ok(ics.includes("BEGIN:VCALENDAR"));
    assert.ok(ics.includes("SUMMARY:週末スプラ大会"));
    assert.ok(ics.includes("DTSTART:20261220T120000Z"));
    assert.ok(ics.includes("DTEND:20261220T140000Z"));
    assert.ok(ics.includes("END:VCALENDAR"));

    const v2 = buildEventV2Payload(ev);
    const json = JSON.stringify(v2.components[0].toJSON());
    assert.ok(json.includes("calendar.google.com"));
    assert.ok(json.includes(`event_ics_${ev.id}`));
  });

  it("通話（VC）統計が個人通話時間・ペア同席時間・時間帯を集計し /recap へ統合される", async () => {
    resetCommunityExtrasForTests();
    resetActiveVcRoomsForTests();

    const t0 = Date.UTC(2026, 11, 10, 12, 0, 0); // 21:00 JST
    const makeState = (
      userId: string,
      name: string,
      channelId: string | null,
    ): VoiceState =>
      ({
        guild: { id: "g-vc-1" },
        channelId,
        member: {
          displayName: name,
          user: { id: userId, bot: false, username: name, displayName: name },
        },
      }) as unknown as VoiceState;

    // Alice 入室 -> 10分後 Bob 入室 -> さらに20分後 Bob 退出 -> さらに10分後 Alice 退出
    handleVcStatsVoiceStateUpdate(
      makeState("u-a", "Alice", null),
      makeState("u-a", "Alice", "vc-1"),
      t0,
    );
    handleVcStatsVoiceStateUpdate(
      makeState("u-b", "Bob", null),
      makeState("u-b", "Bob", "vc-1"),
      t0 + 10 * 60_000,
    );
    handleVcStatsVoiceStateUpdate(
      makeState("u-b", "Bob", "vc-1"),
      makeState("u-b", "Bob", null),
      t0 + 30 * 60_000,
    );
    handleVcStatsVoiceStateUpdate(
      makeState("u-a", "Alice", "vc-1"),
      makeState("u-a", "Alice", null),
      t0 + 40 * 60_000,
    );

    const month = formatVcMonthKey(new Date(t0));
    const summary = buildGuildVcStatsSummary("g-vc-1", month, t0 + 40 * 60_000);
    assert.equal(summary.topUsers[0]?.name, "Alice");
    assert.equal(summary.topUsers[0]?.seconds, 2400);
    assert.equal(summary.topUsers[1]?.name, "Bob");
    assert.equal(summary.topUsers[1]?.seconds, 1200);
    assert.equal(summary.topPairs.length, 1);
    assert.equal(summary.topPairs[0]?.seconds, 1200);
    // 2人同時参加でも VC がアクティブになった回数は 1 回（重複加算されない）
    assert.equal(summary.totalSeconds, 2400);
    assert.equal(summary.totalSessions, 1);

    // 全員退出後に再度入室→退出すると VC アクティブ回数が 2 回になる
    handleVcStatsVoiceStateUpdate(
      makeState("u-b", "Bob", null),
      makeState("u-b", "Bob", "vc-1"),
      t0 + 50 * 60_000,
    );
    handleVcStatsVoiceStateUpdate(
      makeState("u-b", "Bob", "vc-1"),
      makeState("u-b", "Bob", null),
      t0 + 55 * 60_000,
    );
    const summary2 = buildGuildVcStatsSummary("g-vc-1", month, t0 + 55 * 60_000);
    assert.equal(summary2.totalSessions, 2);

    assert.equal(formatVcDurationJp(3660), "1時間1分");
    assert.ok(formatVcStatsReportText(summary).includes("Alice"));

    // 起動時スキャン + 通話中リアルタイム集計 + 定期フラッシュ後の退出で二重計上されないこと
    resetCommunityExtrasForTests();
    resetActiveVcRoomsForTests();
    const fakeClient = {
      guilds: {
        cache: new Map([
          [
            "g-vc-live",
            {
              id: "g-vc-live",
              voiceStates: {
                cache: new Map([
                  [
                    "u-1",
                    {
                      id: "u-1",
                      channelId: "vc-live",
                      member: {
                        displayName: "Carol",
                        user: { id: "u-1", bot: false, displayName: "Carol", username: "carol" },
                      },
                    },
                  ],
                ]),
              },
              members: { cache: new Map() },
            },
          ],
        ]),
      },
    };
    const synced = syncActiveVcRoomsFromClient(fakeClient as never, t0);
    assert.equal(synced, 1);
    // 退出前（5分経過）でもリアルタイムに集計される
    const liveSnap = buildGuildVcStatsSummary("g-vc-live", month, t0 + 300_000);
    assert.equal(liveSnap.activeMemberCount, 1);
    assert.equal(liveSnap.topUsers[0]?.name, "Carol");
    assert.equal(liveSnap.topUsers[0]?.seconds, 300);
    assert.equal(liveSnap.totalSessions, 1);
    // 5分時点でフラッシュ -> さらに5分後に退出 -> 合計600秒・セッション数1回（二重計上なし）
    flushAllActiveVcSessions(t0 + 300_000);
    handleVcStatsVoiceStateUpdate(
      {
        id: "u-1",
        guild: { id: "g-vc-live" },
        channelId: "vc-live",
        member: { displayName: "Carol", user: { id: "u-1", bot: false } },
      } as unknown as VoiceState,
      {
        id: "u-1",
        guild: { id: "g-vc-live" },
        channelId: null,
        member: { displayName: "Carol", user: { id: "u-1", bot: false } },
      } as unknown as VoiceState,
      t0 + 600_000,
    );
    const afterLeave = buildGuildVcStatsSummary("g-vc-live", month, t0 + 600_000);
    assert.equal(afterLeave.activeMemberCount, 0);
    assert.equal(afterLeave.topUsers[0]?.seconds, 600);
    assert.equal(afterLeave.totalSessions, 1);

    // 以降の既存検証のため g-vc-1 のデータを再投入
    handleVcStatsVoiceStateUpdate(makeState("u-a", "Alice", null), makeState("u-a", "Alice", "vc-1"), t0);
    handleVcStatsVoiceStateUpdate(makeState("u-b", "Bob", null), makeState("u-b", "Bob", "vc-1"), t0 + 10 * 60_000);
    handleVcStatsVoiceStateUpdate(makeState("u-b", "Bob", "vc-1"), makeState("u-b", "Bob", null), t0 + 30 * 60_000);
    handleVcStatsVoiceStateUpdate(makeState("u-a", "Alice", "vc-1"), makeState("u-a", "Alice", null), t0 + 40 * 60_000);

    const recap = collectMonthlyRecapData("g-vc-1", month);
    // Alice(0-40分) と Bob(10-30分) の同時滞在は重複加算せず、実通話時間 40分 (2400秒)
    assert.equal(recap.vcStats?.totalSeconds, 2400);

    // ダッシュボード /api/community から vcStats が取得できること
    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 15,
        guildNames: { "g-vc-1": "VCテスト鯖" },
      }),
    });
    try {
      const res = await fetch(
        `${running.url}/api/community?guildId=g-vc-1&vcMonth=${encodeURIComponent(month)}`,
      );
      assert.equal(res.status, 200);
      const json = (await res.json()) as {
        vcStats: {
          month: string;
          totalSeconds: number;
          topUsers: Array<{ name: string; seconds: number }>;
          topPairs: Array<{ seconds: number }>;
          hourlySeconds: number[];
        };
      };
      assert.equal(json.vcStats.month, month);
      assert.equal(json.vcStats.totalSeconds, 2400);
      assert.equal(json.vcStats.topUsers[0]?.name, "Alice");
      assert.equal(json.vcStats.topPairs[0]?.seconds, 1200);
      assert.equal(json.vcStats.hourlySeconds.length, 24);
      assert.equal(json.vcStats.hourlySeconds[21], 2400);
    } finally {
      await running.close();
    }
  });

  it("オンボーディング V2 カード・スレッド保護設定・翻訳ブリッジ Webhook 設定が正しく動作する", () => {
    resetCommunityExtrasForTests();
    const onboard = buildOnboardingV2Payload({
      userId: "u-new",
      username: "新人さん",
      serverName: "テストサーバー",
      roles: [{ id: "r-1", name: "ゲーム好き" }],
    });
    assert.equal(onboard.flags, MessageFlags.IsComponentsV2);
    const json = JSON.stringify(onboard.components[0].toJSON());
    assert.ok(json.includes("onboard:intro:u-new"));
    assert.ok(json.includes("onboard:rules:u-new"));
    assert.ok(json.includes("onboard_roles:u-new"));

    // Thread keeper
    assert.equal(addKeptThread("g-tk-1", "th-1"), true);
    assert.equal(isThreadKept("g-tk-1", "th-1"), true);
    setThreadAutoCloseRule("g-tk-1", "ch-parent", 48);
    assert.equal(
      getGuildThreadKeeperConfig("g-tk-1").autoCloseChannelHours["ch-parent"],
      48,
    );
    assert.equal(removeKeptThread("g-tk-1", "th-1"), true);
    assert.equal(removeThreadAutoCloseRule("g-tk-1", "ch-parent"), true);

    // Translate bridge webhook flag
    const tb = setChannelTranslateBridge("ch-tb-1", "ja-en", true);
    assert.equal(tb.useWebhook, true);
  });
});
