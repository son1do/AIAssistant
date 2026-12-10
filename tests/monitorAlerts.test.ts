import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { monitorCommand } from "../src/commands/monitor.js";
import {
  matchesWatchKeywords,
  normalizeBlueskyHandle,
  parseWatchKeywords,
} from "../src/discord/blueskyWatcher.js";
import {
  computeLineDiffSummary,
  computeTextSha256,
  evaluateWebDiffChange,
  extractVisibleTextFromHtml,
  validateMonitorWebUrl,
} from "../src/discord/webDiffWatcher.js";
import {
  getAllBlueskyWatches,
  getAllWebDiffWatches,
  removeBlueskyWatch,
  removeWebDiffWatch,
  resetCommunityExtrasForTests,
  upsertBlueskyWatch,
  upsertWebDiffWatch,
  type WebDiffWatchEntry,
} from "../src/state.js";

describe("Bluesky 監視 ＆ Web ページ差分監視 (/monitor bluesky / webdiff)", () => {
  it("normalizeBlueskyHandle がハンドル・@付き・プロフィールURL・DID を正規化できる", () => {
    assert.equal(normalizeBlueskyHandle("@Bsky.App"), "bsky.app");
    assert.equal(
      normalizeBlueskyHandle("https://bsky.app/profile/alice.bsky.social?tab=posts"),
      "alice.bsky.social",
    );
    assert.equal(normalizeBlueskyHandle("did:plc:abcdef123456"), "did:plc:abcdef123456");
    assert.equal(normalizeBlueskyHandle("invalid handle!!"), null);
  });

  it("parseWatchKeywords と matchesWatchKeywords が日本語・英語キーワードを判定できる", () => {
    const kws = parseWatchKeywords("チケット, 在庫あり、Sale\n在庫あり");
    assert.deepEqual(kws, ["チケット", "在庫あり", "Sale"]);
    assert.deepEqual(
      matchesWatchKeywords("明日からサマーSALEのチケット発売！", kws),
      ["チケット", "Sale"],
    );
  });

  it("validateMonitorWebUrl が公開 URL を許可し、ローカル・プライベート IP を拒否する", () => {
    assert.ok(validateMonitorWebUrl("https://example.com/tickets"));
    assert.equal(validateMonitorWebUrl("http://localhost:3456/"), null);
    assert.equal(validateMonitorWebUrl("http://127.0.0.1/admin"), null);
    assert.equal(validateMonitorWebUrl("http://192.168.1.10/"), null);
    assert.equal(validateMonitorWebUrl("http://100.64.0.1/"), null);
    assert.equal(validateMonitorWebUrl("file:///etc/passwd"), null);
  });

  it("HTML 抽出・行差分・Web 差分判定（本文変更＆キーワード出現）が正しく動作する", () => {
    const html1 =
      "<html><head><style>body{color:red}</style></head><body><h1>公式ショップ</h1><p>現在売り切れです</p><script>console.log(1)</script></body></html>";
    const html2 =
      "<html><body><h1>公式ショップ</h1><p>在庫あり！販売開始しました</p></body></html>";
    const t1 = extractVisibleTextFromHtml(html1);
    const t2 = extractVisibleTextFromHtml(html2);
    assert.ok(!t1.includes("console.log"));
    assert.ok(t1.includes("現在売り切れです"));

    const diff = computeLineDiffSummary(t1, t2);
    assert.ok(diff.added.some((l) => l.includes("在庫あり")));
    assert.ok(diff.removed.some((l) => l.includes("売り切れ")));

    const baseEntry: WebDiffWatchEntry = {
      id: "wd-1",
      channelId: "ch-1",
      userId: "u-1",
      url: "https://example.com/shop",
      label: "公式ショップ",
      keywords: ["在庫あり", "販売開始"],
      lastHash: computeTextSha256(t1),
      lastSnippet: t1,
      lastMatchedKeywords: [],
      createdAt: Date.now(),
    };

    const kwRes = evaluateWebDiffChange(baseEntry, t2);
    assert.equal(kwRes.changed, true);
    assert.equal(kwRes.reason, "keyword_appeared");
    assert.deepEqual(kwRes.newlyMatchedKeywords, ["在庫あり", "販売開始"]);

    // すでに一致済みの状態なら再通知しない
    const sameAgain = evaluateWebDiffChange(
      { ...baseEntry, lastMatchedKeywords: ["在庫あり", "販売開始"], lastHash: kwRes.nextHash },
      t2,
    );
    assert.equal(sameAgain.changed, false);

    // キーワード未指定モードではハッシュ差分で検知
    const fullDiffRes = evaluateWebDiffChange({ ...baseEntry, keywords: [] }, t2);
    assert.equal(fullDiffRes.changed, true);
    assert.equal(fullDiffRes.reason, "content_changed");
  });

  it("状態保存と /monitor コマンドへの bluesky / webdiff 統合が正しく動作する", () => {
    resetCommunityExtrasForTests();
    upsertBlueskyWatch({
      id: "bs-1",
      channelId: "ch-1",
      userId: "u-1",
      handle: "bsky.app",
      keywords: ["速報"],
      excludeReposts: true,
      seenPostUris: ["at://did:plc:1/app.bsky.feed.post/1"],
      createdAt: Date.now(),
    });
    upsertWebDiffWatch({
      id: "wd-1",
      channelId: "ch-1",
      userId: "u-1",
      url: "https://example.com/",
      label: "公式",
      keywords: [],
      createdAt: Date.now(),
    });
    assert.equal(getAllBlueskyWatches().length, 1);
    assert.equal(getAllWebDiffWatches().length, 1);
    assert.equal(removeBlueskyWatch("bs-1"), true);
    assert.equal(removeWebDiffWatch("wd-1"), true);

    const json = monitorCommand.data.toJSON() as { options?: Array<{ name: string }> };
    const names = (json.options ?? []).map((o) => o.name);
    assert.ok(names.includes("bluesky"));
    assert.ok(names.includes("webdiff"));
  });
});
