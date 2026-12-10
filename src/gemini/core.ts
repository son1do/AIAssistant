import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type Part,
  type Tool,
} from "@google/genai";
import { resolveScheduledPersona } from "../discord/personaScheduler.js";
import { config } from "../config.js";
import { getCurrentUsageUser } from "../usageContext.js";
import { getErrorStatus, isLongQuotaLimit } from "../discord/stream.js";
import {
  getChannelMemories,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevel,
  getChannelThinkingLevelKey,
  getGeminiBillingConfig,
  getHistory,
  recordGeminiError,
  recordGeminiUsage,
  saveHistory,
  type DailyFortuneEntry,
  type FortuneRank,
  type UsageErrorKind,
} from "../state.js";

export class GeminiApiDisabledError extends Error {
  readonly reason?: string;

  constructor(reason?: string) {
    super(
      reason
        ? `Gemini API is currently disabled (${reason})`
        : "Gemini API is currently disabled",
    );
    this.name = "GeminiApiDisabledError";
    this.reason = reason;
  }
}

export function assertGeminiBillingEnabled(guildId?: string): void {
  const billing = getGeminiBillingConfig();
  if (!billing.enabled) {
    throw new GeminiApiDisabledError(billing.reason);
  }
  const effectiveGuildId = guildId ?? getCurrentUsageUser()?.guildId;
  if (effectiveGuildId && billing.disabledGuilds?.[effectiveGuildId]) {
    const ov = billing.disabledGuilds[effectiveGuildId];
    throw new GeminiApiDisabledError(
      ov.reason
        ? `このサーバーでは課金機能が停止されています: ${ov.reason}`
        : "このサーバーでは課金機能が停止されています",
    );
  }
}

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

function getCandidateModels(primaryModel = config.geminiModel): string[] {
  return [
    ...new Set([
      primaryModel,
      config.geminiModel,
      ...config.geminiFallbackModels,
    ]),
  ];
}

export function appendFallbackNotice(
  text: string,
  primaryModel: string,
  usedModel: string,
): string {
  if (usedModel === primaryModel) {
    return text;
  }
  return `${text}\n\n_※ \`${primaryModel}\` が上限または混雑中のため、\`${usedModel}\` に自動フォールバックして回答しました_`;
}

export interface GenerateOptions {
  label: string;
  model?: string;
  systemInstruction?: string;
  thinkingLevel?: ThinkingLevel;
  responseMimeType?: string;
  tools?: Tool[];
}

export function classifyGeminiErrorKind(
  error: unknown,
  aborted = false,
): UsageErrorKind {
  if (aborted) return "timeout";
  const status = getErrorStatus(error);
  if (status === 429) return "rate_limit";
  if (status === 503) return "overloaded";
  const msg = error instanceof Error ? error.message : String(error ?? "");
  if (/abort|timeout|timed out/i.test(msg)) return "timeout";
  if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg)) return "rate_limit";
  if (/503|UNAVAILABLE|overload/i.test(msg)) return "overloaded";
  return "other";
}

export async function generateWithRetry(
  contents: Content[],
  options: GenerateOptions,
): Promise<{ text: string; usedModel: string }> {
  assertGeminiBillingEnabled();
  const models = getCandidateModels(options.model);
  const startedAt = Date.now();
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
            ...(options.responseMimeType
              ? { responseMimeType: options.responseMimeType }
              : {}),
            ...(options.tools ? { tools: options.tools } : {}),
            abortSignal: controller.signal,
          },
        });
        recordGeminiUsage(model, response.usageMetadata, options.label, {
          latencyMs: Date.now() - startedAt,
          didFallback: mIndex > 0,
          fallbackFromModel: mIndex > 0 ? models[0] : undefined,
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

        recordGeminiError(classifyGeminiErrorKind(error, aborted));
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  recordGeminiError(classifyGeminiErrorKind(lastError, false));
  throw lastError;
}

export interface SearchSource {
  title: string;
  uri: string;
}

export async function streamWithRetry(
  contents: Content[],
  options: GenerateOptions,
  onText?: (accumulatedText: string) => void,
): Promise<{ text: string; usedModel: string; sources: SearchSource[] }> {
  assertGeminiBillingEnabled();
  const models = getCandidateModels(options.model);
  const startedAt = Date.now();
  let lastError: unknown;

  for (let mIndex = 0; mIndex < models.length; mIndex++) {
    const model = models[mIndex];
    const hasNextModel = mIndex < models.length - 1;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let accumulated = "";
      let lastUsage:
        | {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            thoughtsTokenCount?: number;
            totalTokenCount?: number;
          }
        | undefined;
      const sourceMap = new Map<string, SearchSource>();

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
            ...(options.tools ? { tools: options.tools } : {}),
            abortSignal: controller.signal,
          },
        });

        for await (const chunk of stream) {
          const delta = chunk.text;
          if (delta) {
            accumulated += delta;
            onText?.(accumulated);
          }

          if (chunk.usageMetadata) {
            lastUsage = chunk.usageMetadata;
          }

          const groundingChunks =
            chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (groundingChunks) {
            for (const gc of groundingChunks) {
              const uri = gc.web?.uri?.trim();
              if (uri && !sourceMap.has(uri)) {
                sourceMap.set(uri, {
                  title: gc.web?.title?.trim() || uri,
                  uri,
                });
              }
            }
          }
        }

        recordGeminiUsage(model, lastUsage, options.label, {
          latencyMs: Date.now() - startedAt,
          didFallback: mIndex > 0,
          fallbackFromModel: mIndex > 0 ? models[0] : undefined,
        });
        return {
          text: accumulated.trim(),
          usedModel: model,
          sources: [...sourceMap.values()],
        };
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

        recordGeminiError(classifyGeminiErrorKind(error, aborted));
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  recordGeminiError(classifyGeminiErrorKind(lastError, false));
  throw lastError;
}

export function buildUserParts(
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

export function buildChannelSystemInstruction(channelId: string): {
  personaLabel: string;
  systemInstruction: string;
} {
  const scheduled = resolveScheduledPersona(channelId);
  const persona = scheduled
    ? { label: `⏰ ${scheduled.label}`, instruction: scheduled.instruction }
    : getChannelPersona(channelId);
  const memories = getChannelMemories(channelId);
  if (memories.length === 0) {
    return {
      personaLabel: persona.label,
      systemInstruction: persona.instruction,
    };
  }

  const memoryLines = memories.map((m) => `- ${m.text}`).join("\n");
  return {
    personaLabel: persona.label,
    systemInstruction: `${persona.instruction}\n\n以下はこのチャンネルで登録されている前提知識・共有メモです。会話や回答の際に必要に応じて前提として踏まえてください:\n${memoryLines}`,
  };
}

