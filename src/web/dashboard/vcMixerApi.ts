import crypto from "node:crypto";
import { config } from "../../config.js";
import {
  generateAiDjPlaylist,
  generateTrackTrivia,
  type TrackTriviaCard,
} from "../../gemini.js";
import { isAmbientPresetId } from "../../discord/ambientSynth.js";
import { fetchTrackLyrics } from "../../discord/lyricsManager.js";
import {
  createTrackFromUploadedBuffer,
  cycleMusicLoopMode,
  emitDjReaction,
  enqueueMusicTrack,
  extractExternalPlaylistEntries,
  fadeOutAndStopMusic,
  getDjListenerCount,
  getMusicSnapshot,
  moveMusicQueueItem,
  previousMusicTrack,
  removeMusicQueueItem,
  resolveMusicTrack,
  searchMusicCandidates,
  seekMusicTrack,
  setMusicAudioEffect,
  setMusicAutoDuck,
  setMusicEq,
  setMusicHallSettings,
  setMusicNormalizeVolume,
  setMusicPitch,
  setMusicSleepTimer,
  setMusicVolume,
  shuffleMusicQueue,
  skipMusicTrack,
  stopMusicPlayer,
  subscribeDjEvents,
  toggleMusicPause,
  touchDjListener,
  type MusicAudioEffect,
  type MusicSleepTimerMode,
} from "../../discord/musicManager.js";
import {
  advancePomodoroPhase,
  cyclePomodoroAmbientPreset,
  stopPomodoroSession,
  togglePomodoroPause,
} from "../../discord/pomodoroManager.js";
import { isSfxId, synthesizeSfxPcm } from "../../discord/sfxSynth.js";
import {
  enqueueTtsPcm,
  enqueueTtsText,
  getAmbientState,
  isTtsActiveInGuild,
  leaveTtsChannel,
  setAmbientVolume,
  setTtsReadingEnabled,
  skipTtsCurrent,
  startAmbientLoop,
  stopAmbientLoop,
} from "../../discord/ttsManager.js";
import { disableUserVcJingle } from "../../discord/vcJingleManager.js";
import {
  getGuildMusicFavorites,
  getGuildMusicPlaylistById,
  getGuildMusicTopTracks,
  getGuildTtsConfig,
  getGuildUserVcJingle,
  removeGuildMusicPlaylist,
  removeGuildTtsDictionaryWord,
  setGuildTtsDictionaryWord,
  setGuildUserVcJingle,
  toggleGuildMusicFavorite,
  upsertGuildMusicPlaylist,
} from "../../state.js";
import {
  createGuildDjShareToken,
  revokeGuildDjShareTokens,
} from "./accessControl.js";
import { getOrGenerateUpNextForGuild } from "./djShare.js";
import { detectTailscaleHttpsInfo, readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";

const TRACK_TRIVIA_CACHE = new Map<
  string,
  { card: TrackTriviaCard; usedModel: string; cachedAt: number }
>();

export async function handleVcMixerRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, options } = ctx;

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/search"
  ) {
    const body = (await readJsonBody(req)) as { query?: string; limit?: number };
    const query = body.query?.trim() ?? "";
    if (!query) {
      sendJson(res, 400, { error: "検索キーワードを入力してください" });
      return true;
    }
    const candidates = await searchMusicCandidates(query, body.limit ?? 5);
    sendJson(res, 200, { ok: true, query, candidates });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/import-playlist"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      url?: string;
      mode?: "save" | "queue";
      name?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const plUrl = body.url?.trim() ?? "";
    const mode = body.mode === "queue" ? "queue" : "save";
    if (!guildId || !plUrl) {
      sendJson(res, 400, { error: "guildId と YouTube / Spotify / Apple Music のプレイリスト URL を入力してください" });
      return true;
    }
    const extracted = await extractExternalPlaylistEntries(plUrl, 20);
    if (!extracted.ok) {
      sendJson(res, 400, { error: extracted.error || "再生リストの取得に失敗しました" });
      return true;
    }
    if (mode === "save") {
      const playlistName =
        body.name?.trim().slice(0, 60) ||
        extracted.playlistTitle?.slice(0, 60) ||
        `${extracted.sourceLabel || "外部"} プレイリスト`;
      const saved = upsertGuildMusicPlaylist({
        id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        guildId,
        name: playlistName,
        queries: extracted.entries.map((e) => e.url),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      sendJson(res, 200, {
        ok: true,
        mode: "save",
        sourceLabel: extracted.sourceLabel,
        count: extracted.entries.length,
        playlist: saved,
      });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "Bot が VC に接続していません。先に Discord で /tts join または /music play を実行してください。",
      });
      return true;
    }
    let added = 0;
    let failed = 0;
    for (const entry of extracted.entries.slice(0, 10)) {
      const resolved = await resolveMusicTrack({
        query: entry.url,
        requestedBy: `${extracted.sourceLabel || "Playlist"} Import`,
        allowItunesFallback: false,
      });
      if (!resolved.ok || !resolved.track) {
        failed++;
        continue;
      }
      const enq = enqueueMusicTrack(guildId, resolved.track);
      if (enq.error) break;
      added++;
    }
    sendJson(res, 200, {
      ok: true,
      mode: "queue",
      sourceLabel: extracted.sourceLabel,
      added,
      failed,
      totalFound: extracted.entries.length,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/upload"
  ) {
    const body = (await readJsonBody(req, 24 * 1024 * 1024)) as {
      guildId?: string;
      fileName?: string;
      dataBase64?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const fileName = body.fileName?.trim() ?? "";
    const dataBase64 = body.dataBase64?.trim() ?? "";
    if (!guildId || !fileName || !dataBase64) {
      sendJson(res, 400, { error: "guildId, fileName, dataBase64 が必要です" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "Bot が VC に接続していません。先に Discord で /tts join または /music play を実行してください。",
      });
      return true;
    }
    const cleanB64 = dataBase64.includes(",")
      ? dataBase64.slice(dataBase64.indexOf(",") + 1)
      : dataBase64;
    const buffer = Buffer.from(cleanB64, "base64");
    const created = await createTrackFromUploadedBuffer({
      fileName,
      buffer,
      requestedBy: "Dashboard Upload",
    });
    if (!created.ok) {
      sendJson(res, 400, { error: created.error });
      return true;
    }
    const enq = enqueueMusicTrack(guildId, created.track);
    if (enq.error) {
      sendJson(res, 409, { error: enq.error });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      startedImmediately: enq.startedImmediately,
      position: enq.position,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/up-next"
  ) {
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      guildId?: string;
      force?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const resUp = await getOrGenerateUpNextForGuild(guildId, Boolean(body.force));
    if (!resUp.ok) {
      sendJson(res, resUp.status, { error: resUp.error });
      return true;
    }
    sendJson(res, 200, resUp.payload);
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/trivia"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      title?: string;
      artist?: string;
      force?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const snap = getMusicSnapshot(guildId);
    const title = (body.title?.trim() || snap.current?.title || "").slice(0, 140);
    const artist = (body.artist?.trim() || snap.current?.artist || "").slice(0, 100);
    if (!title) {
      sendJson(res, 400, {
        error: "現在再生中のトラックがありません",
      });
      return true;
    }
    const cacheKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    const existing = !body.force ? TRACK_TRIVIA_CACHE.get(cacheKey) : undefined;
    if (existing) {
      sendJson(res, 200, {
        ok: true,
        trackKey: cacheKey,
        title,
        artist,
        card: existing.card,
        usedModel: existing.usedModel,
        cached: true,
      });
      return true;
    }
    try {
      const { card, usedModel } = await generateTrackTrivia({
        title,
        artist,
        guildId,
      });
      if (TRACK_TRIVIA_CACHE.size >= 50) {
        const oldestKey = TRACK_TRIVIA_CACHE.keys().next().value;
        if (oldestKey) TRACK_TRIVIA_CACHE.delete(oldestKey);
      }
      TRACK_TRIVIA_CACHE.set(cacheKey, {
        card,
        usedModel,
        cachedAt: Date.now(),
      });
      sendJson(res, 200, {
        ok: true,
        trackKey: cacheKey,
        title,
        artist,
        card,
        usedModel,
        cached: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 503, { error: `解説カードの生成に失敗しました: ${msg}` });
    }
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/lyrics"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      force?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId が必要です" });
      return true;
    }
    const snap = getMusicSnapshot(guildId);
    if (!snap.current) {
      sendJson(res, 400, { error: "現在再生中のトラックがありません" });
      return true;
    }
    const result = await fetchTrackLyrics({
      title: snap.current.title,
      artist: snap.current.artist,
      durationSec: snap.current.durationSec,
      force: Boolean(body.force),
    });
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/ai-dj"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      mood?: string;
      count?: number;
      mode?: string;
      playlistName?: string;
      tracks?: Array<{
        title?: string;
        artist?: string;
        query?: string;
        reason?: string;
      }>;
    };
    const guildId = body.guildId?.trim() ?? "";
    const mood = body.mood?.trim().slice(0, 200) ?? "";
    const count = Math.max(1, Math.min(10, Math.round(Number(body.count) || 5)));
    const mode =
      body.mode === "preview" || body.mode === "save_playlist"
        ? body.mode
        : "enqueue";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (mode === "enqueue" && !isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }

    const providedTracks = Array.isArray(body.tracks)
      ? body.tracks
          .map((t) => ({
            title: String(t?.title ?? "").trim().slice(0, 100),
            artist: String(t?.artist ?? "").trim().slice(0, 80) || "Unknown",
            query: String(t?.query ?? "").trim().slice(0, 140),
            reason: String(t?.reason ?? "").trim().slice(0, 120),
          }))
          .filter((t) => t.query.length > 0)
          .slice(0, 10)
      : [];

    let tracks = providedTracks;
    let usedModel = "";
    if (tracks.length === 0) {
      if (!mood) {
        sendJson(res, 400, { error: "ムード・テーマを入力してください" });
        return true;
      }
      try {
        const snap = getMusicSnapshot(guildId);
        const excludeTitles = [
          ...(snap.current ? [snap.current.title] : []),
          ...snap.queue.map((q) => q.title),
          ...snap.history.slice(0, 10).map((h) => h.title),
        ];
        const generated = await generateAiDjPlaylist({
          mood,
          count,
          guildId,
          excludeTitles,
        });
        tracks = generated.tracks;
        usedModel = generated.usedModel;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendJson(res, 503, { error: `AI選曲に失敗しました: ${msg}` });
        return true;
      }
      if (tracks.length === 0) {
        sendJson(res, 502, {
          error: "AI から有効な選曲候補を取得できませんでした。別の表現でお試しください。",
        });
        return true;
      }
    }

    if (mode === "preview") {
      sendJson(res, 200, {
        ok: true,
        mode,
        mood,
        usedModel,
        tracks,
      });
      return true;
    }

    if (mode === "save_playlist") {
      const plName =
        body.playlistName?.trim() ||
        `🤖 ${mood ? mood.slice(0, 26) : "AIオートDJ"}`;
      const now = Date.now();
      const saved = {
        id: `pl-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        guildId,
        name: plName,
        queries: tracks.map((t) => t.query),
        createdAt: now,
        updatedAt: now,
      };
      upsertGuildMusicPlaylist(saved);
      sendJson(res, 200, {
        ok: true,
        mode,
        mood,
        usedModel,
        tracks,
        playlist: saved,
      });
      return true;
    }

    let added = 0;
    let failed = 0;
    for (const t of tracks) {
      const resolved = await resolveMusicTrack({
        query: t.query,
        requestedBy: `AI DJ (${mood || "Auto"})`,
        allowItunesFallback: false,
      });
      if (!resolved.ok || !resolved.track) {
        failed++;
        continue;
      }
      enqueueMusicTrack(guildId, resolved.track);
      added++;
    }
    if (added === 0) {
      sendJson(res, 400, {
        error: "選曲されたトラックの音源取得に失敗しました",
        tracks,
        failed,
      });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      mode,
      mood,
      usedModel,
      tracks,
      added,
      failed,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/favorite"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      key?: string;
      title?: string;
      artist?: string;
      query?: string;
      url?: string;
      durationSec?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const updated = toggleGuildMusicFavorite(guildId, {
      key: body.key,
      title: body.title,
      artist: body.artist,
      query: body.query,
      url: body.url,
      durationSec: body.durationSec,
    });
    if (!updated) {
      sendJson(res, 400, { error: "お気に入り対象を特定できませんでした" });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      entry: updated,
      favorites: getGuildMusicFavorites(guildId),
      topTracks: getGuildMusicTopTracks(guildId, 10),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/play"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      query?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const query = body.query?.trim() ?? "";
    if (!guildId || !query) {
      sendJson(res, 400, { error: "guildId と曲名または URL を入力してください" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません（先に Discord で VC に接続してください）",
      });
      return true;
    }
    const resolved = await resolveMusicTrack({
      query,
      requestedBy: "Dashboard DJ",
      allowItunesFallback: false,
    });
    if (!resolved.ok || !resolved.track) {
      sendJson(res, 400, {
        error: resolved.error ?? "楽曲の解決に失敗しました",
      });
      return true;
    }
    const enq = enqueueMusicTrack(guildId, resolved.track);
    if (enq.error) {
      sendJson(res, 400, { error: enq.error });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      startedImmediately: enq.startedImmediately,
      position: enq.position,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/control"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      volumePct?: number;
      index?: number;
      direction?: "up" | "down";
      fromIndex?: number;
      toIndex?: number;
      seconds?: number;
      deltaSec?: number;
      leaveVc?: boolean;
      mode?: string;
      minutes?: number;
      effect?: string;
      enabled?: boolean;
      holdSec?: number;
      duckVolumePct?: number;
      bassDb?: number;
      midDb?: number;
      trebleDb?: number;
      bands?: number[];
      q?: number;
      bandIndex?: number;
      gainDb?: number;
      semitones?: number;
      pitchSemitones?: number;
      reverbPct?: number;
      roomSizePct?: number;
      widthPct?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (action === "pause") {
      const paused = toggleMusicPause(guildId);
      sendJson(res, 200, { ok: paused !== null, paused, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "previous") {
      const result = previousMusicTrack(guildId);
      sendJson(res, 200, {
        ...result,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "skip") {
      const skipped = skipMusicTrack(guildId);
      sendJson(res, 200, { ok: Boolean(skipped), music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "loop") {
      const loopMode = cycleMusicLoopMode(guildId);
      sendJson(res, 200, { ok: true, loopMode, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "volume") {
      const vol = Number(body.volumePct);
      if (!Number.isFinite(vol)) {
        sendJson(res, 400, { error: "volumePct must be a number" });
        return true;
      }
      const applied = setMusicVolume(guildId, vol);
      sendJson(res, 200, { ok: true, volumePct: applied, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "seek") {
      const resSeek = seekMusicTrack(guildId, {
        seconds: typeof body.seconds === "number" ? body.seconds : undefined,
        deltaSec: typeof body.deltaSec === "number" ? body.deltaSec : undefined,
      });
      sendJson(res, 200, {
        ok: resSeek.ok,
        elapsedSec: resSeek.elapsedSec,
        durationSec: resSeek.durationSec,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "reorder") {
      const fromIndex = Number(body.fromIndex);
      const toIndex = Number(body.toIndex);
      if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) {
        sendJson(res, 400, { error: "fromIndex and toIndex must be integers" });
        return true;
      }
      const moved = moveMusicQueueItem(guildId, fromIndex, toIndex);
      sendJson(res, 200, { ok: moved, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "shuffle") {
      const count = shuffleMusicQueue(guildId);
      sendJson(res, 200, { ok: true, count, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "fade_stop") {
      const stopped = await fadeOutAndStopMusic(
        guildId,
        Boolean(body.leaveVc),
        1500,
      );
      sendJson(res, 200, { ok: stopped, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "sleep_timer") {
      const validModes: MusicSleepTimerMode[] = [
        "off",
        "after_track",
        "after_queue",
        "duration",
      ];
      const mode: MusicSleepTimerMode = validModes.includes(
        body.mode as MusicSleepTimerMode,
      )
        ? (body.mode as MusicSleepTimerMode)
        : "off";
      const sleepTimer = setMusicSleepTimer(guildId, {
        mode,
        minutes: typeof body.minutes === "number" ? body.minutes : undefined,
        leaveVc: Boolean(body.leaveVc),
      });
      sendJson(res, 200, {
        ok: true,
        sleepTimer,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "effect") {
      const validEffects: MusicAudioEffect[] = [
        "normal",
        "nightcore",
        "lofi",
        "bass",
        "vaporwave",
        "hall",
        "underwater",
        "karaoke",
        "radio",
      ];
      const effect: MusicAudioEffect = validEffects.includes(
        body.effect as MusicAudioEffect,
      )
        ? (body.effect as MusicAudioEffect)
        : "normal";
      const applied = await setMusicAudioEffect(guildId, effect);
      sendJson(res, 200, {
        ok: true,
        effect: applied,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "eq") {
      const applied = await setMusicEq(guildId, {
        bands: Array.isArray(body.bands) ? body.bands : undefined,
        q: typeof body.q === "number" ? body.q : undefined,
        bandIndex: typeof body.bandIndex === "number" ? body.bandIndex : undefined,
        gainDb: typeof body.gainDb === "number" ? body.gainDb : undefined,
        bassDb: typeof body.bassDb === "number" ? body.bassDb : undefined,
        midDb: typeof body.midDb === "number" ? body.midDb : undefined,
        trebleDb: typeof body.trebleDb === "number" ? body.trebleDb : undefined,
      });
      sendJson(res, 200, {
        ok: true,
        eq: applied,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "normalize") {
      const normalized = await setMusicNormalizeVolume(
        guildId,
        typeof body.enabled === "boolean" ? body.enabled : undefined,
      );
      sendJson(res, 200, {
        ok: true,
        normalizeVolume: normalized,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "pitch") {
      const rawPitch = Number(body.semitones ?? body.pitchSemitones ?? 0);
      const pitchSemitones = await setMusicPitch(guildId, rawPitch);
      sendJson(res, 200, {
        ok: true,
        pitchSemitones,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "hall_settings") {
      const applied = await setMusicHallSettings(guildId, {
        reverbPct: typeof body.reverbPct === "number" ? body.reverbPct : undefined,
        roomSizePct: typeof body.roomSizePct === "number" ? body.roomSizePct : undefined,
        widthPct: typeof body.widthPct === "number" ? body.widthPct : undefined,
      });
      sendJson(res, 200, {
        ok: true,
        hall: applied,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "auto_duck") {
      const autoDuckResult = setMusicAutoDuck(guildId, {
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        holdSec:
          typeof body.holdSec === "number" && Number.isFinite(body.holdSec)
            ? body.holdSec
            : undefined,
        duckVolumePct:
          typeof body.duckVolumePct === "number" && Number.isFinite(body.duckVolumePct)
            ? body.duckVolumePct
            : undefined,
      });
      sendJson(res, 200, {
        ok: true,
        autoDuck: autoDuckResult,
        music: getMusicSnapshot(guildId),
      });
      return true;
    }
    if (action === "stop") {
      stopMusicPlayer(guildId, false);
      sendJson(res, 200, { ok: true, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "remove") {
      const idx = Number(body.index);
      const removed = Number.isInteger(idx) ? removeMusicQueueItem(guildId, idx) : null;
      sendJson(res, removed ? 200 : 404, { ok: Boolean(removed), music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "move") {
      const idx = Number(body.index);
      const to = body.direction === "up" ? idx - 1 : idx + 1;
      const moved = Number.isInteger(idx) ? moveMusicQueueItem(guildId, idx, to) : false;
      sendJson(res, moved ? 200 : 400, { ok: moved, music: getMusicSnapshot(guildId) });
      return true;
    }
    sendJson(res, 400, { error: "invalid music control action" });
    return true;
  }

  if (
    method === "GET" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/events"
  ) {
    const guildId = url.searchParams.get("guildId")?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const clientId =
      url.searchParams.get("clientId")?.trim() ||
      `adm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders?.();
    try {
      res.write("retry: 3000\n\n");
    } catch {}
    const sendSse = (ev: unknown) => {
      if (res.writableEnded) return;
      try {
        res.write(`data: ${JSON.stringify(ev)}\n\n`);
      } catch {}
    };
    const unsubscribe = subscribeDjEvents(guildId, clientId, sendSse);
    sendSse({
      type: "listeners",
      count: getDjListenerCount(guildId),
      ts: Date.now(),
    });
    const heartbeat = setInterval(() => {
      if (res.writableEnded) return;
      touchDjListener(guildId, clientId);
      try {
        res.write(": ping\n\n");
      } catch {}
    }, 12_000);
    heartbeat.unref?.();
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(heartbeat);
      unsubscribe();
    };
    res.on("close", cleanup);
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/reaction"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      emoji?: string;
      clientId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (body.clientId) {
      touchDjListener(guildId, body.clientId);
    }
    const result = emitDjReaction(guildId, body.emoji ?? "");
    if (!result.ok) {
      sendJson(res, 400, { error: result.error });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      event: result.event,
      listenerCount: getDjListenerCount(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/playlists"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      name?: string;
      queries?: string[] | string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const name = body.name?.trim().slice(0, 60) ?? "";
    const rawList = Array.isArray(body.queries)
      ? body.queries
      : String(body.queries ?? "").split(/\r?\n/);
    const queries = rawList
      .map((q) => String(q).trim())
      .filter(Boolean)
      .slice(0, 20);
    if (!guildId || !name || queries.length === 0) {
      sendJson(res, 400, {
        error: "guildId、プレイリスト名、1曲以上の曲リストが必要です",
      });
      return true;
    }
    const now = Date.now();
    const entry = {
      id: `pl-${crypto.randomBytes(4).toString("hex")}`,
      guildId,
      name,
      queries,
      createdAt: now,
      updatedAt: now,
    };
    upsertGuildMusicPlaylist(entry);
    sendJson(res, 200, { ok: true, playlist: entry });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/vc-mixer/music/playlists/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/vc-mixer/music/playlists/".length),
    );
    const removed = removeGuildMusicPlaylist(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/playlists/load"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      playlistId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const playlistId = body.playlistId?.trim() ?? "";
    if (!guildId || !playlistId) {
      sendJson(res, 400, { error: "guildId and playlistId are required" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const pl = getGuildMusicPlaylistById(playlistId);
    if (!pl || pl.guildId !== guildId) {
      sendJson(res, 404, { error: "プレイリストが見つかりません" });
      return true;
    }
    let added = 0;
    let failed = 0;
    for (const q of pl.queries) {
      const resolved = await resolveMusicTrack({
        query: q,
        requestedBy: `Playlist: ${pl.name}`,
        allowItunesFallback: false,
      });
      if (!resolved.ok || !resolved.track) {
        failed++;
        continue;
      }
      const enq = enqueueMusicTrack(guildId, resolved.track);
      if (enq.error) {
        failed++;
        break;
      }
      added++;
    }
    sendJson(res, 200, {
      ok: added > 0,
      playlistName: pl.name,
      added,
      failed,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/guild-admin/vc-mixer/music/share-token"
  ) {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      label?: string;
      expiresInDays?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const { record, rawToken } = createGuildDjShareToken(guildId, {
      label: body.label,
      expiresInDays: body.expiresInDays,
    });
    const { tokenHash: _omit, ...safeRecord } = record;
    const sharePath = `/dj/${encodeURIComponent(guildId)}?token=${encodeURIComponent(rawToken)}`;
    const envPublicUrl = (
      process.env.DASHBOARD_PUBLIC_URL?.trim() ||
      config.dashboardPublicUrl ||
      ""
    ).replace(/\/+$/, "");
    const publicBaseUrl =
      envPublicUrl ||
      (detectTailscaleHttpsInfo().httpsUrl || "").replace(/\/+$/, "") ||
      null;
    const shareUrl = publicBaseUrl ? `${publicBaseUrl}${sharePath}` : null;
    sendJson(res, 200, {
      ok: true,
      token: rawToken,
      path: sharePath,
      publicBaseUrl,
      shareUrl,
      record: { ...safeRecord, active: true },
    });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/guild-admin/vc-mixer/music/share-token/")
  ) {
    const guildId = decodeURIComponent(
      url.pathname.slice("/api/guild-admin/vc-mixer/music/share-token/".length),
    ).trim();
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const revokedCount = revokeGuildDjShareTokens(guildId);
    sendJson(res, 200, { ok: true, guildId, revokedCount });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/sfx") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      sfxId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const sfxId = body.sfxId?.trim() ?? "";
    if (!guildId || !isSfxId(sfxId)) {
      sendJson(res, 400, { error: "guildId と有効な sfxId が必要です" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません（先に Discord で /tts join 等を実行してください）",
      });
      return true;
    }
    const ok = enqueueTtsPcm(guildId, synthesizeSfxPcm(sfxId));
    sendJson(res, ok ? 200 : 500, { ok, guildId, sfxId });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/ambient") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      presetId?: string;
      volumePct?: number;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    if (action === "play") {
      const presetId = body.presetId?.trim() ?? "";
      if (!isAmbientPresetId(presetId)) {
        sendJson(res, 400, { error: "有効な presetId が必要です" });
        return true;
      }
      const vol =
        typeof body.volumePct === "number" && Number.isFinite(body.volumePct)
          ? Math.max(1, Math.min(100, Math.round(body.volumePct)))
          : undefined;
      const ok = startAmbientLoop(guildId, presetId, vol);
      sendJson(res, 200, { ok, ambient: getAmbientState(guildId) });
      return true;
    }
    if (action === "volume") {
      const vol = Number(body.volumePct);
      if (!Number.isFinite(vol)) {
        sendJson(res, 400, { error: "volumePct must be a number" });
        return true;
      }
      const applied = setAmbientVolume(guildId, vol);
      sendJson(res, 200, {
        ok: applied !== null,
        volumePct: applied,
        ambient: getAmbientState(guildId),
      });
      return true;
    }
    if (action === "stop") {
      const stopped = stopAmbientLoop(guildId);
      sendJson(res, 200, { ok: stopped });
      return true;
    }
    sendJson(res, 400, { error: "invalid action" });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/tts-speak") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      text?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const text = body.text?.trim() ?? "";
    if (!guildId || !text) {
      sendJson(res, 400, { error: "guildId と読み上げテキストが必要です" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const ok = enqueueTtsText(guildId, text.slice(0, 200));
    sendJson(res, ok ? 200 : 400, { ok, guildId });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/vc-control") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      channelId?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (
      !guildId ||
      (action !== "skip" &&
        action !== "leave" &&
        action !== "toggle_tts" &&
        action !== "join")
    ) {
      sendJson(res, 400, {
        error: "guildId and action (skip|leave|toggle_tts|join) are required",
      });
      return true;
    }
    if (action === "join") {
      const channelId = body.channelId?.trim() ?? "";
      if (!channelId) {
        sendJson(res, 400, { error: "channelId is required" });
        return true;
      }
      if (!options.onJoinVoiceChannel) {
        sendJson(res, 501, { error: "VC 接続機能が利用できません" });
        return true;
      }
      try {
        const joined = await options.onJoinVoiceChannel({ guildId, channelId });
        sendJson(res, 200, {
          ok: true,
          guildId,
          action,
          voiceChannelId: joined.voiceChannelId,
          voiceChannelName: joined.voiceChannelName,
        });
      } catch (err) {
        sendJson(res, 400, {
          error:
            err instanceof Error
              ? err.message
              : "VC への接続に失敗しました",
        });
      }
      return true;
    }
    if (action === "toggle_tts") {
      const ttsEnabled = setTtsReadingEnabled(guildId);
      sendJson(res, 200, {
        ok: ttsEnabled !== null,
        guildId,
        action,
        ttsEnabled: Boolean(ttsEnabled),
      });
      return true;
    }
    const ok =
      action === "skip" ? skipTtsCurrent(guildId) : leaveTtsChannel(guildId);
    sendJson(res, 200, { ok, guildId, action });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/pomodoro") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (action === "toggle") {
      const s = togglePomodoroPause(guildId);
      sendJson(res, s ? 200 : 404, { ok: Boolean(s), paused: s?.paused ?? false });
      return true;
    }
    if (action === "skip") {
      const s = await advancePomodoroPhase(guildId);
      sendJson(res, s ? 200 : 404, { ok: Boolean(s), phase: s?.phase ?? null });
      return true;
    }
    if (action === "bgm") {
      const s = cyclePomodoroAmbientPreset(guildId);
      sendJson(res, s ? 200 : 404, {
        ok: Boolean(s),
        ambientPreset: s?.ambientPreset ?? null,
      });
      return true;
    }
    if (action === "stop") {
      const stopped = stopPomodoroSession(guildId);
      sendJson(res, stopped ? 200 : 404, { ok: stopped });
      return true;
    }
    sendJson(res, 400, { error: "invalid pomodoro action" });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/tts-dict") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      word?: string;
      reading?: string;
      csv?: string;
    };
    const guildId = body.guildId?.trim() ?? "";
    const action = body.action?.trim() ?? "";
    if (!guildId || !action) {
      sendJson(res, 400, { error: "guildId and action are required" });
      return true;
    }
    if (action === "add") {
      const word = body.word?.trim() ?? "";
      const reading = body.reading?.trim() ?? "";
      if (!word || !reading) {
        sendJson(res, 400, { error: "単語と読み方を入力してください" });
        return true;
      }
      const cfg = setGuildTtsDictionaryWord(guildId, word.slice(0, 60), reading.slice(0, 100));
      sendJson(res, 200, { ok: true, dictionary: cfg.dictionary });
      return true;
    }
    if (action === "remove") {
      const word = body.word?.trim() ?? "";
      if (!word) {
        sendJson(res, 400, { error: "削除する単語を指定してください" });
        return true;
      }
      const removed = removeGuildTtsDictionaryWord(guildId, word);
      sendJson(res, removed ? 200 : 404, { ok: removed });
      return true;
    }
    if (action === "import_csv") {
      const csv = String(body.csv ?? "");
      const lines = csv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
      let imported = 0;
      for (const line of lines.slice(0, 200)) {
        const parts = line.split(/[\t,]/);
        if (parts.length < 2) continue;
        const w = parts[0].replace(/^"|"$/g, "").trim();
        const r = parts.slice(1).join(",").replace(/^"|"$/g, "").trim();
        if (!w || !r) continue;
        if (w.toLowerCase() === "word" && r.toLowerCase() === "reading") continue;
        setGuildTtsDictionaryWord(guildId, w.slice(0, 60), r.slice(0, 100));
        imported++;
      }
      sendJson(res, 200, {
        ok: true,
        imported,
        dictionary: getGuildTtsConfig(guildId).dictionary,
      });
      return true;
    }
    sendJson(res, 400, { error: "invalid tts-dict action" });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/guild-admin/vc-mixer/jingle-toggle") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      userId?: string;
      enabled?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    const userId = body.userId?.trim() ?? "";
    if (!guildId || !userId) {
      sendJson(res, 400, { error: "guildId and userId are required" });
      return true;
    }
    if (body.enabled === false) {
      const ok = disableUserVcJingle(guildId, userId);
      sendJson(res, 200, { ok, enabled: false });
      return true;
    }
    const cur = getGuildUserVcJingle(guildId, userId);
    if (!cur) {
      sendJson(res, 404, { error: "jingle entry not found" });
      return true;
    }
    setGuildUserVcJingle({ ...cur, enabled: true, updatedAt: Date.now() });
    sendJson(res, 200, { ok: true, enabled: true });
    return true;
  }
  return false;
}
