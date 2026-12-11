import {
  ThinkingLevel,
  type Content,
  type Part,
  type Tool,
} from "@google/genai";
import { config } from "../config.js";
import {
  getChannelModel,
  getChannelThinkingLevel,
  getChannelThinkingLevelKey,
  getHistory,
  isAutoModelRoutingEnabled,
  saveHistory,
  type DailyFortuneEntry,
  type FortuneRank,
} from "../state.js";
import { selectOptimalGeminiModel } from "./modelRouter.js";
import {
  appendFallbackNotice,
  assertGeminiBillingEnabled,
  buildChannelSystemInstruction,
  buildUserParts,
  generateWithRetry,
  streamWithRetry,
  type AttachmentInput,
  type SearchSource,
} from "./core.js";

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
  const baseModel = getChannelModel(channelId);
  const primaryModel = isAutoModelRoutingEnabled(channelId)
    ? selectOptimalGeminiModel({
        prompt,
        attachmentsCount: attachments.length,
        baseModel,
      }).model
    : baseModel;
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
  const baseModel = getChannelModel(channelId);
  const primaryModel = isAutoModelRoutingEnabled(channelId)
    ? selectOptimalGeminiModel({
        prompt,
        attachmentsCount: attachments.length,
        baseModel,
      }).model
    : baseModel;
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
    "添付された音声ファイル（会議・打ち合わせ録音やボイスメッセージ）を正確に文字起こしし、議事録・要約として分かりやすく整理してください。",
    "出力は次の見出し形式にしてください（日本語で回答、英語等の音声の場合は原文文字起こし＋日本語要約。該当がない項目は省略可）：",
    "### 📝 要点まとめ",
    "（箇条書き 2〜5 点。非常に短い音声なら 1 行で簡潔に）",
    "",
    "### ✅ 決定事項",
    "（会話内で決まった方針・合意事項があれば箇条書き）",
    "",
    "### 📌 TODO・アクションアイテム",
    "（やるべきタスク・担当者・期限があれば `- [ ] 担当: 内容 (期限)` 形式で箇条書き）",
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

export interface AiDjTrackSuggestion {
  title: string;
  artist: string;
  query: string;
  reason: string;
}

export function parseAiDjResponseJson(
  rawText: string,
  maxCount = 5,
): AiDjTrackSuggestion[] {
  const limit = Math.max(1, Math.min(10, Math.round(maxCount || 5)));
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  if (!cleaned) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return [];
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { tracks?: unknown }).tracks)
      ? (parsed as { tracks: unknown[] }).tracks
      : [];

  const seen = new Set<string>();
  const results: AiDjTrackSuggestion[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const title = String(obj.title ?? "").trim().slice(0, 100);
    const artist = String(obj.artist ?? "").trim().slice(0, 80);
    const rawQuery = String(obj.query ?? "").trim().slice(0, 140);
    const query = rawQuery || [artist, title].filter(Boolean).join(" ").trim();
    const reason = String(obj.reason ?? "").trim().slice(0, 120);
    if (!title || !query) continue;
    const dedupKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    results.push({
      title,
      artist: artist || "Unknown",
      query,
      reason: reason || "ムードに合うおすすめ曲",
    });
    if (results.length >= limit) break;
  }
  return results;
}

export async function generateAiDjPlaylist(input: {
  mood: string;
  count?: number;
  guildId?: string;
  excludeTitles?: string[];
}): Promise<{ tracks: AiDjTrackSuggestion[]; usedModel: string }> {
  assertGeminiBillingEnabled(input.guildId);
  const mood = input.mood.trim().slice(0, 200);
  const count = Math.max(1, Math.min(10, Math.round(input.count ?? 5)));
  const excludeList = (input.excludeTitles ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
  const excludeLine =
    excludeList.length > 0
      ? `以下の曲は直近再生済みのため重複を避けてください: ${excludeList.join(" / ")}`
      : "";

  const prompt = [
    `Discord の作業通話・雑談通話で流す BGM を ${count} 曲選曲してください。`,
    `リクエストされたムード・テーマ: 「${mood}」`,
    excludeLine,
    "条件:",
    "- 実在する有名な楽曲・YouTube や音楽検索でヒットしやすい楽曲を選ぶこと",
    "- query は検索で確実にヒットする「アーティスト名 曲名」形式にすること",
    "- バラエティを持たせ、同じアーティストばかりにならないようにすること",
    "- 出力は JSON のみ（マークダウン装飾不要）",
    "JSON スキーマ:",
    "{",
    '  "tracks": [',
    "    {",
    '      "title": "曲名",',
    '      "artist": "アーティスト名",',
    '      "query": "アーティスト名 曲名",',
    '      "reason": "このムードに合う一言理由（35文字以内・日本語）"',
    "    }",
    "  ]",
    "}",
  ]
    .filter(Boolean)
    .join("\n");

  const { text, usedModel } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      label: "Gemini AI Auto DJ",
      systemInstruction:
        "あなたはDiscordコミュニティの敏腕DJです。ムードにぴったり合う実在の楽曲を厳選し、JSON形式で返します。",
      thinkingLevel: ThinkingLevel.LOW,
      responseMimeType: "application/json",
    },
  );

  return {
    tracks: parseAiDjResponseJson(text, count),
    usedModel,
  };
}

export interface TrackTriviaCard {
  summary: string;
  artistNote: string;
  highlight: string;
  trivia: string;
  moodTags: string[];
}

export function parseTrackTriviaJson(rawText: string): TrackTriviaCard | null {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  if (!cleaned) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  const summary = String(obj.summary ?? "").trim().slice(0, 180);
  const artistNote = String(obj.artistNote ?? "").trim().slice(0, 180);
  const highlight = String(obj.highlight ?? "").trim().slice(0, 180);
  const trivia = String(obj.trivia ?? "").trim().slice(0, 180);
  const moodTags = Array.isArray(obj.moodTags)
    ? obj.moodTags
        .map((t) => String(t ?? "").trim().slice(0, 24))
        .filter(Boolean)
        .slice(0, 4)
    : [];
  if (!summary && !highlight && !trivia) return null;
  return {
    summary: summary || "この曲の雰囲気やテーマを楽しむトラックです。",
    artistNote: artistNote || "幅広いリスナーに親しまれているアーティストです。",
    highlight: highlight || "メロディとリズムの心地よいバランスが聴きどころです。",
    trivia: trivia || "作業通話やリラックスタイムの BGM にもぴったりです。",
    moodTags,
  };
}

export async function generateTrackTrivia(input: {
  title: string;
  artist: string;
  guildId?: string;
}): Promise<{ card: TrackTriviaCard; usedModel: string }> {
  assertGeminiBillingEnabled(input.guildId);
  const title = input.title.trim().slice(0, 140);
  const artist = input.artist.trim().slice(0, 100) || "Unknown";

  const prompt = [
    `現在 Discord VC で再生中の楽曲について、リスナーが楽しめるコンパクトなミニ解説カードを作成してください。`,
    `曲名: ${title}`,
    `アーティスト / 投稿者: ${artist}`,
    "注意:",
    "- 確かな知識がない無名曲やローカルファイル名の場合は、架空の発売年や嘘のタイアップを捏造せず、タイトルやジャンル感から楽しめるコメントに留めること。",
    "- すべて日本語・簡潔に記述すること。",
    "- 出力は JSON のみ（マークダウン装飾不要）。",
    "JSON スキーマ:",
    "{",
    '  "summary": "この曲の背景・特徴（80文字以内）",',
    '  "artistNote": "アーティストや制作者の特徴（80文字以内）",',
    '  "highlight": "ここを聴いてほしい！聴きどころ（80文字以内）",',
    '  "trivia": "ちょっとした豆知識・トリビア（80文字以内）",',
    '  "moodTags": ["雰囲気タグ1", "雰囲気タグ2", "雰囲気タグ3"]',
    "}",
  ].join("\n");

  const { text, usedModel } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      label: "Gemini Track Trivia",
      systemInstruction:
        "あなたは音楽に詳しいラジオDJです。再生中の楽曲について分かりやすく楽しいミニ解説カードをJSONで作成します。不確かな事実は捏造しません。",
      thinkingLevel: ThinkingLevel.LOW,
      responseMimeType: "application/json",
    },
  );

  const card = parseTrackTriviaJson(text) ?? {
    summary: `「${title}」（${artist}）の楽曲です。`,
    artistNote: `${artist} のサウンドスタイルが感じられる一曲です。`,
    highlight: "サビの展開や音の重なりに注目して聴いてみてください。",
    trivia: "通話メンバー同士で感想を話しながら聴くのもおすすめです。",
    moodTags: ["BGM", "音楽"],
  };
  return { card, usedModel };
}

export interface AiUpNextSuggestion {
  title: string;
  artist: string;
  query: string;
  reason: string;
}

export function parseAiUpNextJson(rawText: string): AiUpNextSuggestion[] {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (!arrMatch) return [];
    try {
      parsed = JSON.parse(arrMatch[0]);
    } catch {
      return [];
    }
  }
  const items = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { suggestions?: unknown; tracks?: unknown })?.suggestions)
      ? (parsed as { suggestions: unknown[] }).suggestions
      : Array.isArray((parsed as { tracks?: unknown })?.tracks)
        ? (parsed as { tracks: unknown[] }).tracks
        : [];

  const result: AiUpNextSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const title = String(obj.title ?? "").trim().slice(0, 100);
    const artist = String(obj.artist ?? "").trim().slice(0, 80);
    if (!title) continue;
    const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const query =
      String(obj.query ?? "").trim().slice(0, 140) ||
      (artist ? `${artist} ${title}` : title);
    const reason = String(obj.reason ?? "").trim().slice(0, 60) || "雰囲気の相性が良い1曲";
    result.push({ title, artist: artist || "Unknown", query, reason });
    if (result.length >= 3) break;
  }
  return result;
}

/**
 * 再生中トラックと雰囲気・テンポ・ジャンルが合う「次の1曲おすすめ (Up Next)」3曲を Gemini で提案する。
 */
export async function generateUpNextSuggestions(input: {
  title: string;
  artist: string;
  excludeTitles?: string[];
  guildId?: string;
}): Promise<{ suggestions: AiUpNextSuggestion[]; usedModel: string }> {
  assertGeminiBillingEnabled(input.guildId);
  const title = input.title.trim().slice(0, 140);
  const artist = input.artist.trim().slice(0, 100) || "Unknown";
  const excludes = (input.excludeTitles ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 10);

  const prompt = [
    "現在 Discord VC で再生中の楽曲の次に流すと気持ちよく繋がる、実在するおすすめ楽曲をちょうど 3 曲提案してください。",
    `現在再生中: ${title} / ${artist}`,
    ...(excludes.length > 0
      ? [`以下はキュー・履歴にあるため除外すること: ${excludes.join(" / ")}`]
      : []),
    "ルール:",
    "- 必ず実在し YouTube で検索可能な曲名・アーティスト名にすること。",
    "- 同じ曲は選ばないこと。同じアーティストは最大1曲まで。",
    "- reason は 25 文字以内の短い日本語で魅力や繋がりを伝えること。",
    "- 出力は JSON のみ（マークダウン装飾不要）。",
    "JSON スキーマ:",
    '{ "suggestions": [ { "title": "曲名", "artist": "アーティスト名", "query": "YouTube検索用クエリ", "reason": "短いおすすめ理由" } ] }',
  ].join("\n");

  const { text, usedModel } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      label: "Gemini Up Next",
      systemInstruction:
        "あなたは選曲センス抜群のラジオDJです。再生中の曲の流れを引き継ぐ実在の3曲をJSONで提案します。",
      thinkingLevel: ThinkingLevel.LOW,
      responseMimeType: "application/json",
    },
  );

  return {
    suggestions: parseAiUpNextJson(text),
    usedModel,
  };
}


