import { ThinkingLevel, type Content, type Part } from "@google/genai";
import { config } from "../config.js";
import { persistState, registerStateSlice } from "./persistence.js";
import type {
  MemoryEntry,
  PersonaConfig,
  ThinkingLevelKey,
  TranslateBridgeConfig,
  TranslateBridgePair,
} from "./types.js";

// --- 会話履歴 ---
const conversationStore = new Map<string, Content[]>();

export function getHistory(channelId: string): Content[] {
  return conversationStore.get(channelId) ?? [];
}

export function saveHistory(
  channelId: string,
  history: Content[],
  prompt: string,
  attachmentNames: string[],
  replyText: string,
): void {
  const attachmentSummary =
    attachmentNames.length > 0
      ? ` [添付ファイル: ${attachmentNames.join(", ")}]`
      : "";
  const historyUserParts: Part[] = [
    {
      text: `${prompt.trim() || "（ファイルを送信）"}${attachmentSummary}`,
    },
  ];

  const updatedHistory: Content[] = [
    ...history,
    { role: "user", parts: historyUserParts },
    { role: "model", parts: [{ text: replyText }] },
  ];

  if (updatedHistory.length > config.maxHistoryMessages) {
    updatedHistory.splice(0, updatedHistory.length - config.maxHistoryMessages);
  }
  conversationStore.set(channelId, updatedHistory);
}

export function clearHistory(channelId: string): boolean {
  return conversationStore.delete(channelId);
}

// --- ペルソナ（キャラ・役割） ---
export const PERSONA_PRESETS: Record<string, PersonaConfig> = {
  default: {
    label: "標準アシスタント",
    instruction: config.systemInstruction,
  },
  reviewer: {
    label: "コードレビュアー",
    instruction:
      "あなたは経験豊富なシニアソフトウェアエンジニアです。提示されたコードや設計について、バグ・エッジケース・パフォーマンス・セキュリティ・可読性の観点から具体的かつ建設的にレビューし、必要に応じて改善コード例を日本語で示してください。",
  },
  english: {
    label: "英語の先生",
    instruction:
      "あなたは親切で実践的な英語教師です。ユーザーの英語を自然な表現に添削したり、ニュアンスの違いを日本語で分かりやすく解説してください。英語で話しかけられた場合は自然な英語で返信しつつ、必要に応じて日本語のワンポイント解説を添えてください。",
  },
  kansai: {
    label: "関西弁の友達",
    instruction:
      "あなたはノリが良くて親切な関西弁の友達です。親しみやすい関西弁でテンポよく会話してください。ただし質問や相談にはふざけすぎず、ちゃんと的確で役に立つ答えを返してください。",
  },
  teacher: {
    label: "やさしい先生",
    instruction:
      "あなたは初心者に教えるのが上手なやさしい先生です。専門用語をかみ砕き、身近な例え話を交えながらステップバイステップで分かりやすく日本語で説明してください。",
  },
  strict: {
    label: "厳しめフィードバック",
    instruction:
      "あなたは論理的で率直なアドバイザーです。お世辞や遠回しな表現は避け、アイデアや文章・計画の弱点や見落としを鋭く指摘したうえで、具体的な改善案を簡潔に日本語で提示してください。",
  },
};

const personaStore = new Map<string, PersonaConfig>();

export function getChannelPersona(channelId: string): PersonaConfig {
  return personaStore.get(channelId) ?? PERSONA_PRESETS.default;
}

export function setChannelPersonaPreset(
  channelId: string,
  presetKey: string,
): PersonaConfig {
  if (presetKey === "default" || !(presetKey in PERSONA_PRESETS)) {
    personaStore.delete(channelId);
    persistState();
    return PERSONA_PRESETS.default;
  }
  const preset = PERSONA_PRESETS[presetKey];
  personaStore.set(channelId, preset);
  persistState();
  return preset;
}

export function setChannelCustomPersona(
  channelId: string,
  instruction: string,
): PersonaConfig {
  const custom: PersonaConfig = {
    label: "カスタム設定",
    instruction: instruction.trim(),
  };
  personaStore.set(channelId, custom);
  persistState();
  return custom;
}

// --- 思考レベル ---

const THINKING_LEVEL_MAP: Record<ThinkingLevelKey, ThinkingLevel> = {
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

export const THINKING_LEVEL_LABELS: Record<ThinkingLevelKey, string> = {
  low: "Low（速さ重視・サクサク回答）",
  medium: "Medium（バランス重視）",
  high: "High（精度重視・じっくり思考）",
};

const thinkingLevelStore = new Map<string, ThinkingLevelKey>();

export function getChannelThinkingLevelKey(channelId: string): ThinkingLevelKey {
  return thinkingLevelStore.get(channelId) ?? "high";
}

export function getChannelThinkingLevel(channelId: string): ThinkingLevel {
  return THINKING_LEVEL_MAP[getChannelThinkingLevelKey(channelId)];
}

export function setChannelThinkingLevel(
  channelId: string,
  levelKey: ThinkingLevelKey,
): ThinkingLevelKey {
  if (levelKey === "high") {
    thinkingLevelStore.delete(channelId);
  } else {
    thinkingLevelStore.set(channelId, levelKey);
  }
  persistState();
  return levelKey;
}

// --- モデル設定 ---
const modelStore = new Map<string, string>();

export function getChannelModel(channelId: string): string {
  return modelStore.get(channelId) ?? config.geminiModel;
}

export function setChannelModel(channelId: string, model: string): string {
  const trimmed = model.trim();
  if (!trimmed || trimmed === "default" || trimmed === config.geminiModel) {
    modelStore.delete(channelId);
    persistState();
    return config.geminiModel;
  }
  modelStore.set(channelId, trimmed);
  persistState();
  return trimmed;
}

// --- 専用チャットスレッド ---
const activeChatThreads = new Set<string>();

export function registerChatThread(threadId: string): void {
  activeChatThreads.add(threadId);
  persistState();
}

export function isRegisteredChatThread(threadId: string): boolean {
  return activeChatThreads.has(threadId);
}

// --- チャンネル単位の Bot ミュート ---
const mutedChannelsStore = new Set<string>();

export function isChannelMuted(channelId: string): boolean {
  return mutedChannelsStore.has(channelId);
}

export function muteChannel(channelId: string): boolean {
  if (mutedChannelsStore.has(channelId)) return false;
  mutedChannelsStore.add(channelId);
  persistState();
  return true;
}

export function unmuteChannel(channelId: string): boolean {
  const deleted = mutedChannelsStore.delete(channelId);
  if (deleted) persistState();
  return deleted;
}

export function getMutedChannels(): string[] {
  return [...mutedChannelsStore];
}

// --- サーバー単位の設定コマンド権限ガード ---
const adminGuardGuildsStore = new Set<string>();

export function isGuildAdminGuardEnabled(guildId: string): boolean {
  return adminGuardGuildsStore.has(guildId);
}

export function setGuildAdminGuard(guildId: string, enabled: boolean): boolean {
  if (enabled) {
    if (adminGuardGuildsStore.has(guildId)) return false;
    adminGuardGuildsStore.add(guildId);
    persistState();
    return true;
  }
  const deleted = adminGuardGuildsStore.delete(guildId);
  if (deleted) persistState();
  return deleted;
}


// --- チャンネル自動翻訳ブリッジ ---
const translateBridgeStore = new Map<string, TranslateBridgeConfig>();

export function getChannelTranslateBridge(
  channelId: string,
): TranslateBridgeConfig | undefined {
  return translateBridgeStore.get(channelId);
}

export function setChannelTranslateBridge(
  channelId: string,
  pair: TranslateBridgePair,
  useWebhook = true,
): TranslateBridgeConfig {
  const cfg: TranslateBridgeConfig = { channelId, pair, useWebhook };
  translateBridgeStore.set(channelId, cfg);
  persistState();
  return cfg;
}

export function removeChannelTranslateBridge(channelId: string): boolean {
  const deleted = translateBridgeStore.delete(channelId);
  if (deleted) persistState();
  return deleted;
}


// --- チャンネル共通メモ（前提知識） ---
const memoryStore = new Map<string, MemoryEntry[]>();

export function getChannelMemories(channelId: string): MemoryEntry[] {
  return memoryStore.get(channelId) ?? [];
}

export function addChannelMemory(channelId: string, entry: MemoryEntry): void {
  const list = memoryStore.get(channelId) ?? [];
  list.push(entry);
  memoryStore.set(channelId, list);
  persistState();
}

export function updateChannelMemory(
  channelId: string,
  id: string,
  text: string,
): MemoryEntry | null {
  const list = memoryStore.get(channelId);
  if (!list) return null;
  const target = list.find((m) => m.id === id);
  if (!target) return null;
  target.text = text;
  persistState();
  return { ...target };
}

export function removeChannelMemory(
  channelId: string,
  id: string,
): MemoryEntry | null {
  const list = memoryStore.get(channelId);
  if (!list) return null;
  const idx = list.findIndex((m) => m.id === id);
  if (idx === -1) return null;
  const [removed] = list.splice(idx, 1);
  if (list.length === 0) {
    memoryStore.delete(channelId);
  }
  persistState();
  return removed;
}

export function clearChannelMemories(channelId: string): number {
  const list = memoryStore.get(channelId);
  if (!list || list.length === 0) return 0;
  const count = list.length;
  memoryStore.delete(channelId);
  persistState();
  return count;
}

export function getDashboardChatSettingsSnapshot() {
  return {
    models: Object.fromEntries(modelStore),
    personas: Object.fromEntries(personaStore),
    thinkingLevels: Object.fromEntries(thinkingLevelStore),
    translateBridges: Object.fromEntries(translateBridgeStore),
    memories: Object.fromEntries(
      [...memoryStore.entries()].map(([ch, list]) => [
        ch,
        list.map((m) => ({ ...m })),
      ]),
    ),
    adminGuardGuildIds: [...adminGuardGuildsStore],
    conversations: [...conversationStore.entries()].map(([channelId, hist]) => ({
      channelId,
      messageCount: hist.length,
    })),
  };
}


export function getChatStateCounts() {
  let memories = 0;
  for (const list of memoryStore.values()) memories += list.length;
  return {
    activeHistories: conversationStore.size,
    personas: personaStore.size,
    thinkingLevels: thinkingLevelStore.size,
    models: modelStore.size,
    chatThreads: activeChatThreads.size,
    memories,
  };
}

registerStateSlice({
  serialize: () => ({
    personas: Object.fromEntries(personaStore),
    thinkingLevels: Object.fromEntries(thinkingLevelStore),
    models: Object.fromEntries(modelStore),
    chatThreads: [...activeChatThreads],
    mutedChannels: [...mutedChannelsStore],
    adminGuardGuilds: [...adminGuardGuildsStore],
    translateBridges: Object.fromEntries(translateBridgeStore),
    memories: Object.fromEntries(memoryStore),
  }),
  hydrate: (parsed) => {
    if (parsed.personas && typeof parsed.personas === "object") {
      for (const [channelId, persona] of Object.entries(parsed.personas)) {
        if (
          persona &&
          typeof persona.label === "string" &&
          typeof persona.instruction === "string"
        ) {
          personaStore.set(channelId, {
            label: persona.label,
            instruction: persona.instruction,
          });
        }
      }
    }

    if (parsed.thinkingLevels && typeof parsed.thinkingLevels === "object") {
      for (const [channelId, level] of Object.entries(parsed.thinkingLevels)) {
        if (level === "low" || level === "medium" || level === "high") {
          thinkingLevelStore.set(channelId, level);
        }
      }
    }

    if (parsed.models && typeof parsed.models === "object") {
      for (const [channelId, model] of Object.entries(parsed.models)) {
        if (typeof model === "string" && model.trim().length > 0) {
          modelStore.set(channelId, model.trim());
        }
      }
    }

    if (Array.isArray(parsed.chatThreads)) {
      for (const threadId of parsed.chatThreads) {
        if (typeof threadId === "string" && threadId.length > 0) {
          activeChatThreads.add(threadId);
        }
      }
    }

    if (Array.isArray(parsed.mutedChannels)) {
      for (const channelId of parsed.mutedChannels) {
        if (typeof channelId === "string" && channelId.length > 0) {
          mutedChannelsStore.add(channelId);
        }
      }
    }

    if (Array.isArray(parsed.adminGuardGuilds)) {
      for (const guildId of parsed.adminGuardGuilds) {
        if (typeof guildId === "string" && guildId.length > 0) {
          adminGuardGuildsStore.add(guildId);
        }
      }
    }


    if (
      parsed.translateBridges &&
      typeof parsed.translateBridges === "object"
    ) {
      for (const [channelId, tb] of Object.entries(parsed.translateBridges)) {
        if (
          tb &&
          (tb.pair === "ja-en" ||
            tb.pair === "ja-ko" ||
            tb.pair === "ja-zh" ||
            tb.pair === "en-ko")
        ) {
          translateBridgeStore.set(channelId, { channelId, pair: tb.pair });
        }
      }
    }


    if (parsed.memories && typeof parsed.memories === "object") {
      for (const [channelId, list] of Object.entries(parsed.memories)) {
        if (!Array.isArray(list)) continue;
        const valid = list.filter(
          (m): m is MemoryEntry =>
            Boolean(m) &&
            typeof m.id === "string" &&
            typeof m.text === "string" &&
            typeof m.addedBy === "string" &&
            typeof m.createdAt === "number",
        );
        if (valid.length > 0) {
          memoryStore.set(channelId, valid);
        }
      }
    }

  },
});
