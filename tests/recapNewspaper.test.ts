import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMonthlyRecapNewspaperSvg,
  escapeXml,
  findHeadlessBrowserExecutable,
  generateRecapNewspaperAsset,
  NEWSPAPER_HEIGHT,
  NEWSPAPER_WIDTH,
  parseEditorialHeadlineAndBody,
  renderNewspaperSvgToPng,
  wrapTextLines,
} from "../src/discord/recapNewspaper.js";
import type { MonthlyRecapData } from "../src/discord/recapGenerator.js";
import { startDashboardServer } from "../src/web/dashboard.js";

function createSampleRecapData(): MonthlyRecapData {
  return {
    monthKey: "2026-12",
    totalRequests: 428,
    topFeatures: [
      { name: "/quiz", requests: 120 },
      { name: "/intro", requests: 95 },
      { name: "/ask", requests: 88 },
    ],
    topUsers: [
      { userId: "u1", name: "Alice", requests: 150 },
      { userId: "u2", name: "Bob", requests: 110 },
    ],
    monthlyQuoteCount: 4,
    topQuotes: [
      {
        id: "q1",
        guildId: "g-news",
        channelId: "ch1",
        messageId: "m1",
        authorId: "u1",
        authorName: "Alice",
        content: "今年いちばん笑った瞬間だった！<script>alert(1)</script>",
        stars: 9,
        savedAt: Date.UTC(2026, 11, 5),
      },
    ],
    quotesAreAllTimeFallback: false,
    vcStats: {
      guildId: "g-news",
      monthKey: "2026-12",
      totalSeconds: 7500,
      topUsers: [
        { userId: "u1", name: "Alice", seconds: 5400, sessions: 3 },
        { userId: "u2", name: "Bob", seconds: 4200, sessions: 2 },
      ],
      topPairs: [
        {
          userA: "u1",
          nameA: "Alice",
          userB: "u2",
          nameB: "Bob",
          seconds: 3600,
        },
      ],
      hourlySeconds: new Array(24).fill(0),
      peakHour: 22,
    },
    thanksTop: [
      {
        userId: "u2",
        userName: "Bob",
        count: 6,
        coinsReceived: 180,
      },
    ],
    totalThanks: 6,
  };
}

describe("月間ハイライト新聞 1 枚画像（SVG / PNG）書き出し", () => {
  it("見出しパース・折り返し・XMLエスケープ・SVGレイアウト生成が正しく動作する", () => {
    assert.equal(escapeXml(`<a & "b">`), "&lt;a &amp; &quot;b&quot;&gt;");

    const parsed = parseEditorialHeadlineAndBody(
      "**【見出し】笑顔あふれる12月号！**\n今月はクイズと通話が大盛り上がりでした。",
      "フォールバック",
    );
    assert.equal(parsed.headline, "笑顔あふれる12月号！");
    assert.ok(parsed.body.includes("クイズと通話"));

    const wrapped = wrapTextLines("あいうえおかきくけこさしすせそ", 10, 2);
    assert.equal(wrapped.length, 2);
    assert.ok(wrapped[1]?.endsWith("…"));

    const svg = buildMonthlyRecapNewspaperSvg({
      guildName: "テスト鯖 <Main>",
      monthLabel: "2026年12月号",
      data: createSampleRecapData(),
      editorial:
        "**【見出し】クイズと通話で過去最高の盛り上がり！**\n年末に向けてみんなで楽しく交流しました。",
      issuedAt: new Date(2026, 11, 11),
    });

    assert.ok(svg.startsWith("<?xml"));
    assert.ok(svg.includes(`width="${NEWSPAPER_WIDTH}"`));
    assert.ok(svg.includes(`height="${NEWSPAPER_HEIGHT}"`));
    assert.ok(svg.includes("テスト鯖 &lt;Main&gt; 新聞"));
    assert.ok(svg.includes("2026年12月号"));
    assert.ok(svg.includes("クイズと通話で過去最高の盛り上がり！"));
    assert.ok(svg.includes("/quiz"));
    assert.ok(svg.includes("Alice"));
    assert.ok(svg.includes("Bob"));
    // XSS 文字列がエスケープされていること
    assert.ok(!svg.includes("<script>"));
    assert.ok(svg.includes("&lt;script&gt;"));
  });

  it("ブラウザ不在指定時は例外を出さず null へ安全にフォールバックし、ブラウザあり環境では有効な PNG を生成できる", async () => {
    const svg = buildMonthlyRecapNewspaperSvg({
      guildName: "PNGテスト鯖",
      monthLabel: "2026年12月号",
      data: createSampleRecapData(),
      editorial: "【見出し】テスト見出し\nテスト本文です。",
    });

    const fallback = await renderNewspaperSvgToPng(svg, { browserPath: null });
    assert.equal(fallback, null);

    const browser = findHeadlessBrowserExecutable();
    if (browser) {
      const asset = await generateRecapNewspaperAsset({
        guildName: "PNGテスト鯖",
        monthLabel: "2026年12月号",
        data: createSampleRecapData(),
        editorial: "【見出し】テスト見出し\nテスト本文です。",
      });
      assert.equal(asset.filename, "recap-2026-12.png");
      assert.ok(asset.png instanceof Buffer);
      assert.ok(asset.png.length > 1000);
      // PNG マジックバイト検証
      assert.equal(asset.png[0], 0x89);
      assert.equal(asset.png[1], 0x50);
      assert.equal(asset.png[2], 0x4e);
      assert.equal(asset.png[3], 0x47);
    }
  });

  it("ダッシュボード API /api/guild-admin/recap/newspaper.svg が有効な SVG を返す", async () => {
    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 10,
        guildNames: { "g-news-api": "新聞API鯖" },
      }),
    });
    try {
      const badRes = await fetch(
        `${running.url}/api/guild-admin/recap/newspaper.svg?guildId=g-news-api&month=invalid`,
      );
      assert.equal(badRes.status, 400);

      const res = await fetch(
        `${running.url}/api/guild-admin/recap/newspaper.svg?guildId=g-news-api&month=2026-12&editorial=${encodeURIComponent("【見出し】カスタム見出し\nテスト記事")}`,
      );
      assert.equal(res.status, 200);
      assert.ok(res.headers.get("content-type")?.includes("image/svg+xml"));
      const text = await res.text();
      assert.ok(text.includes("新聞API鯖 新聞"));
      assert.ok(text.includes("カスタム見出し"));
    } finally {
      await running.close();
    }
  });
});
