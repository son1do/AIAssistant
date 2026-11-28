import { ThinkingLevel, type Content, type Part } from "@google/genai";
import { config } from "./config.js";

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
export interface PersonaConfig {
  label: string;
  instruction: string;
}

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
    return PERSONA_PRESETS.default;
  }
  const preset = PERSONA_PRESETS[presetKey];
  personaStore.set(channelId, preset);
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
  return custom;
}

// --- 思考レベル ---
export type ThinkingLevelKey = "low" | "medium" | "high";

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
  return levelKey;
}

// --- 専用チャットスレッド ---
const activeChatThreads = new Set<string>();

export function registerChatThread(threadId: string): void {
  activeChatThreads.add(threadId);
}

export function isRegisteredChatThread(threadId: string): boolean {
  return activeChatThreads.has(threadId);
}
