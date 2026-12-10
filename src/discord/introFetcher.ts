import {
  generateIntroCandidates,
  type AnisonEra,
  type IntroCandidate,
  type IntroDifficulty,
  type IntroGenre,
} from "../gemini.js";

export interface ResolvedIntroQuestion {
  candidate: IntroCandidate;
  audioBuffer: Buffer;
}

interface ItunesSearchResult {
  trackName?: string;
  artistName?: string;
  previewUrl?: string;
}

const FETCH_TIMEOUT_MS = 12_000;

const FALLBACK_CANDIDATES: IntroCandidate[] = [
  {
    songTitle: "Lemon",
    artist: "米津玄師",
    year: "2018年",
    distractors: [
      { songTitle: "Pretender", artist: "Official髭男dism" },
      { songTitle: "白日", artist: "King Gnu" },
      { songTitle: "マリーゴールド", artist: "あいみょん" },
    ],
    trivia: "ドラマ『アンナチュラル』主題歌として記録的なロングヒットとなった名曲です。",
  },
  {
    songTitle: "夜に駆ける",
    artist: "YOASOBI",
    year: "2019年",
    distractors: [
      { songTitle: "群青", artist: "YOASOBI" },
      { songTitle: "ドライフラワー", artist: "優里" },
      { songTitle: "怪獣の花唄", artist: "Vaundy" },
    ],
    trivia: "小説を音楽にするユニット・YOASOBI の鮮烈なデビュー曲です。",
  },
  {
    songTitle: "天体観測",
    artist: "BUMP OF CHICKEN",
    year: "2001年",
    distractors: [
      { songTitle: "小さな恋のうた", artist: "MONGOL800" },
      { songTitle: "チェリー", artist: "スピッツ" },
      { songTitle: "リライト", artist: "ASIAN KUNG-FU GENERATION" },
    ],
    trivia: "邦ロック史に刻まれる不朽のアンセム。イントロのギターリフだけで鳥肌が立つ名曲です。",
  },
  {
    songTitle: "千本桜",
    artist: "黒うさP",
    year: "2011年",
    distractors: [
      { songTitle: "メルト", artist: "ryo (supercell)" },
      { songTitle: "シャルル", artist: "バルーン" },
      { songTitle: "ロキ", artist: "みきとP" },
    ],
    trivia: "ボカロ文化を象徴する和風ロックの名曲で、幅広い世代に愛されています。",
  },
];

async function fetchJsonWithTimeout<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "DiscordIntroBot/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadAudioBuffer(url: string): Promise<Buffer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "DiscordIntroBot/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    if (ab.byteLength < 10_000 || ab.byteLength > 8 * 1024 * 1024) return null;
    return Buffer.from(ab);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isUndesiredVariant(trackName: string): boolean {
  return /karaoke|instrumental|off\s*vocal|カラオケ|インスト|カバー|cover|オルゴール|ピアノ/i.test(
    trackName,
  );
}

async function resolveCandidateAudio(
  candidate: IntroCandidate,
): Promise<ResolvedIntroQuestion | null> {
  const queries = [
    `${candidate.songTitle} ${candidate.artist}`,
    candidate.songTitle,
  ];

  for (const q of queries) {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=JP&media=music&entity=song&limit=6`;
    const data = await fetchJsonWithTimeout<{ results?: ItunesSearchResult[] }>(
      url,
    );
    const results = (data?.results ?? []).filter(
      (r): r is Required<ItunesSearchResult> =>
        Boolean(r.previewUrl && r.trackName && r.artistName),
    );
    if (results.length === 0) continue;

    const preferred =
      results.find((r) => !isUndesiredVariant(r.trackName)) ?? results[0];
    const audioBuffer = await downloadAudioBuffer(preferred.previewUrl);
    if (audioBuffer) {
      return { candidate, audioBuffer };
    }
  }

  return null;
}

export async function fetchNextIntroQuestion(
  genre: IntroGenre,
  artistFilter?: string,
  era: AnisonEra = "all",
  previousSongs: string[] = [],
  difficulty: IntroDifficulty = "normal",
): Promise<ResolvedIntroQuestion> {
  const candidates = await generateIntroCandidates(
    genre,
    artistFilter,
    era,
    previousSongs,
    difficulty,
  );
  for (const candidate of candidates) {
    const resolved = await resolveCandidateAudio(candidate);
    if (resolved) return resolved;
  }

  const freshFallbacks = FALLBACK_CANDIDATES.filter(
    (c) => !previousSongs.some((p) => p.includes(c.songTitle)),
  );
  const pool =
    freshFallbacks.length > 0 ? freshFallbacks : FALLBACK_CANDIDATES;
  for (const fb of pool) {
    const resolved = await resolveCandidateAudio(fb);
    if (resolved) return resolved;
  }

  throw new Error(
    "試聴音源を取得できる曲が見つかりませんでした。アーティスト名やジャンルを変えてもう一度お試しください。",
  );
}
