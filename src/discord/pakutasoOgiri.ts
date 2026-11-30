export interface PakutasoPhoto {
  imageUrl: string;
  alt: string;
  pageUrl: string;
}

const BASE_URL = "https://oogiri.pakutaso.com/";
const CACHE_TTL_MS = 30 * 60 * 1000; // 30分
const FETCH_TIMEOUT_MS = 12_000;

interface CatalogCache {
  fetchedAt: number;
  maxPostId: number;
  fallbackPhotos: PakutasoPhoto[];
}

let catalogCache: CatalogCache | null = null;

async function fetchTextWithTimeout(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "DiscordOgiriBot/1.0 (+https://oogiri.pakutaso.com/)",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractPhotosFromHtml(html: string, pageUrl: string): PakutasoPhoto[] {
  const results: PakutasoPhoto[] = [];
  const seen = new Set<string>();
  const imgRegex = /<img[^>]+class="[^"]*oogiriphoto[^"]*"[^>]*>/gi;

  for (const match of html.matchAll(imgRegex)) {
    const tag = match[0];
    const srcMatch = tag.match(/src="([^"]+)"/i);
    if (!srcMatch) continue;
    let imageUrl = srcMatch[1].trim();
    if (imageUrl.startsWith("/")) {
      imageUrl = `https://oogiri.pakutaso.com${imageUrl}`;
    }
    if (!imageUrl.startsWith("https://oogiri.pakutaso.com/images/")) continue;
    if (seen.has(imageUrl)) continue;
    seen.add(imageUrl);

    const altMatch = tag.match(/alt="([^"]*)"/i);
    const alt = altMatch?.[1]?.trim() || "ぱくたそ大喜利の写真";
    results.push({ imageUrl, alt, pageUrl });
  }

  return results;
}

async function getCatalog(): Promise<CatalogCache> {
  if (catalogCache && Date.now() - catalogCache.fetchedAt < CACHE_TTL_MS) {
    return catalogCache;
  }

  const html = await fetchTextWithTimeout(BASE_URL);
  if (!html) {
    if (catalogCache) return catalogCache;
    throw new Error("ぱくたそ大喜利（oogiri.pakutaso.com）への接続に失敗しました。");
  }

  let maxPostId = 180;
  for (const m of html.matchAll(/photopost-(\d+)\.html/gi)) {
    const num = Number.parseInt(m[1], 10);
    if (Number.isFinite(num) && num > maxPostId) {
      maxPostId = num;
    }
  }

  const fallbackPhotos = extractPhotosFromHtml(html, BASE_URL);
  catalogCache = {
    fetchedAt: Date.now(),
    maxPostId,
    fallbackPhotos,
  };
  return catalogCache;
}

export async function fetchRandomPakutasoPhoto(
  excludeImageUrls: string[] = [],
): Promise<PakutasoPhoto> {
  const catalog = await getCatalog();
  const excluded = new Set(excludeImageUrls);

  // 全投稿（photopost-1 〜 photopost-maxPostId）からランダム取得を試行
  const triedIds = new Set<number>();
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = Math.floor(Math.random() * catalog.maxPostId) + 1;
    if (triedIds.has(id)) continue;
    triedIds.add(id);

    const pageUrl = `https://oogiri.pakutaso.com/photopost-${id}.html`;
    const html = await fetchTextWithTimeout(pageUrl);
    if (!html) continue;

    const photos = extractPhotosFromHtml(html, pageUrl);
    const candidate = photos.find((p) => !excluded.has(p.imageUrl));
    if (candidate) {
      return candidate;
    }
  }

  // フォールバック：トップページ一覧から未出題のものをランダム選択
  const freshFallbacks = catalog.fallbackPhotos.filter(
    (p) => !excluded.has(p.imageUrl),
  );
  const pool =
    freshFallbacks.length > 0 ? freshFallbacks : catalog.fallbackPhotos;
  if (pool.length === 0) {
    throw new Error("ぱくたそ大喜利から写真を取得できませんでした。");
  }

  return pool[Math.floor(Math.random() * pool.length)];
}

function mimeTypeToExt(mimeType: string): string {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  return "jpg";
}

export async function downloadImageBuffer(
  imageUrl: string,
): Promise<{ buffer: Buffer; mimeType: string; ext: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(imageUrl, {
      headers: {
        "User-Agent": "DiscordOgiriBot/1.0 (+https://oogiri.pakutaso.com/)",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const contentType =
      res.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
    if (!contentType.startsWith("image/")) return null;
    const arrayBuffer = await res.arrayBuffer();
    if (
      arrayBuffer.byteLength === 0 ||
      arrayBuffer.byteLength > 10 * 1024 * 1024
    ) {
      return null;
    }
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: contentType,
      ext: mimeTypeToExt(contentType),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function downloadImageAsInlineData(
  imageUrl: string,
): Promise<{ mimeType: string; data: string } | null> {
  const downloaded = await downloadImageBuffer(imageUrl);
  if (!downloaded) return null;
  return {
    mimeType: downloaded.mimeType,
    data: downloaded.buffer.toString("base64"),
  };
}
