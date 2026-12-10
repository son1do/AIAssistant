import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import { musicCommand } from "../src/commands/music.js";
import {
  buildMusicPanelV2Payload,
  buildMusicQueueText,
  cycleMusicLoopMode,
  enqueueMusicTrack,
  formatTrackDuration,
  getMusicGuildState,
  isSafePublicAudioUrl,
  isYouTubeUrl,
  resetMusicStatesForTests,
  setMusicLoopMode,
  setMusicVolume,
  skipMusicTrack,
  stopMusicPlayer,
  type MusicTrack,
} from "../src/discord/musicManager.js";

function makeTrack(id: string, title: string, sec = 30): MusicTrack {
  return {
    id,
    title,
    artist: "Test Artist",
    sourceLabel: "添付ファイル",
    requestedBy: "Alice",
    durationSec: sec,
    pcm: Buffer.alloc(48_000 * 4),
  };
}

describe("VC 音楽プレイヤー (/music)", () => {
  it("コマンド定義・URL安全性チェック・時間フォーマットが正しく動作する", () => {
    const json = musicCommand.data.toJSON();
    assert.equal(json.name, "music");
    for (const sub of ["play", "panel", "queue", "skip", "pause", "loop", "volume", "stop"]) {
      assert.ok(json.options?.some((o) => o.name === sub), `missing subcommand ${sub}`);
    }

    assert.equal(isYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), true);
    assert.equal(isYouTubeUrl("https://youtu.be/dQw4w9WgXcQ"), true);
    assert.equal(isYouTubeUrl("https://example.com/song.mp3"), false);

    assert.equal(isSafePublicAudioUrl("https://example.com/song.mp3"), true);
    assert.equal(isSafePublicAudioUrl("http://127.0.0.1:8080/a.mp3"), false);
    assert.equal(isSafePublicAudioUrl("http://192.168.1.10/a.mp3"), false);
    assert.equal(isSafePublicAudioUrl("file:///etc/passwd"), false);

    assert.equal(formatTrackDuration(0), "0:00");
    assert.equal(formatTrackDuration(125), "2:05");
  });

  it("キュー追加・ループ切替・音量調整・スキップ・停止・Components V2パネルが一貫動作する", () => {
    resetMusicStatesForTests();
    const gid = "g-music-1";

    const t1 = makeTrack("t1", "Song One", 180);
    const t2 = makeTrack("t2", "Song Two", 210);

    // 1曲目追加（VC未接続時は current がクリアされるため、直接状態検証前に設定確認）
    const enq1 = enqueueMusicTrack(gid, t1);
    assert.equal(enq1.startedImmediately, true);

    // VC 未接続状態でのテスト用に current をセットしてキュー操作を検証
    const st = getMusicGuildState(gid)!;
    st.current = t1;
    const enq2 = enqueueMusicTrack(gid, t2);
    assert.equal(enq2.startedImmediately, false);
    assert.equal(enq2.position, 1);

    assert.equal(setMusicLoopMode(gid, "queue"), "queue");
    assert.equal(cycleMusicLoopMode(gid), "off");
    assert.equal(cycleMusicLoopMode(gid), "track");

    assert.equal(setMusicVolume(gid, 150), 100);
    assert.equal(setMusicVolume(gid, 0), 1);
    assert.equal(setMusicVolume(gid, 3), 3);
    assert.equal(setMusicVolume(gid, 65), 65);

    const queueText = buildMusicQueueText(gid);
    assert.ok(queueText.includes("Song One"));
    assert.ok(queueText.includes("Song Two"));
    assert.ok(queueText.includes("65%"));

    const panel = buildMusicPanelV2Payload(gid);
    assert.equal(panel.flags, MessageFlags.IsComponentsV2);
    assert.equal(panel.components.length, 1);

    // スキップで t1 が返りキューが空になる
    const skipped = skipMusicTrack(gid);
    assert.equal(skipped?.id, "t1");

    // 停止で全クリア
    stopMusicPlayer(gid, false);
    assert.equal(getMusicGuildState(gid)?.current, null);
    assert.equal(getMusicGuildState(gid)?.queue.length, 0);
  });
});
