import { searchGuildImageGallery } from "../../discord/imageGalleryManager.js";
import {
  getAllGuildImageGallery,
  getAllGuildImageGalleryConfigs,
  getGuildImageGallery,
  getGuildImageGalleryConfig,
  removeGuildImageGalleryEntry,
  setGuildImageGalleryConfig,
} from "../../state.js";
import { readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";

export async function handleGalleryRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, guildNames } = ctx;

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
    sendJson(res, removed ? 200 : 404, { ok: removed, guildId, entryId });
    return true;
  }

  return false;
}
