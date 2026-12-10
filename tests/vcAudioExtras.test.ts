import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import { anisonCommand } from "../src/commands/anison.js";
import { introCommand } from "../src/commands/intro.js";
import { pomodoroCommand } from "../src/commands/pomodoro.js";
import { sfxCommand } from "../src/commands/sfx.js";
import {
  decodeAudioBufferToDiscordPcm,
  isWavBuffer,
  trimAndFadePcm,
} from "../src/discord/audioDecoder.js";
import {
  buildIntroBoardEmbed,
  buildIntroButtons,
  type IntroSession,
} from "../src/discord/introGame.js";
import {
  advancePomodoroPhase,
  buildPomodoroPanelV2Payload,
  clearAllPomodoroSessionsForTests,
  getPomodoroSession,
  stopPomodoroSession,
  togglePomodoroPause,
  type PomodoroSession,
} from "../src/discord/pomodoroManager.js";
import {
  buildVcJinglePcm,
  disableUserVcJingle,
  equipUserVcJingle,
  FREE_JINGLE_SFX_IDS,
  isFreeJingleSfx,
  JINGLE_MAX_SECONDS,
  PREMIUM_JINGLE_PRICE,
  resetVcJingleCooldownsForTests,
} from "../src/discord/vcJingleManager.js";
import {
  addGuildCoins,
  clearGuildCoins,
  getGuildCoinUser,
  getGuildUserVcJingle,
  resetCommunityExtrasForTests,
} from "../src/state.js";

function createTestWavBuffer(sampleRate = 48_000, frames = 4800): Buffer {
  const channels = 2;
  const bitsPerSample = 16;
  const dataSize = frames * channels * (bitsPerSample / 8);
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
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < frames; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000);
    buf.writeInt16LE(val, 44 + i * 4);
    buf.writeInt16LE(val, 44 + i * 4 + 2);
  }
  return buf;
}

describe("VC オーディオ拡張（イントロVC再生・ポモドーロ・個人入室ジングル）", () => {
  it("audioDecoder: WAVデコード・トリミング＆フェードアウトが正しく動作する", async () => {
    const wav = createTestWavBuffer(48_000, 4800);
    assert.equal(isWavBuffer(wav), true);

    const pcm = await decodeAudioBufferToDiscordPcm(wav, "wav");
    assert.ok(pcm instanceof Buffer);
    assert.equal(pcm.length, 4800 * 4);

    const longPcm = Buffer.alloc(48_000 * 4 * 3); // 3秒
    longPcm.fill(0x20);
    const trimmed = trimAndFadePcm(longPcm, 1.0, 50);
    assert.equal(trimmed.length, 48_000 * 4);
    // 末尾フレームがフェードアウトで小さくなっている
    assert.ok(Math.abs(trimmed.readInt16LE(trimmed.length - 4)) < 500);
  });

  it("/intro・/anison の vc オプションと VC モード UI（リプレイボタン含む）が構築される", () => {
    const introJson = introCommand.data.toJSON();
    const introStart = introJson.options?.find((o) => o.name === "start") as
      | { options?: Array<{ name: string }> }
      | undefined;
    assert.ok(introStart?.options?.some((o) => o.name === "vc"));

    const anisonJson = anisonCommand.data.toJSON();
    const anisonStart = anisonJson.options?.find((o) => o.name === "start") as
      | { options?: Array<{ name: string }> }
      | undefined;
    assert.ok(anisonStart?.options?.some((o) => o.name === "vc"));

    const fakeSession = {
      guildId: "g-vc-intro",
      channelId: "ch-1",
      hostId: "u-1",
      genre: "jpop",
      difficulty: "normal",
      era: "all",
      durationSec: 45,
      round: 1,
      previousSongs: [],
      totalScores: new Map(),
      question: {
        candidate: {
          songTitle: "テスト曲",
          artist: "テスト歌手",
          trivia: "",
          distractors: [],
        },
        audioBuffer: Buffer.alloc(10),
        previewUrl: "",
        artworkUrl: "",
      },
      choices: [
        { songTitle: "曲A", artist: "歌手A" },
        { songTitle: "曲B", artist: "歌手B" },
        { songTitle: "曲C", artist: "歌手C" },
        { songTitle: "曲D", artist: "歌手D" },
      ],
      correctIndex: 0,
      answers: new Map(),
      endUnix: Math.floor(Date.now() / 1000) + 45,
      phase: "answering",
      busy: false,
      vcMode: true,
      vcChannelId: "vc-999",
    } as unknown as IntroSession;

    const embed = buildIntroBoardEmbed(fakeSession);
    assert.ok(embed.data.description?.includes("VC 直接再生モード"));
    assert.ok(embed.data.description?.includes("<#vc-999>"));

    const rows = buildIntroButtons(fakeSession, false);
    const row2Ids = rows[1]?.components.map((c) => {
      const json = c.toJSON() as { custom_id?: string };
      return json.custom_id;
    });
    assert.ok(row2Ids?.includes("intro_replay"));
  });

  it("/pomodoro のコマンド定義・Components V2 パネル・一時停止/フェーズ進行が正しく動作する", async () => {
    clearAllPomodoroSessionsForTests();
    const pomoJson = pomodoroCommand.data.toJSON();
    assert.equal(pomoJson.name, "pomodoro");
    assert.ok(pomoJson.options?.some((o) => o.name === "start"));
    assert.ok(pomoJson.options?.some((o) => o.name === "status"));
    assert.ok(pomoJson.options?.some((o) => o.name === "stop"));

    const session: PomodoroSession = {
      guildId: "g-pomo-1",
      voiceChannelId: "vc-1",
      textChannelId: "ch-1",
      hostId: "u-1",
      workMinutes: 25,
      breakMinutes: 5,
      totalCycles: 2,
      currentCycle: 1,
      phase: "work",
      paused: false,
      remainingMs: 25 * 60_000,
      phaseEndsAt: Date.now() + 25 * 60_000,
      ambientPreset: "lofi",
      volumePct: 30,
    };

    const payload = buildPomodoroPanelV2Payload(session);
    assert.equal(payload.flags, MessageFlags.IsComponentsV2);
    assert.equal(payload.components.length, 1);

    // 未登録状態での toggle / advance / stop は安全に null/false
    assert.equal(getPomodoroSession("g-pomo-1"), null);
    assert.equal(togglePomodoroPause("g-pomo-1"), null);
    assert.equal(await advancePomodoroPhase("g-pomo-1"), null);
    assert.equal(stopPomodoroSession("g-pomo-1"), false);
  });

  it("個人専用 VC 入室ジングル: 無料設定・コイン不足拒否・プレミアム解放・無効化・1秒PCM生成が動作する", () => {
    resetCommunityExtrasForTests();
    resetVcJingleCooldownsForTests();
    const gid = "g-jingle-1";
    const uid = "u-jingle-1";
    clearGuildCoins(gid);

    const sfxJson = sfxCommand.data.toJSON();
    assert.ok(sfxJson.options?.some((o) => o.name === "jingle"));

    assert.equal(isFreeJingleSfx(FREE_JINGLE_SFX_IDS[0]), true);
    assert.equal(isFreeJingleSfx("fanfare"), false);

    // 無料ジングルはコイン0でも設定できる
    const freeRes = equipUserVcJingle({
      guildId: gid,
      userId: uid,
      userName: "Alice",
      sfxId: "bell",
    });
    assert.equal(freeRes.ok, true);
    assert.equal(freeRes.unlockedNow, false);
    assert.equal(getGuildUserVcJingle(gid, uid)?.sfxId, "bell");

    // コイン不足だとプレミアム解放は拒否される
    const failRes = equipUserVcJingle({
      guildId: gid,
      userId: uid,
      userName: "Alice",
      sfxId: "fanfare",
    });
    assert.equal(failRes.ok, false);
    assert.ok(failRes.error?.includes(String(PREMIUM_JINGLE_PRICE)));

    // コイン付与後は 300C 消費して永久解放＆設定
    addGuildCoins(gid, uid, "Alice", 500);
    const unlockRes = equipUserVcJingle({
      guildId: gid,
      userId: uid,
      userName: "Alice",
      sfxId: "fanfare",
    });
    assert.equal(unlockRes.ok, true);
    assert.equal(unlockRes.unlockedNow, true);
    assert.equal(unlockRes.cost, PREMIUM_JINGLE_PRICE);
    assert.equal(unlockRes.balanceAfter, 200);
    assert.equal(getGuildCoinUser(gid, uid)?.balance, 200);

    // 同じプレミアム音を再度設定してもコインは再消費されない
    const reEquip = equipUserVcJingle({
      guildId: gid,
      userId: uid,
      userName: "Alice",
      sfxId: "fanfare",
    });
    assert.equal(reEquip.ok, true);
    assert.equal(reEquip.unlockedNow, false);
    assert.equal(getGuildCoinUser(gid, uid)?.balance, 200);

    // 無効化
    assert.equal(disableUserVcJingle(gid, uid), true);
    assert.equal(getGuildUserVcJingle(gid, uid)?.enabled, false);

    // 1.2秒以内にトリミングされた PCM が生成される
    const jinglePcm = buildVcJinglePcm("fanfare");
    assert.ok(jinglePcm.length > 0);
    assert.ok(jinglePcm.length <= Math.ceil(JINGLE_MAX_SECONDS * 48_000 * 4));
  });
});
