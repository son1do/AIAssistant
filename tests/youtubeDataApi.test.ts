import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchYouTubeChannelFeed,
  parseYouTubeDataApiPlaylistItems,
  toYouTubeUploadsPlaylistId,
} from "../src/discord/watchNotifier.js";

test("youtubeDataApi: UC→UU 変換・Data API 優先取得・エラー時 Atom フォールバックが動作する", async () => {
  assert.equal(
    toYouTubeUploadsPlaylistId("UCz6vnIbgiqFT9xUcD6Bp65Q"),
    "UUz6vnIbgiqFT9xUcD6Bp65Q",
  );
  assert.equal(toYouTubeUploadsPlaylistId("invalid"), null);

  const sampleApiJson = JSON.stringify({
    items: [
      {
        snippet: {
          title: "新作動画タイトル",
          channelTitle: "テストチャンネル",
          publishedAt: "2026-12-12T05:00:00Z",
          resourceId: { videoId: "abc12345678" },
          thumbnails: {
            high: { url: "https://i.ytimg.com/vi/abc12345678/hqdefault.jpg" },
          },
        },
      },
    ],
  });

  const parsed = parseYouTubeDataApiPlaylistItems(sampleApiJson);
  assert.equal(parsed.channelTitle, "テストチャンネル");
  assert.equal(parsed.latest?.videoId, "abc12345678");
  assert.equal(parsed.latest?.title, "新作動画タイトル");

  // 1. API キーあり → Data API v3 (playlistItems) が優先使用される
  const requestedUrls: string[] = [];
  const resApi = await fetchYouTubeChannelFeed(
    "UCz6vnIbgiqFT9xUcD6Bp65Q",
    async (url) => {
      requestedUrls.push(url);
      return sampleApiJson;
    },
    "TEST_API_KEY",
  );
  assert.equal(resApi.source, "data_api");
  assert.equal(resApi.latest?.videoId, "abc12345678");
  assert.ok(
    requestedUrls[0].includes("googleapis.com/youtube/v3/playlistItems"),
  );
  assert.ok(requestedUrls[0].includes("playlistId=UUz6vnIbgiqFT9xUcD6Bp65Q"));

  // 2. Data API エラー時は Atom Feed (videos.xml) へ自動フォールバック
  const sampleAtom = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
    <title>フォールバックCH</title>
    <entry>
      <yt:videoId>fallback999</yt:videoId>
      <title>フォールバック動画</title>
      <link rel="alternate" href="https://www.youtube.com/watch?v=fallback999"/>
      <author><name>フォールバックCH</name></author>
    </entry>
  </feed>`;
  const resFallback = await fetchYouTubeChannelFeed(
    "UCz6vnIbgiqFT9xUcD6Bp65Q",
    async (url) => {
      const host = new URL(url).hostname;
      if (host === "googleapis.com" || host.endsWith(".googleapis.com")) {
        throw new Error("HTTP 403 quotaExceeded");
      }
      return sampleAtom;
    },
    "TEST_API_KEY",
  );
  assert.equal(resFallback.source, "atom");
  assert.equal(resFallback.latest?.videoId, "fallback999");

  // 3. API キー未設定時は従来通り Atom Feed を使用
  const resNoKey = await fetchYouTubeChannelFeed(
    "UCz6vnIbgiqFT9xUcD6Bp65Q",
    async () => sampleAtom,
    null,
  );
  assert.equal(resNoKey.source, "atom");
  assert.equal(resNoKey.latest?.videoId, "fallback999");
});
