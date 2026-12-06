import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAudioAttachment, resolveInlineMimeType } from "../src/utils.js";

describe("audio attachment detection", () => {
  it("ボイスメッセージや主要音声拡張子・MIMEタイプを正しく判定＆正規化できる", () => {
    assert.equal(
      resolveInlineMimeType({
        name: "voice-message.ogg",
        contentType: "audio/ogg; codecs=opus",
      }),
      "audio/ogg",
    );
    assert.equal(
      isAudioAttachment({
        name: "voice-message.ogg",
        contentType: "audio/ogg; codecs=opus",
      }),
      true,
    );

    assert.equal(
      resolveInlineMimeType({ name: "memo.mp3", contentType: "audio/mp3" }),
      "audio/mpeg",
    );
    assert.equal(
      resolveInlineMimeType({ name: "record.wav", contentType: "audio/x-wav" }),
      "audio/wav",
    );
    assert.equal(
      resolveInlineMimeType({ name: "meeting.m4a", contentType: null }),
      "audio/mp4",
    );
    assert.equal(
      isAudioAttachment({ name: "meeting.m4a", contentType: null }),
      true,
    );
  });

  it("画像やテキストファイルは音声として誤判定しない", () => {
    assert.equal(
      isAudioAttachment({ name: "photo.png", contentType: "image/png" }),
      false,
    );
    assert.equal(
      isAudioAttachment({ name: "notes.txt", contentType: "text/plain" }),
      false,
    );
    assert.equal(
      resolveInlineMimeType({ name: "doc.pdf", contentType: "application/pdf" }),
      "application/pdf",
    );
  });
});
