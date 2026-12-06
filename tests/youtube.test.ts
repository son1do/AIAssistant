import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  linkifyYouTubeTimestamps,
  parseYouTubeUrl,
  timestampToSeconds,
} from "../src/discord/youtube.js";

describe("youtube helpers", () => {
  it("各種 YouTube URL（watch / youtu.be / shorts / live）を正規化できる", () => {
    const expected = {
      videoId: "dQw4w9WgXcQ",
      canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    };

    assert.deepEqual(
      parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"),
      expected,
    );
    assert.deepEqual(
      parseYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?si=abcdef"),
      expected,
    );
    assert.deepEqual(
      parseYouTubeUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ"),
      expected,
    );
    assert.deepEqual(
      parseYouTubeUrl("https://m.youtube.com/live/dQw4w9WgXcQ"),
      expected,
    );

    assert.equal(parseYouTubeUrl("https://example.com/watch?v=dQw4w9WgXcQ"), null);
    assert.equal(parseYouTubeUrl("https://www.youtube.com/watch?v=short"), null);
    assert.equal(parseYouTubeUrl("not a url"), null);
  });

  it("タイムスタンプ文字列を秒数へ変換し、クリック可能なジャンプURLへ変換できる", () => {
    assert.equal(timestampToSeconds("02:15"), 135);
    assert.equal(timestampToSeconds("1:02:03"), 3723);
    assert.equal(timestampToSeconds("00:75"), null);

    const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const input = "- 01:30 導入の説明\n- 1:00:05 結論まとめ";
    const linked = linkifyYouTubeTimestamps(input, url);
    assert.equal(
      linked,
      "- [01:30](<https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s>) 導入の説明\n- [1:00:05](<https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3605s>) 結論まとめ",
    );
  });
});
