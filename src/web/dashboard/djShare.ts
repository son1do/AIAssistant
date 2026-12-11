import crypto from "node:crypto";
import type http from "node:http";
import { fetchTrackLyrics } from "../../discord/lyricsManager.js";
import {
  createTrackFromUploadedBuffer,
  cycleMusicLoopMode,
  emitDjReaction,
  enqueueMusicTrack,
  extractExternalPlaylistEntries,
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
  getTtsSessionInfo,
  isTtsActiveInGuild,
  leaveTtsChannel,
} from "../../discord/ttsManager.js";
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
import {
  buildGuildDjOgpPreviewHtml,
  buildGuildDjShareHtml,
  type DjShareOgpInfo,
} from "../ui/djSharePage.js";
import {
  extractPresentedToken,
  findValidGuildDjShareToken,
  getActiveGuildDjShareTokenMeta,
} from "./accessControl.js";
import { detectTailscaleHttpsInfo, readJsonBody, sendJson } from "./http.js";
import type { DashboardOptions } from "./types.js";

const SHARE_TRIVIA_CACHE = new Map<
  string,
  { card: TrackTriviaCard; usedModel: string; cachedAt: number }
>();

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

function authorizeGuildDjRequest(
  req: http.IncomingMessage,
  url: URL,
  guildId: string,
  adminToken?: string,
): { ok: boolean; label: string } {
  const presented = extractPresentedToken(req, url);
  if (!presented) return { ok: false, label: "missing" };
  const djRec = findValidGuildDjShareToken(guildId, presented);
  if (djRec) return { ok: true, label: djRec.label };
  if (adminToken && presented.length === adminToken.length) {
    try {
      if (
        crypto.timingSafeEqual(
          Buffer.from(presented, "utf8"),
          Buffer.from(adminToken, "utf8"),
        )
      ) {
        return { ok: true, label: "管理者" };
      }
    } catch {}
  }
  return { ok: false, label: "unauthorized" };
}

function resolveGuildMeta(
  guildId: string,
  options: Pick<DashboardOptions, "token" | "getClientStats">,
): { guildName: string; voiceChannelName: string } {
  const stats = options.getClientStats?.();
  const guildName = stats?.guildNames?.[guildId] ?? guildId;
  const tts = getTtsSessionInfo(guildId);
  const voiceChannelName = tts
    ? stats?.voiceChannels?.find((c) => c.id === tts.voiceChannelId)?.name ??
      tts.voiceChannelId
    : "";
  return { guildName, voiceChannelName };
}

function isOgpCrawlerUserAgent(uaHeader: string | undefined): boolean {
  if (!uaHeader) return false;
  return /Discordbot|Twitterbot|Slackbot|facebookexternalhit|WhatsApp|Line|TelegramBot/i.test(
    uaHeader,
  );
}

function resolveRequestBaseUrl(req: http.IncomingMessage): string {
  const envPublic = process.env.DASHBOARD_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (envPublic) return envPublic;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto =
    typeof protoHeader === "string" && protoHeader.trim()
      ? protoHeader.split(",")[0].trim()
      : "https";
  if (typeof host === "string" && host.trim() && !host.startsWith("127.0.0.1")) {
    return `${proto}://${host.trim()}`;
  }
  const tsUrl = detectTailscaleHttpsInfo().httpsUrl;
  if (tsUrl) return tsUrl.replace(/\/+$/, "");
  return typeof host === "string" && host.trim() ? `http://${host.trim()}` : "";
}

function buildDjOgpInfo(
  req: http.IncomingMessage,
  guildId: string,
  options: Pick<DashboardOptions, "token" | "getClientStats">,
): DjShareOgpInfo {
  const { guildName, voiceChannelName } = resolveGuildMeta(guildId, options);
  const snap = getMusicSnapshot(guildId);
  const tts = getTtsSessionInfo(guildId);
  const baseUrl = resolveRequestBaseUrl(req);
  const cleanUrl = baseUrl
    ? `${baseUrl}/dj/${encodeURIComponent(guildId)}`
    : undefined;

  let description: string;
  if (snap.current) {
    const qNote = snap.queue.length > 0 ? `（待機キュー ${snap.queue.length}曲）` : "";
    description = `${snap.paused ? "⏸️ 一時停止中" : "▶️ 再生中"}: ${snap.current.title} — ${snap.current.artist}${qNote} | ブラウザから選曲・キュー操作・EQ・エフェクトが使えます`;
  } else if (tts) {
    description = `🟢 VC 接続中${voiceChannelName ? ` (${voiceChannelName})` : ""} | ブラウザから選曲・AI オート DJ・キュー操作・EQ・エフェクトが使えます`;
  } else {
    description = `🎧 ${guildName} 専用 Web DJ ブース | ブラウザから曲の再生・キュー操作・プレイリスト管理ができます`;
  }

  return {
    title: `🎵 ${guildName} — Web DJ ブース`,
    description,
    siteName: "Discord Gemini Bot · Web DJ",
    imageUrl: snap.current?.thumbnail || undefined,
    url: cleanUrl,
    themeColor: snap.current ? "#1db954" : "#60a5fa",
  };
}

/**
 * ギルド別共有 Web DJ ブース（`/dj/:guildId` および `/api/dj/:guildId/*`）を処理する。
 * 対象ギルドに紐づく有効な共有トークン（または管理者トークン）のみを許可し、他ギルド・管理 API へは一切越境させない。
 */
export async function handleDjShareRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  options: Pick<
    DashboardOptions,
    "token" | "getClientStats" | "onJoinVoiceChannel"
  >,
): Promise<boolean> {
  const method = req.method ?? "GET";

  // 1. 共有 HTML ページ: GET /dj/:guildId
  if (method === "GET" && url.pathname.startsWith("/dj/")) {
    const guildId = decodeURIComponent(url.pathname.slice("/dj/".length)).replace(
      /\/+$/,
      "",
    );
    if (!guildId || guildId.includes("/")) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return true;
    }
    const auth = authorizeGuildDjRequest(req, url, guildId, options.token);
    if (!auth.ok) {
      // Discord 等の OGP クローラーがトークンなし URL を展開する際、共有リンクが有効なギルドのみ OGP プレビューを返す
      if (
        isOgpCrawlerUserAgent(req.headers["user-agent"]) &&
        getActiveGuildDjShareTokenMeta(guildId)
      ) {
        const ogp = buildDjOgpInfo(req, guildId, options);
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(buildGuildDjOgpPreviewHtml(ogp));
        return true;
      }
      res.writeHead(401, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(
        `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>アクセス拒否 — Web DJ ブース</title></head><body style="font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="max-width:440px;padding:24px;border-radius:12px;background:#1e293b;border:1px solid #334155"><h2 style="margin-top:0">🔒 共有リンクが無効です</h2><p style="color:#94a3b8;line-height:1.6">このサーバーの Web DJ ブース共有トークンが無効・期限切れ・または停止されています。管理者に新しい共有リンクの発行を依頼してください。</p></div></body></html>`,
      );
      return true;
    }
    const { guildName } = resolveGuildMeta(guildId, options);
    const ogp = buildDjOgpInfo(req, guildId, options);
    const html = buildGuildDjShareHtml(guildId, guildName, ogp);
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(html);
    return true;
  }

  // 2. ギルド共有専用 API: /api/dj/:guildId/...
  if (!url.pathname.startsWith("/api/dj/")) {
    return false;
  }

  const rest = url.pathname.slice("/api/dj/".length);
  const slashIdx = rest.indexOf("/");
  if (slashIdx <= 0) {
    sendJson(res, 404, { error: "Not Found" });
    return true;
  }
  const guildId = decodeURIComponent(rest.slice(0, slashIdx));
  const subPath = rest.slice(slashIdx); // e.g. "/state", "/control"

  const auth = authorizeGuildDjRequest(req, url, guildId, options.token);
  if (!auth.ok) {
    sendJson(res, 401, { error: "Unauthorized" });
    return true;
  }

  // GET /api/dj/:guildId/state
  if (method === "GET" && subPath === "/state") {
    const clientId = url.searchParams.get("clientId")?.trim() || "";
    if (clientId) {
      touchDjListener(guildId, clientId);
    }
    const { guildName, voiceChannelName } = resolveGuildMeta(guildId, options);
    const tts = getTtsSessionInfo(guildId);
    const voiceChannels = (options.getClientStats?.()?.voiceChannels ?? [])
      .filter((c) => c.guildId === guildId)
      .map((c) => ({ id: c.id, name: c.name }));
    sendJson(res, 200, {
      guildId,
      guildName,
      connected: Boolean(tts),
      voiceChannelId: tts?.voiceChannelId ?? null,
      voiceChannelName,
      voiceChannels,
      music: getMusicSnapshot(guildId),
      playlists: getGuildMusicPlaylists(guildId),
      topTracks: getGuildMusicTopTracks(guildId, 10),
      favorites: getGuildMusicFavorites(guildId),
    });
    return true;
  }

  // POST /api/dj/:guildId/vc (Bot を VC に接続・移動・切断)
  if (method === "POST" && subPath === "/vc") {
    const body = (await readJsonBody(req)) as {
      action?: string;
      channelId?: string;
    };
    const action = body.action?.trim() ?? "";
    if (action !== "join" && action !== "leave") {
      sendJson(res, 400, { error: "action (join|leave) is required" });
      return true;
    }
    if (action === "leave") {
      const ok = leaveTtsChannel(guildId);
      sendJson(res, 200, { ok, connected: false });
      return true;
    }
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
        connected: true,
        voiceChannelId: joined.voiceChannelId,
        voiceChannelName: joined.voiceChannelName,
      });
    } catch (err) {
      sendJson(res, 400, {
        error:
          err instanceof Error ? err.message : "VC への接続に失敗しました",
      });
    }
    return true;
  }

  // GET /api/dj/:guildId/events (リアルタイムリアクション＆視聴人数 SSE)
  if (method === "GET" && subPath === "/events") {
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

  // POST /api/dj/:guildId/reaction
  if (method === "POST" && subPath === "/reaction") {
    const body = (await readJsonBody(req)) as { emoji?: string; clientId?: string };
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

  // POST /api/dj/:guildId/search
  if (method === "POST" && subPath === "/search") {
    const body = (await readJsonBody(req)) as { query?: string; limit?: number };
    const query = body.query?.trim() ?? "";
    if (!query) {
      sendJson(res, 400, { error: "query is required" });
      return true;
    }
    const candidates = await searchMusicCandidates(
      query,
      typeof body.limit === "number" ? body.limit : 5,
    );
    sendJson(res, 200, { ok: true, candidates });
    return true;
  }

  // POST /api/dj/:guildId/play
  if (method === "POST" && subPath === "/play") {
    const body = (await readJsonBody(req)) as { query?: string; requestedBy?: string };
    const query = body.query?.trim() ?? "";
    if (!query) {
      sendJson(res, 400, { error: "query is required" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 400, {
        error: "このサーバーで Bot が VC に接続されていません（先に /music play または /tts join を実行してください）",
      });
      return true;
    }
    const resolved = await resolveMusicTrack({
      query,
      requestedBy: resolveDjRequestedBy(body.requestedBy, `共有DJ (${auth.label})`),
      allowItunesFallback: false,
    });
    if (!resolved.ok || !resolved.track) {
      sendJson(res, 400, { error: resolved.error || "曲を取得できませんでした" });
      return true;
    }
    const track = resolved.track;
    const enq = enqueueMusicTrack(guildId, track);
    sendJson(res, 200, {
      ok: true,
      startedImmediately: enq.startedImmediately,
      position: enq.position,
      track: {
        id: track.id,
        title: track.title,
        artist: track.artist,
        durationSec: track.durationSec,
        sourceLabel: track.sourceLabel,
      },
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  // POST /api/dj/:guildId/control
  if (method === "POST" && subPath === "/control") {
    const body = (await readJsonBody(req)) as {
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
    const action = body.action?.trim() ?? "";
    if (!action) {
      sendJson(res, 400, { error: "action is required" });
      return true;
    }
    if (action === "pause") {
      const paused = toggleMusicPause(guildId);
      sendJson(res, 200, { ok: paused !== null, paused, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "previous") {
      const result = previousMusicTrack(guildId);
      sendJson(res, 200, { ok: result.ok, mode: result.mode, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "skip") {
      const skipped = skipMusicTrack(guildId);
      sendJson(res, 200, { ok: Boolean(skipped), music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "shuffle") {
      const count = shuffleMusicQueue(guildId);
      sendJson(res, 200, { ok: true, count, music: getMusicSnapshot(guildId) });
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
    if (action === "move") {
      const idx = Number(body.index);
      const to = body.direction === "up" ? idx - 1 : idx + 1;
      const moved = Number.isInteger(idx) ? moveMusicQueueItem(guildId, idx, to) : false;
      sendJson(res, 200, { ok: moved, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "remove") {
      const idx = Number(body.index);
      const removed = Number.isInteger(idx) ? removeMusicQueueItem(guildId, idx) : null;
      sendJson(res, removed ? 200 : 404, { ok: Boolean(removed), music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "sleep_timer") {
      const mode = (body.mode ?? "off") as MusicSleepTimerMode;
      const timer = setMusicSleepTimer(guildId, {
        mode:
          mode === "after_track" || mode === "after_queue" || mode === "duration"
            ? mode
            : "off",
        minutes: typeof body.minutes === "number" ? body.minutes : undefined,
        leaveVc: Boolean(body.leaveVc),
      });
      sendJson(res, 200, { ok: true, sleepTimer: timer, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "effect") {
      const effect: MusicAudioEffect = VALID_EFFECTS.includes(body.effect as MusicAudioEffect)
        ? (body.effect as MusicAudioEffect)
        : "normal";
      const applied = await setMusicAudioEffect(guildId, effect);
      sendJson(res, 200, { ok: true, effect: applied, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "eq") {
      const applied = await setMusicEq(guildId, {
        bands: Array.isArray(body.bands) ? body.bands : undefined,
        q: typeof body.q === "number" && Number.isFinite(body.q) ? body.q : undefined,
        bandIndex: typeof body.bandIndex === "number" && Number.isFinite(body.bandIndex) ? body.bandIndex : undefined,
        gainDb: typeof body.gainDb === "number" && Number.isFinite(body.gainDb) ? body.gainDb : undefined,
        bassDb: typeof body.bassDb === "number" && Number.isFinite(body.bassDb) ? body.bassDb : undefined,
        midDb: typeof body.midDb === "number" && Number.isFinite(body.midDb) ? body.midDb : undefined,
        trebleDb: typeof body.trebleDb === "number" && Number.isFinite(body.trebleDb) ? body.trebleDb : undefined,
      });
      sendJson(res, 200, { ok: true, eq: applied, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "normalize") {
      const normalized = await setMusicNormalizeVolume(
        guildId,
        typeof body.enabled === "boolean" ? body.enabled : undefined,
      );
      sendJson(res, 200, { ok: true, normalizeVolume: normalized, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "pitch") {
      const rawPitch = Number(body.semitones ?? body.pitchSemitones ?? 0);
      const pitchSemitones = await setMusicPitch(guildId, rawPitch);
      sendJson(res, 200, { ok: true, pitchSemitones, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "hall_settings") {
      const applied = await setMusicHallSettings(guildId, {
        reverbPct: typeof body.reverbPct === "number" ? body.reverbPct : undefined,
        roomSizePct: typeof body.roomSizePct === "number" ? body.roomSizePct : undefined,
        widthPct: typeof body.widthPct === "number" ? body.widthPct : undefined,
      });
      sendJson(res, 200, { ok: true, hall: applied, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "auto_duck") {
      const autoDuckResult = setMusicAutoDuck(guildId, {
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        holdSec: typeof body.holdSec === "number" && Number.isFinite(body.holdSec) ? body.holdSec : undefined,
        duckVolumePct:
          typeof body.duckVolumePct === "number" && Number.isFinite(body.duckVolumePct)
            ? body.duckVolumePct
            : undefined,
      });
      sendJson(res, 200, { ok: true, autoDuck: autoDuckResult, music: getMusicSnapshot(guildId) });
      return true;
    }
    if (action === "stop") {
      stopMusicPlayer(guildId, false);
      sendJson(res, 200, { ok: true, music: getMusicSnapshot(guildId) });
      return true;
    }
    sendJson(res, 400, { error: "Unsupported action" });
    return true;
  }

  // POST /api/dj/:guildId/trivia
  if (method === "POST" && subPath === "/trivia") {
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      force?: boolean;
    };
    const snap = getMusicSnapshot(guildId);
    if (!snap.current) {
      sendJson(res, 400, { error: "現在再生中のトラックがありません" });
      return true;
    }
    const title = snap.current.title.slice(0, 140);
    const artist = snap.current.artist.slice(0, 100);
    const trackKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    const existing = !body.force ? SHARE_TRIVIA_CACHE.get(trackKey) : undefined;
    if (existing) {
      sendJson(res, 200, {
        ok: true,
        trackKey,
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
      if (SHARE_TRIVIA_CACHE.size >= 50) {
        const oldestKey = SHARE_TRIVIA_CACHE.keys().next().value;
        if (oldestKey) SHARE_TRIVIA_CACHE.delete(oldestKey);
      }
      SHARE_TRIVIA_CACHE.set(trackKey, {
        card,
        usedModel,
        cachedAt: Date.now(),
      });
      sendJson(res, 200, {
        ok: true,
        trackKey,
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

  // POST /api/dj/:guildId/up-next
  if (method === "POST" && subPath === "/up-next") {
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      force?: boolean;
    };
    const resUp = await getOrGenerateUpNextForGuild(guildId, Boolean(body.force));
    if (!resUp.ok) {
      sendJson(res, resUp.status, { error: resUp.error });
      return true;
    }
    sendJson(res, 200, resUp.payload);
    return true;
  }

  // POST /api/dj/:guildId/lyrics
  if (method === "POST" && subPath === "/lyrics") {
    const body = (await readJsonBody(req).catch(() => ({}))) as {
      force?: boolean;
    };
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

  // POST /api/dj/:guildId/ai-dj
  if (method === "POST" && subPath === "/ai-dj") {
    const body = (await readJsonBody(req)) as {
      mood?: string;
      count?: number;
      mode?: "preview" | "enqueue" | "save_playlist";
      requestedBy?: string;
      tracks?: Array<{ title: string; artist: string; query: string; reason?: string }>;
    };
    const mood = body.mood?.trim() ?? "";
    const mode = body.mode ?? "enqueue";
    const count = Math.max(1, Math.min(10, Math.round(Number(body.count) || 5)));
    const tracks =
      Array.isArray(body.tracks) && body.tracks.length > 0
        ? body.tracks.slice(0, 10)
        : (await generateAiDjPlaylist({ mood, count })).tracks;
    if (mode === "preview") {
      sendJson(res, 200, { ok: true, tracks });
      return true;
    }
    if (mode === "save_playlist") {
      const now = Date.now();
      const saved = {
        id: `pl_${crypto.randomBytes(4).toString("hex")}`,
        guildId,
        name: `AI DJ: ${mood || "おすすめ"}`.slice(0, 48),
        queries: tracks.map((t) => t.query || `${t.artist} ${t.title}`),
        createdAt: now,
        updatedAt: now,
      };
      upsertGuildMusicPlaylist(saved);
      sendJson(res, 200, { ok: true, tracks, playlist: saved });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 400, { error: "先に Discord 側で Bot を VC に接続してください" });
      return true;
    }
    let enqueuedCount = 0;
    for (const t of tracks) {
      try {
        const resolved = await resolveMusicTrack({
          query: t.query || `${t.artist} ${t.title}`,
          requestedBy: resolveDjRequestedBy(body.requestedBy, `共有AI DJ (${auth.label})`),
          allowItunesFallback: false,
        });
        if (resolved.ok && resolved.track) {
          enqueueMusicTrack(guildId, resolved.track);
          enqueuedCount += 1;
        }
      } catch {}
    }
    sendJson(res, 200, { ok: true, tracks, enqueuedCount, music: getMusicSnapshot(guildId) });
    return true;
  }

  // POST /api/dj/:guildId/upload
  if (method === "POST" && subPath === "/upload") {
    const body = (await readJsonBody(req, 24 * 1024 * 1024)) as {
      fileName?: string;
      base64?: string;
      requestedBy?: string;
    };
    const fileName = body.fileName?.trim() || "audio.mp3";
    const base64 = body.base64?.trim() ?? "";
    if (!base64) {
      sendJson(res, 400, { error: "base64 is required" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 400, { error: "先に Discord 側で Bot を VC に接続してください" });
      return true;
    }
    const buf = Buffer.from(base64, "base64");
    const created = await createTrackFromUploadedBuffer({
      buffer: buf,
      fileName,
      requestedBy: resolveDjRequestedBy(body.requestedBy, `共有DJ (${auth.label})`),
    });
    if (!created.ok) {
      sendJson(res, 400, { error: created.error });
      return true;
    }
    const track = created.track;
    enqueueMusicTrack(guildId, track);
    sendJson(res, 200, {
      ok: true,
      track: { id: track.id, title: track.title, artist: track.artist, durationSec: track.durationSec },
      music: getMusicSnapshot(guildId),
    });
    return true;
  }

  // POST /api/dj/:guildId/import-playlist
  if (method === "POST" && subPath === "/import-playlist") {
    const body = (await readJsonBody(req)) as {
      url?: string;
      name?: string;
      mode?: "save" | "queue";
      requestedBy?: string;
    };
    const plUrl = body.url?.trim() ?? "";
    if (!plUrl) {
      sendJson(res, 400, { error: "url is required" });
      return true;
    }
    const fetched = await extractExternalPlaylistEntries(plUrl, 20);
    if (!fetched.ok) {
      sendJson(res, 400, { error: fetched.error || "再生リストを取得できませんでした" });
      return true;
    }
    if (body.mode === "save") {
      const now = Date.now();
      const saved = {
        id: `pl_${crypto.randomBytes(4).toString("hex")}`,
        guildId,
        name: (body.name?.trim() || fetched.playlistTitle || `${fetched.sourceLabel || "外部"} プレイリスト`).slice(0, 48),
        queries: fetched.entries.map((e) => e.url),
        createdAt: now,
        updatedAt: now,
      };
      upsertGuildMusicPlaylist(saved);
      sendJson(res, 200, { ok: true, sourceLabel: fetched.sourceLabel, playlist: saved });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 400, { error: "先に Discord 側で Bot を VC に接続してください" });
      return true;
    }
    let enqueuedCount = 0;
    for (const e of fetched.entries.slice(0, 10)) {
      try {
        const resolved = await resolveMusicTrack({
          query: e.url,
          requestedBy: resolveDjRequestedBy(body.requestedBy, `共有DJ (${auth.label})`),
          allowItunesFallback: false,
        });
        if (resolved.ok && resolved.track) {
          enqueueMusicTrack(guildId, resolved.track);
          enqueuedCount += 1;
        }
      } catch {}
    }
    sendJson(res, 200, { ok: true, sourceLabel: fetched.sourceLabel, enqueuedCount, music: getMusicSnapshot(guildId) });
    return true;
  }

  // POST /api/dj/:guildId/favorite
  if (method === "POST" && subPath === "/favorite") {
    const body = (await readJsonBody(req)) as {
      key?: string;
      title?: string;
      artist?: string;
      query?: string;
      url?: string;
      durationSec?: number;
    };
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

  // POST /api/dj/:guildId/playlists
  if (method === "POST" && subPath === "/playlists") {
    const body = (await readJsonBody(req)) as { name?: string; queries?: string[] };
    const name = body.name?.trim() ?? "";
    const queries = Array.isArray(body.queries)
      ? body.queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 30)
      : [];
    if (!name || queries.length === 0) {
      sendJson(res, 400, { error: "name and queries are required" });
      return true;
    }
    const now = Date.now();
    const entry = {
      id: `pl_${crypto.randomBytes(4).toString("hex")}`,
      guildId,
      name: name.slice(0, 48),
      queries,
      createdAt: now,
      updatedAt: now,
    };
    upsertGuildMusicPlaylist(entry);
    sendJson(res, 200, { ok: true, playlist: entry });
    return true;
  }

  // POST /api/dj/:guildId/playlists/load
  if (method === "POST" && subPath === "/playlists/load") {
    const body = (await readJsonBody(req)) as { playlistId?: string; requestedBy?: string };
    const pl = body.playlistId ? getGuildMusicPlaylistById(body.playlistId) : null;
    if (!pl || pl.guildId !== guildId) {
      sendJson(res, 404, { error: "プレイリストが見つかりません" });
      return true;
    }
    if (!isTtsActiveInGuild(guildId)) {
      sendJson(res, 400, { error: "先に Discord 側で Bot を VC に接続してください" });
      return true;
    }
    let enqueuedCount = 0;
    for (const q of pl.queries) {
      try {
        const resolved = await resolveMusicTrack({
          query: q,
          requestedBy: resolveDjRequestedBy(body.requestedBy, `共有DJ (${auth.label})`),
          allowItunesFallback: false,
        });
        if (resolved.ok && resolved.track) {
          enqueueMusicTrack(guildId, resolved.track);
          enqueuedCount += 1;
        }
      } catch {}
    }
    sendJson(res, 200, { ok: true, enqueuedCount, music: getMusicSnapshot(guildId) });
    return true;
  }

  // DELETE /api/dj/:guildId/playlists/:playlistId
  if (method === "DELETE" && subPath.startsWith("/playlists/")) {
    const playlistId = decodeURIComponent(subPath.slice("/playlists/".length));
    const pl = getGuildMusicPlaylistById(playlistId);
    if (!pl || pl.guildId !== guildId) {
      sendJson(res, 404, { error: "プレイリストが見つかりません" });
      return true;
    }
    const removed = removeGuildMusicPlaylist(playlistId);
    sendJson(res, removed ? 200 : 404, { ok: removed });
    return true;
  }

  sendJson(res, 404, { error: "Not Found" });
  return true;
}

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

const UP_NEXT_CACHE = new Map<
  string,
  { suggestions: AiUpNextSuggestion[]; usedModel: string; cachedAt: number }
>();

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
    return { ok: false, status: 400, error: "現在再生中のトラックがありません" };
  }
  const title = snap.current.title.slice(0, 140);
  const artist = snap.current.artist.slice(0, 100);
  const trackKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
  const existing = !force ? UP_NEXT_CACHE.get(trackKey) : undefined;
  if (existing) {
    return {
      ok: true,
      payload: {
        ok: true,
        trackKey,
        title,
        artist,
        suggestions: existing.suggestions,
        usedModel: existing.usedModel,
        cached: true,
      },
    };
  }
  const excludeTitles = [
    title,
    ...snap.queue.slice(0, 6).map((t) => t.title),
    ...snap.history.slice(0, 4).map((h) => h.title),
  ];
  try {
    const { suggestions, usedModel } = await generateUpNextSuggestions({
      title,
      artist,
      excludeTitles,
      guildId,
    });
    if (UP_NEXT_CACHE.size >= 100) {
      const oldest = UP_NEXT_CACHE.keys().next().value;
      if (oldest) UP_NEXT_CACHE.delete(oldest);
    }
    UP_NEXT_CACHE.set(trackKey, {
      suggestions,
      usedModel,
      cachedAt: Date.now(),
    });
    return {
      ok: true,
      payload: {
        ok: true,
        trackKey,
        title,
        artist,
        suggestions,
        usedModel,
        cached: false,
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: `おすすめ選曲の生成に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
