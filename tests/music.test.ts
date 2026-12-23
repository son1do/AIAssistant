import assert from "node:assert/strict";
import { describe, it } from "node:test";
import vm from "node:vm";
import { MessageFlags } from "discord.js";
import { musicCommand } from "../src/commands/music.js";
import {
  buildMusicPanelV2Payload,
  buildMusicQueueText,
  buildYtDlpAttemptProfiles,
  buildYtDlpCookieArgs,
  computePcmSpectrumData,
  computePcmWaveformBars,
  createTrackFromUploadedBuffer,
  cycleMusicLoopMode,
  emitDjReaction,
  enqueueMusicTrack,
  formatTrackDuration,
  getDjListenerCount,
  getEffectiveMusicVolumePct,
  getFfmpegAudioFilterForEffect,
  getMusicGuildState,
  getMusicSnapshot,
  handleVoiceSpeakingChange,
  hydrateTrackPcmFromDisk,
  isAppleMusicPlaylistUrl,
  isSafePublicAudioUrl,
  isSpotifyPlaylistUrl,
  isSupportedExternalPlaylistUrl,
  isYouTubePlaylistUrl,
  isYouTubeUrl,
  moveMusicQueueItem,
  offloadTrackPcmToDisk,
  parseAppleMusicHtml,
  parseSpotifyEmbedHtml,
  pickVibrantAccentFromRgb24,
  removeMusicQueueItem,
  resetMusicStatesForTests,
  setMusicAutoDuck,
  setMusicLoopMode,
  setMusicVolume,
  shouldRetryYtDlpError,
  shouldTriggerYtDlpSelfUpdate,
  skipMusicTrack,
  stopMusicPlayer,
  subscribeDjEvents,
  touchDjListener,
  type MusicTrack,
} from "../src/discord/musicManager.js";
import {
  getGuildMusicPlaylists,
  resetCommunityExtrasForTests,
} from "../src/state.js";
import {
  parseAiDjResponseJson,
  parseAiUpNextJson,
  parseTrackTriviaJson,
} from "../src/gemini/features.js";
import {
  buildLyricsSearchLinks,
  cleanTrackQueryForLyrics,
  fetchTrackLyrics,
  resetLyricsCacheForTests,
  stripLrcTimestamps,
} from "../src/discord/lyricsManager.js";
import { musicVolumePctToGain } from "../src/discord/ttsManager.js";
import { resolveDjRequestedBy } from "../src/web/dashboard/djShare.js";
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
    for (const sub of ["join", "play", "panel", "queue", "skip", "pause", "loop", "volume", "stop"]) {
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

    // yt-dlp 403 フォールバックプロファイル＆Cookie 引数検証
    const profiles = buildYtDlpAttemptProfiles();
    assert.equal(profiles.length, 3);
    assert.ok(profiles[1].extraArgs.includes("--force-ipv4"));
    assert.ok(
      profiles[1].extraArgs.some((a) => a.includes("player_client=android")),
    );
    assert.equal(
      shouldRetryYtDlpError("ERROR: unable to download video data: HTTP Error 403: Forbidden"),
      true,
    );
    assert.equal(
      shouldRetryYtDlpError("ERROR: Private video. Sign in if you've been granted access"),
      false,
    );
    assert.deepEqual(
      buildYtDlpCookieArgs({ YT_DLP_COOKIES_FROM_BROWSER: "edge" }),
      ["--cookies-from-browser", "edge"],
    );
    assert.deepEqual(buildYtDlpCookieArgs({}), []);

    // yt-dlp 連続失敗時の自動アップデート発動・クールダウン判定
    const t0 = 10_000_000;
    assert.equal(shouldTriggerYtDlpSelfUpdate(1, 0, t0), false);
    assert.equal(shouldTriggerYtDlpSelfUpdate(2, 0, t0), true);
    assert.equal(shouldTriggerYtDlpSelfUpdate(3, t0, t0 + 60_000), false);
    assert.equal(
      shouldTriggerYtDlpSelfUpdate(2, t0, t0 + 6 * 60 * 60 * 1000 + 1),
      true,
    );

    // ピッチ（キー）変更 ±6 半音の ffmpeg フィルタ生成検証
    assert.equal(getFfmpegAudioFilterForEffect("normal", undefined, false, 0), null);
    const pitchUp = getFfmpegAudioFilterForEffect("normal", undefined, false, 3);
    assert.ok(pitchUp && pitchUp.includes("asetrate=") && pitchUp.includes("atempo="));
    const pitchClampHigh = getFfmpegAudioFilterForEffect("normal", undefined, false, 99);
    const pitchMax = getFfmpegAudioFilterForEffect("normal", undefined, false, 6);
    assert.equal(pitchClampHigh, pitchMax);

    // Spotify / Apple Music プレイリスト URL 判定＆HTML パース検証
    assert.equal(
      isSpotifyPlaylistUrl("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"),
      true,
    );
    assert.equal(
      isSpotifyPlaylistUrl("https://open.spotify.com/intl-ja/album/1A2B3C4D5E"),
      true,
    );
    assert.equal(isSpotifyPlaylistUrl("https://open.spotify.com/track/12345"), false);
    assert.equal(
      isAppleMusicPlaylistUrl("https://music.apple.com/jp/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb"),
      true,
    );
    assert.equal(
      isAppleMusicPlaylistUrl("https://music.apple.com/jp/album/sample/123456789"),
      true,
    );
    assert.equal(isAppleMusicPlaylistUrl("https://example.com/playlist/1"), false);
    assert.equal(
      isSupportedExternalPlaylistUrl("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"),
      true,
    );

    const spHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        pageProps: {
          state: {
            data: {
              entity: {
                name: "Night Drive",
                trackList: [
                  { title: "夜に駆ける", subtitle: "YOASOBI", duration: 261000 },
                  { title: "Lemon", subtitle: "米津玄師", duration: 256000 },
                ],
              },
            },
          },
        },
      },
    })}</script>`;
    const spParsed = parseSpotifyEmbedHtml(spHtml, 20);
    assert.equal(spParsed.playlistTitle, "Night Drive");
    assert.equal(spParsed.entries.length, 2);
    assert.equal(spParsed.entries[0].url, "夜に駆ける YOASOBI");
    assert.equal(spParsed.entries[0].durationSec, 261);

    const amHtml = `<script type="application/ld+json">${JSON.stringify({
      "@type": "MusicPlaylist",
      name: "J-Pop &amp; Chill",
      track: [
        { name: "アイドル", byArtist: { name: "YOASOBI" }, duration: "PT3M33S" },
        { name: "怪獣の花唄", byArtist: [{ name: "Vaundy" }], duration: "PT3M44S" },
      ],
    })}</script>`;
    const amParsed = parseAppleMusicHtml(amHtml, 20);
    assert.equal(amParsed.playlistTitle, "J-Pop & Chill");
    assert.equal(amParsed.entries.length, 2);
    assert.equal(amParsed.entries[0].url, "アイドル YOASOBI");
    assert.equal(amParsed.entries[0].durationSec, 213);
    assert.equal(amParsed.entries[1].url, "怪獣の花唄 Vaundy");

    // ジャケット連動ダイナミックカラー抽出テスト
    const redPixels = Buffer.alloc(16 * 16 * 3);
    for (let i = 0; i < redPixels.length; i += 3) {
      redPixels[i] = 230;
      redPixels[i + 1] = 40;
      redPixels[i + 2] = 60;
    }
    const redCol = pickVibrantAccentFromRgb24(redPixels);
    assert.ok(redCol && /^#[0-9a-f]{6}$/.test(redCol.hex));
    const [rr, rg, rb] = redCol.rgb.split(",").map((n) => Number(n.trim()));
    assert.ok(rr > rg && rr > rb, "red artwork should yield red-dominant color");

    const bluePixels = Buffer.alloc(16 * 16 * 3);
    for (let i = 0; i < bluePixels.length; i += 3) {
      bluePixels[i] = 30;
      bluePixels[i + 1] = 95;
      bluePixels[i + 2] = 235;
    }
    const blueCol = pickVibrantAccentFromRgb24(bluePixels);
    assert.ok(blueCol && /^#[0-9a-f]{6}$/.test(blueCol.hex));
    const [br, bg, bb] = blueCol.rgb.split(",").map((n) => Number(n.trim()));
    assert.ok(bb > br && bb > bg, "blue artwork should yield blue-dominant color");

    const blackPixels = Buffer.alloc(16 * 16 * 3, 5);
    assert.equal(pickVibrantAccentFromRgb24(blackPixels), null);

    // PCM 波形エンベロープ抽出テスト（静かな前半 < 大きな後半）
    const pcm = Buffer.alloc(48_000 * 4); // 1秒分
    const halfBytes = pcm.length / 2;
    for (let off = 0; off < pcm.length; off += 4) {
      const amp = off < halfBytes ? 1200 : 20000;
      pcm.writeInt16LE(amp, off);
      pcm.writeInt16LE(amp, off + 2);
    }
    const wf = computePcmWaveformBars(pcm, 16);
    assert.equal(wf.length, 16);
    assert.ok(wf[0] < wf[15], `expected quieter first half (${wf[0]}) < louder second half (${wf[15]})`);
    assert.equal(wf[15], 100);

    // 10バンド・パラメトリックイコライザーの ffmpeg フィルタ生成検証
    const peqFilter = getFfmpegAudioFilterForEffect(
      "normal",
      {
        bands: [6, 0, 0, 0, 0, 4, 0, 0, 0, -3],
        q: 2.8,
        bassDb: 2,
        midDb: 1,
        trebleDb: -1,
      },
      false,
      0,
    );
    assert.ok(peqFilter && peqFilter.includes("equalizer=f=31:width_type=q:width=2.8:g=6"));
    assert.ok(peqFilter && peqFilter.includes("equalizer=f=1000:width_type=q:width=2.8:g=4"));
    assert.ok(peqFilter && peqFilter.includes("equalizer=f=16000:width_type=q:width=2.8:g=-3"));

    // 512-pt FFT 8周波数帯スペクトラムの周波数分離検証（100Hz低音 vs 8000Hz高音）
    const makeSinePcm = (freqHz: number) => {
      const buf = Buffer.alloc(48_000 * 4); // 1秒
      for (let i = 0; i < 48_000; i++) {
        const s = Math.round(Math.sin((2 * Math.PI * freqHz * i) / 48_000) * 24_000);
        buf.writeInt16LE(s, i * 4);
        buf.writeInt16LE(s, i * 4 + 2);
      }
      return buf;
    };
    const lowSpec = computePcmSpectrumData(makeSinePcm(95), 200);
    assert.ok(lowSpec && lowSpec.bands === 8 && lowSpec.data.length > 0);
    const lowBytes = Buffer.from(lowSpec.data, "base64");
    const lowBand0 = (lowBytes[0] >> 4) & 0x0f;
    const lowBand7 = lowBytes[3] & 0x0f;
    assert.ok(lowBand0 > lowBand7 + 5, `expected low freq band0 (${lowBand0}) >> band7 (${lowBand7})`);

    const highSpec = computePcmSpectrumData(makeSinePcm(8000), 200);
    assert.ok(highSpec && highSpec.bands === 8 && highSpec.data.length > 0);
    const highBytes = Buffer.from(highSpec.data, "base64");
    const highBand0 = (highBytes[0] >> 4) & 0x0f;
    const highBand7 = highBytes[3] & 0x0f;
    assert.ok(highBand7 > highBand0 + 5, `expected high freq band7 (${highBand7}) >> band0 (${highBand0})`);
  });

  it("待機キュー・履歴の PCM を一時ディスク退避して RAM を解放し、再生時に復元＆停止時に掃除できる", async () => {
    resetMusicStatesForTests();
    const gid = "g-music-offload";
    const t1 = makeTrack("off-1", "Current Song", 60);
    const t2 = makeTrack("off-2", "Queued Song", 60);
    t2.pcm.fill(0x5a);
    const expectedLen = t2.pcm.length;

    enqueueMusicTrack(gid, t1);
    enqueueMusicTrack(gid, t2);
    const offloaded = await offloadTrackPcmToDisk(gid, t2);
    assert.equal(offloaded, true);
    assert.equal(t2.pcm.length, 0, "queued track PCM should be freed from RAM");
    assert.ok(t2.pcmDiskPath, "disk path should be assigned");

    // スキップで t2 が再生対象になると自動復元される
    skipMusicTrack(gid);
    assert.equal(t2.pcm.length, expectedLen, "PCM should be hydrated on playback");
    assert.equal(t2.pcm[0], 0x5a);
    assert.equal(hydrateTrackPcmFromDisk(t2), true);

    stopMusicPlayer(gid, false);
    assert.equal(t2.pcmDiskPath, undefined);
    assert.equal(t2.pcm.length, 0);

    // リアルタイム視聴人数＆リアクション Pub/Sub 検証
    const received: Array<{ type: string; emoji?: string; count?: number }> = [];
    const unsub = subscribeDjEvents(gid, "listener-a", (ev) => received.push(ev));
    assert.equal(getDjListenerCount(gid), 1);
    touchDjListener(gid, "listener-b");
    assert.equal(getDjListenerCount(gid), 2);
    const rxOk = emitDjReaction(gid, "🔥");
    assert.equal(rxOk.ok, true);
    assert.ok(received.some((e) => e.type === "reaction" && e.emoji === "🔥"));
    const rxBad = emitDjReaction(gid, "<script>");
    assert.equal(rxBad.ok, false);
    unsub();
    assert.equal(getDjListenerCount(gid), 1);

    // 共有 DJ リスナーニックネームのサニタイズ＆フォールバック検証
    assert.equal(resolveDjRequestedBy("  たろう\nDJ  ", "共有DJ (member)"), "たろうDJ");
    assert.equal(resolveDjRequestedBy("   ", "共有DJ (member)"), "共有DJ (member)");
    assert.equal(resolveDjRequestedBy("あ".repeat(40), "fallback").length, 24);

    // AI 次の1曲おすすめ (Up Next) JSON パース検証
    const upNextParsed = parseAiUpNextJson(
      '```json\n{"suggestions":[{"title":"群青","artist":"YOASOBI","query":"YOASOBI 群青","reason":"爽やかな疾走感が繋がる"},{"title":"怪獣の花唄","artist":"Vaundy","reason":"サビの盛り上がりが好相性"},{"title":"群青","artist":"YOASOBI","reason":"重複除外"},{"title":"白日","artist":"King Gnu","reason":"余韻を引き継ぐ"},{"title":"4曲目","artist":"Extra","reason":"上限超過"}]}\n```',
    );
    assert.equal(upNextParsed.length, 3);
    assert.equal(upNextParsed[0].title, "群青");
    assert.equal(upNextParsed[1].query, "Vaundy 怪獣の花唄");
    assert.equal(upNextParsed[2].title, "白日");
    assert.deepEqual(parseAiUpNextJson("not json"), []);

    // ライブ会場エフェクトの動的パラメータ調整検証
    const hallSmall = getFfmpegAudioFilterForEffect("hall", undefined, false, 0, {
      reverbPct: 35,
      roomSizePct: 25,
      widthPct: 50,
    });
    const hallDome = getFfmpegAudioFilterForEffect("hall", undefined, false, 0, {
      reverbPct: 90,
      roomSizePct: 95,
      widthPct: 85,
    });
    assert.ok(hallSmall && hallDome && hallSmall !== hallDome);
    assert.ok(hallDome.includes("aecho=") && hallDome.includes("extrastereo="));
    const hallDry = getFfmpegAudioFilterForEffect("hall", undefined, false, 0, {
      reverbPct: 0,
      roomSizePct: 50,
      widthPct: 50,
    });
    assert.ok(hallDry && !hallDry.includes("aecho=") && hallDry.includes("extrastereo="));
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
    assert.equal(setMusicVolume(gid, -10), 0);
    assert.equal(setMusicVolume(gid, 0), 0);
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

      // 5. シーク・シャッフル・再生履歴・スリープタイマー・エフェクト・フェード停止 API
      resetMusicStatesForTests();
      enqueueMusicTrack(gid, {
        id: "t-dj-1",
        title: "Track One",
        artist: "Artist A",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 180,
        pcm: Buffer.alloc(192_000 * 2),
      });
      enqueueMusicTrack(gid, {
        id: "t-dj-2",
        title: "Track Two",
        artist: "Artist B",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 120,
        pcm: Buffer.alloc(192_000 * 2),
      });
      enqueueMusicTrack(gid, {
        id: "t-dj-3",
        title: "Track Three",
        artist: "Artist C",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 90,
        pcm: Buffer.alloc(192_000 * 2),
      });

      assert.ok(getMusicSnapshot(gid).history.length >= 1);

      const seekRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, action: "seek", seconds: 45 }),
        },
      );
      assert.equal(seekRes.status, 200);
      const seekJson = (await seekRes.json()) as { ok: boolean; elapsedSec: number };
      assert.equal(seekJson.ok, true);
      assert.equal(seekJson.elapsedSec, 45);

      const shufRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, action: "shuffle" }),
        },
      );
      assert.equal(shufRes.status, 200);

      const sleepRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "sleep_timer",
            mode: "duration",
            minutes: 30,
            leaveVc: true,
          }),
        },
      );
      assert.equal(sleepRes.status, 200);
      assert.equal(getMusicSnapshot(gid).sleepTimer.mode, "duration");
      assert.equal(getMusicSnapshot(gid).sleepTimer.leaveVc, true);

      const fxRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, action: "effect", effect: "bass" }),
        },
      );
      assert.equal(fxRes.status, 200);
      assert.equal(getMusicSnapshot(gid).effect, "bass");

      assert.equal(getMusicSnapshot(gid).normalizeVolume, true);
      const normOffRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "normalize",
            enabled: false,
          }),
        },
      );
      assert.equal(normOffRes.status, 200);
      assert.equal(getMusicSnapshot(gid).normalizeVolume, false);

      const normRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "normalize",
            enabled: true,
          }),
        },
      );
      assert.equal(normRes.status, 200);
      assert.equal(getMusicSnapshot(gid).normalizeVolume, true);

      // ピッチ（キー）変更 API 検証
      assert.equal(getMusicSnapshot(gid).pitchSemitones, 0);
      const pitchRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "pitch",
            semitones: -2,
          }),
        },
      );
      assert.equal(pitchRes.status, 200);
      assert.equal(getMusicSnapshot(gid).pitchSemitones, -2);
      const pitchResetRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "pitch",
            semitones: 0,
          }),
        },
      );
      assert.equal(pitchResetRes.status, 200);
      assert.equal(getMusicSnapshot(gid).pitchSemitones, 0);

      const vwRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "effect",
            effect: "vaporwave",
          }),
        },
      );
      assert.equal(vwRes.status, 200);
      assert.equal(getMusicSnapshot(gid).effect, "vaporwave");

      for (const eff of ["hall", "underwater", "karaoke", "radio"] as const) {
        const effRes = await fetch(
          `${running.url}/api/guild-admin/vc-mixer/music/control`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              guildId: gid,
              action: "effect",
              effect: eff,
            }),
          },
        );
        assert.equal(effRes.status, 200);
        assert.equal(getMusicSnapshot(gid).effect, eff);
      }

      const fadeRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, action: "fade_stop", leaveVc: false }),
        },
      );
      assert.equal(fadeRes.status, 200);
      assert.equal(getMusicSnapshot(gid).current, null);

      // 6. YouTube 再生リスト URL 判定・不正 URL 400・お気に入りトグル＆Top 10・ローカル音声アップロード検証
      assert.equal(
        isYouTubePlaylistUrl("https://www.youtube.com/playlist?list=PL12345"),
        true,
      );
      assert.equal(isYouTubePlaylistUrl("https://www.youtube.com/watch?v=abc"), false);

      const badPlRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/import-playlist`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, url: "https://example.com/nope", mode: "save" }),
        },
      );
      assert.equal(badPlRes.status, 400);

      const favRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/favorite`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            title: "Track One",
            artist: "Artist A",
            query: "Track One Artist A",
            durationSec: 180,
          }),
        },
      );
      assert.equal(favRes.status, 200);
      const favJson = (await favRes.json()) as {
        ok: boolean;
        favorites: Array<{ title: string; favorite: boolean }>;
        topTracks: Array<{ title: string; playCount: number }>;
      };
      assert.equal(favJson.ok, true);
      assert.equal(favJson.favorites.length, 1);
      assert.equal(favJson.favorites[0].title, "Track One");
      assert.ok(favJson.topTracks.some((t) => t.title === "Track One" && t.playCount >= 1));

      const badExt = await createTrackFromUploadedBuffer({
        fileName: "malware.exe",
        buffer: Buffer.from("abc"),
        requestedBy: "DJ",
      });
      assert.equal(badExt.ok, false);

      // 7. ドラッグ＆ドロップ並び替え (action: "reorder") と thumbnail フィールド返却
      resetMusicStatesForTests();
      enqueueMusicTrack(gid, {
        id: "t-dnd-0",
        title: "Now Playing",
        artist: "Artist 0",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 120,
        thumbnail: "https://i.ytimg.com/vi/test0/mqdefault.jpg",
        pcm: Buffer.alloc(192_000),
      });
      enqueueMusicTrack(gid, {
        id: "t-dnd-1",
        title: "Queue First",
        artist: "Artist 1",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 100,
        pcm: Buffer.alloc(192_000),
      });
      enqueueMusicTrack(gid, {
        id: "t-dnd-2",
        title: "Queue Second",
        artist: "Artist 2",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 110,
        pcm: Buffer.alloc(192_000),
      });
      enqueueMusicTrack(gid, {
        id: "t-dnd-3",
        title: "Queue Third",
        artist: "Artist 3",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 90,
        pcm: Buffer.alloc(192_000),
      });
      assert.equal(
        getMusicSnapshot(gid).current?.thumbnail,
        "https://i.ytimg.com/vi/test0/mqdefault.jpg",
      );
      const reorderRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "reorder",
            fromIndex: 2,
            toIndex: 0,
          }),
        },
      );
      assert.equal(reorderRes.status, 200);
      assert.deepEqual(
        getMusicSnapshot(gid).queue.map((t) => t.id),
        ["t-dnd-3", "t-dnd-1", "t-dnd-2"],
      );

      // 8. AI オート DJ: JSON パーサー＆API バリデーション・プレイリスト保存
      const parsedAi = parseAiDjResponseJson(
        '```json\n{"tracks":[{"title":"夜に駆ける","artist":"YOASOBI","query":"YOASOBI 夜に駆ける","reason":"疾走感がある"},{"title":"夜に駆ける","artist":"YOASOBI","query":"YOASOBI 夜に駆ける","reason":"重複"},{"title":"群青","artist":"YOASOBI","reason":"集中できる"}]}\n```',
        5,
      );
      assert.equal(parsedAi.length, 2);
      assert.equal(parsedAi[1].query, "YOASOBI 群青");

      const aiDjEmptyRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/ai-dj`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, mode: "preview", mood: "" }),
        },
      );
      assert.equal(aiDjEmptyRes.status, 400);

      const aiDjVcRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/ai-dj`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, mode: "enqueue", mood: "深夜作業" }),
        },
      );
      assert.equal(aiDjVcRes.status, 409);

      const aiDjSaveRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/ai-dj`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            mode: "save_playlist",
            mood: "深夜作業向け",
            tracks: parsedAi,
          }),
        },
      );
      assert.equal(aiDjSaveRes.status, 200);
      const aiDjSaveJson = (await aiDjSaveRes.json()) as {
        ok: boolean;
        playlist: { name: string; queries: string[] };
      };
      assert.equal(aiDjSaveJson.ok, true);
      assert.equal(aiDjSaveJson.playlist.queries.length, 2);

      // 9. 再生中トラックのミニ解説カード: JSON パーサー＆未再生時 400
      const triviaParsed = parseTrackTriviaJson(
        '```json\n{"summary":"爽やかなギターロック","artistNote":"日本のロックバンド","highlight":"サビの転調が爽快","trivia":"ライブ定番曲","moodTags":["爽快","ロック","ドライブ","作業用","余剰"]}\n```',
      );
      assert.ok(triviaParsed);
      assert.equal(triviaParsed.summary, "爽やかなギターロック");
      assert.equal(triviaParsed.moodTags.length, 4);

      resetMusicStatesForTests();
      const triviaEmptyRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/trivia`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid }),
        },
      );
      assert.equal(triviaEmptyRes.status, 400);

      // 11. 3 バンド簡易イコライザー (action: "eq")
      const eqRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "eq",
            bassDb: 20,
            midDb: -3,
            trebleDb: 5,
          }),
        },
      );
      assert.equal(eqRes.status, 200);
      assert.deepEqual(getMusicSnapshot(gid).eq, {
        bands: [12, 12, 12, -3, -3, -3, -3, 5, 5, 5],
        q: 1.4,
        bassDb: 12,
        midDb: -3,
        trebleDb: 5,
      });

      const peqBandRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "eq",
            bandIndex: 5,
            gainDb: 6,
            q: 2.8,
          }),
        },
      );
      assert.equal(peqBandRes.status, 200);
      assert.equal(getMusicSnapshot(gid).eq.bands[5], 6);
      assert.equal(getMusicSnapshot(gid).eq.q, 2.8);

      const eqResetRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "eq",
            bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            q: 1.4,
          }),
        },
      );
      assert.equal(eqResetRes.status, 200);
      assert.deepEqual(getMusicSnapshot(gid).eq, {
        bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        q: 1.4,
        bassDb: 0,
        midDb: 0,
        trebleDb: 0,
      });

      // 12. 戻るボタン (action: "previous": 頭出し / 前の曲へ戻る)
      resetMusicStatesForTests();
      enqueueMusicTrack(gid, {
        id: "t-prev-1",
        title: "Prev Track",
        artist: "Artist P1",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 120,
        pcm: Buffer.alloc(192_000),
      });
      enqueueMusicTrack(gid, {
        id: "t-prev-2",
        title: "Next Track",
        artist: "Artist P2",
        sourceLabel: "YouTube",
        requestedBy: "DJ",
        durationSec: 120,
        pcm: Buffer.alloc(192_000),
      });
      skipMusicTrack(gid);
      assert.equal(getMusicSnapshot(gid).current?.id, "t-prev-2");

      const prevRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: gid, action: "previous" }),
        },
      );
      assert.equal(prevRes.status, 200);
      assert.equal(getMusicSnapshot(gid).current?.id, "t-prev-1");
      assert.equal(getMusicSnapshot(gid).queue[0]?.id, "t-prev-2");

      // 13. 音楽音量スケーリング（100% = 最大ゲイン 0.3、0% = ミュート）
      assert.equal(musicVolumePctToGain(100), 0.3);
      assert.equal(musicVolumePctToGain(50), 0.15);
      assert.equal(musicVolumePctToGain(40), 0.12);
      assert.equal(musicVolumePctToGain(0), 0);

      // 14. VC 発話連動オートダッキング（auto_duck API・発話検知・無音後自動復帰）
      setMusicVolume(gid, 40);
      const adOnRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/control`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: gid,
            action: "auto_duck",
            enabled: true,
            holdSec: 1,
          }),
        },
      );
      assert.equal(adOnRes.status, 200);
      const adOnData = (await adOnRes.json()) as {
        ok: boolean;
        autoDuck: { enabled: boolean; holdSec: number; active: boolean };
      };
      assert.equal(adOnData.ok, true);
      assert.equal(adOnData.autoDuck.enabled, true);
      assert.equal(adOnData.autoDuck.holdSec, 1);
      assert.equal(adOnData.autoDuck.active, false);

      // 誰かが喋り始めると即座に減音中になる
      handleVoiceSpeakingChange(gid, "user-a", true);
      assert.equal(getMusicSnapshot(gid).autoDuck.active, true);
      assert.equal(getMusicSnapshot(gid).autoDuck.speakerCount, 1);
      assert.equal(
        getEffectiveMusicVolumePct({
          volumePct: 40,
          autoDuckActive: true,
          autoDuckVolumePct: 15,
        }),
        12,
      );

      // 2人目が喋り、1人目が止まってもまだ減音維持
      handleVoiceSpeakingChange(gid, "user-b", true);
      handleVoiceSpeakingChange(gid, "user-a", false);
      assert.equal(getMusicSnapshot(gid).autoDuck.active, true);
      assert.equal(getMusicSnapshot(gid).autoDuck.speakerCount, 1);

      // 全員無音になって 1 秒後に自動復帰
      handleVoiceSpeakingChange(gid, "user-b", false);
      assert.equal(getMusicSnapshot(gid).autoDuck.active, true);
      await new Promise((r) => setTimeout(r, 1150));
      assert.equal(getMusicSnapshot(gid).autoDuck.active, false);

      // オートダッキング無効化で即復帰
      handleVoiceSpeakingChange(gid, "user-a", true);
      assert.equal(getMusicSnapshot(gid).autoDuck.active, true);
      const adOff = setMusicAutoDuck(gid, { enabled: false });
      assert.equal(adOff.enabled, false);
      assert.equal(adOff.active, false);
    } finally {
      await running.close();
    }
  });

  it("ギルド別共有 Web DJ ブース: 共有リンク発行・専用HTML/API動作・他ギルド/管理API遮断・無効化が機能する", async () => {
    resetMusicStatesForTests();
    resetCommunityExtrasForTests();
    const gidA = "g-share-alpha";
    const gidB = "g-share-beta";
    const running = await startDashboardServer({
      port: 0,
      token: "admin-secret-token",
      getClientStats: () => ({
        guilds: 2,
        pingMs: 30,
        guildNames: { [gidA]: "Alpha Server", [gidB]: "Beta Server" },
      }),
    });
    try {
      // 1. 管理者が gidA の共有トークンを発行（DASHBOARD_PUBLIC_URL が反映されることも検証）
      const prevPub = process.env.DASHBOARD_PUBLIC_URL;
      process.env.DASHBOARD_PUBLIC_URL = "https://sonido-sv.tailed5295.ts.net/";
      let issued: {
        ok: boolean;
        token: string;
        path: string;
        publicBaseUrl: string | null;
        shareUrl: string | null;
      };
      try {
        const issueRes = await fetch(
          `${running.url}/api/guild-admin/vc-mixer/music/share-token`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer admin-secret-token",
            },
            body: JSON.stringify({ guildId: gidA, label: "Alpha メンバー共有" }),
          },
        );
        assert.equal(issueRes.status, 200);
        issued = (await issueRes.json()) as typeof issued;
      } finally {
        if (prevPub === undefined) delete process.env.DASHBOARD_PUBLIC_URL;
        else process.env.DASHBOARD_PUBLIC_URL = prevPub;
      }
      assert.equal(issued.ok, true);
      assert.ok(issued.token.startsWith("dj_"));
      assert.ok(issued.path.startsWith(`/dj/${gidA}?token=`));
      assert.equal(issued.publicBaseUrl, "https://sonido-sv.tailed5295.ts.net");
      assert.equal(
        issued.shareUrl,
        `https://sonido-sv.tailed5295.ts.net${issued.path}`,
      );

      // 2. 共有 HTML ページが 200 で返り、OGP メタタグと構文エラーのないインライン JS を含む
      const htmlRes = await fetch(`${running.url}${issued.path}`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes("Alpha Server — Web DJ ブース"));
      assert.ok(html.includes('property="og:title"'));
      assert.ok(html.includes('property="og:description"'));
      assert.ok(!html.includes(`og:url" content="${issued.shareUrl}"`));
      const sStart = html.indexOf("<script>");
      const sEnd = html.indexOf("</script>", sStart);
      const scriptBody = sStart >= 0 && sEnd > sStart ? html.slice(sStart + "<script>".length, sEnd) : "";
      assert.ok(scriptBody, "inline script should exist");
      new vm.Script(scriptBody, { filename: "dj-share-inline.js" });

      // 2b. Discordbot クローラーがトークンなし URL (/dj/:guildId) を展開すると OGP プレビューが 200 で返る（通常ブラウザは 401）
      const discordBotRes = await fetch(`${running.url}/dj/${gidA}`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
        },
      });
      assert.equal(discordBotRes.status, 200);
      const ogpHtml = await discordBotRes.text();
      assert.ok(ogpHtml.includes("Alpha Server — Web DJ ブース"));
      assert.ok(ogpHtml.includes('property="og:description"'));

      const anonBrowserRes = await fetch(`${running.url}/dj/${gidA}`, {
        headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0" },
      });
      assert.equal(anonBrowserRes.status, 401);

      // 3. gidA 専用 API で状態取得＆音量変更できる
      const stateRes = await fetch(`${running.url}/api/dj/${gidA}/state`, {
        headers: { Authorization: `Bearer ${issued.token}` },
      });
      assert.equal(stateRes.status, 200);
      const stateData = (await stateRes.json()) as {
        guildId: string;
        guildName: string;
      };
      assert.equal(stateData.guildId, gidA);
      assert.equal(stateData.guildName, "Alpha Server");

      const volRes = await fetch(`${running.url}/api/dj/${gidA}/control`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${issued.token}`,
        },
        body: JSON.stringify({ action: "volume", volumePct: 55 }),
      });
      assert.equal(volRes.status, 200);
      assert.equal(getMusicSnapshot(gidA).volumePct, 55);

      // 4. 別ギルド gidB や管理 API へは越境できない (401)
      const crossState = await fetch(`${running.url}/api/dj/${gidB}/state`, {
        headers: { Authorization: `Bearer ${issued.token}` },
      });
      assert.equal(crossState.status, 401);

      const crossHtml = await fetch(
        `${running.url}/dj/${gidB}?token=${encodeURIComponent(issued.token)}`,
      );
      assert.equal(crossHtml.status, 401);

      const adminApi = await fetch(`${running.url}/api/overview`, {
        headers: { Authorization: `Bearer ${issued.token}` },
      });
      assert.equal(adminApi.status, 401);

      // 5. 管理者が共有リンクを停止すると即座に 401 になる
      const revokeRes = await fetch(
        `${running.url}/api/guild-admin/vc-mixer/music/share-token/${gidA}`,
        {
          method: "DELETE",
          headers: { Authorization: "Bearer admin-secret-token" },
        },
      );
      assert.equal(revokeRes.status, 200);

      const afterRevoke = await fetch(`${running.url}/api/dj/${gidA}/state`, {
        headers: { Authorization: `Bearer ${issued.token}` },
      });
      assert.equal(afterRevoke.status, 401);
    } finally {
      await running.close();
    }
  });

  it("LRCLIB 歌詞取得・LRCタイムスタンプ除去・曲名クリーニング・検索リンクフォールバックが正しく動作する", async () => {
    resetLyricsCacheForTests();
    const cleaned = cleanTrackQueryForLyrics(
      "ずっと真夜中でいいのに。『秒針を噛む』MV (Official Music Video)",
      "ずっと真夜中でいいのに。 - Topic",
    );
    assert.equal(cleaned.artist, "ずっと真夜中でいいのに。");
    assert.equal(cleaned.altTitle, "秒針を噛む");

    const stripped = stripLrcTimestamps(
      "[00:12.50] 最初のフレーズ\n[00:18.00][01:02.25] 繰り返しのサビ",
    );
    assert.equal(stripped, "最初のフレーズ\n繰り返しのサビ");

    const links = buildLyricsSearchLinks("YOASOBI「アイドル」 Official Music Video", "YOASOBI");
    const utaHost = new URL(links.utanet).hostname;
    const geniusHost = new URL(links.genius).hostname;
    const googleHost = new URL(links.google).hostname;
    assert.ok(utaHost === "uta-net.com" || utaHost.endsWith(".uta-net.com"));
    assert.ok(geniusHost === "genius.com" || geniusHost.endsWith(".genius.com"));
    assert.ok(googleHost === "google.com" || googleHost.endsWith(".google.com"));

    // モック fetch でヒットケースを検証
    const mockFetch = (async () =>
      new Response(
        JSON.stringify([
          {
            trackName: "アイドル",
            artistName: "YOASOBI",
            duration: 213,
            plainLyrics: "無敵の笑顔で荒らすメディア\n知りたいその秘密ミステリアス",
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;

    const hit = await fetchTrackLyrics({
      title: "YOASOBI「アイドル」 Official Music Video",
      artist: "YOASOBI",
      durationSec: 213,
      fetchFn: mockFetch,
    });
    assert.equal(hit.found, true);
    assert.equal(hit.matchedTitle, "アイドル");
    assert.ok(hit.plain?.includes("無敵の笑顔"));

    // 未ヒット時は外部検索リンク付きで found=false を返す
    const emptyFetch = (async () =>
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch;
    const miss = await fetchTrackLyrics({
      title: "Unknown Local Demo Track",
      artist: "Nobody",
      fetchFn: emptyFetch,
    });
    assert.equal(miss.found, false);
    assert.equal(miss.plain, null);
    assert.ok(miss.searchLinks.google.includes("Unknown"));
  });
});
