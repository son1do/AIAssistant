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
  getMusicSnapshot,
  isSafePublicAudioUrl,
  isYouTubeUrl,
  moveMusicQueueItem,
  removeMusicQueueItem,
  resetMusicStatesForTests,
  setMusicLoopMode,
  setMusicVolume,
  skipMusicTrack,
  stopMusicPlayer,
  type MusicTrack,
} from "../src/discord/musicManager.js";
import {
  getGuildMusicPlaylists,
  resetCommunityExtrasForTests,
} from "../src/state.js";
import { startDashboardServer } from "../src/web/dashboard.js";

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

  it("Web DJ ブース: キュー並び替え・個別削除・プレイリスト保存/削除・音量APIが一貫動作する", async () => {
    resetMusicStatesForTests();
    resetCommunityExtrasForTests();
    const gid = "g-dj-api";

    // キュー操作単体テスト
    enqueueMusicTrack(gid, makeTrack("a", "Track A"));
    const st = getMusicGuildState(gid)!;
    st.current = makeTrack("a", "Track A");
    enqueueMusicTrack(gid, makeTrack("b", "Track B"));
    enqueueMusicTrack(gid, makeTrack("c", "Track C"));
    assert.equal(moveMusicQueueItem(gid, 1, 0), true);
    assert.equal(getMusicSnapshot(gid).queue[0]?.id, "c");
    assert.equal(removeMusicQueueItem(gid, 0)?.id, "c");
    assert.equal(getMusicSnapshot(gid).queue.length, 1);

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 10,
        guildNames: { [gid]: "DJ鯖" },
      }),
    });
    try {
      // 1. 音量 API (1〜100%)
      const volRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, action: "volume", volumePct: 12 }),
        },
      );
      assert.equal(volRes.status, 200);
      assert.equal(getMusicSnapshot(gid).volumePct, 12);

      // 2. ループ API
      const loopRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, action: "loop" }),
        },
      );
      assert.equal(loopRes.status, 200);
      assert.equal(getMusicSnapshot(gid).loopMode, "track");

      // 3. プレイリスト保存 -> スナップショット確認 -> 削除
      const plRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/playlists`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            name: "作業用BGM",
            queries: "YOASOBI アイドル\n米津玄師 Lemon",
          }),
        },
      );
      assert.equal(plRes.status, 200);
      const plJson = (await plRes.json()) as {
        ok: boolean;
        playlist: { id: string; queries: string[] };
      };
      assert.equal(plJson.playlist.queries.length, 2);
      assert.equal(getGuildMusicPlaylists(gid).length, 1);

      // 4. VC未接続時の再生・プレイリスト読込は 409
      const playRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/play`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, query: "Lemon" }),
        },
      );
      assert.equal(playRes.status, 409);

      const delRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/playlists/${encodeURIComponent(plJson.playlist.id)}`,
        { method: "DELETE" },
      );
      assert.equal(delRes.status, 200);
      assert.equal(getGuildMusicPlaylists(gid).length, 0);
    } finally {
      await running.close();
    }
  });
});
