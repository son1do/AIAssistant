import crypto from "node:crypto";
import { config } from "../../config.js";
import {
  approvePendingMemorySuggestionItem,
  dismissPendingMemorySuggestionItem,
  listPendingMemorySuggestions,
  resolveAllPendingMemorySuggestionItems,
} from "../../discord/memorySuggest.js";
import type {
  ThinkingLevelKey,
  TranslateBridgePair,
} from "../../state/types.js";
import {
  addChannelMemory,
  clearHistory,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
  getDashboardChatSettingsSnapshot,
  getDashboardModerationSnapshot,
  muteChannel,
  PERSONA_PRESETS,
  removeChannelMemory,
  removeChannelSticky,
  removeChannelTranslateBridge,
  setChannelCustomPersona,
  setChannelModel,
  setChannelPersonaPreset,
  setChannelSticky,
  setChannelThinkingLevel,
  setChannelTranslateBridge,
  unmuteChannel,
  updateChannelMemory,
} from "../../state.js";
import { formatLocalDateKey, readJsonBody, sendJson } from "./http.js";
import type { DashboardRouteContext } from "./types.js";

export function buildAiSettingsResponse() {
  const chat = getDashboardChatSettingsSnapshot();
  const mod = getDashboardModerationSnapshot();
  const channelIds = [
    ...new Set([
      ...Object.keys(chat.models),
      ...Object.keys(chat.personas),
      ...Object.keys(chat.thinkingLevels),
      ...Object.keys(chat.translateBridges),
      ...Object.keys(mod.stickies),
    ]),
  ].sort();

  const channels = channelIds.map((channelId) => {
    const chPersona = chat.personas[channelId];
    const matchedPresetKey = chPersona
      ? (Object.entries(PERSONA_PRESETS).find(
          ([, p]) => p.instruction === chPersona.instruction,
        )?.[0] ?? "custom")
      : null;
    return {
      channelId,
      model: chat.models[channelId] ?? null,
      persona: chPersona?.label ?? null,
      personaPreset: matchedPresetKey,
      personaInstruction: chPersona?.instruction ?? null,
      thinkingLevel: chat.thinkingLevels[channelId] ?? null,
      translateBridge: chat.translateBridges[channelId]?.pair ?? null,
      stickyTitle:
        mod.stickies[channelId]?.title ??
        (mod.stickies[channelId] ? "固定案内" : null),
      stickyContent: mod.stickies[channelId]?.content ?? null,
      stickyCooldownSec: mod.stickies[channelId]?.cooldownSec ?? null,
    };
  });

  const personaPresets = Object.entries(PERSONA_PRESETS).map(([key, p]) => ({
    key,
    label: p.label,
    instruction: p.instruction,
  }));

  const memories = Object.entries(chat.memories).flatMap(([channelId, list]) =>
    list.map((m) => ({
      channelId,
      id: m.id,
      text: m.text,
      addedBy: m.addedBy,
      createdAt: m.createdAt,
    })),
  );

  const conversations = chat.conversations.sort(
    (a, b) => b.messageCount - a.messageCount,
  );

  const memorySuggestions = listPendingMemorySuggestions({
    includeResolved: true,
  });
  const pendingMemorySuggestionCount = memorySuggestions.reduce(
    (sum, s) => sum + s.items.filter((i) => !i.saved && !i.dismissed).length,
    0,
  );

  return {
    channels,
    memories,
    memorySuggestions,
    pendingMemorySuggestionCount,
    conversations,
    personaPresets,
    defaultModel: config.geminiModel,
  };
}

export async function handleAiRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, options } = ctx;

  if (method === "GET" && url.pathname === "/api/ai-settings") {
    sendJson(res, 200, buildAiSettingsResponse());
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ai-settings/channel") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      model?: string | null;
      thinkingLevel?: ThinkingLevelKey | "default" | null;
    };
    const channelId = body.channelId?.trim();
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    let appliedModel: string | undefined;
    let appliedThinking: ThinkingLevelKey | undefined;
    if (body.model !== undefined) {
      appliedModel = setChannelModel(channelId, body.model ?? "default");
    }
    if (body.thinkingLevel !== undefined) {
      const level: ThinkingLevelKey =
        body.thinkingLevel === "low" || body.thinkingLevel === "medium"
          ? body.thinkingLevel
          : "high";
      appliedThinking = setChannelThinkingLevel(channelId, level);
    }
    sendJson(res, 200, {
      ok: true,
      channelId,
      model: appliedModel,
      thinkingLevel: appliedThinking,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ai-settings/persona") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      presetKey?: string;
      customInstruction?: string;
    };
    const channelId = body.channelId?.trim();
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    const custom = body.customInstruction?.trim();
    if (custom) {
      const persona = setChannelCustomPersona(channelId, custom.slice(0, 2000));
      sendJson(res, 200, { ok: true, channelId, persona });
      return true;
    }
    const presetKey = body.presetKey?.trim() || "default";
    const persona = setChannelPersonaPreset(channelId, presetKey);
    if (!persona) {
      sendJson(res, 400, { error: `Unknown preset: ${presetKey}` });
      return true;
    }
    sendJson(res, 200, { ok: true, channelId, persona });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ai/playground") {
    if (!options.onRunPlayground) {
      sendJson(res, 501, { error: "AI playground is not configured" });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      prompt?: string;
      channelId?: string;
      model?: string;
      presetKey?: string;
      customInstruction?: string;
      thinkingLevel?: ThinkingLevelKey | "default" | "";
    };
    const prompt = body.prompt?.trim();
    if (!prompt) {
      sendJson(res, 400, { error: "prompt is required" });
      return true;
    }
    const channelId = body.channelId?.trim();
    const chModel = channelId ? getChannelModel(channelId) : undefined;
    const chThinking = channelId
      ? getChannelThinkingLevelKey(channelId)
      : undefined;
    const chPersona = channelId ? getChannelPersona(channelId) : undefined;

    const appliedModel = body.model?.trim() || chModel || config.geminiModel;
    const appliedThinkingLevel: ThinkingLevelKey =
      body.thinkingLevel === "low" ||
      body.thinkingLevel === "medium" ||
      body.thinkingLevel === "high"
        ? body.thinkingLevel
        : (chThinking ?? "high");

    let systemInstruction: string | undefined;
    let appliedPersonaLabel = "標準";
    const customInstruction = body.customInstruction?.trim();
    if (customInstruction) {
      systemInstruction = customInstruction.slice(0, 2000);
      appliedPersonaLabel = "カスタム";
    } else if (body.presetKey?.trim()) {
      const preset = PERSONA_PRESETS[body.presetKey.trim()];
      if (preset) {
        systemInstruction = preset.instruction || undefined;
        appliedPersonaLabel = preset.label;
      }
    } else if (chPersona) {
      systemInstruction = chPersona.instruction || undefined;
      appliedPersonaLabel = chPersona.label;
    }

    const result = await options.onRunPlayground({
      prompt: prompt.slice(0, 4000),
      model: appliedModel,
      systemInstruction,
      thinkingLevel: appliedThinkingLevel,
    });
    sendJson(res, 200, {
      ok: true,
      text: result.text,
      usedModel: result.usedModel,
      latencyMs: result.latencyMs,
      appliedModel,
      appliedThinkingLevel,
      appliedPersonaLabel,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ai/playground/compare") {
    if (!options.onRunPlayground) {
      sendJson(res, 501, { error: "AI playground is not configured" });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      prompt?: string;
      channelId?: string;
      presetKey?: string;
      customInstruction?: string;
      thinkingLevel?: ThinkingLevelKey | "default" | "";
      modelA?: string;
      modelB?: string;
    };
    const prompt = body.prompt?.trim();
    const modelA = body.modelA?.trim() || "gemini-2.5-flash";
    const modelB = body.modelB?.trim() || "gemini-2.5-pro";
    if (!prompt) {
      sendJson(res, 400, { error: "prompt is required" });
      return true;
    }
    const channelId = body.channelId?.trim();
    const chThinking = channelId
      ? getChannelThinkingLevelKey(channelId)
      : undefined;
    const chPersona = channelId ? getChannelPersona(channelId) : undefined;
    const appliedThinkingLevel: ThinkingLevelKey =
      body.thinkingLevel === "low" ||
      body.thinkingLevel === "medium" ||
      body.thinkingLevel === "high"
        ? body.thinkingLevel
        : (chThinking ?? "high");

    let systemInstruction: string | undefined;
    let appliedPersonaLabel = "標準";
    const customInstruction = body.customInstruction?.trim();
    if (customInstruction) {
      systemInstruction = customInstruction.slice(0, 2000);
      appliedPersonaLabel = "カスタム";
    } else if (body.presetKey?.trim()) {
      const preset = PERSONA_PRESETS[body.presetKey.trim()];
      if (preset) {
        systemInstruction = preset.instruction || undefined;
        appliedPersonaLabel = preset.label;
      }
    } else if (chPersona) {
      systemInstruction = chPersona.instruction || undefined;
      appliedPersonaLabel = chPersona.label;
    }

    const safePrompt = prompt.slice(0, 4000);
    const [settledA, settledB] = await Promise.allSettled([
      options.onRunPlayground({
        prompt: safePrompt,
        model: modelA,
        systemInstruction,
        thinkingLevel: appliedThinkingLevel,
      }),
      options.onRunPlayground({
        prompt: safePrompt,
        model: modelB,
        systemInstruction,
        thinkingLevel: appliedThinkingLevel,
      }),
    ]);
    const mapSettled = (
      settled: PromiseSettledResult<{
        text: string;
        usedModel: string;
        latencyMs: number;
      }>,
      requestedModel: string,
    ) =>
      settled.status === "fulfilled"
        ? {
            ok: true,
            requestedModel,
            text: settled.value.text,
            usedModel: settled.value.usedModel,
            latencyMs: settled.value.latencyMs,
          }
        : {
            ok: false,
            requestedModel,
            error:
              settled.reason instanceof Error
                ? settled.reason.message
                : String(settled.reason),
          };

    sendJson(res, 200, {
      ok: true,
      appliedThinkingLevel,
      appliedPersonaLabel,
      resultA: mapSettled(settledA, modelA),
      resultB: mapSettled(settledB, modelB),
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/memories/export") {
    const filterCh = url.searchParams.get("channelId")?.trim();
    const chat = getDashboardChatSettingsSnapshot();
    const items = Object.entries(chat.memories)
      .filter(([ch]) => !filterCh || ch === filterCh)
      .flatMap(([channelId, list]) =>
        list.map((m) => ({
          channelId,
          id: m.id,
          text: m.text,
          addedBy: m.addedBy,
          createdAt: m.createdAt,
        })),
      );
    const dateTag = formatLocalDateKey(new Date());
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="memories-${dateTag}.json"`,
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify(
        { exportedAt: new Date().toISOString(), count: items.length, items },
        null,
        2,
      ),
    );
    return true;
  }

  if (method === "POST" && url.pathname === "/api/memories/update") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      id?: string;
      text?: string;
    };
    const channelId = body.channelId?.trim();
    const id = body.id?.trim();
    const text = body.text?.trim();
    if (!channelId || !id || !text) {
      sendJson(res, 400, { error: "channelId, id, and text are required" });
      return true;
    }
    const updated = updateChannelMemory(channelId, id, text.slice(0, 500));
    if (!updated) {
      sendJson(res, 404, { error: "Memory entry not found" });
      return true;
    }
    sendJson(res, 200, { ok: true, entry: updated });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/memories/copy") {
    const body = (await readJsonBody(req)) as {
      fromChannelId?: string;
      id?: string;
      toChannelId?: string;
    };
    const fromChannelId = body.fromChannelId?.trim();
    const id = body.id?.trim();
    const toChannelId = body.toChannelId?.trim();
    if (!fromChannelId || !id || !toChannelId) {
      sendJson(res, 400, {
        error: "fromChannelId, id, and toChannelId are required",
      });
      return true;
    }
    const chat = getDashboardChatSettingsSnapshot();
    const source = (chat.memories[fromChannelId] ?? []).find(
      (m) => m.id === id,
    );
    if (!source) {
      sendJson(res, 404, { error: "Source memory not found" });
      return true;
    }
    const copied = {
      id: crypto.randomBytes(4).toString("hex"),
      text: source.text,
      addedBy: source.addedBy || "Dashboard",
      createdAt: Date.now(),
    };
    addChannelMemory(toChannelId, copied);
    sendJson(res, 200, { ok: true, toChannelId, entry: copied });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/memories/import") {
    const body = (await readJsonBody(req)) as {
      items?: Array<{
        channelId?: string;
        text?: string;
        addedBy?: string;
      }>;
      targetChannelId?: string;
    };
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      sendJson(res, 400, { error: "items array is required" });
      return true;
    }
    const overrideCh = body.targetChannelId?.trim();
    const chat = getDashboardChatSettingsSnapshot();
    const existingByCh = new Map<string, Set<string>>();
    for (const [ch, list] of Object.entries(chat.memories)) {
      existingByCh.set(ch, new Set(list.map((m) => m.text.trim())));
    }
    let imported = 0;
    let skipped = 0;
    for (const raw of rawItems.slice(0, 500)) {
      const ch = overrideCh || raw?.channelId?.trim() || "";
      const text = raw?.text?.trim().slice(0, 500) || "";
      if (!ch || !text) {
        skipped += 1;
        continue;
      }
      let seen = existingByCh.get(ch);
      if (!seen) {
        seen = new Set<string>();
        existingByCh.set(ch, seen);
      }
      if (seen.has(text)) {
        skipped += 1;
        continue;
      }
      seen.add(text);
      addChannelMemory(ch, {
        id: crypto.randomBytes(4).toString("hex"),
        text,
        addedBy: raw.addedBy?.trim().slice(0, 60) || "Dashboard(Import)",
        createdAt: Date.now(),
      });
      imported += 1;
    }
    sendJson(res, 200, { ok: true, imported, skipped });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/memories") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      text?: string;
    };
    const channelId = body.channelId?.trim();
    const text = body.text?.trim();
    if (!channelId || !text) {
      sendJson(res, 400, { error: "channelId and text are required" });
      return true;
    }
    const entry = {
      id: crypto.randomBytes(4).toString("hex"),
      text: text.slice(0, 500),
      addedBy: "Dashboard",
      createdAt: Date.now(),
    };
    addChannelMemory(channelId, entry);
    sendJson(res, 200, { ok: true, entry });
    return true;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/memories/")) {
    const parts = url.pathname
      .slice("/api/memories/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
    const [channelId, id] = parts;
    if (!channelId || !id) {
      sendJson(res, 400, { error: "Invalid memory target" });
      return true;
    }
    const removed = Boolean(removeChannelMemory(channelId, id));
    sendJson(res, removed ? 200 : 404, { ok: removed });
    return true;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/history/")) {
    const channelId = decodeURIComponent(
      url.pathname.slice("/api/history/".length),
    );
    if (!channelId) {
      sendJson(res, 400, { error: "Invalid channelId" });
      return true;
    }
    const cleared = clearHistory(channelId);
    sendJson(res, cleared ? 200 : 404, { ok: cleared, channelId });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ai-settings/mute") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      muted?: boolean;
    };
    const channelId = body.channelId?.trim();
    if (!channelId || typeof body.muted !== "boolean") {
      sendJson(res, 400, { error: "channelId and boolean muted are required" });
      return true;
    }
    if (body.muted) {
      muteChannel(channelId);
    } else {
      unmuteChannel(channelId);
    }
    sendJson(res, 200, { ok: true, channelId, muted: body.muted });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname === "/api/ai-settings/translate-bridge"
  ) {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      pair?: string | null;
    };
    const channelId = body.channelId?.trim();
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    const validPairs: TranslateBridgePair[] = [
      "ja-en",
      "ja-ko",
      "ja-zh",
      "en-ko",
    ];
    if (!body.pair || body.pair === "off") {
      removeChannelTranslateBridge(channelId);
      sendJson(res, 200, { ok: true, channelId, pair: null });
      return true;
    }
    if (!validPairs.includes(body.pair as TranslateBridgePair)) {
      sendJson(res, 400, { error: "Invalid translate pair" });
      return true;
    }
    setChannelTranslateBridge(channelId, body.pair as TranslateBridgePair);
    sendJson(res, 200, { ok: true, channelId, pair: body.pair });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ai-settings/sticky") {
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      enabled?: boolean;
      title?: string;
      content?: string;
      cooldownSec?: number;
      postNow?: boolean;
    };
    const channelId = body.channelId?.trim();
    if (!channelId) {
      sendJson(res, 400, { error: "channelId is required" });
      return true;
    }
    if (body.enabled === false) {
      removeChannelSticky(channelId);
      sendJson(res, 200, { ok: true, channelId, enabled: false });
      return true;
    }
    const content = body.content?.trim();
    if (!content) {
      sendJson(res, 400, { error: "content is required" });
      return true;
    }
    setChannelSticky({
      channelId,
      title: body.title?.trim() || undefined,
      content: content.slice(0, 2000),
      cooldownSec: Math.min(300, Math.max(3, Number(body.cooldownSec) || 10)),
      updatedAt: Date.now(),
    });
    let postedNow = false;
    if (body.postNow && options.onRefreshSticky) {
      await options.onRefreshSticky(channelId);
      postedNow = true;
    }
    sendJson(res, 200, { ok: true, channelId, enabled: true, postedNow });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/ai/memory-suggestions") {
    const channelId = url.searchParams.get("channelId")?.trim() || undefined;
    const includeResolved = url.searchParams.get("includeResolved") !== "false";
    const suggestions = listPendingMemorySuggestions({
      channelId,
      includeResolved,
    });
    const pendingCount = suggestions.reduce(
      (sum, s) => sum + s.items.filter((i) => !i.saved && !i.dismissed).length,
      0,
    );
    sendJson(res, 200, { ok: true, pendingCount, suggestions });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/ai/memory-suggestions/scan") {
    if (!options.onScanChannelMemorySuggestions) {
      sendJson(res, 501, {
        error: "Discord クライアント未接続のため会話スキャンを実行できません",
      });
      return true;
    }
    const body = (await readJsonBody(req)) as {
      channelId?: string;
      limit?: number;
    };
    const channelId = body.channelId?.trim() || "";
    if (!channelId) {
      sendJson(res, 400, { error: "スキャン対象チャンネルを選択してください" });
      return true;
    }
    const limit = Math.min(60, Math.max(10, Number(body.limit) || 35));
    try {
      const result = await options.onScanChannelMemorySuggestions({
        channelId,
        limit,
      });
      sendJson(res, 200, { ok: true, ...result });
      return true;
    } catch (error) {
      sendJson(res, 500, {
        error:
          error instanceof Error
            ? error.message
            : "会話からの記憶メモ候補抽出に失敗しました",
      });
      return true;
    }
  }

  if (
    method === "POST" &&
    url.pathname.startsWith("/api/ai/memory-suggestions/")
  ) {
    const parts = url.pathname
      .slice("/api/ai/memory-suggestions/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));

    // POST /api/ai/memory-suggestions/:id/bulk
    if (parts.length === 2 && parts[1] === "bulk") {
      const sugId = parts[0];
      const body = (await readJsonBody(req)) as {
        action?: string;
        addedBy?: string;
      };
      const action = body.action === "dismiss" ? "dismiss" : "approve";
      const result = resolveAllPendingMemorySuggestionItems(
        sugId,
        action,
        body.addedBy?.trim() || "Dashboard",
      );
      if (!result.ok) {
        sendJson(res, 404, { error: "指定された記憶メモ提案が見つかりません" });
        return true;
      }
      sendJson(res, 200, { ok: true, id: sugId, action, count: result.count });
      return true;
    }

    // POST /api/ai/memory-suggestions/:id/:idx/(approve|dismiss)
    if (parts.length === 3 && (parts[2] === "approve" || parts[2] === "dismiss")) {
      const sugId = parts[0];
      const idx = Number(parts[1]);
      const action = parts[2];
      if (!sugId || !Number.isInteger(idx) || idx < 0) {
        sendJson(res, 400, { error: "Invalid memory suggestion item target" });
        return true;
      }
      if (action === "approve") {
        const body = (await readJsonBody(req)) as {
          text?: string;
          addedBy?: string;
        };
        const result = approvePendingMemorySuggestionItem(sugId, idx, {
          editedText: body.text,
          addedBy: body.addedBy?.trim() || "Dashboard",
        });
        if (!result.ok) {
          sendJson(res, 404, { error: "指定された記憶メモ候補が見つかりません" });
          return true;
        }
        sendJson(res, 200, {
          ...result,
          id: sugId,
          idx,
          action: "approve",
        });
        return true;
      }
      const result = dismissPendingMemorySuggestionItem(sugId, idx);
      if (!result.ok) {
        sendJson(res, 404, { error: "指定された記憶メモ候補が見つかりません" });
        return true;
      }
      sendJson(res, 200, {
        ...result,
        id: sugId,
        idx,
        action: "dismiss",
      });
      return true;
    }
  }

  return false;
}
