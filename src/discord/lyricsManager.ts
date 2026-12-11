export interface SyncedLyricLine {
  timeSec: number;
  text: string;
}

export interface TrackLyricsSearchLinks {
  utanet: string;
  genius: string;
  google: string;
}

export interface TrackLyricsResult {
  found: boolean;
  trackKey: string;
  matchedTitle?: string;
  matchedArtist?: string;
  instrumental?: boolean;
  synced: SyncedLyricLine[];
  plain: string | null;
  cached: boolean;
  searchLinks: TrackLyricsSearchLinks;
}

interface LrclibApiItem {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const LYRICS_CACHE = new Map<string, Omit<TrackLyricsResult, "cached">>();
const MAX_LYRICS_CACHE = 50;

/**
 * YouTube の動画タイトル等から LRCLIB 検索向けのクリーンな曲名・アーティスト名候補を生成する
 */
export function cleanTrackQueryForLyrics(
  rawTitle: string,
  rawArtist: string,
): { title: string; artist: string; altTitle?: string } {
  const artist = rawArtist
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/\s*Official(?:\s+Channel)?$/i, "")
    .replace(/\s*VEVO$/i, "")
    .trim();

  // 『...』や「...」で囲まれた実曲名がある場合はサブ候補として抽出
  const quotedMatch = rawTitle.match(/[『「]([^』」]{2,80})[』」]/);
  const altTitle = quotedMatch?.[1]?.trim() || undefined;

  let title = rawTitle
    // よくある MV / Official / HD 等の括弧注釈を除去
    .replace(
      /\s*[([【〔][^)\]】〕]*(?:official|music\s*video|lyric\s*video|audio|mv|pv|full|ver\.?|version|hd|4k|live|short|teaser|animated|romaji|sub)[^)\]】〕]*[)\]】〕]/gi,
      "",
    )
    .replace(/\s*\/\s*(?:Official\s*)?(?:Music\s*Video|MV|PV|Audio).*$/i, "")
    .replace(/\s+(?:Official\s*)?(?:Music\s*Video|MV|PV)$/i, "")
    .trim();

  // "Artist - Song Title" 形式なら曲名側を取り出す
  const dashMatch = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch && dashMatch[2].trim().length >= 2) {
    const left = dashMatch[1].trim();
    const right = dashMatch[2].trim();
    if (
      artist &&
      (left.toLowerCase().includes(artist.toLowerCase()) ||
        artist.toLowerCase().includes(left.toLowerCase()))
    ) {
      title = right;
    }
  }

  // 『曲名』だけが残った場合は括弧を外す
  title = title.replace(/^[『「]([^』」]+)[』」]$/, "$1").trim();

  return {
    title: title || rawTitle.trim(),
    artist,
    altTitle: altTitle && altTitle !== title ? altTitle : undefined,
  };
}

/**
 * LRC 形式（[mm:ss.xx] 歌詞）を時間順の行配列へパースする
 */
export function parseSyncedLyrics(lrc: string): SyncedLyricLine[] {
  const out: SyncedLyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    const timestamps: number[] = [];
    const text = rawLine
      .replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, (_, mm, ss, ms) => {
        const min = Number(mm);
        const sec = Number(ss);
        const frac = ms ? Number(String(ms).padEnd(3, "0")) / 1000 : 0;
        if (Number.isFinite(min) && Number.isFinite(sec)) {
          timestamps.push(min * 60 + sec + frac);
        }
        return "";
      })
      .trim();
    if (timestamps.length === 0) continue;
    for (const timeSec of timestamps) {
      out.push({
        timeSec: Math.round(timeSec * 100) / 100,
        text: text || "♪",
      });
    }
  }
  out.sort((a, b) => a.timeSec - b.timeSec);
  return out;
}

export function buildLyricsSearchLinks(
  title: string,
  artist: string,
): TrackLyricsSearchLinks {
  const cleaned = cleanTrackQueryForLyrics(title, artist);
  const qTitle = cleaned.altTitle || cleaned.title;
  const qFull = [qTitle, cleaned.artist].filter(Boolean).join(" ");
  return {
    utanet: `https://www.uta-net.com/search/?Keyword=${encodeURIComponent(qTitle)}&Aselect=2`,
    genius: `https://genius.com/search?q=${encodeURIComponent(qFull)}`,
    google: `https://www.google.com/search?q=${encodeURIComponent(`${qFull} 歌詞`)}`,
  };
}

async function queryLrclib(
  params: Record<string, string>,
  fetchFn: typeof fetch = fetch,
): Promise<LrclibApiItem[]> {
  const qs = new URLSearchParams(params);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchFn(`https://lrclib.net/api/search?${qs.toString()}`, {
      headers: {
        "User-Agent": "DiscordGeminiBot-WebDJ/1.0 (https://github.com)",
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as LrclibApiItem[]) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function pickBestLrclibItem(
  items: LrclibApiItem[],
  durationSec?: number,
): LrclibApiItem | null {
  if (items.length === 0) return null;
  let best: LrclibApiItem | null = null;
  let bestScore = -Infinity;
  for (const item of items) {
    const hasSynced = Boolean(item.syncedLyrics && item.syncedLyrics.trim());
    const hasPlain = Boolean(item.plainLyrics && item.plainLyrics.trim());
    if (!hasSynced && !hasPlain && !item.instrumental) continue;
    let score = 0;
    if (hasSynced) score += 100;
    else if (hasPlain) score += 50;
    else if (item.instrumental) score += 10;

    if (
      typeof durationSec === "number" &&
      durationSec > 0 &&
      typeof item.duration === "number" &&
      item.duration > 0
    ) {
      const diff = Math.abs(item.duration - durationSec);
      score -= Math.min(40, diff * 0.5);
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

/**
 * LRCLIB API から再生中トラックの同期歌詞／通常歌詞を取得する。
 * 見つからない場合も外部歌詞サイトの検索リンク付きで安全に返す。
 */
export async function fetchTrackLyrics(input: {
  title: string;
  artist: string;
  durationSec?: number;
  force?: boolean;
  fetchFn?: typeof fetch;
}): Promise<TrackLyricsResult> {
  const title = input.title.trim().slice(0, 140);
  const artist = input.artist.trim().slice(0, 100);
  const trackKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
  const searchLinks = buildLyricsSearchLinks(title, artist);

  if (!input.force && !input.fetchFn) {
    const cached = LYRICS_CACHE.get(trackKey);
    if (cached) {
      return { ...cached, cached: true };
    }
  }

  const cleaned = cleanTrackQueryForLyrics(title, artist);
  const fetchFn = input.fetchFn ?? fetch;

  const queries: Array<Record<string, string>> = [];
  if (cleaned.altTitle && cleaned.artist) {
    queries.push({ track_name: cleaned.altTitle, artist_name: cleaned.artist });
  }
  if (cleaned.title && cleaned.artist) {
    queries.push({ track_name: cleaned.title, artist_name: cleaned.artist });
  }
  if (cleaned.altTitle) {
    queries.push({ q: `${cleaned.altTitle} ${cleaned.artist}`.trim() });
  }
  queries.push({ q: `${cleaned.title} ${cleaned.artist}`.trim() });

  let matched: LrclibApiItem | null = null;
  for (const params of queries) {
    const list = await queryLrclib(params, fetchFn);
    const best = pickBestLrclibItem(list, input.durationSec);
    if (best) {
      matched = best;
      if (best.syncedLyrics && best.syncedLyrics.trim()) break;
    }
  }

  const synced = matched?.syncedLyrics
    ? parseSyncedLyrics(matched.syncedLyrics)
    : [];
  const plain = matched?.plainLyrics?.trim() || null;
  const found = Boolean(synced.length > 0 || plain || matched?.instrumental);

  const result: Omit<TrackLyricsResult, "cached"> = {
    found,
    trackKey,
    matchedTitle: matched?.trackName,
    matchedArtist: matched?.artistName,
    instrumental: Boolean(matched?.instrumental),
    synced,
    plain,
    searchLinks,
  };

  if (!input.fetchFn) {
    if (LYRICS_CACHE.size >= MAX_LYRICS_CACHE) {
      const oldest = LYRICS_CACHE.keys().next().value;
      if (oldest) LYRICS_CACHE.delete(oldest);
    }
    LYRICS_CACHE.set(trackKey, result);
  }

  return { ...result, cached: false };
}

export function resetLyricsCacheForTests(): void {
  LYRICS_CACHE.clear();
}
