import crypto from "node:crypto";
import type http from "node:http";
import { getMusicSnapshot, touchDjListener } from "../../discord/musicManager.js";
import { getTtsSessionInfo, leaveTtsChannel } from "../../discord/ttsManager.js";
import {
  getGuildMusicFavorites,
  getGuildMusicPlaylists,
  getGuildMusicTopTracks,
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
import {
  getOrGenerateUpNextForGuild,
  handleSharedWebDjMusicAction,
  resolveDjRequestedBy,
} from "./webDjMusicApi.js";

export { getOrGenerateUpNextForGuild, resolveDjRequestedBy };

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

const DJ_PWA_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="djbg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="55%" stop-color="#1e1b4b"/>
      <stop offset="100%" stop-color="#064e3b"/>
    </linearGradient>
    <linearGradient id="djring" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#1db954"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#djbg)"/>
  <circle cx="256" cy="256" r="168" fill="none" stroke="url(#djring)" stroke-width="24"/>
  <circle cx="256" cy="256" r="118" fill="none" stroke="#94a3b8" stroke-opacity="0.28" stroke-width="8"/>
  <circle cx="256" cy="256" r="54" fill="url(#djring)"/>
  <circle cx="256" cy="256" r="16" fill="#0f172a"/>
</svg>`;

const DJ_PWA_SW_JS = `self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // API / SSE / トークン付き URL は常にネットワーク直通（キャッシュしない）
  if (url.pathname.startsWith("/api/dj/") || url.searchParams.has("token")) {
    return;
  }
  if (url.pathname === "/dj-icon.svg" || url.pathname === "/icon-192.png" || url.pathname === "/icon-512.png") {
    event.respondWith(
      caches.open("webdj-assets-v1").then((cache) =>
        cache.match(req).then((hit) =>
          hit || fetch(req).then((res) => {
            if (res.ok) cache.put(req, res.clone());
            return res;
          })
        )
      )
    );
  }
});
`;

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

  // 0. 共有 Web DJ 専用 PWA アセット（Service Worker / アイコン）
  if (method === "GET" && url.pathname === "/dj-sw.js") {
    res.writeHead(200, {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache",
      "Service-Worker-Allowed": "/",
    });
    res.end(DJ_PWA_SW_JS);
    return true;
  }
  if (method === "GET" && url.pathname === "/dj-icon.svg") {
    res.writeHead(200, {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    });
    res.end(DJ_PWA_ICON_SVG);
    return true;
  }

  // 1a. ギルド別 PWA マニフェスト: GET /dj/:guildId/manifest.webmanifest
  if (
    method === "GET" &&
    url.pathname.startsWith("/dj/") &&
    url.pathname.endsWith("/manifest.webmanifest")
  ) {
    const guildId = decodeURIComponent(
      url.pathname.slice("/dj/".length, -"/manifest.webmanifest".length),
    ).replace(/\/+$/, "");
    if (!guildId || guildId.includes("/")) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return true;
    }
    const auth = authorizeGuildDjRequest(req, url, guildId, options.token);
    if (!auth.ok) {
      res.writeHead(401, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return true;
    }
    const presented = extractPresentedToken(req, url) ?? "";
    const { guildName } = resolveGuildMeta(guildId, options);
    const encGid = encodeURIComponent(guildId);
    const startUrl = presented
      ? `/dj/${encGid}?token=${encodeURIComponent(presented)}`
      : `/dj/${encGid}`;
    const shortName = `${guildName}`.slice(0, 10).trim()
      ? `${`${guildName}`.slice(0, 10).trim()} DJ`
      : "Web DJ";
    const manifest = {
      id: `/dj/${encGid}`,
      name: `${guildName} — Web DJ ブース`,
      short_name: shortName,
      description: `${guildName} の共有 Web DJ ブース`,
      start_url: startUrl,
      scope: `/dj/${encGid}`,
      display: "standalone",
      orientation: "portrait-primary",
      background_color: "#0b1120",
      theme_color: "#0b1120",
      icons: [
        {
          src: "/dj-icon.svg",
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any maskable",
        },
        {
          src: "/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any maskable",
        },
        {
          src: "/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any maskable",
        },
      ],
    };
    res.writeHead(200, {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(manifest, null, 2));
    return true;
  }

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
    const presented = extractPresentedToken(req, url) ?? "";
    const html = buildGuildDjShareHtml(guildId, guildName, ogp, presented);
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

  const handledMusic = await handleSharedWebDjMusicAction({
    req,
    res,
    url,
    method,
    actionPath: subPath,
    fixedGuildId: guildId,
    defaultRequestedBy: `共有DJ (${auth.label})`,
    enforceGuildOwnership: true,
  });
  if (handledMusic) return true;

  sendJson(res, 404, { error: "Not Found" });
  return true;
}
