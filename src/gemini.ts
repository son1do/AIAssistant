import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type Part,
  type Tool,
} from "@google/genai";
import { config } from "./config.js";
import { getErrorStatus, isLongQuotaLimit } from "./discord/stream.js";
import {
  getChannelMemories,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevel,
  getChannelThinkingLevelKey,
  getHistory,
  recordGeminiError,
  recordGeminiUsage,
  saveHistory,
  type DailyFortuneEntry,
  type FortuneRank,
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

function getCandidateModels(primaryModel = config.geminiModel): string[] {
  return [
    ...new Set([
      primaryModel,
      config.geminiModel,
      ...config.geminiFallbackModels,
    ]),
  ];
}

function appendFallbackNotice(
  text: string,
  primaryModel: string,
  usedModel: string,
): string {
  if (usedModel === primaryModel) {
    return text;
  }
  return `${text}\n\n_※ \`${primaryModel}\` が上限または混雑中のため、\`${usedModel}\` に自動フォールバックして回答しました_`;
}

interface GenerateOptions {
  label: string;
  model?: string;
  systemInstruction?: string;
  thinkingLevel?: ThinkingLevel;
  responseMimeType?: string;
  tools?: Tool[];
}

async function generateWithRetry(
  contents: Content[],
  options: GenerateOptions,
): Promise<{ text: string; usedModel: string }> {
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

        recordGeminiError();
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  recordGeminiError();
  throw lastError;
}

export interface SearchSource {
  title: string;
  uri: string;
}

async function streamWithRetry(
  contents: Content[],
  options: GenerateOptions,
  onText?: (accumulatedText: string) => void,
): Promise<{ text: string; usedModel: string; sources: SearchSource[] }> {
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

        recordGeminiError();
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  recordGeminiError();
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

function buildChannelSystemInstruction(channelId: string): {
  personaLabel: string;
  systemInstruction: string;
} {
  const persona = getChannelPersona(channelId);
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
  const { personaLabel, systemInstruction } =
    buildChannelSystemInstruction(channelId);
  const primaryModel = getChannelModel(channelId);
  const { text, usedModel } = await generateWithRetry(contents, {
    label: `Gemini (${personaLabel}, ${getChannelThinkingLevelKey(channelId)})`,
    model: primaryModel,
    systemInstruction,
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
  return appendFallbackNotice(replyText, primaryModel, usedModel);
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
  const { personaLabel, systemInstruction } =
    buildChannelSystemInstruction(channelId);
  const primaryModel = getChannelModel(channelId);
  const { text, usedModel } = await streamWithRetry(
    contents,
    {
      label: `Gemini Stream (${personaLabel}, ${getChannelThinkingLevelKey(channelId)})`,
      model: primaryModel,
      systemInstruction,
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
  return appendFallbackNotice(replyText, primaryModel, usedModel);
}

export async function transcribeAndSummarizeAudioStream(
  channelId: string,
  audioAttachments: AttachmentInput[],
  userNote?: string,
  onText?: (accumulatedText: string) => void,
): Promise<string> {
  const instruction = [
    "添付された音声ファイル（またはボイスメッセージ）を正確に文字起こしし、続けて要点をわかりやすく整理してください。",
    "出力は次の見出し形式にしてください（日本語で回答、英語等の音声の場合は原文文字起こし＋日本語要約）：",
    "### 📝 要点まとめ",
    "（箇条書き 2〜5 点。非常に短い音声なら 1 行で簡潔に）",
    "",
    "### 🎙️ 文字起こし",
    "（話された内容を自然な句読点付きで書き起こし。聞き取れない箇所は [聞き取り不可] と明記）",
    userNote ? `\nユーザーからの追加指示: ${userNote}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const userParts = buildUserParts(instruction, audioAttachments);
  const contents: Content[] = [{ role: "user", parts: userParts }];
  const primaryModel = getChannelModel(channelId);
  const { text, usedModel } = await streamWithRetry(
    contents,
    {
      label: "Gemini Audio Transcribe",
      model: primaryModel,
      thinkingLevel: ThinkingLevel.LOW,
    },
    onText,
  );

  const replyText = text || "（音声を文字起こしできませんでした）";
  return appendFallbackNotice(replyText, primaryModel, usedModel);
}

export type YouTubeSummaryStyle = "summary" | "timestamps" | "three_lines";

export async function analyzeYouTubeStream(
  channelId: string,
  canonicalUrl: string,
  style: YouTubeSummaryStyle = "summary",
  prompt?: string,
  onText?: (accumulatedText: string) => void,
): Promise<string> {
  const styleInstruction = prompt
    ? `ユーザーからの質問・指示に、動画内の該当箇所のタイムスタンプ（MM:SS 形式）を添えて日本語で分かりやすく回答してください。\n質問・指示: ${prompt}`
    : style === "timestamps"
      ? [
          "この YouTube 動画の内容を時系列で整理し、チャプター・見どころのタイムスタンプ一覧を日本語で作成してください。",
          "出力形式:",
          "### ⏱️ タイムスタンプ・チャプター一覧",
          "- MM:SS **トピック見出し** — 内容の簡潔な説明（5〜10件程度）",
          "",
          "### 💡 全体のひとことまとめ",
          "（1〜2文で総括）",
        ].join("\n")
      : style === "three_lines"
        ? [
            "この YouTube 動画の内容を日本語で超簡潔にまとめてください。",
            "出力形式:",
            "### 📝 3行まとめ",
            "1. ...",
            "2. ...",
            "3. ...",
            "",
            "### ⭐ いちばんの見どころ",
            "- MM:SS 見どころの一言説明",
          ].join("\n")
        : [
            "この YouTube 動画の内容を日本語で分かりやすく要約し、見どころのタイムスタンプを抽出してください。",
            "出力形式:",
            "### 📝 動画の要点まとめ",
            "- ...（重要なポイントを 3〜6 点）",
            "",
            "### ⏱️ 見どころ・タイムスタンプ",
            "- MM:SS 見どころの内容（4〜8 件）",
          ].join("\n");

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          fileData: {
            fileUri: canonicalUrl,
          },
        },
        {
          text: styleInstruction,
        },
      ],
    },
  ];

  const primaryModel = getChannelModel(channelId);
  const { text, usedModel } = await streamWithRetry(
    contents,
    {
      label: `Gemini YouTube (${prompt ? "custom" : style})`,
      model: primaryModel,
      thinkingLevel: ThinkingLevel.LOW,
    },
    onText,
  );

  const replyText = text || "（動画の内容を解析できませんでした）";
  return appendFallbackNotice(replyText, primaryModel, usedModel);
}

export async function generateDailyFortuneContent(
  rank: FortuneRank,
  dateKey: string,
  userName: string,
  focus?: string,
): Promise<Omit<DailyFortuneEntry, "dateKey" | "rank">> {
  const focusLine = focus
    ? `ユーザーが気になっているテーマ: 「${focus}」（このテーマに寄り添った内容を含めてください）`
    : "";

  const prompt = [
    `今日は ${dateKey}。ユーザー「${userName}」さんが引いたおみくじの結果は【${rank}】でした。`,
    focusLine,
    "毎回ユニークでユーモアと温かみのあるおみくじ本文を JSON のみで出力してください（大凶や凶でも最後はクスッと笑える前向きなオチにすること）。",
    "JSON スキーマ:",
    "{",
    '  "headline": "今日の運勢を1文でキャッチーに表す見出し（35文字以内）",',
    '  "workOrStudy": "仕事・勉強運（45文字以内）",',
    '  "socialOrLove": "対人・恋愛運（45文字以内）",',
    '  "moneyOrLuck": "金運・ツキ（45文字以内）",',
    '  "luckyItem": "ユニークで具体的なラッキーアイテム（20文字以内）",',
    '  "luckyColor": "ラッキーカラー（15文字以内）",',
    '  "advice": "AI からのひとこと助言（60文字以内）"',
    "}",
  ]
    .filter(Boolean)
    .join("\n");

  const { text } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      label: `Gemini Fortune (${rank})`,
      thinkingLevel: ThinkingLevel.LOW,
      responseMimeType: "application/json",
    },
  );

  try {
    const cleaned = text
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    const parsed = JSON.parse(cleaned) as Partial<
      Omit<DailyFortuneEntry, "dateKey" | "rank">
    >;
    return {
      headline: parsed.headline?.trim() || `${rank}の風が吹く一日！`,
      workOrStudy:
        parsed.workOrStudy?.trim() || "焦らず一つずつ片付けると好結果に。",
      socialOrLove:
        parsed.socialOrLove?.trim() || "ちょっとした挨拶が思わぬ幸運を呼ぶかも。",
      moneyOrLuck:
        parsed.moneyOrLuck?.trim() || "衝動買いに気をつければ運気安定。",
      luckyItem: parsed.luckyItem?.trim() || "あたたかい飲み物",
      luckyColor: parsed.luckyColor?.trim() || "スカイブルー",
      advice:
        parsed.advice?.trim() || "深呼吸して自分のペースで進めば大丈夫！",
    };
  } catch {
    return {
      headline: `${rank}！今日は思いがけない発見がありそう`,
      workOrStudy: "コツコツ進めるほど調子が上がります。",
      socialOrLove: "笑顔とひと声の気遣いが吉。",
      moneyOrLuck: "小さなご褒美がモチベーションを高めます。",
      luckyItem: "お気に入りのマグカップ",
      luckyColor: "ゴールド",
      advice: "まずは一番小さなタスクから始めると流れに乗れます！",
    };
  }
}

export type DebateStyle = "heated" | "serious" | "funny" | "kansai";

export interface DebateContent {
  topic: string;
  sideAName: string;
  sideBName: string;
  openingA: string;
  openingB: string;
  rebuttalA: string;
  rebuttalB: string;
  closingA: string;
  closingB: string;
  moderatorNote: string;
}

const DEBATE_STYLE_PROMPTS: Record<DebateStyle, string> = {
  heated: "テレビ討論番組のような白熱した熱い口調で、説得力と勢いのある議論にしてください。",
  serious: "論理的かつデータや具体例を交えた本格的なディベート口調にしてください。",
  funny: "ユーモアと例えツッコミを交えつつ、妙に説得力のある面白い議論にしてください。",
  kansai: "両陣営ともテンポの良い関西弁で熱く掛け合いする議論にしてください。",
};

export async function generateDebateBattle(
  topic: string,
  sideA?: string,
  sideB?: string,
  style: DebateStyle = "heated",
): Promise<DebateContent> {
  const sidesHint =
    sideA && sideB
      ? `A陣営の名前は「${sideA}」、B陣営の名前は「${sideB}」に固定してください。`
      : sideA
        ? `A陣営の名前は「${sideA}」とし、対立するB陣営の名前をテーマに合わせて設定してください。`
        : sideB
          ? `B陣営の名前は「${sideB}」とし、対立するA陣営の名前をテーマに合わせて設定してください。`
          : "テーマから対立する2つの陣営名（例：「きのこ派」「たけのこ派」や「賛成派」「反対派」）を分かりやすく設定してください。";

  const prompt = [
    `討論テーマ: 「${topic}」`,
    sidesHint,
    `スタイル指示: ${DEBATE_STYLE_PROMPTS[style]}`,
    "A陣営とB陣営が「立論 → 反論 → 最終主張」の3ターンで戦うディベートを、JSON のみで出力してください。",
    "各発言は Discord で読みやすいよう 70〜120 文字程度に簡潔にまとめてください。",
    "JSON スキーマ:",
    "{",
    '  "sideAName": "A陣営名（15文字以内）",',
    '  "sideBName": "B陣営名（15文字以内）",',
    '  "openingA": "A陣営の立論",',
    '  "openingB": "B陣営の立論",',
    '  "rebuttalA": "A陣営からの反論",',
    '  "rebuttalB": "B陣営からの反論",',
    '  "closingA": "A陣営の最終主張（決めゼリフ）",',
    '  "closingB": "B陣営の最終主張（決めゼリフ）",',
    '  "moderatorNote": "司会者からの投票呼びかけ（40文字以内）"',
    "}",
  ].join("\n");

  const { text } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      label: `Gemini Debate (${style})`,
      thinkingLevel: ThinkingLevel.LOW,
      responseMimeType: "application/json",
    },
  );

  try {
    const cleaned = text
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    const parsed = JSON.parse(cleaned) as Partial<DebateContent>;
    return {
      topic,
      sideAName: (sideA || parsed.sideAName || "賛成派").trim().slice(0, 20),
      sideBName: (sideB || parsed.sideBName || "反対派").trim().slice(0, 20),
      openingA: parsed.openingA?.trim() || "こちら側の優位性は明らかです！",
      openingB: parsed.openingB?.trim() || "いや、現実を見ればこちらが正解です！",
      rebuttalA: parsed.rebuttalA?.trim() || "その主張には大きな見落としがあります。",
      rebuttalB: parsed.rebuttalB?.trim() || "それこそ表面的な見方に過ぎません。",
      closingA: parsed.closingA?.trim() || "未来を選ぶなら断然こちらに一票を！",
      closingB: parsed.closingB?.trim() || "納得のいく答えはこちら一択です！",
      moderatorNote:
        parsed.moderatorNote?.trim() || "どちらの主張に軍配が上がるか、投票で決着をつけよう！",
    };
  } catch {
    return {
      topic,
      sideAName: sideA || "A陣営",
      sideBName: sideB || "B陣営",
      openingA: `「${topic}」については断然こちら側が優れています！`,
      openingB: `いいえ、「${topic}」は反対の視点から見てもこちらが正解です！`,
      rebuttalA: "相手の意見は理想論に過ぎません。",
      rebuttalB: "こちらの実績と説得力には敵わないはずです。",
      closingA: "迷わずこちらに投票をお願いします！",
      closingB: "最後に笑うのはこちら陣営です！",
      moderatorNote: "さあ、勝敗はあなたの1票で決まります！",
    };
  }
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
    config.geminiModel,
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
    config.geminiModel,
    usedModel,
  );
}

export type QuizDifficulty = "easy" | "normal" | "hard";

export interface QuizQuestion {
  question: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

const DIFFICULTY_DESCRIPTION: Record<QuizDifficulty, string> = {
  easy: "かんたん（基本レベル）",
  normal: "ふつう（一般教養〜やや専門）",
  hard: "むずかしい（マニアック・高難度）",
};

export async function generateQuiz(
  topic: string,
  difficulty: QuizDifficulty = "normal",
): Promise<QuizQuestion> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `テーマ「${topic.trim()}」、難易度「${DIFFICULTY_DESCRIPTION[difficulty]}」で日本語の4択クイズを1問作成してください。`,
            "必ず以下のJSON形式のみを出力してください：",
            `{`,
            `  "question": "問題文",`,
            `  "choices": ["選択肢A", "選択肢B", "選択肢C", "選択肢D"],`,
            `  "correctIndex": 0,`,
            `  "explanation": "簡潔で分かりやすい解説（2〜3文）"`,
            `}`,
            "注意: correctIndex は 0〜3 の整数（0=A, 1=B, 2=C, 3=D）にし、正解の位置は毎回ランダムにばらけるようにしてください。選択肢テキストの先頭に「A.」などの記号は付けないでください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Quiz (${topic.slice(0, 20)})`,
    systemInstruction:
      "あなたは面白い4択クイズを作るプロのクイズ作家です。事実に基づいた正確な問題と解説を必ず有効なJSONで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<QuizQuestion>;

  if (
    typeof parsed.question !== "string" ||
    !Array.isArray(parsed.choices) ||
    parsed.choices.length !== 4 ||
    parsed.choices.some((c) => typeof c !== "string") ||
    typeof parsed.correctIndex !== "number" ||
    parsed.correctIndex < 0 ||
    parsed.correctIndex > 3 ||
    typeof parsed.explanation !== "string"
  ) {
    throw new Error("クイズデータの形式が不正でした。");
  }

  return {
    question: parsed.question.trim(),
    choices: parsed.choices.map((c) => c.trim()) as [
      string,
      string,
      string,
      string,
    ],
    correctIndex: Math.floor(parsed.correctIndex),
    explanation: parsed.explanation.trim(),
  };
}

export type UrlSummaryStyle = "summary" | "three_lines" | "beginner";

const URL_STYLE_PROMPTS: Record<UrlSummaryStyle, string> = {
  summary:
    "このページの内容を読み取り、日本語で分かりやすくまとめてください（概要・重要ポイントの箇条書き・結論）。",
  three_lines:
    "このページの内容を読み取り、日本語でちょうど3行の箇条書きに超簡潔に要約してください。",
  beginner:
    "このページの内容を読み取り、専門用語をかみ砕きながら初心者にも分かりやすく日本語で解説してください。",
};

export async function analyzeUrlStream(
  channelId: string,
  url: string,
  style: UrlSummaryStyle = "summary",
  prompt?: string,
  onText?: (accumulatedText: string) => void,
): Promise<string> {
  const instruction = prompt?.trim()
    ? `以下のURLのページ内容を読み取り、次の質問・指示に日本語で分かりやすく答えてください。\n指示: ${prompt.trim()}`
    : URL_STYLE_PROMPTS[style];

  const contents: Content[] = [
    {
      role: "user",
      parts: [{ text: `${instruction}\n\n対象URL: ${url}` }],
    },
  ];

  const primaryModel = getChannelModel(channelId);
  const { text, usedModel } = await streamWithRetry(
    contents,
    {
      label: "Gemini URL Context",
      model: primaryModel,
      systemInstruction:
        "あなたはWebページや技術ドキュメントを正確に読み取って要約・解説するアシスタントです。ページから取得できた内容に基づいて簡潔かつ分かりやすく日本語で回答してください。アクセスできなかった場合はその旨を正直に伝えてください。",
      thinkingLevel: ThinkingLevel.MEDIUM,
      tools: [{ urlContext: {} }],
    },
    onText,
  );

  return appendFallbackNotice(
    text || "（ページの内容を読み取れませんでした）",
    primaryModel,
    usedModel,
  );
}

export async function searchWithGeminiStream(
  channelId: string,
  query: string,
  onText?: (accumulatedText: string) => void,
): Promise<{ answer: string; sources: SearchSource[] }> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [{ text: query.trim() }],
    },
  ];

  const primaryModel = getChannelModel(channelId);
  const { text, usedModel, sources } = await streamWithRetry(
    contents,
    {
      label: "Gemini Google Search",
      model: primaryModel,
      systemInstruction:
        "あなたはGoogle検索を活用して最新の正確な情報を調査するアシスタントです。検索結果に基づいて、要点を分かりやすく日本語で簡潔に回答してください。",
      thinkingLevel: ThinkingLevel.MEDIUM,
      tools: [{ googleSearch: {} }],
    },
    onText,
  );

  return {
    answer: appendFallbackNotice(
      text || "（検索結果から回答を生成できませんでした）",
      primaryModel,
      usedModel,
    ),
    sources,
  };
}

export type MessageContextAction = "summarize" | "explain" | "translate_auto";

const MESSAGE_ACTION_PROMPTS: Record<MessageContextAction, string> = {
  summarize:
    "以下のメッセージを日本語で分かりやすく簡潔に要約してください（重要ポイントを箇条書きで3〜5点程度）。",
  explain:
    "以下のメッセージの内容・専門用語・背景を、初心者にも分かりやすくかみ砕いて日本語で解説してください。",
  translate_auto:
    "以下のメッセージが日本語であれば自然な英語に、日本語以外の言語であれば自然な日本語に翻訳してください。翻訳結果のみを簡潔に出力してください。",
};

export async function runMessageActionStream(
  channelId: string,
  action: MessageContextAction,
  targetText: string,
  onText?: (accumulatedText: string) => void,
): Promise<string> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: `${MESSAGE_ACTION_PROMPTS[action]}\n\n--- 対象メッセージ ---\n${targetText}\n--- ここまで ---`,
        },
      ],
    },
  ];

  const primaryModel = getChannelModel(channelId);
  const { text, usedModel } = await streamWithRetry(
    contents,
    {
      label: `Gemini Context (${action})`,
      model: primaryModel,
      systemInstruction:
        "あなたはDiscord上のメッセージを読みやすく要約・解説・翻訳する優秀なアシスタントです。",
      thinkingLevel: ThinkingLevel.MEDIUM,
    },
    onText,
  );

  return appendFallbackNotice(
    text || "（結果を生成できませんでした）",
    primaryModel,
    usedModel,
  );
}

export interface AkinatorSecret {
  answer: string;
  hints: [string, string, string];
}

export interface AkinatorJudgement {
  solved: boolean;
  verdict: string;
  comment: string;
}

export async function generateAkinatorSecret(
  category: string,
): Promise<AkinatorSecret> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `20の質問ゲーム（アキネーター風）の出題をします。ジャンルは「${category}」です。`,
            "日本人がよく知っている有名なもの・人物・キャラクター・食べ物などをランダムに1つ選んでください（毎回定番1つに偏らず、バラエティ豊かに選んでください）。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "answer": "正解の名称",`,
            `  "hints": ["ヒント1（かなり抽象的）", "ヒント2（中くらいのヒント）", "ヒント3（かなり核心に近いヒント）"]`,
            `}`,
            "注意: hints の中に正解の名前そのものを入れないでください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Akinator Secret (${category})`,
    systemInstruction:
      "あなたは20の質問ゲームのゲームマスターです。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<AkinatorSecret>;

  if (
    typeof parsed.answer !== "string" ||
    !Array.isArray(parsed.hints) ||
    parsed.hints.length !== 3 ||
    parsed.hints.some((h) => typeof h !== "string")
  ) {
    throw new Error("ゲームのお題生成に失敗しました。");
  }

  return {
    answer: parsed.answer.trim(),
    hints: parsed.hints.map((h) => h.trim()) as [string, string, string],
  };
}

export async function judgeAkinatorQuestion(
  secretAnswer: string,
  category: string,
  userQuestion: string,
): Promise<AkinatorJudgement> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `正解: 「${secretAnswer}」（ジャンル: ${category}）`,
            `プレイヤーの発言: 「${userQuestion}」`,
            "",
            "プレイヤーの発言が正解を当てているか、あるいは質問に対する答えを判定して、以下のJSON形式のみを出力してください：",
            `{`,
            `  "solved": false,`,
            `  "verdict": "はい" | "いいえ" | "部分的にそう" | "どちらとも言えない" | "正解！",`,
            `  "comment": "短い一言リアクション（正解の名前は solved: true の時以外絶対に言わないこと）"`,
            `}`,
            "判定ルール:",
            "- プレイヤーが正解そのもの（表記揺れ・通称含む）を言い当てた場合のみ solved: true, verdict: \"正解！\" にしてください。",
            "- それ以外の質問には、事実に照らして正確に判定し、ネタバレしないでください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Akinator Judge",
    systemInstruction:
      "あなたは20の質問ゲームの公正な審判です。絶対にネタバレせず、必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<AkinatorJudgement>;

  if (
    typeof parsed.solved !== "boolean" ||
    typeof parsed.verdict !== "string"
  ) {
    throw new Error("判定結果の解析に失敗しました。");
  }

  return {
    solved: parsed.solved,
    verdict: parsed.verdict.trim(),
    comment: typeof parsed.comment === "string" ? parsed.comment.trim() : "",
  };
}

export interface RpgTurnResult {
  narration: string;
  hpDelta: number;
  itemGained?: string;
  choices: [string, string, string];
  status: "ongoing" | "clear" | "gameover";
}

export interface RpgStartResult {
  title: string;
  goal: string;
  turn: RpgTurnResult;
}

function normalizeRpgChoices(raw: unknown): [string, string, string] {
  if (Array.isArray(raw) && raw.length >= 3) {
    return [
      String(raw[0]).trim().slice(0, 80) || "周囲を調べる",
      String(raw[1]).trim().slice(0, 80) || "先へ進む",
      String(raw[2]).trim().slice(0, 80) || "慎重に様子を見る",
    ];
  }
  return ["周囲を調べる", "先へ進む", "慎重に様子を見る"];
}

export async function startRpgAdventure(
  world: string,
  playerName: string,
): Promise<RpgStartResult> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `世界観「${world}」で、6〜8ターン程度で完結する短編TRPGの導入を作ってください（最初の冒険者: ${playerName}）。`,
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "title": "ワクワクする短い冒険タイトル（20文字以内）",`,
            `  "goal": "クリア目標（1文）",`,
            `  "narration": "臨場感のあるオープニング描写（3〜5文、日本語）",`,
            `  "choices": ["行動案1（25文字以内）", "行動案2（25文字以内）", "行動案3（25文字以内）"]`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini RPG Start (${world.slice(0, 20)})`,
    systemInstruction:
      "あなたはTRPGの優秀なゲームマスターです。テンポよく臨場感のある日本語の物語を作り、必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as {
    title?: string;
    goal?: string;
    narration?: string;
    choices?: unknown;
  };

  if (typeof parsed.narration !== "string" || !parsed.narration.trim()) {
    throw new Error("RPGの導入生成に失敗しました。");
  }

  return {
    title: parsed.title?.trim() || `${world}の冒険`,
    goal: parsed.goal?.trim() || "謎を解き明かし、無事に生還する",
    turn: {
      narration: parsed.narration.trim(),
      hpDelta: 0,
      choices: normalizeRpgChoices(parsed.choices),
      status: "ongoing",
    },
  };
}

export interface RpgAdvanceParams {
  world: string;
  title: string;
  goal: string;
  hp: number;
  maxHp: number;
  inventory: string[];
  turnCount: number;
  maxTurns: number;
  recentLog: string[];
  actorName: string;
  action: string;
  diceRoll: number;
  diceVerdict: string;
}

export async function advanceRpgTurn(
  params: RpgAdvanceParams,
): Promise<RpgTurnResult> {
  const isFinalTurn = params.turnCount >= params.maxTurns;
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `【冒険情報】タイトル: ${params.title} / 世界観: ${params.world} / 目標: ${params.goal}`,
            `【現在ステータス】HP: ${params.hp}/${params.maxHp} / 所持品: ${params.inventory.length > 0 ? params.inventory.join(", ") : "なし"} / ターン: ${params.turnCount}/${params.maxTurns}`,
            `【これまでの展開】\n${params.recentLog.slice(-6).join("\n")}`,
            `【今回の行動】${params.actorName}の行動: 「${params.action}」`,
            `【1d20ダイス判定】出目: ${params.diceRoll}（${params.diceVerdict}）`,
            "",
            isFinalTurn
              ? "※これが最終ターンです！ダイス結果に応じて必ず物語をクライマックスで完結させ、status を \"clear\" または \"gameover\" にしてください。"
              : "ダイス結果を必ず物語に反映し、目標に向かってテンポよく話を進めてください（目標を達成したら status を \"clear\" にしてください）。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "narration": "行動とダイス結果を反映した臨場感のある描写（3〜5文、日本語）",`,
            `  "hpDelta": 0,`,
            `  "itemGained": "",`,
            `  "choices": ["次の行動案1（25文字以内）", "次の行動案2（25文字以内）", "次の行動案3（25文字以内）"],`,
            `  "status": "ongoing" | "clear" | "gameover"`,
            `}`,
            "注意: hpDelta は -8〜+6 の整数（失敗時はダメージ、成功や回復時は0またはプラス）。アイテムを得なければ itemGained は空文字にしてください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini RPG Turn ${params.turnCount}`,
    systemInstruction:
      "あなたはTRPGの優秀なゲームマスターです。ダイスの出目（大成功・成功・失敗・大失敗）をドラマチックに描写し、必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<RpgTurnResult>;

  if (typeof parsed.narration !== "string" || !parsed.narration.trim()) {
    throw new Error("RPGのターン生成に失敗しました。");
  }

  const rawDelta =
    typeof parsed.hpDelta === "number" && Number.isFinite(parsed.hpDelta)
      ? Math.max(-10, Math.min(10, Math.round(parsed.hpDelta)))
      : 0;

  const status =
    parsed.status === "clear" || parsed.status === "gameover"
      ? parsed.status
      : isFinalTurn
        ? params.diceRoll >= 8
          ? "clear"
          : "gameover"
        : "ongoing";

  const itemGained =
    typeof parsed.itemGained === "string" && parsed.itemGained.trim()
      ? parsed.itemGained.trim().slice(0, 40)
      : undefined;

  return {
    narration: parsed.narration.trim(),
    hpDelta: rawDelta,
    itemGained,
    choices: normalizeRpgChoices(parsed.choices),
    status,
  };
}

export interface WordWolfTopics {
  majorityWord: string;
  wolfWord: string;
}

export async function generateWordWolfTopics(
  theme: string,
): Promise<WordWolfTopics> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `パーティーゲーム「ワードウルフ」用のお題ペアを1組作成してください。テーマ: 「${theme}」`,
            "ルール:",
            "- 市民側（多数派）のお題と、ウルフ側（少数派）のお題は、共通点が多くて会話が成立しつつ、微妙に違いがある絶妙な2語にしてください（例: りんご vs なし、うどん vs そば、Line vs Discord）。",
            "- 同じ言葉や、あまりにも違いすぎる言葉は避けてください。",
            "- 毎回同じ定番に偏らず、バラエティ豊かに選んでください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "majorityWord": "市民のお題",`,
            `  "wolfWord": "ウルフのお題"`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini WordWolf (${theme.slice(0, 20)})`,
    systemInstruction:
      "あなたはワードウルフの名作お題を作るゲームクリエイターです。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<WordWolfTopics>;

  if (
    typeof parsed.majorityWord !== "string" ||
    typeof parsed.wolfWord !== "string" ||
    !parsed.majorityWord.trim() ||
    !parsed.wolfWord.trim() ||
    parsed.majorityWord.trim() === parsed.wolfWord.trim()
  ) {
    throw new Error("ワードウルフのお題生成に失敗しました。");
  }

  return {
    majorityWord: parsed.majorityWord.trim(),
    wolfWord: parsed.wolfWord.trim(),
  };
}

export interface TurtlePuzzle {
  title: string;
  question: string;
  truth: string;
  hints: [string, string, string];
}

export interface TurtleJudgement {
  solved: boolean;
  verdict: string;
  comment: string;
}

export async function generateTurtlePuzzle(
  genre: string,
): Promise<TurtlePuzzle> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `水平思考クイズ「ウミガメのスープ」のオリジナル問題を1問作成してください。ジャンル: 「${genre}」`,
            "条件:",
            "- 問題文は2〜4文で、一見不思議だが真相を聞くと「なるほど！」と納得できる論理的な仕掛けにしてください。",
            "- 毎回定番の古典問題（本家のウミガメのスープ等）の使い回しは避け、新鮮な問題にしてください。",
            "- ヒント3つは核心を直接バラさず、徐々に真相へ近づく段階的なヒントにしてください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "title": "短いタイトル（20文字以内）",`,
            `  "question": "問題文",`,
            `  "truth": "納得感のある真相の説明（3〜5文）",`,
            `  "hints": ["ヒント1（抽象的）", "ヒント2（中くらい）", "ヒント3（かなり核心に近い）"]`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Turtle Puzzle (${genre.slice(0, 20)})`,
    systemInstruction:
      "あなたはウミガメのスープ（水平思考クイズ）の名作を作るミステリー作家です。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<TurtlePuzzle>;

  if (
    typeof parsed.question !== "string" ||
    typeof parsed.truth !== "string" ||
    !Array.isArray(parsed.hints) ||
    parsed.hints.length !== 3 ||
    parsed.hints.some((h) => typeof h !== "string")
  ) {
    throw new Error("ウミガメのスープの問題生成に失敗しました。");
  }

  return {
    title: parsed.title?.trim() || `${genre}の謎`,
    question: parsed.question.trim(),
    truth: parsed.truth.trim(),
    hints: parsed.hints.map((h) => h.trim()) as [string, string, string],
  };
}

export async function judgeTurtleQuestion(
  question: string,
  truth: string,
  userInput: string,
): Promise<TurtleJudgement> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `【問題文】\n${question}`,
            `【真相（プレイヤーには秘密）】\n${truth}`,
            `【プレイヤーの発言（質問または推理）】\n${userInput}`,
            "",
            "プレイヤーの発言を判定し、以下のJSON形式のみを出力してください：",
            `{`,
            `  "solved": false,`,
            `  "verdict": "はい" | "いいえ" | "関係ありません" | "部分的にそう" | "いい質問！" | "正解！",`,
            `  "comment": "短い一言（solved: true の時以外は真相を絶対にネタバレしないこと）"`,
            `}`,
            "判定ルール:",
            "- プレイヤーが真相の核心となる理由・仕掛けを十分に言い当てた場合のみ solved: true, verdict: \"正解！\" にしてください。",
            "- 核心に迫る良い質問で答えが「はい」のときは verdict: \"いい質問！\" にして褒めてもOKです。",
            "- 質問が真相と無関係な要素を聞いている場合は \"関係ありません\" にしてください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Turtle Judge",
    systemInstruction:
      "あなたはウミガメのスープの出題者です。絶対にネタバレせず、厳密かつフェアに判定し、必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<TurtleJudgement>;

  if (
    typeof parsed.solved !== "boolean" ||
    typeof parsed.verdict !== "string"
  ) {
    throw new Error("ウミガメのスープの判定に失敗しました。");
  }

  return {
    solved: parsed.solved,
    verdict: parsed.verdict.trim(),
    comment: typeof parsed.comment === "string" ? parsed.comment.trim() : "",
  };
}

export type BattleStyle = "serious" | "comedy" | "prowrestling";

export interface BattleFighterStats {
  name: string;
  power: number;
  speed: number;
  wit: number;
  specialMove: string;
}

export interface BattleResult {
  stage: string;
  fighterA: BattleFighterStats;
  fighterB: BattleFighterStats;
  playByPlay: [string, string, string];
  winner: "A" | "B" | "DRAW";
  winnerComment: string;
}

const BATTLE_STYLE_GUIDE: Record<BattleStyle, string> = {
  serious: "熱血アニメ・eスポーツ実況のように熱くドラマチックに描写する",
  comedy: "ツッコミを入れながらシュールで笑えるお笑い実況風に描写する",
  prowrestling: "プロレス・格闘技のアナウンサー風にテンションMAXで実況する",
};

function clampStat(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(1, Math.min(100, Math.round(value)));
  }
  return 50;
}

export async function generateBattle(
  fighterAName: string,
  fighterBName: string,
  stage?: string,
  style: BattleStyle = "serious",
): Promise<BattleResult> {
  const stageInstruction = stage?.trim()
    ? `戦場の舞台: 「${stage.trim()}」`
    : "戦場の舞台: 2体の特徴に合った面白い舞台を自動で1つ決める";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `架空バトル実況を作成してください！`,
            `ファイターA: 「${fighterAName.trim()}」`,
            `ファイターB: 「${fighterBName.trim()}」`,
            stageInstruction,
            `実況スタイル: ${BATTLE_STYLE_GUIDE[style]}`,
            "",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "stage": "舞台の名前",`,
            `  "fighterA": { "name": "ファイターA名", "power": 80, "speed": 70, "wit": 60, "specialMove": "それっぽい必殺技名" },`,
            `  "fighterB": { "name": "ファイターB名", "power": 75, "speed": 65, "wit": 85, "specialMove": "それっぽい必殺技名" },`,
            `  "playByPlay": ["開幕の攻防（2〜3文）", "中盤の逆転・必殺技の応酬（2〜3文）", "決着の瞬間（2〜3文）"],`,
            `  "winner": "A" | "B" | "DRAW",`,
            `  "winnerComment": "勝因・総評（1〜2文）"`,
            `}`,
            "注意: power / speed / wit は 1〜100 の整数。強さだけでなく相性・舞台・知略・運も踏まえて納得感のある面白い勝敗にしてください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Battle",
    systemInstruction:
      "あなたは架空バトルの名実況アナウンサーです。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<BattleResult>;

  if (
    !parsed.fighterA ||
    !parsed.fighterB ||
    !Array.isArray(parsed.playByPlay) ||
    parsed.playByPlay.length < 3
  ) {
    throw new Error("バトル実況の生成に失敗しました。");
  }

  const winner: "A" | "B" | "DRAW" =
    parsed.winner === "A" || parsed.winner === "B" || parsed.winner === "DRAW"
      ? parsed.winner
      : "A";

  return {
    stage: parsed.stage?.trim() || stage?.trim() || "特設コロシアム",
    fighterA: {
      name: parsed.fighterA.name?.trim() || fighterAName.trim(),
      power: clampStat(parsed.fighterA.power),
      speed: clampStat(parsed.fighterA.speed),
      wit: clampStat(parsed.fighterA.wit),
      specialMove: parsed.fighterA.specialMove?.trim() || "全力の一撃",
    },
    fighterB: {
      name: parsed.fighterB.name?.trim() || fighterBName.trim(),
      power: clampStat(parsed.fighterB.power),
      speed: clampStat(parsed.fighterB.speed),
      wit: clampStat(parsed.fighterB.wit),
      specialMove: parsed.fighterB.specialMove?.trim() || "渾身の奥義",
    },
    playByPlay: [
      String(parsed.playByPlay[0]).trim(),
      String(parsed.playByPlay[1]).trim(),
      String(parsed.playByPlay[2]).trim(),
    ],
    winner,
    winnerComment:
      parsed.winnerComment?.trim() || "紙一重の激戦の末に決着がついた！",
  };
}

export interface OgiriSubmission {
  userId: string;
  author: string;
  answer: string;
}

export interface OgiriScoredEntry {
  author: string;
  answer: string;
  score: number;
  tsukkomi: string;
}

export interface OgiriJudgeResult {
  results: OgiriScoredEntry[];
  mvpAuthor: string;
  overallComment: string;
}

export async function generateOgiriTopic(
  theme?: string,
  previousTopics: string[] = [],
): Promise<string> {
  const themeLine = theme?.trim()
    ? `ジャンル・テーマ: 「${theme.trim()}」`
    : "ジャンル: 誰でもボケやすい日常・学校・仕事・ファンタジーなど自由";
  const avoidLine =
    previousTopics.length > 0
      ? `すでに出したお題（かぶらないようにすること）: ${previousTopics.slice(-10).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "Discordのみんなで遊ぶ大喜利の面白いお題を1つだけ作ってください。",
            themeLine,
            avoidLine,
            "条件: 短くて一目で分かりやすく、色んなパターンのボケが思いつく名お題にしてください。お題の文章のみを出力し、前置きやカギカッコは不要です。",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Ogiri Topic",
    systemInstruction:
      "あなたはバラエティ番組の大喜利お題作家です。お題の文章だけを簡潔に出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  return text.replace(/^[「『"']|[」』"']$/g, "").trim() || "こんなAIアシスタントは嫌だ。どんなの？";
}

export type OgiriJudgeStyle = "standard" | "strict" | "sweet" | "kansai";

export const OGIRI_JUDGE_LABELS: Record<OgiriJudgeStyle, string> = {
  standard: "標準（愛あるツッコミ）",
  strict: "超辛口（賞レース審査員風）",
  sweet: "甘々（何でも爆笑＆ベタ褒め）",
  kansai: "関西弁のお笑い師匠",
};

const OGIRI_JUDGE_GUIDES: Record<OgiriJudgeStyle, string> = {
  standard:
    "あなたはお笑い愛あふれる名審査員です。メリハリのある0〜100点の採点と、キレのある愛あるツッコミ（1〜2文）を付けてください。",
  strict:
    "あなたは賞レース（M-1等）の超辛口審査員です。甘い点数は一切付けず（厳しめに30〜92点程度）、ワードセンス・構成・意外性を鋭く批評する辛口ツッコミ（1〜2文）を付けてください。ただしユーモアは忘れないこと。",
  sweet:
    "あなたはどんなボケでも大爆笑して全力で褒めちぎる甘々審査員です。点数は全員高得点（85〜100点）にして、テンション高めにベタ褒めするコメント（1〜2文）を付けてください。",
  kansai:
    "あなたはコテコテの関西弁を話すベテランお笑い師匠です。「なんでやねん！」「それおもろいやんけ！」などテンポの良い関西弁で愛あるツッコミ（1〜2文）と0〜100点の採点を付けてください。",
};

export interface OgiriPhotoContext {
  inlineData?: { mimeType: string; data: string };
  caption?: string;
}

export async function judgeOgiriEntries(
  topic: string,
  entries: OgiriSubmission[],
  judgeStyle: OgiriJudgeStyle = "standard",
  photoContext?: OgiriPhotoContext,
): Promise<OgiriJudgeResult> {
  const formattedEntries = entries
    .map((e, i) => `${i + 1}. 投稿者: ${e.author} / ボケ: 「${e.answer}」`)
    .join("\n");

  const photoLines = photoContext
    ? [
        "形式: 写真で一言（添付されたお題写真を見てボケる大喜利）",
        photoContext.caption ? `写真の補足: ${photoContext.caption}` : "",
        "写真に写っている人物の表情・ポーズ・シチュエーションを踏まえて、写真とボケのハマり具合を評価してください。",
      ].filter(Boolean)
    : [];

  const parts: Part[] = [];
  if (photoContext?.inlineData) {
    parts.push({ inlineData: photoContext.inlineData });
  }
  parts.push({
    text: [
      `大喜利のお題: 「${topic}」`,
      ...photoLines,
      "",
      "参加者のボケ一覧:",
      formattedEntries,
      "",
      OGIRI_JUDGE_GUIDES[judgeStyle],
      "以下のJSON形式のみを出力してください：",
      `{`,
      `  "results": [`,
      `    { "author": "投稿者名", "answer": "ボケ本文", "score": 88, "tsukkomi": "ツッコミコメント" }`,
      `  ],`,
      `  "mvpAuthor": "最高得点の投稿者名",`,
      `  "overallComment": "大会全体の総評（1〜2文、審査員キャラの口調で）"`,
      `}`,
      "注意: 参加者全員分を必ず results に含めてください。",
    ].join("\n"),
  });

  const contents: Content[] = [
    {
      role: "user",
      parts,
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Ogiri Judge",
    systemInstruction:
      "あなたはセンス抜群の大喜利審査員です。全員を盛り上げるツッコミと採点を、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<OgiriJudgeResult>;

  const rawResults = Array.isArray(parsed.results) ? parsed.results : [];
  const normalized: OgiriScoredEntry[] = entries.map((entry) => {
    const matched = rawResults.find(
      (r) => r && r.author === entry.author,
    );
    const score =
      matched && typeof matched.score === "number" && Number.isFinite(matched.score)
        ? Math.max(0, Math.min(100, Math.round(matched.score)))
        : 70;
    return {
      author: entry.author,
      answer: entry.answer,
      score,
      tsukkomi:
        matched && typeof matched.tsukkomi === "string" && matched.tsukkomi.trim()
          ? matched.tsukkomi.trim()
          : "ナイスボケ！会場が沸きました！",
    };
  });

  normalized.sort((a, b) => b.score - a.score);

  return {
    results: normalized,
    mvpAuthor: normalized[0]?.author || parsed.mvpAuthor || "",
    overallComment:
      parsed.overallComment?.trim() || "ハイレベルな大喜利バトルでした！",
  };
}

export type NazoDifficulty = "easy" | "normal" | "hard";

export interface NazoPuzzle {
  category: string;
  question: string;
  answer: string;
  acceptedAnswers: string[];
  hints: [string, string];
  explanation: string;
}

const NAZO_DIFFICULTY_GUIDE: Record<NazoDifficulty, string> = {
  easy: "かんたん（小学生でもひらめける軽快ななぞなぞ・言葉遊び）",
  normal: "ふつう（大人が少し考えて「なるほど！」と思えるひらめき謎解き・言葉遊び）",
  hard: "むずかしい（文字変換・法則発見・暗号系など歯ごたえのある謎解き）",
};

export async function generateNazoPuzzle(
  difficulty: NazoDifficulty = "normal",
  genre?: string,
): Promise<NazoPuzzle> {
  const genreLine = genre?.trim()
    ? `テーマ・ジャンル: 「${genre.trim()}」`
    : "ジャンル: 言葉遊び・法則謎・暗号・なぞなぞからランダム";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "Discordの早押しで遊べる日本語のひらめき謎解き・なぞなぞを1問作成してください。",
            `難易度: ${NAZO_DIFFICULTY_GUIDE[difficulty]}`,
            genreLine,
            "条件:",
            "- 答えは短い1語（名詞など）にして、表記揺れ（ひらがな・カタカナ・漢字・英字など）を acceptedAnswers にすべて列挙してください。",
            "- 理不尽なダジャレや曖昧すぎる問題は避け、解説を読むとスッキリ納得できる良問にしてください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "category": "謎のタイプ（例: 言葉遊び / 法則謎 / 暗号）",`,
            `  "question": "問題文",`,
            `  "answer": "代表の正解表記",`,
            `  "acceptedAnswers": ["代表表記", "ひらがな表記", "カタカナ表記など"],`,
            `  "hints": ["ヒント1（軽め）", "ヒント2（かなり核心）"],`,
            `  "explanation": "スッキリ分かる解説（1〜3文）"`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Nazo (${difficulty})`,
    systemInstruction:
      "あなたは人気の謎解きクリエイターです。論理的でひらめきが気持ちいい良問を、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<NazoPuzzle>;

  if (
    typeof parsed.question !== "string" ||
    typeof parsed.answer !== "string" ||
    !parsed.question.trim() ||
    !parsed.answer.trim()
  ) {
    throw new Error("謎解き問題の生成に失敗しました。");
  }

  const answer = parsed.answer.trim();
  const accepted = new Set<string>([answer]);
  if (Array.isArray(parsed.acceptedAnswers)) {
    for (const item of parsed.acceptedAnswers) {
      if (typeof item === "string" && item.trim()) {
        accepted.add(item.trim());
      }
    }
  }

  const hints: [string, string] =
    Array.isArray(parsed.hints) && parsed.hints.length >= 2
      ? [String(parsed.hints[0]).trim(), String(parsed.hints[1]).trim()]
      : ["問題文の言葉をひらがなや別の見方で読んでみよう！", `答えは ${answer.length} 文字です！`];

  return {
    category: parsed.category?.trim() || "ひらめき謎解き",
    question: parsed.question.trim(),
    answer,
    acceptedAnswers: [...accepted],
    hints,
    explanation: parsed.explanation?.trim() || `正解は「${answer}」でした！`,
  };
}

export type SurvivalRank = "S" | "A" | "B" | "C" | "D" | "F";

export interface SurvivalSituation {
  title: string;
  description: string;
  dangerLevel: string;
}

export async function generateSurvivalSituation(
  theme?: string,
): Promise<SurvivalSituation> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: 無人島・ゾンビ・雪山・宇宙船・異世界・日常のピンチなどからランダム";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "「持ち物3つで生き延びろ！」サバイバルゲームの面白い極限シチュエーションを1つ作成してください。",
            themeLine,
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "title": "シチュエーション名（25文字以内）",`,
            `  "description": "どんな危機的状況か・環境や制約の臨場感ある説明（2〜4文）",`,
            `  "dangerLevel": "危険度（例: ★★★★☆ / 絶望級）"`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Survival Situation",
    systemInstruction:
      "あなたはユニークで盛り上がるサバイバルお題を作るゲームマスターです。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<SurvivalSituation>;

  return {
    title: parsed.title?.trim() || "真冬の無人島に漂着！",
    description:
      parsed.description?.trim() ||
      "気がつくと辺りは一面真っ白な雪に覆われた孤島だった。救助が来る気配はまだない。手元には今から選ぶ3つの持ち物だけだ！",
    dangerLevel: parsed.dangerLevel?.trim() || "★★★★☆",
  };
}

export interface SurvivalResult {
  situation: string;
  daysSurvived: number;
  survived: boolean;
  rank: SurvivalRank;
  itemRatings: [string, string, string];
  story: [string, string, string];
  verdict: string;
}

export async function simulateSurvival(
  items: [string, string, string],
  situation?: string,
  playerName?: string,
): Promise<SurvivalResult> {
  const situationLine = situation?.trim()
    ? `極限状況: 「${situation.trim()}」`
    : "極限状況: 真冬の無人島・ゾンビだらけのショッピングモール・遭難した宇宙船・恐竜時代・巨大迷宮などから、毎回ユニークで面白い状況を1つランダムに設定する";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `サバイバル審査ゲームの結果を作成してください（挑戦者: ${playerName || "挑戦者"}）。`,
            situationLine,
            `持ち物3つ: 1.「${items[0]}」 / 2.「${items[1]}」 / 3.「${items[2]}」`,
            "",
            "ルール:",
            "- 現実的なサバイバル知識とユーモアを交えて、3つの持ち物の組み合わせで何日間生き延びられるか・無事生還できるかを面白くシミュレートしてください。",
            "- ネタアイテムでも意外な使い道や笑えるオチを付けて盛り上げてください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "situation": "極限状況のタイトル",`,
            `  "daysSurvived": 14,`,
            `  "survived": true,`,
            `  "rank": "S" | "A" | "B" | "C" | "D" | "F",`,
            `  "itemRatings": ["持ち物1の活躍一言評価", "持ち物2の活躍一言評価", "持ち物3の活躍一言評価"],`,
            `  "story": ["1日目〜序盤の展開（2文）", "中盤のピンチと持ち物の活躍（2〜3文）", "結末・生還または脱落の瞬間（2文）"],`,
            `  "verdict": "審査員の総評（1〜2文）"`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Survival",
    systemInstruction:
      "あなたはサバイバル解説とユーモアのセンスに溢れた審査員です。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<SurvivalResult>;

  if (!Array.isArray(parsed.story) || parsed.story.length < 3) {
    throw new Error("サバイバル審査の生成に失敗しました。");
  }

  const validRanks = new Set<SurvivalRank>(["S", "A", "B", "C", "D", "F"]);
  const rank: SurvivalRank =
    typeof parsed.rank === "string" && validRanks.has(parsed.rank as SurvivalRank)
      ? (parsed.rank as SurvivalRank)
      : "B";

  const daysSurvived =
    typeof parsed.daysSurvived === "number" && Number.isFinite(parsed.daysSurvived)
      ? Math.max(0, Math.min(999, Math.round(parsed.daysSurvived)))
      : 3;

  const itemRatings: [string, string, string] =
    Array.isArray(parsed.itemRatings) && parsed.itemRatings.length >= 3
      ? [
          String(parsed.itemRatings[0]).trim(),
          String(parsed.itemRatings[1]).trim(),
          String(parsed.itemRatings[2]).trim(),
        ]
      : ["そこそこ活躍した", "意外な場面で役立った", "最後まで手放さなかった"];

  return {
    situation: parsed.situation?.trim() || situation?.trim() || "謎の無人島",
    daysSurvived,
    survived: Boolean(parsed.survived),
    rank,
    itemRatings,
    story: [
      String(parsed.story[0]).trim(),
      String(parsed.story[1]).trim(),
      String(parsed.story[2]).trim(),
    ],
    verdict: parsed.verdict?.trim() || "なかなか味わい深いサバイバルだった！",
  };
}

export type TierGrade = "S" | "A" | "B" | "C" | "D";

export interface RankingSubmission {
  userId: string;
  author: string;
  appeal?: string;
}

export interface RankedPlayer {
  tier: TierGrade;
  author: string;
  appeal?: string;
  epithet: string;
  comment: string;
}

export interface RankingJudgeResult {
  rankings: RankedPlayer[];
  summary: string;
}

export async function generateRankingTopic(
  theme?: string,
  previousTopics: string[] = [],
): Promise<string> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: 日常・ファンタジー・もしも系・性格ネタなどからランダム";
  const avoidLine =
    previousTopics.length > 0
      ? `すでに出したお題（かぶらないようにすること）: ${previousTopics.slice(-10).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "Discordのみんなで盛り上がる「みんなでランキング（参加者を順位付け）」のお題を1つ作ってください。",
            themeLine,
            avoidLine,
            "例: 「実は裏社会のボスっぽい人」「無人島で一番頼りになりそうな人」「異世界転生したら最強になりそうな人」「宝くじ10億円を一番早く使い切りそうな人」",
            "条件: お題の文章だけを簡潔に出力し、前置きやカギカッコは不要です。",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini TierList Topic",
    systemInstruction:
      "あなたはパーティーゲームの企画作家です。お題の文章だけを簡潔に出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  return (
    text.replace(/^[「『"']|[」』"']$/g, "").trim() ||
    "実は裏社会のボスっぽい人"
  );
}

export interface RankingItemsPack {
  topic: string;
  items: string[];
}

export async function generateRankingItemsPack(
  theme?: string,
  customTopic?: string,
  previousTopics: string[] = [],
): Promise<RankingItemsPack> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: 食べ物・日常・旅行先・スーパーパワー・休日の過ごし方・定番アイテムなどからランダム";
  const topicLine = customTopic?.trim()
    ? `お題（このまま使うこと）: 「${customTopic.trim()}」`
    : "お題: みんなの好みが割れて盛り上がるランキングのお題を1つ作成してください。";
  const avoidLine =
    previousTopics.length > 0
      ? `すでに出したお題（かぶらないようにすること）: ${previousTopics.slice(-10).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "Discordのみんなで盛り上がる「項目ランキング（5択を1位〜5位に順位付け）」のお題と、順位付けする5つの項目を作成してください。",
            themeLine,
            topicLine,
            avoidLine,
            "条件:",
            "- 項目はちょうど5個、重複なし、それぞれ15文字以内の簡潔な名前にする。",
            "- どれが1位になってもおかしくない絶妙な5択にして、人によって意見が割れるようにする。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "topic": "お題の文章（例: 人生最後に1回だけ食べるならどれ？）",`,
            `  "items": ["項目1", "項目2", "項目3", "項目4", "項目5"]`,
            `}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Ranking Items Pack",
    systemInstruction:
      "あなたはパーティーゲームの企画作家です。必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<RankingItemsPack>;

  const rawItems = Array.isArray(parsed.items)
    ? parsed.items
        .map((v) => String(v).trim())
        .filter((v) => v.length > 0)
    : [];
  const uniqueItems = [...new Set(rawItems)].slice(0, 10);

  if (uniqueItems.length < 2) {
    return {
      topic:
        customTopic?.trim() ||
        parsed.topic?.trim() ||
        "人生最後に1回だけ食べるならどれ？",
      items: ["ラーメン", "寿司", "焼肉", "カレー", "ピザ"],
    };
  }

  return {
    topic:
      customTopic?.trim() ||
      parsed.topic?.replace(/^[「『"']|[」』"']$/g, "").trim() ||
      "みんなで決めるベストランキング！",
    items: uniqueItems,
  };
}

export async function generateItemRankingTopic(
  items: string[],
  theme?: string,
  previousTopics: string[] = [],
): Promise<string> {
  const themeLine = theme?.trim() ? `テーマ・方向性: 「${theme.trim()}」` : "";
  const avoidLine =
    previousTopics.length > 0
      ? `すでに出したお題（かぶらないようにすること）: ${previousTopics.slice(-10).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "以下の項目をみんなで1位〜最下位に順位付けするための、盛り上がる「ランキングのお題（評価基準）」を1つ作ってください。",
            `対象項目: ${items.join(" / ")}`,
            themeLine,
            avoidLine,
            "条件: お題の文章だけを簡潔に出力し、前置きやカギカッコは不要です。",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Item Ranking Topic",
    systemInstruction:
      "あなたはパーティーゲームの企画作家です。お題の文章だけを簡潔に出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return (
    text.replace(/^[「『"']|[」』"']$/g, "").trim() ||
    "この中で一番推せる順ランキング！"
  );
}

export async function generatePotluckRankingTopic(
  theme?: string,
  previousTopics: string[] = [],
): Promise<string> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: グルメ・旅行・アニメ/ゲーム・休日の過ごし方・日用品・推しネタなどからランダム";
  const avoidLine =
    previousTopics.length > 0
      ? `すでに出したお題（かぶらないようにすること）: ${previousTopics.slice(-10).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "Discordのみんながそれぞれ好きな項目を持ち寄って1位〜最下位に順位付けする「持ち寄りランキング」のお題を1つ作ってください。",
            themeLine,
            avoidLine,
            "例: 「人生最後に1回だけ食べたいグルメ」「一度は行ってみたい旅行先」「最強だと思うコンビニスイーツ」「休日にやりたい最高の過ごし方」",
            "条件: 参加者が自分の推しや好きなものを思いつきやすいお題にし、お題の文章だけを簡潔に出力してください（前置きやカギカッコは不要）。",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Potluck Ranking Topic",
    systemInstruction:
      "あなたはパーティーゲームの企画作家です。お題の文章だけを簡潔に出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return (
    text.replace(/^[「『"']|[」』"']$/g, "").trim() ||
    "人生最後に1回だけ食べたいグルメ"
  );
}

const TIER_ORDER: Record<TierGrade, number> = { S: 0, A: 1, B: 2, C: 3, D: 4 };

export async function commentOnTierList(
  topic: string,
  rankingSummary: string,
  isItemMode = false,
  parentName?: string,
): Promise<string> {
  const introLine = parentName
    ? `Discordのみんなが「親（${parentName}さん）が${isItemMode ? "項目" : "参加者"}をどう順位付けしたか」を予想して一斉開示しました！`
    : isItemMode
      ? "Discordのみんながそれぞれ項目を順位付けして、結果を一斉開示しました！"
      : "Discordのみんながそれぞれ参加者を順位付けして、結果を一斉開示しました！";
  const focusLine = parentName
    ? `この結果を見て、親（${parentName}さん）の意外な1位・最下位や「誰が一番親の心を理解していたか」「盛大に読み外した人」などに愛あるツッコミや盛り上げコメントを日本語で3〜4文ほど書いてください。`
    : isItemMode
      ? "この結果を見て、1位・最下位や「意見が割れたポイント」「個人のこだわりの強さ」などに愛あるツッコミや盛り上げコメントを日本語で3〜4文ほど書いてください。"
      : "この結果を見て、1位・最下位や「意見が割れたポイント」「自己評価とのギャップ」などに愛あるツッコミや盛り上げコメントを日本語で3〜4文ほど書いてください。";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            introLine,
            `お題: 「${topic}」`,
            "",
            "集計結果とみんなの回答:",
            rankingSummary,
            "",
            focusLine,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Ranking Comment",
    systemInstruction:
      "あなたはパーティーゲームの司会者です。みんなの順位付け結果のギャップや偏見をユーモラスにツッコミながら盛り上げる総評を書いてください。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return text.trim() || "それぞれの視点が出ていて最高に面白い結果でした！";
}

export async function judgeRankingEntries(
  topic: string,
  entries: RankingSubmission[],
): Promise<RankingJudgeResult> {
  const formatted = entries
    .map(
      (e, i) =>
        `${i + 1}. 参加者: ${e.author}${e.appeal ? ` / 一言アピール: 「${e.appeal}」` : " / 一言アピール: なし（名前の雰囲気だけで勝手に偏見判定してOK）"}`,
    )
    .join("\n");

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `ティア表のお題: 「${topic}」`,
            "",
            "参加者一覧:",
            formatted,
            "",
            "あなたは愛のある辛口＆偏見たっぷりの名審査員です。参加者全員を、名前の雰囲気や一言アピールを勝手に深読みして **S / A / B / C / D** の5段階ティア表に振り分けてください。",
            "各参加者に面白い「二つ名（epithet）」と、愛ある辛口・ツッコミコメント（1文）を付けて、以下のJSON形式のみを出力してください：",
            `{`,
            `  "rankings": [`,
            `    { "tier": "S", "author": "参加者名", "epithet": "二つ名", "comment": "偏見コメント" }`,
            `  ],`,
            `  "summary": "ティア表全体の総評（1〜2文）"`,
            `}`,
            "注意: 参加者全員を必ず1回ずつ含め、同じティアに複数人いても構いませんが、なるべく S〜D にバランスよく散らして面白くしてください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini TierList Judge",
    systemInstruction:
      "あなたはユーモアあふれるティア表審査員です。全員が笑えるティア振り分け・二つ名・コメントを、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<RankingJudgeResult>;

  const validTiers = new Set<TierGrade>(["S", "A", "B", "C", "D"]);
  const rawList = Array.isArray(parsed.rankings) ? parsed.rankings : [];
  const usedAuthors = new Set<string>();
  const ordered: RankedPlayer[] = [];

  for (const item of rawList) {
    if (!item || typeof item.author !== "string") continue;
    const matched = entries.find(
      (e) => e.author === item.author && !usedAuthors.has(e.author),
    );
    if (!matched) continue;
    usedAuthors.add(matched.author);

    const tier: TierGrade =
      typeof item.tier === "string" && validTiers.has(item.tier as TierGrade)
        ? (item.tier as TierGrade)
        : "B";

    ordered.push({
      tier,
      author: matched.author,
      appeal: matched.appeal,
      epithet:
        typeof item.epithet === "string" && item.epithet.trim()
          ? item.epithet.trim().slice(0, 30)
          : "謎の挑戦者",
      comment:
        typeof item.comment === "string" && item.comment.trim()
          ? item.comment.trim()
          : "独特のオーラを放っています！",
    });
  }

  for (const entry of entries) {
    if (!usedAuthors.has(entry.author)) {
      ordered.push({
        tier: "B",
        author: entry.author,
        appeal: entry.appeal,
        epithet: "ダークホース",
        comment: "審査員の予想を上回る存在感でした！",
      });
    }
  }

  ordered.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);

  return {
    rankings: ordered,
    summary:
      parsed.summary?.trim() || "クセの強いメンバーが揃った名ティア表でした！",
  };
}

export async function generateTuringTopic(theme?: string): Promise<string> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: 日常・休日の過ごし方・もしも系・好きなもの・ちょっとした価値観など自由";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "「AIなりすまし当てゲーム（チューリングテスト風）」用のトークお題を1つ作ってください。",
            themeLine,
            "例: 「休日の理想の過ごし方は？」「タイムマシンがあったら過去と未来どっちに行く？」「コンビニでつい買ってしまうものは？」「無人島に1つだけ持っていくなら？」",
            "条件: 誰もが1〜2文で気軽に答えられて、人柄が出やすいお題にしてください。お題の文章のみを出力し、カギカッコや前置きは不要です。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Turing Topic",
    systemInstruction:
      "あなたはパーティーゲームの企画作家です。お題の文章だけを簡潔に出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  return (
    text.replace(/^[「『"']|[」』"']$/g, "").trim() ||
    "休日の理想の過ごし方は？"
  );
}

export async function generateTuringFakeAnswer(
  topic: string,
  humanAnswers: string[],
): Promise<string> {
  const avgLength = Math.max(
    10,
    Math.round(
      humanAnswers.reduce((sum, a) => sum + a.length, 0) /
        Math.max(1, humanAnswers.length),
    ),
  );
  const sampleLines = humanAnswers
    .slice(0, 6)
    .map((a, i) => `参考${i + 1}: ${a}`)
    .join("\n");

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `お題: 「${topic}」`,
            "",
            "他の人間プレイヤーの回答の雰囲気（文体・長さ・テンションの参考にすること。内容の丸パクリは禁止）:",
            sampleLines,
            "",
            `あなたはDiscordで友達と遊んでいる「普通の人間」になりすましてください！`,
            "絶対ルール:",
            `- 文字数は他の人と同じくらい（目安: 約${avgLength}文字前後、短め・カジュアルに）にする。`,
            "- AIっぽい丁寧すぎる敬語・箇条書き・「〜ですね！」「素敵ですね」などの優等生表現は絶対に避ける。",
            "- 他の人の回答と丸かぶりしない自然な別の答えを1つだけ出力する（前置き・解説・カギカッコ不要）。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Turing Fake Answer",
    systemInstruction:
      "あなたはDiscordで友達と普通にチャットしている日本人ユーザーになりきって、お題に対する短い回答文だけを1つ出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  return (
    text
      .replace(/^[「『"']|[」』"']$/g, "")
      .trim()
      .slice(0, 150) || "とりあえず二度寝してから考える"
  );
}

export interface ItoTopic {
  topic: string;
  lowLabel: string;
  highLabel: string;
}

export async function generateItoTopic(theme?: string): Promise<ItoTopic> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: 日常・食べ物・生き物・エンタメ・学校・仕事などからランダム";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "協力ボードゲーム「ito（イト）」用のお題を1つ作ってください。",
            themeLine,
            "例: 「コンビニ商品の人気度（1: 誰も買わない / 100: 圧倒的人気No.1）」「生き物の強さ（1: すぐ倒せそう / 100: 絶対勝てない）」「デートで行きたい場所（1: 絶対イヤ / 100: 最高にロマンチック）」",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "topic": "お題のタイトル",`,
            `  "lowLabel": "1に近いイメージ（15文字以内）",`,
            `  "highLabel": "100に近いイメージ（15文字以内）"`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini ito Topic",
    systemInstruction:
      "あなたはボードゲーム「ito」の名作お題を作る作家です。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<ItoTopic>;

  return {
    topic: parsed.topic?.trim() || "コンビニ商品の人気度",
    lowLabel: parsed.lowLabel?.trim() || "ぜんぜん人気がない",
    highLabel: parsed.highLabel?.trim() || "圧倒的人気No.1",
  };
}

export async function commentOnItoResult(
  topic: ItoTopic,
  cleared: boolean,
  playedSummary: string,
): Promise<string> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `協力ゲーム「ito」の結果が出ました！`,
            `お題: 「${topic.topic}」（1: ${topic.lowLabel} ↔ 100: ${topic.highLabel}）`,
            `結果: ${cleared ? "完全クリア！（小さい順に並べ成功）" : "失敗（途中で数字が逆転）"}`,
            "",
            "場に出された順番と各自の例え＆数字:",
            playedSummary,
            "",
            "みんなの「例え」と「実際の数字」のセンスやズレに対して、愛あるツッコミや称賛コメントを日本語で2〜3文で書いてください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini ito Comment",
    systemInstruction:
      "あなたはボードゲーム会の盛り上げ司会者です。みんなの感覚のズレやナイスな例えに楽しくツッコミを入れてください。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return text.trim() || "みんなの感覚の違いが出て最高に盛り上がりました！";
}

export interface JustOneWord {
  word: string;
  acceptedAnswers: string[];
}

export async function generateJustOneWord(
  theme?: string,
): Promise<JustOneWord> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: 身近な名詞・食べ物・動物・場所・有名作品・歴史・スポーツなどからランダム";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "協力ボードゲーム「ジャストワン（Just One）」用のお題ワードを1つ作ってください。",
            themeLine,
            "条件:",
            "- 誰もが知っていて、いろんな連想ワードが思いつく具体的な1語（例: 富士山、忍者、ラーメン、ピカチュウ、宇宙飛行士、ハロウィン）にしてください。",
            "- 表記揺れ（ひらがな・カタカナ・漢字・英字など）を acceptedAnswers にすべて入れてください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "word": "代表のお題ワード",`,
            `  "acceptedAnswers": ["代表表記", "ひらがな表記", "カタカナ表記など"]`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini JustOne Word",
    systemInstruction:
      "あなたはボードゲーム「ジャストワン」のお題作成担当です。必ず有効なJSONのみを出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<JustOneWord>;

  const word = parsed.word?.trim() || "富士山";
  const accepted = new Set<string>([word]);
  if (Array.isArray(parsed.acceptedAnswers)) {
    for (const item of parsed.acceptedAnswers) {
      if (typeof item === "string" && item.trim()) {
        accepted.add(item.trim());
      }
    }
  }

  return {
    word,
    acceptedAnswers: [...accepted],
  };
}

export type SynchroMode = "match" | "unique";
export type SynchroDifficulty = "easy" | "normal" | "hard";

export const SYNCHRO_DIFFICULTY_LABELS: Record<SynchroDifficulty, string> = {
  easy: "かんたん（定番・クリアしやすい）",
  normal: "ふつう（絶妙バランス）",
  hard: "激ムズ（クリアできたら奇跡！）",
};

const SYNCHRO_MATCH_DIFFICULTY_GUIDE: Record<SynchroDifficulty, string> = {
  easy: "難易度【かんたん】: 王道・超定番の答えが1〜2個に自然と絞られやすく、全員一致を狙いやすいお題にしてください（例:「日本で一番高い山といえば？」「赤い果物といえば？」「お正月に食べるものといえば？」）。",
  normal:
    "難易度【ふつう】: 答えが割れそうでギリギリ全員一致も狙える絶妙なお題にしてください（例:「赤い食べ物といえば？」「夏休みの定番といえば？」「コンビニのおにぎりの具といえば？」）。",
  hard: "難易度【激ムズ】: 選択肢が非常に広くて人によって発想がバラけやすく、全員一致できたら奇跡レベルの難問お題にしてください（例:「無人島に1つだけ持っていくなら？」「一番テンションが上がる瞬間といえば？」「最強の必殺技っぽい言葉といえば？」）。",
};

const SYNCHRO_UNIQUE_DIFFICULTY_GUIDE: Record<SynchroDifficulty, string> = {
  easy: "難易度【かんたん】: 定番候補が15〜30個以上あり、少し考えれば他の人と被りにくい優しめのお題にしてください（例:「日本の都道府県といえば？」「動物園にいる動物といえば？」「部活動といえば？」）。",
  normal:
    "難易度【ふつう】: 定番候補が6〜12個ほどあり、うっかり誰かと被りそうでスリルがある絶妙なお題にしてください（例:「コンビニのおにぎりの具といえば？」「定番の回転寿司ネタといえば？」「小学校の教科といえば？」）。",
  hard: "難易度【激ムズ】: 定番候補が4〜6個程度しかなく、油断するとすぐ被ってしまう超スリリングな激ムズお題にしてください（例:「定番のラーメンの味といえば？」「季節のイベントといえば？」「定番の焼肉の部位といえば？」「トランプのマークといえば？」）。",
};

export interface SynchroSubmission {
  userId: string;
  author: string;
  answer: string;
  reason?: string;
}

export interface SynchroGroup {
  canonical: string;
  members: string[];
}

export interface SynchroJudgeResult {
  allMatched: boolean;
  allUnique: boolean;
  groups: SynchroGroup[];
  comment: string;
}

export async function generateSynchroTopic(
  theme?: string,
  previousTopics: string[] = [],
  mode: SynchroMode = "match",
  difficulty: SynchroDifficulty = "normal",
): Promise<string> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル: 「${theme.trim()}」`
    : "ジャンル: 食べ物・学校・旅行・アニメ・ゲーム・日常の定番などからランダム";
  const avoidLine =
    previousTopics.length > 0
      ? `すでに出したお題（かぶらないようにすること）: ${previousTopics.slice(-10).join(" / ")}`
      : "";

  const modeLines =
    mode === "unique"
      ? [
          "「全員バラバラゲーム（誰とも答えが被らなければクリア！1組でも被ったらドボン）」の面白いお題を1つ作ってください。",
          SYNCHRO_UNIQUE_DIFFICULTY_GUIDE[difficulty],
          themeLine,
          avoidLine,
          "条件: 「〇〇といえば？」の形で、お題の文章のみを出力し、カギカッコや前置きは不要です。",
        ]
      : [
          "「全員一致ゲーム（以心伝心ゲーム）」の面白いお題を1つ作ってください。",
          SYNCHRO_MATCH_DIFFICULTY_GUIDE[difficulty],
          themeLine,
          avoidLine,
          "条件: 「〇〇といえば？」の形で、お題の文章のみを出力し、カギカッコや前置きは不要です。",
        ];

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: modeLines.filter(Boolean).join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Synchro Topic",
    systemInstruction:
      mode === "unique"
        ? "あなたはパーティーゲーム「全員バラバラゲーム」のお題作家です。お題の文章だけを簡潔に出力してください。"
        : "あなたはパーティーゲーム「全員一致ゲーム」のお題作家です。お題の文章だけを簡潔に出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return (
    text.replace(/^[「『"']|[」』"']$/g, "").trim() ||
    (mode === "unique"
      ? "コンビニのおにぎりの具といえば？"
      : "赤い食べ物といえば？")
  );
}

export async function judgeSynchroAnswers(
  topic: string,
  entries: SynchroSubmission[],
  mode: SynchroMode = "match",
): Promise<SynchroJudgeResult> {
  const formatted = entries
    .map(
      (e, i) =>
        `${i + 1}. ${e.author}: 「${e.answer}」${e.reason ? `（理由・言い訳: 「${e.reason}」）` : ""}`,
    )
    .join("\n");

  const modeRuleLine =
    mode === "unique"
      ? "ルール: 【全員バラバラチャレンジ】誰とも答えが被らなければ大成功、1組でも同じ答えが被ったらドボンです！被ってしまったペアへのツッコミや、見事全員回避できたことへの称賛を comment に書いてください。"
      : "ルール: 【全員一致チャレンジ】全員の答えが実質的に同じなら大成功です！結果への愛あるツッコミや称賛を comment に書いてください。";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `ゲームのお題: 「${topic}」`,
            modeRuleLine,
            "",
            "参加者の回答一覧:",
            formatted,
            "",
            "実質的に同じ答え（例: 「いちご」「イチゴ」「苺」、または「カレー」「カレーライス」など明らかな表記揺れ）を同じグループにまとめて判定してください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "allMatched": true,`,
            `  "groups": [`,
            `    { "canonical": "代表表記", "members": ["回答者名1", "回答者名2"] }`,
            `  ],`,
            `  "comment": "結果への愛あるツッコミや称賛（1〜2文、日本語）"`,
            `}`,
            "注意: 参加者全員を必ずどれか1つの group の members に含め、人数が多いグループ順に並べてください。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Synchro Judge",
    systemInstruction:
      "あなたは全員一致ゲームの司会者です。表記揺れをフェアに同一判定し、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<SynchroJudgeResult>;

  const rawGroups = Array.isArray(parsed.groups) ? parsed.groups : [];
  const validGroups: SynchroGroup[] = rawGroups
    .filter(
      (g): g is SynchroGroup =>
        Boolean(g) &&
        typeof g.canonical === "string" &&
        Array.isArray(g.members) &&
        g.members.length > 0,
    )
    .map((g) => ({
      canonical: g.canonical.trim(),
      members: g.members.map((m) => String(m)),
    }))
    .sort((a, b) => b.members.length - a.members.length);

  // 万が一パースが不完全ならそのまま回答ごとにグループ化
  if (validGroups.length === 0) {
    const map = new Map<string, string[]>();
    for (const e of entries) {
      const list = map.get(e.answer) ?? [];
      list.push(e.author);
      map.set(e.answer, list);
    }
    for (const [canonical, members] of map.entries()) {
      validGroups.push({ canonical, members });
    }
    validGroups.sort((a, b) => b.members.length - a.members.length);
  }

  const allMatched =
    validGroups.length === 1 && entries.length >= 2
      ? true
      : Boolean(parsed.allMatched) && validGroups.length === 1;
  const allUnique =
    entries.length >= 2 &&
    validGroups.length === entries.length &&
    validGroups.every((g) => g.members.length === 1);

  return {
    allMatched,
    allUnique,
    groups: validGroups,
    comment:
      parsed.comment?.trim() ||
      (mode === "unique"
        ? allUnique
          ? "見事な全員バラバラ！！誰とも被らず完全回避しました！"
          : "あーっと！見事に被ってしまいました！"
        : allMatched
          ? "完璧な以心伝心！！息ぴったりです！"
          : "惜しい！それぞれの個性が出ましたね！"),
  };
}

export interface BluffWord {
  word: string;
  reading: string;
  realMeaning: string;
  trivia: string;
}

export async function generateBluffWord(
  genre?: string,
  previousWords: string[] = [],
): Promise<BluffWord> {
  const genreLine = genre?.trim()
    ? `ジャンル・テーマ: 「${genre.trim()}」`
    : "ジャンル: 珍しい日本語・古語・方言・世界の不思議な外来語・マイナーな専門用語などからランダム";
  const avoidLine =
    previousWords.length > 0
      ? `すでに出題済みの単語（かぶらないようにすること）: ${previousWords.slice(-15).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "パーティーゲーム「たほいや（嘘の辞書当てゲーム）」用に、実在するけれど多くの人が意味を知らない面白いマイナー単語を1つ選んでください。",
            genreLine,
            avoidLine,
            "条件:",
            "- 必ず実在する正確な単語と本当の意味にすること（架空の造語は禁止）。",
            "- realMeaning は、本物の意味を正確に表しつつも、辞書っぽくバレないように「普通の人がチャットでさらっと書いたような素人っぽい・カジュアルな日本語の短文（15〜35文字程度）」にすること。",
            "- 「〜の意。」「〜を指す語。」「〜の総称。」のような堅苦しい辞書文体や丁寧すぎる説明は避け、普段使いの柔らかい言い回し（例: 「雨上がりに地面からするあの匂い」「昔の人のかつらのこと」など）にすること。",
            "- 毎回同じ有名語（たほいや、ペトリコール等）に偏らず、バラエティ豊かに選ぶこと。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "word": "単語の表記（例: 髢 / シビレエイ など）",`,
            `  "reading": "読み方（ひらがな / カタカナ）",`,
            `  "realMeaning": "素人っぽいカジュアルな表現で書いた本物の意味（15〜35文字）",`,
            `  "trivia": "答え合わせ後に読むと面白い豆知識（1〜2文）"`,
            `}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Bluff Word",
    systemInstruction:
      "あなたは博識な辞書編纂者です。実在する正確なマイナー単語と意味を、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<BluffWord>;

  if (
    typeof parsed.word !== "string" ||
    typeof parsed.realMeaning !== "string" ||
    !parsed.word.trim() ||
    !parsed.realMeaning.trim()
  ) {
    throw new Error("お題単語の生成に失敗しました。");
  }

  return {
    word: parsed.word.trim(),
    reading: parsed.reading?.trim() || parsed.word.trim(),
    realMeaning: parsed.realMeaning.trim(),
    trivia: parsed.trivia?.trim() || "辞書に実際に載っている言葉です！",
  };
}

export type LoveStoryGenre =
  | "romcom"
  | "drama"
  | "fantasy"
  | "comedy"
  | "suspense";

export const LOVE_STORY_GENRE_LABELS: Record<LoveStoryGenre, string> = {
  romcom: "王道ラブコメ",
  drama: "切ない純愛ドラマ",
  fantasy: "異世界ファンタジー恋愛",
  comedy: "ドタバタギャグ恋愛",
  suspense: "昼ドラ・愛憎劇",
};

const LOVE_STORY_GENRE_GUIDES: Record<LoveStoryGenre, string> = {
  romcom:
    "王道の甘酸っぱいラブコメ。ちょっとした勘違いや照れ隠し、胸キュン展開をテンポよく描いてください。",
  drama:
    "映画や恋愛小説のような美しく切ない純愛ドラマ。情景描写や心の機微をエモーショナルに描いてください。",
  fantasy:
    "剣と魔法・運命の再会など壮大な異世界ファンタジー恋愛。ドラマチックでロマンチックな展開にしてください。",
  comedy:
    "思わず吹き出すドタバタギャグ恋愛。シュールな状況やキレのあるボケ・ツッコミを入れつつ最後は妙にロマンチックにしてください。",
  suspense:
    "昼ドラ風の波乱万丈な愛憎劇。衝撃の秘密やドラマチックな急展開（ただし健全な範囲で楽しく！）を盛り込んでください。",
};

export interface LoveStoryResult {
  title: string;
  setting: string;
  compatibility: number;
  relationshipTag: string;
  chapters: [string, string, string];
  famousQuote: string;
  ending: string;
}

export async function generateLoveStory(
  person1: string,
  person2: string,
  genre: LoveStoryGenre = "romcom",
  setting?: string,
): Promise<LoveStoryResult> {
  const settingLine = setting?.trim()
    ? `舞台・シチュエーション: 「${setting.trim()}」`
    : "舞台・シチュエーション: 2人の名前やジャンルに合う魅力的な舞台を自由に設定してください。";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "以下の2人を主役にした、Discordのみんなで読んで盛り上がる創作ラブストーリー（全年齢向け・健全で面白い内容）を執筆してください。",
            `1人目: 「${person1}」`,
            `2人目: 「${person2}」`,
            `ジャンル: ${LOVE_STORY_GENRE_LABELS[genre]}`,
            `作風ガイド: ${LOVE_STORY_GENRE_GUIDES[genre]}`,
            settingLine,
            "※ もし食べ物や物・動物・キャラ名などが指定されていても、擬人化やユニークな解釈で全力でロマンチック／面白く物語にしてください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "title": "映画やラノベ風の素敵なタイトル（カギカッコ不要）",`,
            `  "setting": "物語の舞台（15〜30文字程度）",`,
            `  "compatibility": 88,`,
            `  "relationshipTag": "2人の関係性キャッチコピー（例: ケンカップル / 運命の両片想い / 宿敵からの恋）",`,
            `  "chapters": [`,
            `    "第一幕：出会い（3〜4文の生き生きした描写・セリフ入り）",`,
            `    "第二幕：急接近（3〜4文の胸キュンまたは波乱の展開・セリフ入り）",`,
            `    "第三幕：クライマックス（3〜4文の告白や決定的シーン・セリフ入り）"`,
            `  ],`,
            `  "famousQuote": "物語を象徴する印象的な名セリフ（1文、カギカッコ不要）",`,
            `  "ending": "余韻のあるエピローグ・結末（2〜3文）"`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini LoveStory (${genre})`,
    systemInstruction:
      "あなたは人気の恋愛小説家・脚本家です。読者が思わずニヤけたり笑ったりする魅力的な短編ラブストーリーを、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<LoveStoryResult>;

  if (!Array.isArray(parsed.chapters) || parsed.chapters.length < 3) {
    throw new Error("ラブストーリーの生成に失敗しました。");
  }

  const compatibility =
    typeof parsed.compatibility === "number" &&
    Number.isFinite(parsed.compatibility)
      ? Math.max(0, Math.min(100, Math.round(parsed.compatibility)))
      : 85;

  return {
    title:
      parsed.title?.replace(/^[「『"']|[」』"']$/g, "").trim() ||
      `${person1}と${person2}の恋物語`,
    setting: parsed.setting?.trim() || setting?.trim() || "夕暮れの駅前",
    compatibility,
    relationshipTag: parsed.relationshipTag?.trim() || "運命のふたり",
    chapters: [
      String(parsed.chapters[0]).trim(),
      String(parsed.chapters[1]).trim(),
      String(parsed.chapters[2]).trim(),
    ],
    famousQuote:
      parsed.famousQuote?.replace(/^[「『"']|[」』"']$/g, "").trim() ||
      "君と出会えた今日を、ずっと忘れない。",
    ending:
      parsed.ending?.trim() ||
      "こうしてふたりの新しい物語が、静かに幕を開けたのだった。",
  };
}

export interface CodenamesClue {
  clueWord: string;
  count: number;
  intendedWords: string[];
}

const FALLBACK_CODENAMES_WORDS = [
  "太陽",
  "忍者",
  "ピアノ",
  "ラーメン",
  "宇宙",
  "桜",
  "図書館",
  "海賊",
  "時計",
  "雪だるま",
  "魔法",
  "新幹線",
  "王冠",
  "花火",
  "ロボット",
  "温泉",
];

export async function generateCodenamesWords(
  theme?: string,
): Promise<string[]> {
  const themeLine = theme?.trim()
    ? `テーマ・ジャンル（関連ワードを中心にしつつ、連想が広がる単語も混ぜる）: 「${theme.trim()}」`
    : "ジャンル: 日常・自然・食べ物・職業・ファンタジー・歴史・乗り物などバランスよく混ぜる";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "協力連想ボードゲーム「コードネーム（Codenames）」用の日本語の単語をちょうど16個作ってください。",
            themeLine,
            "条件:",
            "- すべて重複なしの具体的な名詞（2〜7文字程度）。",
            "- 複数の単語を1つの連想ワードでまとめやすいよう、ゆるやかに共通点が生まれるバランスにしてください。",
            "以下のJSON形式のみを出力してください：",
            `{ "words": ["単語1", "単語2", ..., "単語16"] }`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Codenames Words",
    systemInstruction:
      "あなたはボードゲーム「コードネーム」の単語セット作成担当です。必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as { words?: unknown };
  const raw = Array.isArray(parsed.words)
    ? parsed.words.map((w) => String(w).trim()).filter((w) => w.length > 0)
    : [];
  const unique = [...new Set(raw)];

  for (const fb of FALLBACK_CODENAMES_WORDS) {
    if (unique.length >= 16) break;
    if (!unique.includes(fb)) unique.push(fb);
  }

  return unique.slice(0, 16);
}

export async function generateCodenamesClue(
  remainingAllies: string[],
  remainingNeutrals: string[],
  assassinWord: string,
  previousClues: string[] = [],
): Promise<CodenamesClue> {
  const avoidLine =
    previousClues.length > 0
      ? `すでに使ったヒント（重複禁止）: ${previousClues.join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "あなたは協力連想ゲーム「コードネーム」の超優秀なAIスパイマスターです。",
            "味方エージェントの単語だけを味方プレイヤーに当ててもらうための「連想ヒント（1語）」と「関連する個数」を考えてください。",
            "",
            `🟦 残りの味方ワード（これらを当てさせたい）: ${remainingAllies.join("、")}`,
            `⬜ 市民ワード（選ばせたくない）: ${remainingNeutrals.join("、")}`,
            `💀 暗殺者ワード（絶対に連想させてはいけない！）: ${assassinWord}`,
            avoidLine,
            "",
            "厳守ルール:",
            "- clueWord は盤面にある単語そのものや、盤面の単語の一部をそのまま含む言葉にしてはいけません。",
            "- なるべく 2〜3 個の味方ワードをまとめて連想できる巧みな 1 語（日本語の名詞・形容詞など）を考えてください（無理なら 1 個でもOK）。",
            "- 暗殺者ワードを少しでも連想させてしまうヒントは絶対に避けてください。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "clueWord": "連想ヒント1語",`,
            `  "count": 2,`,
            `  "intendedWords": ["狙った味方ワード1", "狙った味方ワード2"]`,
            `}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Codenames Clue",
    systemInstruction:
      "あなたはコードネームの名スパイマスターです。暗殺者を徹底回避しつつ、味方ワードを的確に結ぶヒントを必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<CodenamesClue>;

  const intended = Array.isArray(parsed.intendedWords)
    ? parsed.intendedWords
        .map((w) => String(w).trim())
        .filter((w) => remainingAllies.includes(w))
    : [];
  const rawCount =
    typeof parsed.count === "number" && Number.isFinite(parsed.count)
      ? Math.round(parsed.count)
      : intended.length || 1;
  const count = Math.max(1, Math.min(remainingAllies.length, rawCount));

  return {
    clueWord:
      parsed.clueWord?.replace(/^[「『"']|[」』"']$/g, "").trim() || "ひらめき",
    count,
    intendedWords: intended.length > 0 ? intended : remainingAllies.slice(0, count),
  };
}

export type AnisonEra = "all" | "1990s" | "2000s" | "2010s" | "2020s";

export const ANISON_ERA_LABELS: Record<AnisonEra, string> = {
  all: "全年代ミックス（名作定番）",
  "1990s": "1990年代（懐かし名作）",
  "2000s": "2000年代",
  "2010s": "2010年代",
  "2020s": "2020年代（近年のヒット）",
};

export interface AnisonCandidate {
  animeTitle: string;
  songTitle: string;
  artist: string;
  role: string;
  year: string;
  distractors: [string, string, string];
  trivia: string;
}

export async function generateAnisonCandidates(
  era: AnisonEra = "all",
  theme?: string,
  previousSongs: string[] = [],
): Promise<AnisonCandidate[]> {
  const eraLine =
    era === "all"
      ? "年代: 1990年代〜2020年代の有名・人気アニメソングから幅広くランダム"
      : `年代: ${ANISON_ERA_LABELS[era]}に放送・公開された有名アニメの主題歌`;
  const themeLine = theme?.trim()
    ? `テーマ・縛り: 「${theme.trim()}」`
    : "";
  const avoidLine =
    previousSongs.length > 0
      ? `すでに出題した曲・アニメ（重複禁止）: ${previousSongs.slice(-15).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "アニソンを聴いてアニメ作品名を当てる4択クイズの問題候補を3曲分作成してください。",
            eraLine,
            themeLine,
            avoidLine,
            "条件:",
            "- 実在する有名な日本のアニメ主題歌（OP / ED / 映画主題歌）で、Apple Music / iTunes Store（日本）に公式配信されている知名度が高い曲を選ぶこと。",
            "- songTitle と artist は公式の正確な表記にすること（検索に使うため）。",
            "- distractors は正解と年代・雰囲気が近く、思わず迷う実在のアニメ作品名をちょうど3つ選ぶこと（正解と同じ作品は入れない）。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "candidates": [`,
            `    {`,
            `      "animeTitle": "正解のアニメ作品名",`,
            `      "songTitle": "正確な曲名",`,
            `      "artist": "正確なアーティスト名",`,
            `      "role": "OP / ED / 主題歌",`,
            `      "year": "2019年",`,
            `      "distractors": ["ひっかけアニメ1", "ひっかけアニメ2", "ひっかけアニメ3"],`,
            `      "trivia": "この曲やアニメにまつわる豆知識・見どころ（1〜2文）"`,
            `    }`,
            `  ]`,
            `}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Anison (${era})`,
    systemInstruction:
      "あなたはアニメソングに精通したクイズ作家です。実在する正確な曲名・アーティスト名・アニメ名のみを、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as {
    candidates?: Partial<AnisonCandidate>[];
  };
  const rawList = Array.isArray(parsed.candidates) ? parsed.candidates : [];

  const valid: AnisonCandidate[] = [];
  for (const item of rawList) {
    if (
      typeof item?.animeTitle === "string" &&
      typeof item?.songTitle === "string" &&
      typeof item?.artist === "string" &&
      Array.isArray(item.distractors) &&
      item.distractors.length >= 3
    ) {
      const animeTitle = item.animeTitle.trim();
      const distractors = item.distractors
        .map((d) => String(d).trim())
        .filter((d) => d.length > 0 && d !== animeTitle);
      if (animeTitle && item.songTitle.trim() && distractors.length >= 3) {
        valid.push({
          animeTitle,
          songTitle: item.songTitle.trim(),
          artist: item.artist.trim(),
          role: item.role?.trim() || "主題歌",
          year: item.year?.trim() || "",
          distractors: [distractors[0], distractors[1], distractors[2]],
          trivia:
            item.trivia?.trim() ||
            `『${animeTitle}』を象徴する名曲です！`,
        });
      }
    }
  }

  return valid;
}

export type IntroGenre =
  | "jpop"
  | "vocaloid"
  | "jrock"
  | "western"
  | "classic_jp"
  | "game";

export const INTRO_GENRE_LABELS: Record<IntroGenre, string> = {
  jpop: "J-POP（王道ヒット曲）",
  vocaloid: "ボカロ（ボーカロイド名曲）",
  jrock: "邦ロック（バンド名曲）",
  western: "洋楽（世界的大ヒット）",
  classic_jp: "懐メロ（平成・昭和の名曲）",
  game: "ゲーム音楽・サントラ",
};

export interface IntroChoiceItem {
  songTitle: string;
  artist: string;
}

export interface IntroCandidate {
  songTitle: string;
  artist: string;
  year: string;
  distractors: [IntroChoiceItem, IntroChoiceItem, IntroChoiceItem];
  trivia: string;
}

export async function generateIntroCandidates(
  genre: IntroGenre = "jpop",
  artistFilter?: string,
  era: AnisonEra = "all",
  previousSongs: string[] = [],
): Promise<IntroCandidate[]> {
  const artistLine = artistFilter?.trim()
    ? `アーティスト縛り: 「${artistFilter.trim()}」の楽曲のみを出題し、distractors（ひっかけ3曲）も必ず同じアーティスト（${artistFilter.trim()}）の別の実在曲にしてください。`
    : `ジャンル: ${INTRO_GENRE_LABELS[genre]}`;
  const eraLine =
    era === "all" || artistFilter?.trim()
      ? ""
      : `年代: ${ANISON_ERA_LABELS[era]}のヒット曲`;
  const avoidLine =
    previousSongs.length > 0
      ? `すでに出題した曲（重複禁止）: ${previousSongs.slice(-15).join(" / ")}`
      : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            "30秒試聴音源を聴いて曲名を当てるイントロクイズの問題候補を3曲分作成してください。",
            artistLine,
            eraLine,
            avoidLine,
            "条件:",
            "- 実在する有名曲で、Apple Music / iTunes Store（日本）に公式配信されている曲を選ぶこと。",
            "- songTitle と artist は公式の正確な表記にすること（検索に使うため）。",
            "- distractors は正解と雰囲気・年代が近く、思わず迷う実在曲（songTitle と artist）をちょうど3曲選ぶこと（正解と同じ曲は入れない）。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "candidates": [`,
            `    {`,
            `      "songTitle": "正確な曲名",`,
            `      "artist": "正確なアーティスト名",`,
            `      "year": "2020年",`,
            `      "distractors": [`,
            `        { "songTitle": "ひっかけ曲1", "artist": "アーティスト1" },`,
            `        { "songTitle": "ひっかけ曲2", "artist": "アーティスト2" },`,
            `        { "songTitle": "ひっかけ曲3", "artist": "アーティスト3" }`,
            `      ],`,
            `      "trivia": "この曲にまつわる豆知識・聴きどころ（1〜2文）"`,
            `    }`,
            `  ]`,
            `}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Intro (${artistFilter || genre})`,
    systemInstruction:
      "あなたは音楽に精通したイントロクイズ作家です。実在する正確な曲名・アーティスト名のみを、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.LOW,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as {
    candidates?: Partial<IntroCandidate>[];
  };
  const rawList = Array.isArray(parsed.candidates) ? parsed.candidates : [];

  const valid: IntroCandidate[] = [];
  for (const item of rawList) {
    if (
      typeof item?.songTitle === "string" &&
      typeof item?.artist === "string" &&
      Array.isArray(item.distractors) &&
      item.distractors.length >= 3
    ) {
      const songTitle = item.songTitle.trim();
      const artist = item.artist.trim();
      const distractors: IntroChoiceItem[] = [];
      for (const d of item.distractors) {
        const dTitle =
          typeof d?.songTitle === "string" ? d.songTitle.trim() : "";
        const dArtist =
          typeof d?.artist === "string" ? d.artist.trim() : artist;
        if (dTitle && dTitle !== songTitle) {
          distractors.push({ songTitle: dTitle, artist: dArtist || artist });
        }
      }
      if (songTitle && artist && distractors.length >= 3) {
        valid.push({
          songTitle,
          artist,
          year: item.year?.trim() || "",
          distractors: [distractors[0], distractors[1], distractors[2]],
          trivia:
            item.trivia?.trim() ||
            `${artist} の代表的な人気曲『${songTitle}』です！`,
        });
      }
    }
  }

  return valid;
}

export type ProfileStyle = "balanced" | "praise" | "roast";

export const PROFILE_STYLE_LABELS: Record<ProfileStyle, string> = {
  balanced: "標準（愛あるツッコミ＆RPG風）",
  praise: "ベタ褒め（全力で持ち上げる）",
  roast: "ちょっと辛口（ユーモラスにいじる）",
};

const PROFILE_STYLE_GUIDES: Record<ProfileStyle, string> = {
  balanced:
    "ユーモアと愛情を込めて、発言のクセや魅力をRPGキャラ図鑑風に楽しく紹介してください。",
  praise:
    "発言の小さな良いところも全力で褒めちぎり、伝説の英雄のように持ち上げて紹介してください。",
  roast:
    "傷つけない範囲の愛あるいじり・鋭いツッコミ多めで、思わず本人が笑ってしまう辛口キャラ紹介にしてください。",
};

export interface MemberProfileResult {
  epithet: string;
  rpgJob: string;
  catchphrases: string[];
  stats: {
    chaos: number;
    kindness: number;
    wit: number;
    passion: number;
  };
  summary: string;
  signatureQuote: string;
  advice: string;
}

export async function generateMemberProfile(
  displayName: string,
  messageSamples: string[],
  style: ProfileStyle = "balanced",
): Promise<MemberProfileResult> {
  const clampStat = (val: unknown, fallback: number): number => {
    if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
    return Math.max(1, Math.min(100, Math.round(val)));
  };

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `Discordサーバーのメンバー「${displayName}」さんの実際の発言ログを分析して、面白い「キャラ紹介カード」を作成してください。`,
            `トーン: ${PROFILE_STYLE_LABELS[style]}`,
            `方針: ${PROFILE_STYLE_GUIDES[style]}`,
            "",
            "--- サーバー内での直近の発言ログ ---",
            ...messageSamples,
            "--- ここまで ---",
            "",
            "条件:",
            "- 必ず実際の発言ログの内容・口調・よく話題にしていることに基づいて分析すること。",
            "- 個人情報や攻撃的すぎる表現は避け、みんなが笑顔になる内輪ネタに仕上げること。",
            "- signatureQuote には、実際の発言ログの中から一番この人らしい印象的な一言を短く抜粋すること。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "epithet": "カッコいいor面白い二つ名（例: 深夜の飯テロ大魔導士）",`,
            `  "rpgJob": "RPG風ジョブとレベル（例: Lv.54 気まぐれ賢者）",`,
            `  "catchphrases": ["口癖や頻出ワード1", "特徴2", "特徴3"],`,
            `  "stats": {`,
            `    "chaos": 72,`,
            `    "kindness": 85,`,
            `    "wit": 90,`,
            `    "passion": 78`,
            `  },`,
            `  "summary": "キャラ紹介文（3〜4文、日本語）",`,
            `  "signatureQuote": "発言ログから選んだ象徴的な一言（カギカッコ不要）",`,
            `  "advice": "AIからの愛あるひとこと（1〜2文）"`,
            `}`,
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Profile (${style})`,
    systemInstruction:
      "あなたはDiscordサーバーの観察眼が鋭い図鑑ライターです。実際の発言ログから個性あふれるキャラ紹介カードを、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<MemberProfileResult>;

  const catchphrases = Array.isArray(parsed.catchphrases)
    ? parsed.catchphrases
        .map((c) => String(c).trim())
        .filter((c) => c.length > 0)
        .slice(0, 4)
    : ["独自のペースで会話を楽しむスタイル"];

  return {
    epithet:
      parsed.epithet?.replace(/^[「『"']|[」』"']$/g, "").trim() ||
      "サーバーの謎めいた住人",
    rpgJob: parsed.rpgJob?.trim() || "Lv.50 自由な冒険者",
    catchphrases:
      catchphrases.length > 0 ? catchphrases : ["マイペースなトーク力"],
    stats: {
      chaos: clampStat(parsed.stats?.chaos, 65),
      kindness: clampStat(parsed.stats?.kindness, 75),
      wit: clampStat(parsed.stats?.wit, 80),
      passion: clampStat(parsed.stats?.passion, 70),
    },
    summary:
      parsed.summary?.trim() ||
      `${displayName}さんは、サーバーの空気を彩る個性派メンバーです！`,
    signatureQuote:
      parsed.signatureQuote?.replace(/^[「『"']|[」』"']$/g, "").trim() ||
      messageSamples[0]?.slice(0, 60) ||
      "今日もマイペースにやっていこう",
    advice:
      parsed.advice?.trim() ||
      "その唯一無二のキャラクター、これからも大切にしてください！",
  };
}

export type AppraiserStyle = "antique" | "michelin" | "art" | "otaku";

export const APPRAISER_LABELS: Record<AppraiserStyle, string> = {
  antique: "🏺 なんでも鑑定団風",
  michelin: "🍽️ ミシュラン審査員風",
  art: "🎨 美術評論家風",
  otaku: "🎮 熱血オタク鑑定士",
};

const APPRAISER_GUIDES: Record<AppraiserStyle, string> = {
  antique:
    "あなたは人気テレビ番組『なんでも鑑定団』のベテラン鑑定士です。「いい仕事してますねぇ〜！」のような名調子で、写真に写ったものを国宝級のお宝か偽物かのように大真面目かつユーモラスに査定してください。",
  michelin:
    "あなたはフランス帰りの超一流ミシュラン星付き審査員です。食べ物でなくても構わず『火入れ』『香り』『余韻』『マリアージュ』などのグルメ用語を駆使してエレガントかつ辛口ユーモアで評価してください。",
  art: "あなたは世界的な現代美術評論家です。日常の何気ない写真やスクショに対しても、構図・光の陰影・現代社会へのアンチテーゼなどを大真面目に語り上げて高尚かつ面白く批評してください。",
  otaku:
    "あなたは解像度が高すぎる熱血オタク鑑定士です。写真の細かいディテールに異常に食いつき、早口気味のテンション高めで愛あふれる徹底解説をしてください。",
};

export interface AppraiseResult {
  itemTitle: string;
  estimatedValue: string;
  score: number;
  rank: string;
  goodPoints: string[];
  critique: string;
  catchphrase: string;
}

export async function appraiseImage(
  imageData: { mimeType: string; data: string },
  appraiser: AppraiserStyle = "antique",
  note?: string,
): Promise<AppraiseResult> {
  const noteLine = note?.trim()
    ? `依頼人からの補足・アピール: 「${note.trim()}」`
    : "";

  const contents: Content[] = [
    {
      role: "user",
      parts: [
        { inlineData: imageData },
        {
          text: [
            "添付された写真を、指定された鑑定士キャラクターになりきって楽しく査定・採点してください！",
            `鑑定士タイプ: ${APPRAISER_LABELS[appraiser]}`,
            `キャラクター方針: ${APPRAISER_GUIDES[appraiser]}`,
            noteLine,
            "",
            "条件:",
            "- 実際に写真に写っている細部（色・形・配置・背景・文字・表情など）に必ず具体的に触れること。",
            "- 査定額（estimatedValue）はユーモアを込めて面白く設定すること（例: 「48万円！」「380円（税込）」「1億2,000万円（国宝級）」など）。",
            "以下のJSON形式のみを出力してください：",
            `{`,
            `  "itemTitle": "鑑定士が名付けたお宝・作品タイトル（カギカッコ不要）",`,
            `  "estimatedValue": "鑑定額（例: 48万円！）",`,
            `  "score": 88,`,
            `  "rank": "S / A / B / C / 伝説 など",`,
            `  "goodPoints": ["写真の具体的な注目ポイント1", "注目ポイント2", "注目ポイント3"],`,
            `  "critique": "鑑定士キャラになりきった総評＆愛あるツッコミ（3〜4文、日本語）",`,
            `  "catchphrase": "鑑定士の決めゼリフ1文（カギカッコ不要）"`,
            `}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: `Gemini Appraise (${appraiser})`,
    systemInstruction:
      "あなたは観察眼とユーモア抜群のカリスマ鑑定士です。写真の細部をしっかり観察し、必ず有効なJSONのみで出力してください。",
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseMimeType: "application/json",
  });

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<AppraiseResult>;

  const score =
    typeof parsed.score === "number" && Number.isFinite(parsed.score)
      ? Math.max(0, Math.min(100, Math.round(parsed.score)))
      : 80;

  const goodPoints = Array.isArray(parsed.goodPoints)
    ? parsed.goodPoints
        .map((p) => String(p).trim())
        .filter((p) => p.length > 0)
        .slice(0, 4)
    : ["細部までこだわりが感じられる逸品"];

  return {
    itemTitle:
      parsed.itemTitle?.replace(/^[「『"']|[」』"']$/g, "").trim() ||
      "謎めいた秘宝",
    estimatedValue: parsed.estimatedValue?.trim() || "時価（測定不能）",
    score,
    rank: parsed.rank?.trim() || (score >= 90 ? "SS" : score >= 75 ? "A" : "B"),
    goodPoints:
      goodPoints.length > 0 ? goodPoints : ["独特のオーラを放っています"],
    critique:
      parsed.critique?.trim() ||
      "いやぁ、実に味わい深い一品です。細部の仕事ぶりが光っていますね！",
    catchphrase:
      parsed.catchphrase?.replace(/^[「『"']|[」』"']$/g, "").trim() ||
      "いい仕事してますねぇ〜！",
  };
}

export async function generateUsageSummaryComment(
  periodLabel: string,
  statsSummary: string,
): Promise<string> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `Discord Bot の使用量レポート（対象期間: ${periodLabel}）を見て、楽しく盛り上げる「ひとこと総評」を日本語で1〜2文で書いてください。`,
            "",
            statsSummary,
            "",
            "条件:",
            "- 一番人気だった機能や、ヘビーユーザー1位の人にユーモラスかつ愛あるコメントで触れてください。",
            "- 簡潔に1〜2文のみ出力し、前置きは不要です。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Usage Comment",
    systemInstruction:
      "あなたはDiscordサーバーの親しみやすいAIアシスタントです。使用量レポートを楽しく振り返る1〜2文の総評を書いてください。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return text.trim();
}

export async function summarizeRssArticle(
  feedTitle: string,
  articleTitle: string,
  excerpt: string,
): Promise<string> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `以下の新着記事（${feedTitle}）の内容を、日本語の箇条書き 3 行以内で簡潔に要約してください。`,
            `タイトル: ${articleTitle}`,
            excerpt ? `本文抜粋:\n${excerpt.slice(0, 2000)}` : "（本文抜粋なし：タイトルから読み取れる要点のみ簡潔に1〜2行でまとめてください）",
            "",
            "条件:",
            "- 各行は `• ` で始めること。",
            "- 推測で事実を捏造しないこと。",
            "- 前置きや挨拶は一切書かないこと。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini RSS Summary",
    systemInstruction:
      "あなたは技術記事・ニュース・ブログを3行以内でわかりやすく要約するアシスタントです。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return text.trim().slice(0, 900);
}

export async function generateBirthdayMessage(
  userName: string,
  note?: string,
): Promise<string> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `Discord サーバーのメンバー「${userName}」さんが今日お誕生日です！`,
            note ? `本人のメモ（好きなもの・ひとこと）: ${note}` : "",
            "温かくて盛り上がる誕生日お祝いメッセージを日本語で 2〜3 文で書いてください。",
            "条件:",
            "- 絵文字をほどよく使って明るくお祝いすること。",
            "- メモがある場合は、その内容に自然に触れること。",
            "- 前置きやメタ発言は書かず、お祝いメッセージ本文のみ出力すること。",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Birthday Message",
    systemInstruction:
      "あなたはDiscordサーバーの親しみやすいAIアシスタントです。メンバーの誕生日を心からお祝いする温かいメッセージを書きます。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return text.trim().slice(0, 600);
}

export async function generateMonthlyRecapEditorial(
  guildName: string,
  monthLabel: string,
  statsSummary: string,
): Promise<string> {
  const contents: Content[] = [
    {
      role: "user",
      parts: [
        {
          text: [
            `Discord サーバー「${guildName}」の『${monthLabel} 月間ハイライト新聞』の1面見出しと編集長コラムを日本語で書いてください。`,
            "",
            statsSummary,
            "",
            "出力フォーマット:",
            "1行目: **【見出し】** で始まるインパクトのある新聞見出し（30文字以内）",
            "2行目以降: 今月の振り返りコラム（3〜4文、楽しく明るい新聞記者口調）",
            "前置きやメタ発言は書かないこと。",
          ].join("\n"),
        },
      ],
    },
  ];

  const { text } = await generateWithRetry(contents, {
    label: "Gemini Monthly Recap",
    systemInstruction:
      "あなたはDiscordコミュニティ新聞の敏腕編集長です。データをもとにユーモラスで温かい月間振り返り記事を書きます。",
    thinkingLevel: ThinkingLevel.LOW,
  });

  return text.trim().slice(0, 900);
}
