import { ThinkingLevel, type Content, type Part } from "@google/genai";
import { generateWithRetry } from "../core.js";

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
