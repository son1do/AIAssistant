import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMemberWrappedSvg,
  collectMemberWrappedData,
  generateMemberWrappedAsset,
} from "../src/discord/memberWrapped.js";

test("memberWrapped: データ集計・SVG 生成・エスケープ・フォールバック生成が動作する", async () => {
  const data = collectMemberWrappedData({
    guildId: "g-wrap-test",
    guildName: "Test <Guild> & Friends",
    userId: "u-wrap-1",
    displayName: "ソニド<Admin>",
    year: 2026,
  });
  assert.equal(data.year, 2026);
  assert.ok(data.rankBadge.length > 0);

  const svg = buildMemberWrappedSvg(data);
  assert.ok(svg.includes("2026 YEAR IN REVIEW"));
  assert.ok(svg.includes("Test &lt;Guild&gt; &amp; Friends"));
  assert.ok(svg.includes("ソニド&lt;Admin&gt;"));

  // ブラウザなしフォールバック（高速テスト）
  const fallback = await generateMemberWrappedAsset(data, { browserPath: null });
  assert.equal(fallback.isPng, false);
  assert.ok(fallback.fileName.endsWith(".svg"));
  assert.ok(fallback.buffer.length > 500);
});
