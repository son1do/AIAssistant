import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type Part,
} from "@google/genai";
import { config } from "./config.js";
import { getErrorStatus, isLongQuotaLimit } from "./discord/stream.js";
import {
  getChannelPersona,
  getChannelThinkingLevel,
  getChannelThinkingLevelKey,
  getHistory,
  saveHistory,
} from "./state.js";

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

const RETRYABLE_STATUS_CODES = new Set([429, 500, 503, 504]);
const FALLBACK_STATUS_CODES = new Set([404, 429, 500, 503, 504]);
const MAX_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 60_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableSameModel(error: unknown, aborted: boolean): boolean {
  if (aborted || (error instanceof Error && error.name === "AbortError")) {
    return true;
  }
  const status = getErrorStatus(error);
  if (status === undefined || !RETRYABLE_STATUS_CODES.has(status)) {
    return false;
  }
  // 長時間のクォータ制限（1日上限・60秒以上の待機・limit:0）は同じモデルで無駄リトライしない
  if (status === 429 && isLongQuotaLimit(error)) {
    return false;
  }
  return true;
}

function shouldFallbackModel(error: unknown, aborted: boolean): boolean {
  if (aborted || (error instanceof Error && error.name === "AbortError")) {
    return true;
  }
  const status = getErrorStatus(error);
  return status !== undefined && FALLBACK_STATUS_CODES.has(status);
}

function getCandidateModels(): string[] {
  return [config.geminiModel, ...config.geminiFallbackModels];
}

function appendFallbackNotice(text: string, usedModel: string): string {
  if (usedModel === config.geminiModel) {
    return text;
  }
  return `${text}\n\n_※ \`${config.geminiModel}\` が上限または混雑中のため、\`${usedModel}\` に自動フォールバックして回答しました_`;
}

interface GenerateOptions {
  label: string;
  systemInstruction?: string;
  thinkingLevel?: ThinkingLevel;
}

async function generateWithRetry(
  contents: Content[],
  options: GenerateOptions,
): Promise<{ text: string; usedModel: string }> {
  const models = getCandidateModels();
  let lastError: unknown;

  for (let mIndex = 0; mIndex < models.length; mIndex++) {
    const model = models[mIndex];
    const hasNextModel = mIndex < models.length - 1;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        console.log(
          `[${options.label}] 問い合わせ中 (model: ${model}, attempt: ${attempt + 1}/${MAX_RETRIES + 1})...`,
        );
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction:
              options.systemInstruction ?? config.systemInstruction,
            ...(options.thinkingLevel
              ? { thinkingConfig: { thinkingLevel: options.thinkingLevel } }
              : {}),
            abortSignal: controller.signal,
          },
        });
        return { text: response.text?.trim() || "", usedModel: model };
      } catch (error) {
        lastError = error;
        const aborted = controller.signal.aborted;
        const status = getErrorStatus(error);

        if (attempt < MAX_RETRIES && isRetryableSameModel(error, aborted)) {
          const delayMs = 1000 * (attempt + 1);
          const reason = aborted ? "タイムアウト" : `一時エラー (${status})`;
          console.warn(
            `[${options.label}] ${reason}。${delayMs}ms 後にリトライします (${attempt + 1}/${MAX_RETRIES})...`,
          );
          await sleep(delayMs);
          continue;
        }

        if (hasNextModel && shouldFallbackModel(error, aborted)) {
          console.warn(
            `[${options.label}] ${model} でエラー (${aborted ? "timeout" : status})。フォールバックモデル ${models[mIndex + 1]} に切り替えます...`,
          );
          break;
        }

        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  throw lastError;
}

async function streamWithRetry(
  contents: Content[],
  options: GenerateOptions,
  onText?: (accumulatedText: string) => void,
): Promise<{ text: string; usedModel: string }> {
  const models = getCandidateModels();
  let lastError: unknown;

  for (let mIndex = 0; mIndex < models.length; mIndex++) {
    const model = models[mIndex];
    const hasNextModel = mIndex < models.length - 1;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let accumulated = "";

      try {
        console.log(
          `[${options.label}] 問い合わせ中 (model: ${model}, attempt: ${attempt + 1}/${MAX_RETRIES + 1})...`,
        );
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction:
              options.systemInstruction ?? config.systemInstruction,
            ...(options.thinkingLevel
              ? { thinkingConfig: { thinkingLevel: options.thinkingLevel } }
              : {}),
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

        return { text: accumulated.trim(), usedModel: model };
      } catch (error) {
        lastError = error;
        const aborted = controller.signal.aborted;
        const status = getErrorStatus(error);

        // まだ文字を出力していない段階のみリトライ / フォールバック
        if (accumulated.length === 0) {
          if (attempt < MAX_RETRIES && isRetryableSameModel(error, aborted)) {
            const delayMs = 1000 * (attempt + 1);
            const reason = aborted ? "タイムアウト" : `一時エラー (${status})`;
            console.warn(
              `[${options.label}] ${reason}。${delayMs}ms 後にリトライします (${attempt + 1}/${MAX_RETRIES})...`,
            );
            await sleep(delayMs);
            continue;
          }

          if (hasNextModel && shouldFallbackModel(error, aborted)) {
            console.warn(
              `[${options.label}] ${model} でエラー (${aborted ? "timeout" : status})。フォールバックモデル ${models[mIndex + 1]} に切り替えます...`,
            );
            break;
          }
        }

        throw error;
      } finally {
        clearTimeout(timeout);
      }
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

export async function askGemini(
  channelId: string,
  prompt: string,
  attachments: AttachmentInput[] = [],
): Promise<string> {
  const history = getHistory(channelId);
  const userParts = buildUserParts(prompt, attachments);

  if (userParts.length === 0) {
    return "質問内容を入力するか、ファイル（画像 / PDF / テキスト / コード）を添付してください。";
  }

  const contents: Content[] = [...history, { role: "user", parts: userParts }];
  const persona = getChannelPersona(channelId);
  const { text, usedModel } = await generateWithRetry(contents, {
    label: `Gemini (${persona.label}, ${getChannelThinkingLevelKey(channelId)})`,
    systemInstruction: persona.instruction,
    thinkingLevel: getChannelThinkingLevel(channelId),
  });
  const replyText = text || "（回答を生成できませんでした）";

  saveHistory(
    channelId,
    history,
    prompt,
    attachments.map((a) => a.name),
    replyText,
  );
  return appendFallbackNotice(replyText, usedModel);
}

export async function askGeminiStream(
  channelId: string,
  prompt: string,
  attachments: AttachmentInput[] = [],
  onText?: (accumulatedText: string) => void,
): Promise<string> {
  const history = getHistory(channelId);
  const userParts = buildUserParts(prompt, attachments);

  if (userParts.length === 0) {
    return "質問内容を入力するか、ファイル（画像 / PDF / テキスト / コード）を添付してください。";
  }

  const contents: Content[] = [...history, { role: "user", parts: userParts }];
  const persona = getChannelPersona(channelId);
  const { text, usedModel } = await streamWithRetry(
    contents,
    {
      label: `Gemini Stream (${persona.label}, ${getChannelThinkingLevelKey(channelId)})`,
      systemInstruction: persona.instruction,
      thinkingLevel: getChannelThinkingLevel(channelId),
    },
    onText,
  );

  const replyText = text || "（回答を生成できませんでした）";
  saveHistory(
    channelId,
    history,
    prompt,
    attachments.map((a) => a.name),
    replyText,
  );
  return appendFallbackNotice(replyText, usedModel);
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

  const { text: translated, usedModel } = await generateWithRetry(contents, {
    label: `Gemini Translate (${targetLanguage})`,
    systemInstruction:
      "あなたは正確で自然な翻訳を行うプロの翻訳者です。指定された言語への翻訳結果のみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  return appendFallbackNotice(
    translated || "（翻訳を生成できませんでした）",
    usedModel,
  );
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

  const { text, usedModel } = await streamWithRetry(
    contents,
    {
      label: "Gemini Summarize",
      systemInstruction:
        "あなたはDiscordの会話を簡潔かつ正確にまとめる優秀な書記アシスタントです。重要なポイント・決定事項・TODOを漏れなく整理して日本語で出力してください。",
      thinkingLevel: ThinkingLevel.MEDIUM,
    },
    onText,
  );

  return appendFallbackNotice(
    text || "（要約を生成できませんでした）",
    usedModel,
  );
}
