import {
  deleteGalleryImageCache,
  readGalleryImageCache,
  saveGalleryImageCache,
  searchGuildImageGallery,
} from "../../discord/imageGalleryManager.js";
import {
  getAllGuildImageGallery,
  getAllGuildImageGalleryConfigs,
  getGuildImageGallery,
  getGuildImageGalleryConfig,
  getGuildImageGalleryEntry,
  removeGuildImageGalleryEntry,
  setGuildImageGalleryConfig,
  updateGuildImageGalleryEntryUrl,
} from "../../state.js";
import { readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";

const MAX_PROXY_IMAGE_BYTES = 8 * 1024 * 1024;

function buildProxyImageUrl(guildId: string, entryId: string): string {
  return `/api/gallery/image/${encodeURIComponent(guildId)}/${encodeURIComponent(entryId)}`;
}

async function fetchImageBytes(
  targetUrl: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!/^https?:\/\//i.test(targetUrl)) return null;
  try {
    const resp = await fetch(targetUrl, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const rawCt = resp.headers.get("content-type") || "image/png";
    const baseCt = rawCt.split(";")[0].trim().toLowerCase();
    if (!baseCt.startsWith("image/")) return null;
    const arr = await resp.arrayBuffer();
    if (arr.byteLength <= 0 || arr.byteLength > MAX_PROXY_IMAGE_BYTES) {
      return null;
    }
    return { buffer: Buffer.from(arr), contentType: baseCt };
  } catch {
    return null;
  }
}

export async function handleGalleryRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, guildNames, options } = ctx;

  // GET /api/gallery/image/:guildId/:entryId — ローカルキャッシュ優先・期限切れ時 Discord API 再取得プロキシ
  if (method === "GET" && url.pathname.startsWith("/api/gallery/image/")) {
    const rest = url.pathname.slice("/api/gallery/image/".length);
    const slashIdx = rest.indexOf("/");
    if (slashIdx <= 0) {
      sendJson(res, 400, { error: "guildId and entryId are required" });
      return true;
    }
    const guildId = decodeURIComponent(rest.slice(0, slashIdx)).trim();
    const entryId = decodeURIComponent(rest.slice(slashIdx + 1)).trim();
    if (!guildId || !entryId) {
      sendJson(res, 400, { error: "guildId and entryId are required" });
      return true;
    }
    const entry = getGuildImageGalleryEntry(guildId, entryId);
    if (!entry) {
      sendJson(res, 404, { error: "Gallery entry not found" });
      return true;
    }

    // 1. ローカルキャッシュがあれば即返却
    const cached = readGalleryImageCache(entry.id);
    if (cached) {
      res.writeHead(200, {
        "Content-Type": cached.contentType,
        "Content-Length": String(cached.buffer.length),
        "Cache-Control": "private, max-age=86400",
        "X-Gallery-Cache": "hit",
      });
      res.end(cached.buffer);
      return true;
    }

    // 2. 保存済み URL から取得を試行
    let fetched = await fetchImageBytes(entry.imageUrl);

    // 3. 24時間期限切れ等で失敗した場合は Discord 元メッセージから最新 URL を自動再取得
    if (
      !fetched &&
      options.onRefreshGalleryImageUrl &&
      entry.channelId &&
      entry.messageId
    ) {
      try {
        const refreshedUrl = await options.onRefreshGalleryImageUrl({
          guildId: entry.guildId,
          channelId: entry.channelId,
          messageId: entry.messageId,
          fileName: entry.fileName,
        });
        if (refreshedUrl) {
          updateGuildImageGalleryEntryUrl(entry.guildId, entry.id, refreshedUrl);
          fetched = await fetchImageBytes(refreshedUrl);
        }
      } catch {
        // ignore refresh failure
      }
    }

    if (!fetched) {
      sendJson(res, 404, { error: "Image could not be loaded or refreshed" });
      return true;
    }

    // 4. 次回以降は永続表示できるようローカルキャッシュへ保存
    saveGalleryImageCache(entry.id, fetched.buffer, fetched.contentType);
    res.writeHead(200, {
      "Content-Type": fetched.contentType,
      "Content-Length": String(fetched.buffer.length),
      "Cache-Control": "private, max-age=86400",
      "X-Gallery-Cache": "miss",
    });
    res.end(fetched.buffer);
    return true;
  }

  // GET /api/gallery?guildId=...&q=...&category=...&tag=...
  if (method === "GET" && url.pathname === "/api/gallery") {
    const reqGuildId = url.searchParams.get("guildId")?.trim() || "";
    const query = url.searchParams.get("q")?.trim() || "";
    const category = url.searchParams.get("category")?.trim() || "all";
    const tag = url.searchParams.get("tag")?.trim() || "";

    const allByGuild = getAllGuildImageGallery();
    const allConfigs = getAllGuildImageGalleryConfigs();
    const guildIdSet = new Set<string>([
      ...Object.keys(guildNames),
      ...Object.keys(allByGuild),
      ...Object.keys(allConfigs),
    ]);
    const guilds = [...guildIdSet]
      .map((gid) => ({
        guildId: gid,
        guildName: guildNames[gid] ?? gid,
        count: (allByGuild[gid] ?? []).length,
        enabled: getGuildImageGalleryConfig(gid).enabled,
      }))
      .sort((a, b) => b.count - a.count || a.guildName.localeCompare(b.guildName));

    const selectedGuildId =
      reqGuildId && (reqGuildId === "all" || guildIdSet.has(reqGuildId))
        ? reqGuildId
        : guilds[0]?.guildId ?? "";

    const rawEntries =
      selectedGuildId === "all"
        ? Object.values(allByGuild)
            .flat()
            .sort((a, b) => b.createdAt - a.createdAt)
        : selectedGuildId
          ? getGuildImageGallery(selectedGuildId)
          : [];

    const searched = searchGuildImageGallery(rawEntries, {
      query,
      category,
      tag,
    });

    sendJson(res, 200, {
      selectedGuildId,
      enabled:
        selectedGuildId && selectedGuildId !== "all"
          ? getGuildImageGalleryConfig(selectedGuildId).enabled
          : true,
      query,
      category,
      tag,
      guilds,
      ...searched,
      entries: searched.entries.map((e) => ({
        ...e,
        guildName: guildNames[e.guildId] ?? e.guildId,
        proxyImageUrl: buildProxyImageUrl(e.guildId, e.id),
      })),
    });
    return true;
  }

  // POST /api/gallery/config
  if (method === "POST" && url.pathname === "/api/gallery/config") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      enabled?: boolean;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId || typeof body.enabled !== "boolean") {
      sendJson(res, 400, { error: "guildId and enabled (boolean) are required" });
      return true;
    }
    const cfg = setGuildImageGalleryConfig(guildId, { enabled: body.enabled });
    sendJson(res, 200, { ok: true, guildId, config: cfg });
    return true;
  }

  // DELETE /api/gallery/:guildId/:entryId
  if (method === "DELETE" && url.pathname.startsWith("/api/gallery/")) {
    const rest = url.pathname.slice("/api/gallery/".length);
    const slashIdx = rest.indexOf("/");
    if (slashIdx <= 0) {
      sendJson(res, 400, { error: "guildId and entryId are required" });
      return true;
    }
    const guildId = decodeURIComponent(rest.slice(0, slashIdx)).trim();
    const entryId = decodeURIComponent(rest.slice(slashIdx + 1)).trim();
    if (!guildId || !entryId) {
      sendJson(res, 400, { error: "guildId and entryId are required" });
      return true;
    }
    const removed = removeGuildImageGalleryEntry(guildId, entryId);
    if (removed) {
      deleteGalleryImageCache(entryId);
    }
    sendJson(res, removed ? 200 : 404, { ok: removed, guildId, entryId });
    return true;
  }

  return false;
}
