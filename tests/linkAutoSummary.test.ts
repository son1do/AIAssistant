import assert from "node:assert/strict";
import test from "node:test";
import {
  assessUrlSafety,
  extractFirstHttpUrl,
  extractReadableHtmlSummarySource,
  parseLinkSummaryJson,
} from "../src/discord/linkAutoSummary.js";

test("linkAutoSummary: URL抽出・安全チェック・HTML本文抽出・3行要約JSONパースが動作する", () => {
  // 1. URL 抽出
  assert.equal(
    extractFirstHttpUrl("これ面白いよ https://example.com/article?id=1。見てみて"),
    "https://example.com/article?id=1",
  );
  assert.equal(extractFirstHttpUrl("URL なしテキスト"), null);

  // 2. 安全チェック
  const safe = assessUrlSafety("https://developer.mozilla.org/en-US/");
  assert.equal(safe.level, "safe");
  assert.equal(safe.allowFetch, true);

  const cautionHttp = assessUrlSafety("http://example.com/news");
  assert.equal(cautionHttp.level, "caution");
  assert.equal(cautionHttp.allowFetch, true);

  const cautionShort = assessUrlSafety("https://bit.ly/3xyz");
  assert.equal(cautionShort.level, "caution");

  const dangerLocal = assessUrlSafety("http://192.168.1.1/admin");
  assert.equal(dangerLocal.level, "danger");
  assert.equal(dangerLocal.allowFetch, false);

  const dangerPhish = assessUrlSafety("https://dlscord-gift.com/nitro");
  assert.equal(dangerPhish.level, "danger");
  assert.equal(dangerPhish.allowFetch, false);

  // 3. HTML 抽出
  const html = `<html><head><title>テスト記事</title><style>.a{color:red}</style></head><body><script>alert(1)</script><h1>見出し</h1><p>本文テストです。</p></body></html>`;
  const extracted = extractReadableHtmlSummarySource(html);
  assert.equal(extracted.title, "テスト記事");
  assert.ok(extracted.text.includes("本文テストです。"));
  assert.equal(extracted.text.includes("alert(1)"), false);

  // 4. 要約 JSON パース
  const parsed = parseLinkSummaryJson(
    '```json\n{"title":"要約タイトル","summaryLines":["1. 一行目","2. 二行目","3. 三行目"],"keyPoints":["重要A","重要B"]}\n```',
    "fallback",
    "web",
  );
  assert.ok(parsed);
  assert.equal(parsed.title, "要約タイトル");
  assert.equal(parsed.summaryLines.length, 3);
  assert.equal(parsed.keyPoints.length, 2);
});
