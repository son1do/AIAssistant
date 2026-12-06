import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRssChoices } from "../src/commands/rss.js";
import {
  discoverFeedUrlFromHtml,
  normalizeFeedInputUrl,
  parseRssOrAtomFeed,
} from "../src/discord/rssNotifier.js";
import {
  getChannelRssSubscriptions,
  removeRssSubscription,
  saveRssSubscription,
  type RssSubscriptionEntry,
} from "../src/state.js";

describe("rssNotifier", () => {
  it("URL 検証でローカル・プライベートアドレスを拒否し、HTML からフィード URL を自動検出できる", () => {
    assert.equal(normalizeFeedInputUrl("https://zenn.dev/feed"), "https://zenn.dev/feed");
    assert.equal(normalizeFeedInputUrl("http://localhost:3000/rss"), null);
    assert.equal(normalizeFeedInputUrl("http://127.0.0.1/feed"), null);
    assert.equal(normalizeFeedInputUrl("http://192.168.1.1/feed"), null);
    assert.equal(normalizeFeedInputUrl("ftp://example.com/rss"), null);

    const html = `<html><head>
      <link rel="alternate" type="application/rss+xml" title="RSS" href="/feed.xml">
    </head></html>`;
    assert.equal(
      discoverFeedUrlFromHtml(html, "https://example.com/blog/"),
      "https://example.com/feed.xml",
    );
  });

  it("RSS 2.0 (CDATA含む) と Atom フィードの両方を正しくパースできる", () => {
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title><![CDATA[Zenn トレンド & 新着]]></title>
  <item>
    <title><![CDATA[TypeScript 6.0 の新機能まとめ]]></title>
    <link>https://zenn.dev/articles/ts6</link>
    <guid>ts6-guid</guid>
    <description><![CDATA[<p>型推論がさらに強化されました。</p>]]></description>
    <pubDate>Mon, 07 Dec 2026 01:00:00 +0900</pubDate>
  </item>
</channel></rss>`;

    const rss = parseRssOrAtomFeed(rssXml);
    assert.equal(rss.feedTitle, "Zenn トレンド & 新着");
    assert.equal(rss.items.length, 1);
    assert.equal(rss.items[0].id, "ts6-guid");
    assert.equal(rss.items[0].title, "TypeScript 6.0 の新機能まとめ");
    assert.equal(rss.items[0].summary, "型推論がさらに強化されました。");

    const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Qiita 新着</title>
  <entry>
    <id>tag:qiita.com,2026:item-1</id>
    <title>Discord Bot 開発入門</title>
    <link rel="alternate" href="https://qiita.com/items/1"/>
    <summary>discord.js v14 の基本解説</summary>
    <published>2026-12-07T02:00:00Z</published>
  </entry>
</feed>`;

    const atom = parseRssOrAtomFeed(atomXml);
    assert.equal(atom.feedTitle, "Qiita 新着");
    assert.equal(atom.items.length, 1);
    assert.equal(atom.items[0].link, "https://qiita.com/items/1");
    assert.equal(atom.items[0].summary, "discord.js v14 の基本解説");
  });

  it("RSS 購読の永続化・削除とオートコンプリート候補構築が正しく動く", () => {
    const entry: RssSubscriptionEntry = {
      id: `__test_rss_${Date.now()}`,
      channelId: "__test_rss_ch__",
      feedUrl: "https://zenn.dev/feed",
      title: "Zenn トレンド",
      summarize: true,
      lastItemId: "item-1",
      createdAt: Date.now(),
    };
    try {
      saveRssSubscription(entry);
      const list = getChannelRssSubscriptions("__test_rss_ch__");
      assert.equal(list.some((s) => s.id === entry.id), true);

      const choices = buildRssChoices("Zenn", list);
      assert.equal(choices.some((c) => c.value === entry.id), true);

      assert.ok(removeRssSubscription(entry.id));
      assert.equal(
        getChannelRssSubscriptions("__test_rss_ch__").some((s) => s.id === entry.id),
        false,
      );
    } finally {
      removeRssSubscription(entry.id);
    }
  });
});
