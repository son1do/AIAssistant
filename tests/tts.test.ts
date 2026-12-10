import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeTtsText,
  parseWavToPcm,
  resamplePcmToDiscord48kStereo,
} from "../src/discord/ttsEngine.js";
import {
  getGuildTtsConfig,
  removeGuildTtsDictionaryWord,
  resetCommunityExtrasForTests,
  setGuildTtsDictionaryWord,
  updateGuildTtsConfig,
} from "../src/state.js";

function buildTestWav(
  samples: number[],
  sampleRate = 24_000,
  channels = 1,
): Buffer {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  samples.forEach((v, i) => {
    buf.writeInt16LE(v, 44 + i * 2);
  });
  return buf;
}

describe("TTS テキスト正規化・PCM変換・設定管理", () => {
  it("normalizeTtsText が URL・コードブロック・メンション・辞書・長文を適切に整形する", () => {
    const out = normalizeTtsText(
      "おはよう <@12345> https://example.com/test ```const a = 1;``` ||秘密|| <:emoji:999> 草超えて草生える www",
      {
        maxLength: 100,
        dictionary: {
          草: "わら",
          草超えて草生える: "くさこえてだいそうげん",
        },
        resolveUserName: (id) => (id === "12345" ? "タロウ" : undefined),
      },
    );
    assert.match(out, /おはよう/);
    assert.match(out, /タロウさん/);
    assert.match(out, /URL省略/);
    assert.match(out, /コード省略/);
    assert.match(out, /ネタバレ/);
    assert.doesNotMatch(out, /<:emoji:999>/);
    assert.match(out, /くさこえてだいそうげん/);
    assert.match(out, /わらわら/);
  });

  it("normalizeTtsText が maxLength 超過時に以下省略を付与する", () => {
    const out = normalizeTtsText("あ".repeat(60), { maxLength: 25 });
    assert.equal(out, `${"あ".repeat(25)}、以下省略`);
  });

  it("parseWavToPcm と resamplePcmToDiscord48kStereo が 24kHz mono を 48kHz stereo に変換できる", () => {
    const wav = buildTestWav([0, 1000, 2000, 3000], 24_000, 1);
    const parsed = parseWavToPcm(wav);
    assert.equal(parsed.sampleRate, 24_000);
    assert.equal(parsed.channels, 1);
    assert.equal(parsed.bitsPerSample, 16);
    assert.equal(parsed.pcm.length, 8);

    const stereo48k = resamplePcmToDiscord48kStereo(
      parsed.pcm,
      parsed.sampleRate,
      parsed.channels,
    );
    // 4 frames @ 24kHz -> 8 frames @ 48kHz, stereo 16-bit = 8 * 4 = 32 bytes
    assert.equal(stereo48k.length, 32);
    // 左右チャンネルが同一値であること
    assert.equal(stereo48k.readInt16LE(0), stereo48k.readInt16LE(2));
    assert.equal(stereo48k.readInt16LE(8), 1000);
    assert.equal(stereo48k.readInt16LE(10), 1000);
  });

  it("parseWavToPcm は不正なバッファでエラーを投げる", () => {
    assert.throws(() => parseWavToPcm(Buffer.from("not-a-wav")), /不正な WAV/);
  });

  it("サーバー別 TTS 設定と辞書を保存・クランプ・削除できる", () => {
    resetCommunityExtrasForTests();
    const gid = "guild-tts-1";
    const def = getGuildTtsConfig(gid);
    assert.equal(def.engine, "local");
    assert.equal(def.readJoinLeave, true);

    const updated = updateGuildTtsConfig(gid, {
      engine: "gemini",
      voice: "Puck",
      speed: 5.0, // クランプ → 2.0
      maxLength: 5, // クランプ → 20
      readAuthorName: true,
    });
    assert.equal(updated.engine, "gemini");
    assert.equal(updated.voice, "Puck");
    assert.equal(updated.speed, 2.0);
    assert.equal(updated.maxLength, 20);
    assert.equal(updated.readAuthorName, true);

    setGuildTtsDictionaryWord(gid, "GG", "グッドゲーム");
    assert.equal(getGuildTtsConfig(gid).dictionary.GG, "グッドゲーム");
    assert.equal(removeGuildTtsDictionaryWord(gid, "GG"), true);
    assert.equal(getGuildTtsConfig(gid).dictionary.GG, undefined);
  });
});
