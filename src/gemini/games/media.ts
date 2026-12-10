import { ThinkingLevel, type Content } from "@google/genai";
import { generateWithRetry } from "../core.js";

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
  difficulty: IntroDifficulty = "normal",
): Promise<AnisonCandidate[]> {
  const eraLine =
    era === "all"
      ? "年代: 1990年代〜2020年代の有名・人気アニメソングから幅広くランダム"
      : `年代: ${ANISON_ERA_LABELS[era]}に放送・公開された有名アニメの主題歌`;
  const themeLine = theme?.trim()
    ? `テーマ・縛り: 「${theme.trim()}」`
    : "";
  const difficultyLine =
    difficulty === "easy"
      ? "難易度: 初級（誰でも知っている超有名な国民的アニメの代表主題歌を選ぶこと）"
      : difficulty === "hard"
        ? "難易度: 上級（アニメファン向けの通好みな名曲・深夜アニメ・劇場版・ED主題歌など玄人向けを選び、distractorsも紛らわしくすること）"
        : "難易度: 中級（定番ヒット作から人気作の主題歌までバランスよく選ぶこと）";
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
            difficultyLine,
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

export type IntroDifficulty = "easy" | "normal" | "hard";

export const INTRO_DIFFICULTY_LABELS: Record<IntroDifficulty, string> = {
  easy: "🟢 初級（超有名ヒット曲）",
  normal: "🟡 中級（定番〜人気曲）",
  hard: "🔴 上級（通好み・隠れた名曲）",
};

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
  difficulty: IntroDifficulty = "normal",
): Promise<IntroCandidate[]> {
  const artistLine = artistFilter?.trim()
    ? `アーティスト縛り: 「${artistFilter.trim()}」の楽曲のみを出題し、distractors（ひっかけ3曲）も必ず同じアーティスト（${artistFilter.trim()}）の別の実在曲にしてください。`
    : `ジャンル: ${INTRO_GENRE_LABELS[genre]}`;
  const eraLine =
    era === "all" || artistFilter?.trim()
      ? ""
      : `年代: ${ANISON_ERA_LABELS[era]}のヒット曲`;
  const difficultyLine =
    difficulty === "easy"
      ? "難易度: 初級（誰でも一度は聴いたことがある超有名な国民的ヒット曲・代表曲を選ぶこと）"
      : difficulty === "hard"
        ? "難易度: 上級（ファンや音楽好き向けの通好みな名曲・アルバム収録曲・ややマイナーな人気曲を選び、distractors も非常に紛らわしい曲にすること）"
        : "難易度: 中級（定番ヒット曲から人気の代表曲までバランスよく選ぶこと）";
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
            difficultyLine,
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
