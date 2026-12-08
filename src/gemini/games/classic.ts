import { ThinkingLevel, type Content } from "@google/genai";
import { generateWithRetry } from "../core.js";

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
