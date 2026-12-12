import assert from "node:assert/strict";
import test from "node:test";
import {
  processImageToDiscordAsset,
  readPngDimensions,
  sanitizeEmojiName,
} from "../src/discord/emojiStudio.js";
import { generateQrPngBuffer } from "../src/discord/qrCodeGenerator.js";

test("emojiStudio: 絵文字名サニタイズ＆128x128/320x320透過PNGリサイズが動作する", async () => {
  assert.equal(sanitizeEmojiName("My Cool Emoji!"), "my_cool_emoji");
  assert.equal(sanitizeEmojiName("  Shiba_01  "), "shiba_01");
  assert.ok(sanitizeEmojiName("あ").startsWith("emoji_"));

  // 実 PNG バッファ（QR 生成器を利用）を 128x128 絵文字 PNG へ変換
  const samplePng = generateQrPngBuffer("https://example.com");
  const emojiRes = await processImageToDiscordAsset(samplePng, {
    kind: "emoji",
    removeWhiteBg: true,
    roundCrop: true,
  });
  assert.equal(emojiRes.width, 128);
  assert.equal(emojiRes.height, 128);
  assert.ok(emojiRes.buffer.length <= 256 * 1024);
  assert.deepEqual(readPngDimensions(emojiRes.buffer), {
    width: 128,
    height: 128,
  });

  // 320x320 スタンプ PNG へ変換
  const stickerRes = await processImageToDiscordAsset(samplePng, {
    kind: "sticker",
    removeWhiteBg: false,
  });
  assert.equal(stickerRes.width, 320);
  assert.equal(stickerRes.height, 320);
  assert.ok(stickerRes.buffer.length <= 512 * 1024);
});
