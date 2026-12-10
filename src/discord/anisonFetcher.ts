import {
  generateAnisonCandidates,
  type AnisonCandidate,
  type AnisonEra,
  type IntroDifficulty,
} from "../gemini.js";

export interface ResolvedAnisonQuestion {
  candidate: AnisonCandidate;
  audioBuffer: Buffer;
  matchedTrackName: string;
  matchedArtistName: string;
}

interface ItunesSearchResult {
  trackName?: string;
  artistName?: string;
  previewUrl?: string;
}

const FETCH_TIMEOUT_MS = 12_000;

const FALLBACK_CANDIDATES: AnisonCandidate[] = [
  {
    animeTitle: "鬼滅の刃",
    songTitle: "紅蓮華",
    artist: "LiSA",
    role: "OP",
    year: "2019年",
    distractors: ["呪術廻戦", "進撃の巨人", "僕のヒーローアカデミア"],
    trivia: "『鬼滅の刃』竈門炭治郎 立志編のOPテーマで社会現象級の大ヒットを記録しました。",
  },
  {
    animeTitle: "新世紀エヴァンゲリオン",
    songTitle: "残酷な天使のテーゼ",
    artist: "高橋洋子",
    role: "OP",
    year: "1995年",
    distractors: ["機動戦艦ナデシコ", "カウボーイビバップ", "少女革命ウテナ"],
    trivia: "カラオケ定番曲としても長年愛され続ける、90年代を代表する不朽の名曲です。",
  },
  {
    animeTitle: "推しの子",
    songTitle: "アイドル",
    artist: "YOASOBI",
    role: "OP",
    year: "2023年",
    distractors: ["ぼっち・ざ・ろっく！", "葬送のフリーレン", "SPY×FAMILY"],
    trivia: "世界中のチャートを席巻した『【推しの子】』第1期オープニングテーマです。",
  },
  {
    animeTitle: "涼宮ハルヒの憂鬱",
    songTitle: "God knows...",
    artist: "涼宮ハルヒ",
    role: "挿入歌",
    year: "2006年",
    distractors: ["けいおん！", "らき☆すた", "とらドラ！"],
    trivia: "学園祭ライブシーンの圧倒的作画とともに2000年代アニメ史に残る伝説の挿入歌です。",
  },
  {
    animeTitle: "進撃の巨人",
    songTitle: "紅蓮の弓矢",
    artist: "Linked Horizon",
    role: "OP",
    year: "2013年",
    distractors: ["東京喰種", "甲鉄城のカバネリ", "鋼の錬金術師"],
    trivia: "冒頭のドイツ語コーラスと疾走感で一瞬で『進撃の巨人』の世界に引き込む名OPです。",
  },
];

async function fetchJsonWithTimeout<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "DiscordAnisonBot/1.0" },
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
      headers: { "User-Agent": "DiscordAnisonBot/1.0" },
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
  candidate: AnisonCandidate,
): Promise<ResolvedAnisonQuestion | null> {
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

    // なるべくオリジナル音源（カラオケ・カバー・インスト以外）を優先
    const preferred =
      results.find((r) => !isUndesiredVariant(r.trackName)) ?? results[0];
    const audioBuffer = await downloadAudioBuffer(preferred.previewUrl);
    if (audioBuffer) {
      return {
        candidate,
        audioBuffer,
        matchedTrackName: preferred.trackName,
        matchedArtistName: preferred.artistName,
      };
    }
  }

  return null;
}

export async function fetchNextAnisonQuestion(
  era: AnisonEra,
  theme?: string,
  previousSongs: string[] = [],
  difficulty: IntroDifficulty = "normal",
): Promise<ResolvedAnisonQuestion> {
  const candidates = await generateAnisonCandidates(
    era,
    theme,
    previousSongs,
    difficulty,
  );
  for (const candidate of candidates) {
    const resolved = await resolveCandidateAudio(candidate);
    if (resolved) return resolved;
  }

  // フォールバック：定番リストから未出題のものを探索
  const freshFallbacks = FALLBACK_CANDIDATES.filter(
    (c) =>
      !previousSongs.some(
        (p) => p.includes(c.songTitle) || p.includes(c.animeTitle),
      ),
  );
  const pool =
    freshFallbacks.length > 0 ? freshFallbacks : FALLBACK_CANDIDATES;
  for (const fb of pool) {
    const resolved = await resolveCandidateAudio(fb);
    if (resolved) return resolved;
  }

  throw new Error(
    "試聴音源を取得できるアニソンが見つかりませんでした。少し時間を置いてもう一度お試しください。",
  );
}
