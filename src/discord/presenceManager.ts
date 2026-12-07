import {
  ActivityType,
  type ActivitiesOptions,
  type Client,
} from "discord.js";
import { getBotPresenceConfig } from "../state.js";
import type { PresenceActivityKind } from "../state/types.js";
import { registerInterval } from "./schedulerRegistry.js";

const PRESENCE_ROTATION_INTERVAL_MS = 5 * 60 * 1000;

export const PRESENCE_KIND_LABELS: Record<PresenceActivityKind, string> = {
  playing: "プレイ中",
  watching: "視聴中",
  listening: "再生中",
  competing: "参戦中",
  custom: "カスタム",
};

export interface PresenceCandidate {
  kind: PresenceActivityKind;
  text: string;
}

export function mapPresenceKindToActivityType(
  kind: PresenceActivityKind,
): ActivityType {
  switch (kind) {
    case "watching":
      return ActivityType.Watching;
    case "listening":
      return ActivityType.Listening;
    case "competing":
      return ActivityType.Competing;
    case "custom":
      return ActivityType.Custom;
    case "playing":
    default:
      return ActivityType.Playing;
  }
}

export function buildAutoPresenceCandidates(
  guildCount: number,
): PresenceCandidate[] {
  const safeCount = Math.max(0, Math.floor(guildCount));
  return [
    { kind: "playing", text: "/help で機能一覧" },
    { kind: "playing", text: "🎮 ゲーム 20 種以上プレイ可能" },
    { kind: "watching", text: `${safeCount} サーバーで稼働中` },
    { kind: "listening", text: "Gemini で会話・検索・要約" },
  ];
}

export function buildPresenceActivityPayload(
  kind: PresenceActivityKind,
  text: string,
): ActivitiesOptions {
  const trimmed = text.trim().slice(0, 128);
  const type = mapPresenceKindToActivityType(kind);
  if (type === ActivityType.Custom) {
    return {
      name: trimmed,
      type: ActivityType.Custom,
      state: trimmed,
    };
  }
  return {
    name: trimmed,
    type,
  };
}

let rotationIndex = 0;

export function applyBotPresence(
  client: Client,
  stepIndex?: number,
): { mode: "auto" | "manual"; kind: PresenceActivityKind; text: string } | null {
  if (!client.user) return null;

  const cfg = getBotPresenceConfig();
  if (cfg.mode === "manual" && cfg.text && cfg.text.trim()) {
    const kind: PresenceActivityKind = cfg.kind ?? "playing";
    const text = cfg.text.trim();
    client.user.setPresence({
      activities: [buildPresenceActivityPayload(kind, text)],
      status: "online",
    });
    return { mode: "manual", kind, text };
  }

  const candidates = buildAutoPresenceCandidates(client.guilds.cache.size);
  const idx =
    typeof stepIndex === "number"
      ? ((stepIndex % candidates.length) + candidates.length) % candidates.length
      : rotationIndex % candidates.length;
  const selected = candidates[idx];
  client.user.setPresence({
    activities: [buildPresenceActivityPayload(selected.kind, selected.text)],
    status: "online",
  });
  return { mode: "auto", kind: selected.kind, text: selected.text };
}

let schedulerStarted = false;

export function startPresenceScheduler(client: Client): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  rotationIndex = 0;
  applyBotPresence(client, rotationIndex);

  registerInterval("bot-presence", PRESENCE_ROTATION_INTERVAL_MS, () => {
    const cfg = getBotPresenceConfig();
    if (cfg.mode === "manual" && cfg.text && cfg.text.trim()) {
      return;
    }
    rotationIndex = (rotationIndex + 1) % 4;
    applyBotPresence(client, rotationIndex);
  });
}
