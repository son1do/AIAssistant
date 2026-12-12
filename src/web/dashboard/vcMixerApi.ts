import { config } from "../../config.js";
import { isAmbientPresetId } from "../../discord/ambientSynth.js";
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
  getGuildTtsConfig,
  getGuildUserVcJingle,
  removeGuildTtsDictionaryWord,
  setGuildTtsDictionaryWord,
  setGuildUserVcJingle,
} from "../../state.js";
import {
  createGuildDjShareToken,
  revokeGuildDjShareTokens,
} from "./accessControl.js";
import { detectTailscaleHttpsInfo, readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";
import { handleSharedWebDjMusicAction } from "./webDjMusicApi.js";

const MUSIC_API_PREFIX = "/api/guild-admin/vc-mixer/music";

export async function handleVcMixerRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, options } = ctx;

  if (
    url.pathname.startsWith(`${MUSIC_API_PREFIX}/`) &&
    !url.pathname.startsWith(`${MUSIC_API_PREFIX}/share-token`)
  ) {
    const actionPath = url.pathname.slice(MUSIC_API_PREFIX.length);
    const handledMusic = await handleSharedWebDjMusicAction({
      req,
      res,
      url,
      method,
      actionPath,
      defaultRequestedBy: "Dashboard",
      enforceGuildOwnership: false,
    });
    if (handledMusic) return true;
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
    if (action === "leave") {
      const leftSession = leaveTtsChannel(guildId);
      const forced = options.onLeaveVoiceChannel
        ? await options.onLeaveVoiceChannel(guildId)
        : { disconnectedGuildIds: [] };
      const ok = leftSession || forced.disconnectedGuildIds.length > 0;
      sendJson(res, 200, {
        ok,
        guildId,
        action,
        disconnectedGuildIds: forced.disconnectedGuildIds,
      });
      return true;
    }
    const ok = skipTtsCurrent(guildId);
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

