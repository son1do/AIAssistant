import crypto from "node:crypto";
import type http from "node:http";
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
import { isTtsActiveInGuild } from "../../discord/ttsManager.js";
import {
  generateAiDjPlaylist,
  generateTrackTrivia,
  generateUpNextSuggestions,
  type AiUpNextSuggestion,
  type TrackTriviaCard,
} from "../../gemini/features.js";
import {
  getGuildMusicFavorites,
  getGuildMusicPlaylistById,
  getGuildMusicPlaylists,
  getGuildMusicTopTracks,
  removeGuildMusicPlaylist,
  toggleGuildMusicFavorite,
  upsertGuildMusicPlaylist,
} from "../../state.js";
import { readJsonBody, sendJson } from "./http.js";

const VALID_EFFECTS: MusicAudioEffect[] = [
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

const TRACK_TRIVIA_CACHE = new Map<
  string,
  { card: TrackTriviaCard; usedModel: string; cachedAt: number }
>();

const UP_NEXT_CACHE = new Map<
  string,
  { suggestions: AiUpNextSuggestion[]; usedModel: string; cachedAt: number }
>();

export function resolveDjRequestedBy(
  raw: unknown,
  fallback: string,
): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
  return cleaned || fallback;
}

export async function getOrGenerateUpNextForGuild(
  guildId: string,
  force = false,
): Promise<
  | {
      ok: true;
      payload: {
        ok: true;
        trackKey: string;
        title: string;
        artist: string;
        suggestions: AiUpNextSuggestion[];
        usedModel: string;
        cached: boolean;
      };
    }
  | { ok: false; status: number; error: string }
> {
  const snap = getMusicSnapshot(guildId);
  if (!snap.current) {
    return { ok: false, status: 404, error: "現在再生中の曲がありません" };
  }
  const title = snap.current.title;
  const artist = snap.current.artist || "";
  const trackKey = `${title.trim().toLowerCase()}::${artist.trim().toLowerCase()}`;
  const cached = UP_NEXT_CACHE.get(trackKey);
  if (!force && cached && Date.now() - cached.cachedAt < 6 * 3600_000) {
    return {
      ok: true,
      payload: {
        ok: true,
        trackKey,
        title,
        artist,
        suggestions: cached.suggestions,
        usedModel: cached.usedModel,
        cached: true,
      },
    };
  }
  try {
    const excludeTitles = [
      title,
      ...snap.queue.slice(0, 8).map((t) => t.title),
      ...snap.history.slice(0, 8).map((t) => t.title),
    ];
    const generated = await generateUpNextSuggestions({
      title,
      artist,
      excludeTitles,
    });
    UP_NEXT_CACHE.set(trackKey, {
      suggestions: generated.suggestions,
      usedModel: generated.usedModel,
      cachedAt: Date.now(),
    });
    if (UP_NEXT_CACHE.size > 120) {
      const oldestKey = UP_NEXT_CACHE.keys().next().value;
      if (oldestKey) UP_NEXT_CACHE.delete(oldestKey);
    }
    return {
      ok: true,
      payload: {
        ok: true,
        trackKey,
        title,
        artist,
        suggestions: generated.suggestions,
        usedModel: generated.usedModel,
        cached: false,
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error:
        err instanceof Error
          ? err.message
          : "AI おすすめ曲の生成に失敗しました",
    };
  }
}

export interface SharedWebDjMusicInput {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  url: URL;
  method: string;
  /** "/search", "/play", "/control", "/events", "/playlists", "/playlists/:id" など */
  actionPath: string;
  /** 共有ページの場合は URL パスで認可済みの guildId を固定指定。管理画面の場合は未指定（body/query から取得） */
  fixedGuildId?: string;
  defaultRequestedBy: string;
  enforceGuildOwnership?: boolean;
}

/**
 * 管理画面（`/api/guild-admin/vc-mixer/music/*`）と共有 Web DJ ブース（`/api/dj/:guildId/*`）の
 * 共通音楽操作エンドポイントを一括処理する。
 */
export async function handleSharedWebDjMusicAction(
  input: SharedWebDjMusicInput,
): Promise<boolean> {
  const {
    req,
    res,
    url,
    method,
    actionPath,
    fixedGuildId,
    defaultRequestedBy,
    enforceGuildOwnership = false,
  } = input;

  const resolveGuildId = (bodyGuildId?: unknown): string => {
    if (fixedGuildId) return fixedGuildId;
    return typeof bodyGuildId === "string" ? bodyGuildId.trim() : "";
  };

  // GET /events (リアルタイムリアクション＆視聴人数・音量 SSE)
  if (method === "GET" && actionPath === "/events") {
    const guildId = resolveGuildId(url.searchParams.get("guildId") ?? "");
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const clientId =
      url.searchParams.get("clientId")?.trim() ||
      `dj-${crypto.randomBytes(4).toString("hex")}`;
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
    }, 20_000);
    heartbeat.unref();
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

  // POST /reaction
  if (method === "POST" && actionPath === "/reaction") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      emoji?: string;
    };
    const guildId = resolveGuildId(body.guildId);
    const emoji = String(body.emoji ?? "").trim();
    if (!guildId || !emoji) {
      sendJson(res, 400, { error: "guildId and emoji are required" });
      return true;
    }
    const ev = emitDjReaction(guildId, emoji);
    if (!ev) {
      sendJson(res, 400, { error: "対応していないリアクション絵文字です" });
      return true;
    }
    sendJson(res, 200, { ok: true, event: ev });
    return true;
  }

  // POST /search
  if (method === "POST" && actionPath === "/search") {
    const body = (await readJsonBody(req)) as {
      query?: string;
      limit?: number;
    };
    const query = body.query?.trim() ?? "";
    if (!query) {
      sendJson(res, 400, { error: "検索キーワードを入力してください" });
      return true;
    }
    const candidates = await searchMusicCandidates(query, body.limit ?? 5);
    sendJson(res, 200, { ok: true, query, candidates });
    return true;
  }

  // POST /import-playlist
  if (method === "POST" && actionPath === "/import-playlist") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      url?: string;
      mode?: string;
      name?: string;
      limit?: number;
      requestedBy?: string;
    };
    const guildId = resolveGuildId(body.guildId);
    const playlistUrl = body.url?.trim() ?? "";
    const mode = body.mode?.trim() || "queue";
    if (!guildId || !playlistUrl) {
      sendJson(res, 400, { error: "プレイリスト URL を入力してください" });
      return true;
    }
    const extracted = await extractExternalPlaylistEntries(
      playlistUrl,
      body.limit ?? 20,
    );
    if (!extracted.ok || extracted.entries.length === 0) {
      sendJson(res, 400, {
        error: extracted.error ?? "プレイリストの取り込みに失敗しました",
      });
      return true;
    }
    if (mode === "save") {
      const now = Date.now();
      const entry = {
        id: `pl-${crypto.randomBytes(4).toString("hex")}`,
        guildId,
        name: (body.name?.trim() || extracted.playlistTitle || "外部プレイリスト").slice(0, 60),
        queries: extracted.entries.map((e) => e.url).slice(0, 20),
        createdAt: now,
        updatedAt: now,
      };
      upsertGuildMusicPlaylist(entry);
      sendJson(res, 200, {
        ok: true,
        mode: "save",
        playlist: entry,
        playlists: getGuildMusicPlaylists(guildId),
        extractedCount: extracted.entries.length,
        sourceLabel: extracted.sourceLabel,
      });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const requester = resolveDjRequestedBy(body.requestedBy, defaultRequestedBy);
    let added = 0;
    let failed = 0;
    for (const item of extracted.entries) {
      const resolved = await resolveMusicTrack({
        query: item.url,
        requestedBy: requester,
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
      mode: "queue",
      playlistTitle: extracted.playlistTitle,
      sourceLabel: extracted.sourceLabel,
      added,
      enqueuedCount: added,
      failed,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  // POST /upload
  if (method === "POST" && actionPath === "/upload") {
    const body = (await readJsonBody(req, 24 * 1024 * 1024)) as {
      guildId?: string;
      fileName?: string;
      dataBase64?: string;
      requestedBy?: string;
    };
    const guildId = resolveGuildId(body.guildId);
    const fileName = body.fileName?.trim() ?? "";
    const dataBase64 = body.dataBase64?.trim() ?? "";
    if (!guildId || !fileName || !dataBase64) {
      sendJson(res, 400, { error: "音声ファイルデータが不足しています" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const cleanB64 = dataBase64.replace(/^data:[^;]+;base64,/, "");
    const buf = Buffer.from(cleanB64, "base64");
    if (buf.length === 0 || buf.length > 16 * 1024 * 1024) {
      sendJson(res, 400, { error: "ファイルサイズは 16MB 以下にしてください" });
      return true;
    }
    const resolved = await createTrackFromUploadedBuffer({
      buffer: buf,
      fileName,
      requestedBy: resolveDjRequestedBy(body.requestedBy, defaultRequestedBy),
    });
    if (!resolved.ok) {
      sendJson(res, 400, {
        error: resolved.error || "音声ファイルのデコードに失敗しました",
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
      title: resolved.track.title,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  // POST /up-next
  if (method === "POST" && actionPath === "/up-next") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      force?: boolean;
    };
    const guildId = resolveGuildId(body.guildId);
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const result = await getOrGenerateUpNextForGuild(
      guildId,
      Boolean(body.force),
    );
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return true;
    }
    sendJson(res, 200, result.payload);
    return true;
  }

  // POST /trivia
  if (method === "POST" && actionPath === "/trivia") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      title?: string;
      artist?: string;
      force?: boolean;
    };
    const guildId = resolveGuildId(body.guildId);
    const snap = guildId ? getMusicSnapshot(guildId) : null;
    const title = body.title?.trim() || snap?.current?.title || "";
    const artist = body.artist?.trim() || snap?.current?.artist || "";
    if (!title) {
      sendJson(res, 400, {
        error: "解説を生成する再生中の曲が見つかりません",
      });
      return true;
    }
    const cacheKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    const cached = TRACK_TRIVIA_CACHE.get(cacheKey);
    if (!body.force && cached && Date.now() - cached.cachedAt < 24 * 3600_000) {
      sendJson(res, 200, {
        ok: true,
        cached: true,
        title,
        artist,
        usedModel: cached.usedModel,
        trivia: cached.card,
      });
      return true;
    }
    try {
      const generated = await generateTrackTrivia({ title, artist });
      TRACK_TRIVIA_CACHE.set(cacheKey, {
        card: generated.card,
        usedModel: generated.usedModel,
        cachedAt: Date.now(),
      });
      if (TRACK_TRIVIA_CACHE.size > 120) {
        const oldestKey = TRACK_TRIVIA_CACHE.keys().next().value;
        if (oldestKey) TRACK_TRIVIA_CACHE.delete(oldestKey);
      }
      sendJson(res, 200, {
        ok: true,
        cached: false,
        title,
        artist,
        usedModel: generated.usedModel,
        trivia: generated.card,
      });
    } catch (err) {
      sendJson(res, 500, {
        error:
          err instanceof Error
            ? err.message
            : "曲の解説生成に失敗しました",
      });
    }
    return true;
  }

  // POST /lyrics
  if (method === "POST" && actionPath === "/lyrics") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      title?: string;
      artist?: string;
      durationSec?: number;
      force?: boolean;
    };
    const guildId = resolveGuildId(body.guildId);
    const snap = guildId ? getMusicSnapshot(guildId) : null;
    const title = body.title?.trim() || snap?.current?.title || "";
    const artist = body.artist?.trim() || snap?.current?.artist || "";
    const durationSec =
      typeof body.durationSec === "number"
        ? body.durationSec
        : snap?.current?.durationSec;
    if (!title) {
      sendJson(res, 400, { error: "歌詞を検索する曲名が見つかりません" });
      return true;
    }
    const lyrics = await fetchTrackLyrics({
      title,
      artist,
      durationSec,
      force: Boolean(body.force),
    });
    sendJson(res, 200, { ok: true, lyrics });
    return true;
  }

  // POST /ai-dj
  if (method === "POST" && actionPath === "/ai-dj") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      mood?: string;
      count?: number;
      mode?: string;
      playlistName?: string;
      requestedBy?: string;
      tracks?: Array<{
        title?: string;
        artist?: string;
        query?: string;
        reason?: string;
      }>;
    };
    const guildId = resolveGuildId(body.guildId);
    const mood = body.mood?.trim() ?? "";
    const mode = body.mode?.trim() || "enqueue";
    const count = Math.max(2, Math.min(10, Math.round(Number(body.count ?? 5))));
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    if (mode !== "preview" && mode !== "save_playlist" && !isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }

    let selectedTracks: Array<{
      title: string;
      artist: string;
      query: string;
      reason: string;
    }> = [];
    let usedModel = "";

    if (Array.isArray(body.tracks) && body.tracks.length > 0) {
      selectedTracks = body.tracks
        .map((t) => ({
          title: String(t.title ?? "").trim(),
          artist: String(t.artist ?? "").trim(),
          query:
            String(t.query ?? "").trim() ||
            `${String(t.artist ?? "").trim()} ${String(t.title ?? "").trim()}`.trim(),
          reason: String(t.reason ?? "").trim(),
        }))
        .filter((t) => Boolean(t.query))
        .slice(0, 10);
    } else {
      if (!mood) {
        sendJson(res, 400, {
          error: "気分やテーマ（例: 深夜の作業向け Lo-Fi）を入力してください",
        });
        return true;
      }
      const snap = getMusicSnapshot(guildId);
      const excludeTitles = [
        ...(snap.current ? [snap.current.title] : []),
        ...snap.queue.map((q) => q.title),
        ...snap.history.slice(0, 10).map((h) => h.title),
      ];
      try {
        const aiRes = await generateAiDjPlaylist({
          mood,
          count,
          excludeTitles,
        });
        selectedTracks = aiRes.tracks;
        usedModel = aiRes.usedModel;
      } catch (err) {
        sendJson(res, 500, {
          error:
            err instanceof Error
              ? err.message
              : "AI オート DJ の選曲に失敗しました",
        });
        return true;
      }
    }

    if (mode === "preview") {
      sendJson(res, 200, {
        ok: true,
        mode: "preview",
        mood,
        usedModel,
        tracks: selectedTracks,
      });
      return true;
    }

    if (mode === "save_playlist") {
      const now = Date.now();
      const name = (
        body.playlistName?.trim() || `AI DJ: ${mood || "おすすめ"}`
      ).slice(0, 60);
      const entry = {
        id: `pl-${crypto.randomBytes(4).toString("hex")}`,
        guildId,
        name,
        queries: selectedTracks.map((t) => t.query).slice(0, 20),
        createdAt: now,
        updatedAt: now,
      };
      upsertGuildMusicPlaylist(entry);
      sendJson(res, 200, {
        ok: true,
        mode: "save_playlist",
        playlist: entry,
        playlists: getGuildMusicPlaylists(guildId),
        tracks: selectedTracks,
        usedModel,
      });
      return true;
    }

    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const requester = resolveDjRequestedBy(
      body.requestedBy,
      `${defaultRequestedBy} / AI DJ`,
    );
    let added = 0;
    let failed = 0;
    const enqueuedTitles: string[] = [];
    for (const t of selectedTracks) {
      const resolved = await resolveMusicTrack({
        query: t.query,
        requestedBy: requester,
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
      enqueuedTitles.push(resolved.track.title);
    }
    sendJson(res, 200, {
      ok: added > 0,
      mode: "enqueue",
      mood,
      usedModel,
      added,
      enqueuedCount: added,
      failed,
      enqueuedTitles,
      tracks: selectedTracks,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  // POST /favorite
  if (method === "POST" && actionPath === "/favorite") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      key?: string;
      title?: string;
      artist?: string;
      query?: string;
      url?: string;
      durationSec?: number;
    };
    const guildId = resolveGuildId(body.guildId);
    if (!guildId || (!body.key?.trim() && !body.title?.trim())) {
      sendJson(res, 400, { error: "guildId と曲情報が必要です" });
      return true;
    }
    const updated = toggleGuildMusicFavorite(guildId, {
      key: body.key?.trim(),
      title: body.title?.trim(),
      artist: body.artist?.trim(),
      query: body.query?.trim(),
      url: body.url?.trim(),
      durationSec:
        typeof body.durationSec === "number" ? body.durationSec : undefined,
    });
    sendJson(res, updated ? 200 : 400, {
      ok: Boolean(updated),
      entry: updated,
      favorites: getGuildMusicFavorites(guildId),
      topTracks: getGuildMusicTopTracks(guildId, 10),
    });
    return true;
  }

  // POST /play
  if (method === "POST" && actionPath === "/play") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      query?: string;
      requestedBy?: string;
    };
    const guildId = resolveGuildId(body.guildId);
    const query = body.query?.trim() ?? "";
    if (!guildId || !query) {
      sendJson(res, 400, { error: "曲名または URL を入力してください" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 409, {
        error: "このサーバーで Bot が VC に接続していません",
      });
      return true;
    }
    const resolved = await resolveMusicTrack({
      query,
      requestedBy: resolveDjRequestedBy(body.requestedBy, defaultRequestedBy),
      allowItunesFallback: false,
    });
    if (!resolved.ok || !resolved.track) {
      sendJson(res, 400, { error: resolved.error ?? "曲を取得できませんでした" });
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
      title: resolved.track.title,
      track: {
        id: resolved.track.id,
        title: resolved.track.title,
        artist: resolved.track.artist,
        sourceLabel: resolved.track.sourceLabel,
      },
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  // POST /control
  if (method === "POST" && actionPath === "/control") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      action?: string;
      volumePct?: number;
      index?: number;
      fromIndex?: number;
      toIndex?: number;
      direction?: "up" | "down";
      seconds?: number;
      deltaSec?: number;
      positionSec?: number;
      durationMs?: number;
      mode?: string;
      minutes?: number;
      leaveVc?: boolean;
      effect?: string;
      bandIndex?: number;
      gainDb?: number;
      bassDb?: number;
      midDb?: number;
      trebleDb?: number;
      bands?: number[];
      q?: number;
      enabled?: boolean;
      semitones?: number;
      pitchSemitones?: number;
      reverbPct?: number;
      roomSizePct?: number;
      widthPct?: number;
      duckVolumePct?: number;
      holdSec?: number;
    };
    const guildId = resolveGuildId(body.guildId);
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
      const volumePct = Number(body.volumePct);
      if (!Number.isFinite(volumePct)) {
        sendJson(res, 400, { error: "volumePct is required" });
        return true;
      }
      const next = setMusicVolume(guildId, volumePct);
      sendJson(res, 200, { ok: true, volumePct: next, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "seek") {
      const sec =
        typeof body.seconds === "number"
          ? body.seconds
          : typeof body.positionSec === "number"
            ? body.positionSec
            : undefined;
      const resSeek = seekMusicTrack(guildId, {
        seconds: sec,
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
        sendJson(res, 400, { error: "fromIndex and toIndex are required" });
        return true;
      }
      const ok = moveMusicQueueItem(guildId, fromIndex, toIndex);
      sendJson(res, 200, { ok, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "shuffle") {
      const count = shuffleMusicQueue(guildId);
      sendJson(res, 200, { ok: true, count, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "fade_stop") {
      const durationMs = Math.max(
        300,
        Math.min(8000, Number(body.durationMs ?? 1500)),
      );
      const ok = await fadeOutAndStopMusic(
        guildId,
        Boolean(body.leaveVc),
        durationMs,
      );
      sendJson(res, 200, { ok, music: getMusicSnapshot(guildId) });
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
      const effect: MusicAudioEffect = VALID_EFFECTS.includes(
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
      const next = setMusicAutoDuck(guildId, {
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        duckVolumePct:
          typeof body.duckVolumePct === "number" && Number.isFinite(body.duckVolumePct)
            ? body.duckVolumePct
            : undefined,
        holdSec:
          typeof body.holdSec === "number" && Number.isFinite(body.holdSec)
            ? body.holdSec
            : undefined,
      });
      sendJson(res, 200, {
        ok: true,
        autoDuck: next,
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
      const ok = Number.isInteger(idx) ? moveMusicQueueItem(guildId, idx, to) : false;
      sendJson(res, ok ? 200 : 400, { ok, music: getMusicSnapshot(guildId) });
      return true;
    }
    sendJson(res, 400, { error: "Unsupported music control action" });
    return true;
  }

  // POST /playlists
  if (method === "POST" && actionPath === "/playlists") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      name?: string;
      queries?: string[] | string;
    };
    const guildId = resolveGuildId(body.guildId);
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
        error: "プレイリスト名と 1 曲以上の曲リストが必要です",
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
    sendJson(res, 200, {
      ok: true,
      playlist: entry,
      playlists: getGuildMusicPlaylists(guildId),
    });
    return true;
  }

  // POST /playlists/load
  if (method === "POST" && actionPath === "/playlists/load") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      playlistId?: string;
      requestedBy?: string;
    };
    const guildId = resolveGuildId(body.guildId);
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
    const requester = resolveDjRequestedBy(
      body.requestedBy,
      `Playlist: ${pl.name}`,
    );
    let added = 0;
    let failed = 0;
    for (const q of pl.queries) {
      try {
        const resolved = await resolveMusicTrack({
          query: q,
          requestedBy: requester,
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
      } catch {
        failed++;
      }
    }
    sendJson(res, 200, {
      ok: added > 0,
      playlistName: pl.name,
      added,
      enqueuedCount: added,
      failed,
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  // DELETE /playlists/:id
  if (method === "DELETE" && actionPath.startsWith("/playlists/")) {
    const id = decodeURIComponent(actionPath.slice("/playlists/".length));
    if (enforceGuildOwnership && fixedGuildId) {
      const pl = getGuildMusicPlaylistById(id);
      if (!pl || pl.guildId !== fixedGuildId) {
        sendJson(res, 404, { error: "プレイリストが見つかりません" });
        return true;
      }
    }
    const removed = removeGuildMusicPlaylist(id);
    sendJson(res, removed ? 200 : 404, { ok: removed, id });
    return true;
  }

  return false;
}
