import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type Part,
} from "@google/genai";
import { config } from "./config.js";

const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });

export type AttachmentInput =
  | {
      kind: "inline";
      name: string;
      mimeType: string;
      base64Data: string;
    }
  | {
      kind: "text";
      name: string;
      content: string;
    };

// チャンネル / スレッドIDごとの会話履歴
const conversationStore = new Map<string, Content[]>();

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

export function clearHistory(channelId: string): boolean {
  return conversationStore.delete(channelId);
}

const RETRYABLE_STATUS_CODES = new Set([429, 500, 503, 504]);
const MAX_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 60_000;

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithRetry(
  contents: Content[],
  options?: {
    systemInstruction?: string;
    thinkingLevel?: ThinkingLevel;
  },
) {
  const systemInstruction = options?.systemInstruction ?? config.systemInstruction;
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      console.log(
        `[Gemini] 問い合わせ中 (model: ${config.geminiModel}, attempt: ${attempt + 1}/${MAX_RETRIES + 1})...`,
      );
      return await ai.models.generateContent({
        model: config.geminiModel,
        contents,
        config: {
          systemInstruction,
          ...(options?.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: options.thinkingLevel } }
            : {}),
          abortSignal: controller.signal,
        },
      });
    } catch (error) {
      lastError = error;
      const status = getErrorStatus(error);
      const isAbort =
        error instanceof Error &&
        (error.name === "AbortError" || controller.signal.aborted);

      if (
        attempt < MAX_RETRIES &&
        (isAbort || (status !== undefined && RETRYABLE_STATUS_CODES.has(status)))
      ) {
        const delayMs = 1000 * (attempt + 1);
        console.warn(
          `[Gemini] ${isAbort ? "タイムアウト" : `一時エラー (${status})`}。${delayMs}ms 後にリトライします (${attempt + 1}/${MAX_RETRIES})...`,
        );
        await sleep(delayMs);
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError;
}

function buildUserParts(
  prompt: string,
  attachments: AttachmentInput[],
): Part[] {
  const userParts: Part[] = [];
  if (prompt.trim()) {
    userParts.push({ text: prompt.trim() });
  }
  for (const attachment of attachments) {
    if (attachment.kind === "inline") {
      userParts.push({
        inlineData: {
          mimeType: attachment.mimeType,
          data: attachment.base64Data,
        },
      });
    } else {
      userParts.push({
        text: `--- 添付ファイル: ${attachment.name} ---\n${attachment.content}\n--- ここまで ---`,
      });
    }
  }
  return userParts;
}

function saveHistory(
  channelId: string,
  history: Content[],
  prompt: string,
  attachments: AttachmentInput[],
  replyText: string,
): void {
  // 履歴にはテキスト部分を中心に保存（ファイルデータによるメモリ肥大化を防止）
  const attachmentSummary =
    attachments.length > 0
      ? ` [添付ファイル: ${attachments.map((a) => a.name).join(", ")}]`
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

  // 直近のやり取りのみ保持
  if (updatedHistory.length > config.maxHistoryMessages) {
    updatedHistory.splice(0, updatedHistory.length - config.maxHistoryMessages);
  }
  conversationStore.set(channelId, updatedHistory);
}

export async function askGemini(
  channelId: string,
  prompt: string,
  attachments: AttachmentInput[] = [],
): Promise<string> {
  const history = conversationStore.get(channelId) ?? [];
  const userParts = buildUserParts(prompt, attachments);

  if (userParts.length === 0) {
    return "質問内容を入力するか、ファイル（画像 / PDF / テキスト / コード）を添付してください。";
  }

  const contents: Content[] = [...history, { role: "user", parts: userParts }];
  const persona = getChannelPersona(channelId);
  const thinkingKey = getChannelThinkingLevelKey(channelId);
  const response = await generateWithRetry(contents, {
    systemInstruction: persona.instruction,
    thinkingLevel: THINKING_LEVEL_MAP[thinkingKey],
  });
  const replyText = response.text?.trim() || "（回答を生成できませんでした）";

  saveHistory(channelId, history, prompt, attachments, replyText);
  return replyText;
}

export async function askGeminiStream(
  channelId: string,
  prompt: string,
  attachments: AttachmentInput[] = [],
  onText?: (accumulatedText: string) => void,
): Promise<string> {
  const history = conversationStore.get(channelId) ?? [];
  const userParts = buildUserParts(prompt, attachments);

  if (userParts.length === 0) {
    return "質問内容を入力するか、ファイル（画像 / PDF / テキスト / コード）を添付してください。";
  }

  const contents: Content[] = [...history, { role: "user", parts: userParts }];
  const persona = getChannelPersona(channelId);
  const thinkingKey = getChannelThinkingLevelKey(channelId);

  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let accumulated = "";

    try {
      console.log(
        `[Gemini Stream] 問い合わせ中 (model: ${config.geminiModel}, persona: ${persona.label}, thinking: ${thinkingKey}, attempt: ${attempt + 1}/${MAX_RETRIES + 1})...`,
      );
      const stream = await ai.models.generateContentStream({
        model: config.geminiModel,
        contents,
        config: {
          systemInstruction: persona.instruction,
          thinkingConfig: { thinkingLevel: THINKING_LEVEL_MAP[thinkingKey] },
          abortSignal: controller.signal,
        },
      });

      for await (const chunk of stream) {
        const delta = chunk.text;
        if (delta) {
          accumulated += delta;
          onText?.(accumulated);
        }
      }

      const replyText = accumulated.trim() || "（回答を生成できませんでした）";
      saveHistory(channelId, history, prompt, attachments, replyText);
      return replyText;
    } catch (error) {
      lastError = error;
      const status = getErrorStatus(error);
      const isAbort =
        error instanceof Error &&
        (error.name === "AbortError" || controller.signal.aborted);

      // まだ文字を出力していない段階の一時エラーのみリトライ
      if (
        accumulated.length === 0 &&
        attempt < MAX_RETRIES &&
        (isAbort || (status !== undefined && RETRYABLE_STATUS_CODES.has(status)))
      ) {
        const delayMs = 1000 * (attempt + 1);
        console.warn(
          `[Gemini Stream] ${isAbort ? "タイムアウト" : `一時エラー (${status})`}。${delayMs}ms 後にリトライします (${attempt + 1}/${MAX_RETRIES})...`,
        );
        await sleep(delayMs);
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError;
}

export async function translateText(
  text: string,
  targetLanguage: string,
): Promise<string> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: `以下のテキストを自然な「${targetLanguage}」に翻訳してください。翻訳結果のみを出力し、前置きや解説は不要です。元の改行やマークダウン記法は可能な限り維持してください。\n\n${text}`,
        },
      ],
    },
  ];

  const response = await generateWithRetry(contents, {
    systemInstruction:
      "あなたは正確で自然な翻訳を行うプロの翻訳者です。指定された言語への翻訳結果のみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  return response.text?.trim() || "（翻訳を生成できませんでした）";
}

export async function summarizeConversationStream(
  transcript: string,
  focus?: string,
  onText?: (accumulatedText: string) => void,
): Promise<string> {
  const focusLine = focus?.trim()
    ? `\n特に注目してほしい観点: 「${focus.trim()}」`
    : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: `以下はDiscordチャンネルの直近の会話ログです。キャッチアップしやすいように日本語で分かりやすく要約してください。${focusLine}\n\n出力形式:\n### 📌 主な話題\n- ...\n\n### ✅ 決まったこと\n- ...（該当がなければ省略）\n\n### 📝 TODO・次のアクション\n- ...（該当がなければ省略）\n\n--- 会話ログ ---\n${transcript}\n--- ここまで ---`,
        },
      ],
    },
  ];

  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let accumulated = "";

    try {
      console.log(
        `[Gemini Summarize] 要約中 (model: ${config.geminiModel}, attempt: ${attempt + 1}/${MAX_RETRIES + 1})...`,
      );
      const stream = await ai.models.generateContentStream({
        model: config.geminiModel,
        contents,
        config: {
          systemInstruction:
            "あなたはDiscordの会話を簡潔かつ正確にまとめる優秀な書記アシスタントです。重要なポイント・決定事項・TODOを漏れなく整理して日本語で出力してください。",
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          abortSignal: controller.signal,
        },
      });

      for await (const chunk of stream) {
        const delta = chunk.text;
        if (delta) {
          accumulated += delta;
          onText?.(accumulated);
        }
      }

      return accumulated.trim() || "（要約を生成できませんでした）";
    } catch (error) {
      lastError = error;
      const status = getErrorStatus(error);
      const isAbort =
        error instanceof Error &&
        (error.name === "AbortError" || controller.signal.aborted);

      if (
        accumulated.length === 0 &&
        attempt < MAX_RETRIES &&
        (isAbort || (status !== undefined && RETRYABLE_STATUS_CODES.has(status)))
      ) {
        const delayMs = 1000 * (attempt + 1);
        console.warn(
          `[Gemini Summarize] ${isAbort ? "タイムアウト" : `一時エラー (${status})`}。${delayMs}ms 後にリトライします (${attempt + 1}/${MAX_RETRIES})...`,
        );
        await sleep(delayMs);
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError;
}
