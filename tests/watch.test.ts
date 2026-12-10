import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildWatchChoices, watchCommand } from "../src/commands/watch.js";
import {
  checkSingleWatchSubscription,
  extractYouTubeChannelIdFromHtml,
  isYouTubeLiveHtml,
  isYouTubeShortsLink,
  isYouTubeShortVideo,
  parseTwitchLiveHtml,
  parseWatchInput,
  parseYouTubeAtomFeed,
  resetWatchDedupCacheForTests,
} from "../src/discord/watchNotifier.js";
import {
  getChannelWatchSubscriptions,
  removeWatchSubscription,
  saveWatchSubscription,
  type WatchSubscription,
} from "../src/state.js";

describe("watchNotifier", () => {
  it("YouTube / Twitch の入力（URL・@ハンドル・ID・ユーザー名）を正しくパースできる", () => {
    assert.deepEqual(
      parseWatchInput("youtube", "UC1234567890123456789012"),
      { normalized: "UC1234567890123456789012", kind: "channel_id" },
    );
    assert.deepEqual(parseWatchInput("youtube", "@ExampleChannel"), {
      normalized: "@ExampleChannel",
      kind: "handle",
    });
    assert.deepEqual(
      parseWatchInput(
        "youtube",
        "https://www.youtube.com/channel/UC1234567890123456789012",
      ),
      { normalized: "UC1234567890123456789012", kind: "channel_id" },
    );
    assert.deepEqual(
      parseWatchInput("youtube", "https://www.youtube.com/@ExampleChannel"),
      { normalized: "@ExampleChannel", kind: "handle" },
    );
    assert.equal(parseWatchInput("youtube", "https://example.com/foo"), null);

    assert.deepEqual(parseWatchInput("twitch", "https://www.twitch.tv/Shaka"), {
      normalized: "shaka",
      kind: "twitch_login",
    });
    assert.deepEqual(parseWatchInput("twitch", "fps_shaka"), {
      normalized: "fps_shaka",
      kind: "twitch_login",
    });
    assert.equal(parseWatchInput("twitch", "a"), null);
  });

  it("YouTube ページ HTML から別チャンネルの channelId に誤爆せず本人の UC ID を抽出できる", () => {
    const htmlWithOtherChannelFirst = `<html><head>
      <script>var nav = {"channelId":"UCaaaaaaaaaaaaaaaaaaaaaa"};</script>
      <link rel="canonical" href="https://www.youtube.com/channel/UCbbbbbbbbbbbbbbbbbbbbbb">
    </head><body></body></html>`;
    assert.equal(
      extractYouTubeChannelIdFromHtml(htmlWithOtherChannelFirst),
      "UCbbbbbbbbbbbbbbbbbbbbbb",
    );

    const htmlWithRssAndMeta = `<html><head>
      <script>var featured = {"channelId":"UCaaaaaaaaaaaaaaaaaaaaaa"};</script>
      <link rel="alternate" type="application/rss+xml" title="RSS" href="https://www.youtube.com/feeds/videos.xml?channel_id=UCcccccccccccccccccccccc">
    </head></html>`;
    assert.equal(
      extractYouTubeChannelIdFromHtml(htmlWithRssAndMeta),
      "UCcccccccccccccccccccccc",
    );

    const htmlWithMetadataRenderer = `<html><body>
      {"channelId":"UCaaaaaaaaaaaaaaaaaaaaaa"}
      "channelMetadataRenderer":{"title":"本人","externalId":"UCdddddddddddddddddddddd"}
    </body></html>`;
    assert.equal(
      extractYouTubeChannelIdFromHtml(htmlWithMetadataRenderer),
      "UCdddddddddddddddddddddd",
    );

    // 汎用 channelId しか含まない場合は誤登録を防ぐため null を返す
    const htmlOnlyGenericChannelId = `<html><body>{"channelId":"UCaaaaaaaaaaaaaaaaaaaaaa"}</body></html>`;
    assert.equal(extractYouTubeChannelIdFromHtml(htmlOnlyGenericChannelId), null);
  });

  it("YouTube Atom フィード XML から最新動画の情報を抽出できる", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <title>テストチャンネル &amp; 公式</title>
  <entry>
    <yt:videoId>dQw4w9WgXcQ</yt:videoId>
    <title>新作ゲーム実況 #1 &lt;生配信&gt;</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"/>
    <author><name>テストチャンネル &amp; 公式</name></author>
    <published>2026-12-07T01:00:00+00:00</published>
  </entry>
</feed>`;

    const parsed = parseYouTubeAtomFeed(xml);
    assert.equal(parsed.channelTitle, "テストチャンネル & 公式");
    assert.equal(parsed.latest?.videoId, "dQw4w9WgXcQ");
    assert.equal(parsed.latest?.title, "新作ゲーム実況 #1 <生配信>");
    assert.equal(
      parsed.latest?.thumbnailUrl,
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    );
  });

  it("Twitch HTML からライブ配信中／オフライン状態を正しく判定できる", () => {
    const liveHtml = `<html><head><meta property="og:title" content="SHAKA - Twitch"><meta name="description" content="深夜ランクマッチ！"></head><body>{"isLiveBroadcast":true}</body></html>`;
    const live = parseTwitchLiveHtml(liveHtml, "shaka");
    assert.equal(live.isLive, true);
    assert.equal(live.displayName, "SHAKA");
    assert.equal(live.title, "深夜ランクマッチ！");

    const offlineHtml = `<html><head><meta property="og:title" content="SHAKA - Twitch"></head><body>offline</body></html>`;
    const offline = parseTwitchLiveHtml(offlineHtml, "shaka");
    assert.equal(offline.isLive, false);
  });

  it("監視登録の永続化・削除とオートコンプリート候補構築が正しく動く", () => {
    const entry: WatchSubscription = {
      id: "__test_watch_01__",
      channelId: "__test_watch_ch__",
      platform: "youtube",
      targetId: "UC1234567890123456789012",
      displayName: "推しチャンネル",
      url: "https://www.youtube.com/channel/UC1234567890123456789012",
      lastItemId: "dQw4w9WgXcQ",
      createdAt: 1_700_000_000_000,
    };

    try {
      saveWatchSubscription(entry);
      const list = getChannelWatchSubscriptions("__test_watch_ch__");
      assert.equal(list.length, 1);

      const choices = buildWatchChoices("推し", list);
      assert.equal(choices.length, 1);
      assert.equal(choices[0].value, "__test_watch_01__");

      const removed = removeWatchSubscription("__test_watch_01__");
      assert.equal(removed?.id, "__test_watch_01__");
      assert.equal(getChannelWatchSubscriptions("__test_watch_ch__").length, 0);
    } finally {
      removeWatchSubscription("__test_watch_01__");
    }
  });

  it("YouTube Shorts の URL・HEAD ステータス判定と includeShorts 設定による通知制御が正しく動く", async () => {
    assert.equal(
      isYouTubeShortsLink("https://www.youtube.com/shorts/abc123XYZ00"),
      true,
    );
    assert.equal(
      isYouTubeShortsLink("https://www.youtube.com/watch?v=abc123XYZ00"),
      false,
    );

    // HEAD 200 -> Shorts、HEAD 303 -> 通常動画
    const shortRes = await isYouTubeShortVideo(
      "abc123XYZ00",
      "https://www.youtube.com/watch?v=abc123XYZ00",
      (async () => ({ status: 200 }) as Response) as typeof fetch,
    );
    assert.equal(shortRes, true);

    const normalRes = await isYouTubeShortVideo(
      "abc123XYZ00",
      "https://www.youtube.com/watch?v=abc123XYZ00",
      (async () => ({ status: 303 }) as Response) as typeof fetch,
    );
    assert.equal(normalRes, false);

    // /watch add に include_shorts オプションが存在する
    const json = watchCommand.data.toJSON() as {
      options?: Array<{ name: string; options?: Array<{ name: string }> }>;
    };
    const addSub = json.options?.find((o) => o.name === "add");
    assert.ok(addSub?.options?.some((o) => o.name === "include_shorts"));
    assert.ok(addSub?.options?.some((o) => o.name === "include_live"));

    // checkSingleWatchSubscription の通知スキップ & 許可を検証
    const shortsFeedXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <title>テストチャンネル</title>
  <entry>
    <yt:videoId>SHORT_ID_01</yt:videoId>
    <title>ショート動画テスト #shorts</title>
    <link rel="alternate" href="https://www.youtube.com/shorts/SHORT_ID_01"/>
    <author><name>テストチャンネル</name></author>
    <published>2026-12-08T00:00:00+00:00</published>
  </entry>
</feed>`;

    const subId = "__test_watch_shorts_01__";
    const chId = "__test_watch_shorts_ch__";
    let sentCount = 0;
    const mockClient = {
      channels: {
        fetch: async () => ({
          isTextBased: () => true,
          send: async () => {
            sentCount++;
          },
        }),
      },
    } as unknown as Parameters<typeof checkSingleWatchSubscription>[0];

    try {
      const subNoShorts: WatchSubscription = {
        id: subId,
        channelId: chId,
        platform: "youtube",
        targetId: "UC1234567890123456789012",
        displayName: "テストチャンネル",
        url: "https://www.youtube.com/channel/UC1234567890123456789012",
        lastItemId: "OLD_VIDEO_00",
        includeShorts: false,
        createdAt: 1_700_000_000_000,
      };
      saveWatchSubscription(subNoShorts);

      // includeShorts: false -> Shorts はスキップされ lastItemId のみ進む
      const skipped = await checkSingleWatchSubscription(mockClient, subNoShorts, {
        fetchText: async () => shortsFeedXml,
        isShortVideo: async () => true,
      });
      assert.equal(skipped.notified, false);
      assert.equal(sentCount, 0);
      assert.equal(
        getChannelWatchSubscriptions(chId)[0]?.lastItemId,
        "SHORT_ID_01",
      );

      // includeShorts: true -> Shorts でも通知される
      const subWithShorts: WatchSubscription = {
        ...subNoShorts,
        lastItemId: "OLD_VIDEO_00",
        includeShorts: true,
      };
      saveWatchSubscription(subWithShorts);
      const allowed = await checkSingleWatchSubscription(mockClient, subWithShorts, {
        fetchText: async () => shortsFeedXml,
        isShortVideo: async () => true,
      });
      assert.equal(allowed.notified, true);
      assert.equal(sentCount, 1);

      // YouTube ライブ配信 HTML 判定 & includeLive === false によるスキップ検証
      assert.equal(isYouTubeLiveHtml('{"isLiveContent":true}'), true);
      assert.equal(isYouTubeLiveHtml('{"liveBroadcastDetails":{"isLiveNow":true}}'), true);
      assert.equal(isYouTubeLiveHtml('{"isLiveContent":false}'), false);

      const liveFeedXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <title>テストチャンネル</title>
  <entry>
    <yt:videoId>LIVE_ID_01</yt:videoId>
    <title>雑談ライブ配信</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=LIVE_ID_01"/>
    <author><name>テストチャンネル</name></author>
    <published>2026-12-08T01:00:00+00:00</published>
  </entry>
</feed>`;
      const subNoLive: WatchSubscription = {
        ...subNoShorts,
        lastItemId: "OLD_VIDEO_00",
        includeShorts: true,
        includeLive: false,
      };
      saveWatchSubscription(subNoLive);
      const liveSkipped = await checkSingleWatchSubscription(mockClient, subNoLive, {
        fetchText: async () => liveFeedXml,
        isLiveVideo: async () => true,
      });
      assert.equal(liveSkipped.notified, false);
      assert.match(liveSkipped.detail, /配信のためスキップ/);
      assert.equal(sentCount, 1);
      assert.equal(
        getChannelWatchSubscriptions(chId)[0]?.lastItemId,
        "LIVE_ID_01",
      );
    } finally {
      removeWatchSubscription(subId);
    }
  });

  it("YouTube Atom Feed の順序揺れや同一チャンネル重複登録でも同じ動画が複数回投稿されない", async () => {
    resetWatchDedupCacheForTests();
    const chId = `test-watch-dedup-${Date.now()}`;
    const subId1 = `wsub-dedup-1-${Date.now()}`;
    const subId2 = `wsub-dedup-2-${Date.now()}`;
    let sentCount = 0;

    const mockClient = {
      channels: {
        fetch: async () => ({
          isTextBased: () => true,
          send: async () => {
            sentCount += 1;
          },
        }),
      },
    } as unknown as Client;

    const makeFeed = (ids: string[]) =>
      `<feed><title>テストch</title>${ids
        .map(
          (id) =>
            `<entry><yt:videoId>${id}</yt:videoId><title>動画 ${id}</title><link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/><author><name>テストch</name></author></entry>`,
        )
        .join("")}</feed>`;

    try {
      const sub1: WatchSubscription = {
        id: subId1,
        channelId: chId,
        platform: "youtube",
        targetId: "UC1234567890123456789012",
        displayName: "テストch",
        url: "https://www.youtube.com/channel/UC1234567890123456789012",
        lastItemId: "OLD_0",
        seenItemIds: ["OLD_0"],
        createdAt: Date.now(),
      };
      saveWatchSubscription(sub1);

      // 1回目: 新着 VID_A 検知 → 通知 1 回
      const r1 = await checkSingleWatchSubscription(
        mockClient,
        getChannelWatchSubscriptions(chId).find((s) => s.id === subId1)!,
        { fetchText: async () => makeFeed(["VID_A", "OLD_0"]) },
      );
      assert.equal(r1.notified, true);
      assert.equal(sentCount, 1);

      // 2回目: フィード先頭が過去動画 OLD_0 へ揺れる → seenItemIds に含まれるため通知しない
      const r2 = await checkSingleWatchSubscription(
        mockClient,
        getChannelWatchSubscriptions(chId).find((s) => s.id === subId1)!,
        { fetchText: async () => makeFeed(["OLD_0", "VID_A"]) },
      );
      assert.equal(r2.notified, false);
      assert.equal(sentCount, 1);

      // 3回目: 再び VID_A が先頭に戻っても再通知しない
      const r3 = await checkSingleWatchSubscription(
        mockClient,
        getChannelWatchSubscriptions(chId).find((s) => s.id === subId1)!,
        { fetchText: async () => makeFeed(["VID_A", "OLD_0"]) },
      );
      assert.equal(r3.notified, false);
      assert.equal(sentCount, 1);

      // 同一チャンネルに別IDで重複登録された購読から同じ VID_A が来ても抑止
      const sub2: WatchSubscription = {
        ...sub1,
        id: subId2,
        lastItemId: "OLD_0",
        seenItemIds: ["OLD_0"],
      };
      saveWatchSubscription(sub2);
      const r4 = await checkSingleWatchSubscription(mockClient, sub2, {
        fetchText: async () => makeFeed(["VID_A", "OLD_0"]),
      });
      assert.equal(r4.notified, false);
      assert.equal(sentCount, 1);
    } finally {
      removeWatchSubscription(subId1);
      removeWatchSubscription(subId2);
    }
  });
});
