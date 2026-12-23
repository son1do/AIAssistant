import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Message } from "discord.js";
import { generateWithRetry } from "../gemini.js";
import {
  addGuildImageGalleryEntry,
  getGuildImageGalleryConfig,
  isGeminiBillingEnabled,
} from "../state.js";
import type {
  GuildImageGalleryEntry,
  ImageGalleryCategory,
} from "../state/types.js";
import { resolveInlineMimeType } from "../utils.js";

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_GEMINI_INLINE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGES_PER_MESSAGE = 10;
const GUILD_RATE_LIMIT_WINDOW_MS = 60_000;
const GUILD_RATE_LIMIT_MAX = 30;
const DEFAULT_GALLERY_CACHE_DIR = path.resolve(
  process.cwd(),
  "data",
  "gallery-cache",
);

const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

function sanitizeCacheEntryId(entryId: string): string {
  return String(entryId || "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 120);
}

export function saveGalleryImageCache(
  entryId: string,
  buffer: Buffer,
  mimeType: string,
  cacheDir = DEFAULT_GALLERY_CACHE_DIR,
): string | null {
  const safeId = sanitizeCacheEntryId(entryId);
  if (!safeId || buffer.length === 0 || buffer.length > 12 * 1024 * 1024) {
    return null;
  }
  const baseMime = String(mimeType || "image/png")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const ext = MIME_TO_EXT[baseMime] ?? "png";
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const filePath = path.join(cacheDir, `${safeId}.${ext}`);
    fs.writeFileSync(filePath, buffer);
    return filePath;
  } catch {
    return null;
  }
}

export function readGalleryImageCache(
  entryId: string,
  cacheDir = DEFAULT_GALLERY_CACHE_DIR,
): { buffer: Buffer; contentType: string } | null {
  const safeId = sanitizeCacheEntryId(entryId);
  if (!safeId) return null;
  for (const ext of Object.keys(EXT_TO_MIME)) {
    const filePath = path.join(cacheDir, `${safeId}.${ext}`);
    try {
      if (fs.existsSync(filePath)) {
        const buffer = fs.readFileSync(filePath);
        if (buffer.length > 0) {
          return { buffer, contentType: EXT_TO_MIME[ext] ?? "image/png" };
        }
      }
    } catch {
      // ignore read failure
    }
  }
  return null;
}

export function deleteGalleryImageCache(
  entryId: string,
  cacheDir = DEFAULT_GALLERY_CACHE_DIR,
): void {
  const safeId = sanitizeCacheEntryId(entryId);
  if (!safeId) return;
  for (const ext of Object.keys(EXT_TO_MIME)) {
    const filePath = path.join(cacheDir, `${safeId}.${ext}`);
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore unlink failure
    }
  }
}

const guildRecentTimestamps = new Map<string, number[]>();

const VALID_CATEGORIES = new Set<ImageGalleryCategory>([
  "food",
  "screenshot",
  "illustration",
  "photo",
  "meme",
  "other",
]);

const CATEGORY_ALIASES: Array<[RegExp, ImageGalleryCategory]> = [
  [/^(飯テロ|ごはん|ご飯|料理|グルメ|ラーメン|food)$/i, "food"],
  [/^(スクショ|スクリーンショット|画面|ゲーム画面|screenshot|ss)$/i, "screenshot"],
  [/^(イラスト|絵|アート|ファンアート|illustration|art)$/i, "illustration"],
  [/^(写真|風景|旅行|ペット|photo)$/i, "photo"],
  [/^(ネタ|ミーム|面白|おもしろ|meme)$/i, "meme"],
];

function checkGuildRateLimit(guildId: string, now = Date.now()): boolean {
  const list = (guildRecentTimestamps.get(guildId) ?? []).filter(
    (t) => now - t < GUILD_RATE_LIMIT_WINDOW_MS,
  );
  if (list.length >= GUILD_RATE_LIMIT_MAX) {
    guildRecentTimestamps.set(guildId, list);
    return false;
  }
  list.push(now);
  guildRecentTimestamps.set(guildId, list);
  return true;
}

function buildFallbackTags(
  fileName: string,
  caption: string,
  channelName: string,
): { category: ImageGalleryCategory; summary: string; tags: string[] } {
  const lower = `${fileName} ${caption} ${channelName}`.toLowerCase();
  let category: ImageGalleryCategory = "other";
  if (/screenshot|スクショ|capture|steam|valorant|ff14|apex|minecraft/.test(lower)) {
    category = "screenshot";
  } else if (/ラーメン|飯|ごはん|ランチ|ディナー|料理|カフェ|スイーツ|food|ramen/.test(lower)) {
    category = "food";
  } else if (/イラスト|絵|art|illust|draw/.test(lower)) {
    category = "illustration";
  } else if (/img_|dsc|pxl_|photo|写真|旅行/.test(lower)) {
    category = "photo";
  }
  const tags: string[] = [];
  if (category === "screenshot") tags.push("スクショ");
  if (category === "food") tags.push("飯テロ");
  if (category === "illustration") tags.push("イラスト");
  if (category === "photo") tags.push("写真");
  if (channelName) tags.push(channelName.slice(0, 20));
  const summary = caption.trim().slice(0, 60) || fileName;
  return { category, summary, tags: [...new Set(tags)].slice(0, 8) };
}

export async function classifyImageWithGemini(input: {
  imageBuffer: Buffer;
  mimeType: string;
  fileName: string;
  caption: string;
  channelName: string;
}): Promise<{
  category: ImageGalleryCategory;
  summary: string;
  tags: string[];
  aiTagged: boolean;
}> {
  const fallback = buildFallbackTags(
    input.fileName,
    input.caption,
    input.channelName,
  );
  if (!isGeminiBillingEnabled()) {
    return { ...fallback, aiTagged: false };
  }
  try {
    const prompt = [
      "Discord サーバーに投稿された画像をアルバム検索用に分類・タグ付けしてください。",
      "必ず次の JSON のみ出力してください（コードブロック不要）:",
      '{"category":"food|screenshot|illustration|photo|meme|other","summary":"日本語で30文字以内の簡潔な説明","tags":["日本語タグ1","日本語タグ2",...]}',
      "ルール:",
      "- category は food(料理・飯テロ) / screenshot(PC・スマホ・ゲームのスクショ) / illustration(イラスト・絵) / photo(風景・実写写真) / meme(ネタ画像・ミーム) / other から 1 つ選択。",
      "- tags は検索しやすい具体的な名詞・ジャンル名・作品名・料理名などを 3〜7 個（例: ラーメン, 豚骨, 飯テロ / スクショ, FF14, ゲーム）。",
      input.caption ? `投稿テキスト: ${input.caption.slice(0, 120)}` : "",
      input.channelName ? `投稿チャンネル: #${input.channelName}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const res = await generateWithRetry(
      [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: input.mimeType,
                data: input.imageBuffer.toString("base64"),
              },
            },
            { text: prompt },
          ],
        },
      ],
      { label: "ImageGalleryAutoTag" },
    );

    const rawText = res.text.trim();
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { ...fallback, aiTagged: false };
    const parsed = JSON.parse(jsonMatch[0]) as {
      category?: string;
      summary?: string;
      tags?: unknown[];
    };
    const category: ImageGalleryCategory =
      typeof parsed.category === "string" &&
      VALID_CATEGORIES.has(parsed.category as ImageGalleryCategory)
        ? (parsed.category as ImageGalleryCategory)
        : fallback.category;
    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 80)
        : fallback.summary;
    const tags = Array.isArray(parsed.tags)
      ? [
          ...new Set(
            parsed.tags
              .map((t) => String(t).replace(/^#/, "").trim())
              .filter((t) => t.length > 0 && t.length <= 24),
          ),
        ].slice(0, 8)
      : fallback.tags;
    return {
      category,
      summary,
      tags: tags.length > 0 ? tags : fallback.tags,
      aiTagged: true,
    };
  } catch (err) {
    console.warn(
      `[ImageGallery] Gemini 自動タグ付け失敗（フォールバック適用）: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { ...fallback, aiTagged: false };
  }
}

/**
 * 大きい Discord 添付画像を Gemini 解析・ローカルキャッシュ用に軽量リサイズ URL へ変換する。
 * `cdn.discordapp.com` の場合は公式プロキシ `media.discordapp.net` へ差し替えて `width` を付与する。
 */
export function buildResizedDiscordImageUrl(
  rawUrl: string,
  maxWidth = 1280,
): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (host === "cdn.discordapp.com") {
      u.hostname = "media.discordapp.net";
    }
    if (u.hostname.toLowerCase() === "media.discordapp.net") {
      u.searchParams.set("width", String(maxWidth));
      return u.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export async function handleImageGalleryMessage(
  message: Message,
): Promise<void> {
  if (message.author.bot || !message.guildId) return;
  if ("nsfw" in message.channel && message.channel.nsfw) return;

  const imageAttachments = [...message.attachments.values()].filter((att) => {
    const mime = resolveInlineMimeType(att);
    return Boolean(mime?.startsWith("image/"));
  });
  if (imageAttachments.length === 0) return;

  const cfg = getGuildImageGalleryConfig(message.guildId);
  if (!cfg.enabled) return;

  const channelName =
    "name" in message.channel && typeof message.channel.name === "string"
      ? message.channel.name
      : message.channelId;
  const caption = (message.content || "").trim().slice(0, 120);
  const authorName =
    message.member?.displayName || message.author.username || message.author.id;

  let processed = 0;
  for (const att of imageAttachments) {
    if (processed >= MAX_IMAGES_PER_MESSAGE) break;
    if (!checkGuildRateLimit(message.guildId)) break;
    if (att.size > MAX_IMAGE_BYTES) continue;

    const mimeType = resolveInlineMimeType(att) || "image/png";
    const fileName = att.name || "image.png";

    let classified = {
      ...buildFallbackTags(fileName, caption, channelName),
      aiTagged: false,
    };
    let downloadedBuffer: Buffer | null = null;
    let downloadedMime = mimeType;
    const preferResized = att.size > MAX_GEMINI_INLINE_BYTES;
    const candidateUrls = preferResized
      ? [buildResizedDiscordImageUrl(att.proxyURL || att.url, 1280), att.url]
      : [att.url, buildResizedDiscordImageUrl(att.proxyURL || att.url, 1280)];

    for (const targetUrl of [...new Set(candidateUrls)]) {
      try {
        const resp = await fetch(targetUrl, {
          signal: AbortSignal.timeout(12_000),
        });
        if (!resp.ok) continue;
        const arr = await resp.arrayBuffer();
        if (arr.byteLength > 0 && arr.byteLength <= MAX_IMAGE_BYTES) {
          downloadedBuffer = Buffer.from(arr);
          const ct = resp.headers.get("content-type")?.split(";")[0]?.trim();
          if (ct?.startsWith("image/")) downloadedMime = ct;
          break;
        }
      } catch {
        // try next candidate URL
      }
    }

    if (downloadedBuffer && downloadedBuffer.length <= MAX_GEMINI_INLINE_BYTES) {
      try {
        classified = await classifyImageWithGemini({
          imageBuffer: downloadedBuffer,
          mimeType: downloadedMime,
          fileName,
          caption,
          channelName,
        });
      } catch {
        // keep fallback tags
      }
    }

    const entryId = `img-${message.id}-${processed}-${crypto.randomBytes(2).toString("hex")}`;
    if (downloadedBuffer) {
      saveGalleryImageCache(entryId, downloadedBuffer, downloadedMime);
    }

    const entry: GuildImageGalleryEntry = {
      id: entryId,
      guildId: message.guildId,
      channelId: message.channelId,
      channelName,
      messageId: message.id,
      messageUrl: message.url,
      authorId: message.author.id,
      authorName,
      imageUrl: att.url,
      fileName,
      caption,
      category: classified.category,
      summary: classified.summary,
      tags: classified.tags,
      aiTagged: classified.aiTagged,
      createdAt: message.createdTimestamp || Date.now(),
    };
    addGuildImageGalleryEntry(entry);
    processed += 1;
  }
}

function getJstParts(tsMs: number): { year: number; month: number; day: number } {
  const d = new Date(tsMs + 9 * 3600_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function jstStartOfDayMs(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day, 0, 0, 0) - 9 * 3600_000;
}

export interface ImageGallerySearchResult {
  totalCount: number;
  matchedCount: number;
  appliedDateLabel: string | null;
  categoryCounts: Record<ImageGalleryCategory, number>;
  topTags: Array<{ tag: string; count: number }>;
  entries: GuildImageGalleryEntry[];
}

/**
 * 自然言語の日付表現（「先月のスクショ」「今月のラーメン」「2026年11月」等）と
 * カテゴリ・タグ・説明文を組み合わせてギャラリーを検索する。
 */
export function searchGuildImageGallery(
  entries: GuildImageGalleryEntry[],
  options?: {
    query?: string;
    category?: string;
    tag?: string;
    now?: Date;
    limit?: number;
  },
): ImageGallerySearchResult {
  const now = options?.now ?? new Date();
  const nowJst = getJstParts(now.getTime());
  const rawQuery = (options?.query ?? "").trim();
  const filterCat = (options?.category ?? "").trim().toLowerCase();
  const filterTag = (options?.tag ?? "").trim().toLowerCase();

  let fromMs: number | null = null;
  let toMs: number | null = null;
  let appliedDateLabel: string | null = null;
  let remainingQuery = rawQuery;

  // 自然言語の日付表現を抽出
  const ymMatch = /(\d{4})年\s*(\d{1,2})月/.exec(remainingQuery);
  const mOnlyMatch = /(?:^|[\sの])(\d{1,2})月/.exec(remainingQuery);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]);
    if (m >= 1 && m <= 12) {
      fromMs = jstStartOfDayMs(y, m, 1);
      toMs = jstStartOfDayMs(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1);
      appliedDateLabel = `${y}年${m}月`;
      remainingQuery = remainingQuery.replace(ymMatch[0], " ");
    }
  } else if (/先月/.test(remainingQuery)) {
    const prevY = nowJst.month === 1 ? nowJst.year - 1 : nowJst.year;
    const prevM = nowJst.month === 1 ? 12 : nowJst.month - 1;
    fromMs = jstStartOfDayMs(prevY, prevM, 1);
    toMs = jstStartOfDayMs(nowJst.year, nowJst.month, 1);
    appliedDateLabel = `先月 (${prevY}年${prevM}月)`;
    remainingQuery = remainingQuery.replace(/先月の?/g, " ");
  } else if (/今月/.test(remainingQuery)) {
    const nextY = nowJst.month === 12 ? nowJst.year + 1 : nowJst.year;
    const nextM = nowJst.month === 12 ? 1 : nowJst.month + 1;
    fromMs = jstStartOfDayMs(nowJst.year, nowJst.month, 1);
    toMs = jstStartOfDayMs(nextY, nextM, 1);
    appliedDateLabel = `今月 (${nowJst.year}年${nowJst.month}月)`;
    remainingQuery = remainingQuery.replace(/今月の?/g, " ");
  } else if (/昨日/.test(remainingQuery)) {
    const todayStart = jstStartOfDayMs(nowJst.year, nowJst.month, nowJst.day);
    fromMs = todayStart - 86_400_000;
    toMs = todayStart;
    appliedDateLabel = "昨日";
    remainingQuery = remainingQuery.replace(/昨日の?/g, " ");
  } else if (/今日/.test(remainingQuery)) {
    const todayStart = jstStartOfDayMs(nowJst.year, nowJst.month, nowJst.day);
    fromMs = todayStart;
    toMs = todayStart + 86_400_000;
    appliedDateLabel = "今日";
    remainingQuery = remainingQuery.replace(/今日の?/g, " ");
  } else if (/今週/.test(remainingQuery)) {
    const todayStart = jstStartOfDayMs(nowJst.year, nowJst.month, nowJst.day);
    fromMs = todayStart - 6 * 86_400_000;
    toMs = todayStart + 86_400_000;
    appliedDateLabel = "直近7日間";
    remainingQuery = remainingQuery.replace(/今週の?/g, " ");
  } else if (mOnlyMatch) {
    const m = Number(mOnlyMatch[1]);
    if (m >= 1 && m <= 12) {
      const y = m > nowJst.month ? nowJst.year - 1 : nowJst.year;
      fromMs = jstStartOfDayMs(y, m, 1);
      toMs = jstStartOfDayMs(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1);
      appliedDateLabel = `${y}年${m}月`;
      remainingQuery = remainingQuery.replace(mOnlyMatch[0], " ");
    }
  }

  // カテゴリ集計とタグクラウドは全件ベース
  const categoryCounts: Record<ImageGalleryCategory, number> = {
    food: 0,
    screenshot: 0,
    illustration: 0,
    photo: 0,
    meme: 0,
    other: 0,
  };
  const tagFreq = new Map<string, number>();
  for (const e of entries) {
    categoryCounts[e.category] = (categoryCounts[e.category] ?? 0) + 1;
    for (const t of e.tags) {
      tagFreq.set(t, (tagFreq.get(t) ?? 0) + 1);
    }
  }
  const topTags = [...tagFreq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 24)
    .map(([tag, count]) => ({ tag, count }));

  const tokens = remainingQuery
    .replace(/^の+/, "")
    .split(/[\s、,]+/)
    .map((s) => s.replace(/^#/, "").trim())
    .filter(Boolean);

  const matched = entries.filter((e) => {
    if (fromMs !== null && e.createdAt < fromMs) return false;
    if (toMs !== null && e.createdAt >= toMs) return false;
    if (filterCat && filterCat !== "all" && e.category !== filterCat) {
      return false;
    }
    if (
      filterTag &&
      !e.tags.some((t) => t.toLowerCase() === filterTag)
    ) {
      return false;
    }
    if (tokens.length > 0) {
      const hay = [
        e.summary,
        e.caption,
        e.channelName,
        e.authorName,
        e.fileName,
        ...e.tags,
      ]
        .join(" ")
        .toLowerCase();
      for (const tok of tokens) {
        const lowerTok = tok.toLowerCase();
        const catAlias = CATEGORY_ALIASES.find(([re]) => re.test(tok))?.[1];
        const hitCategory = catAlias ? e.category === catAlias : false;
        if (!hitCategory && !hay.includes(lowerTok)) {
          return false;
        }
      }
    }
    return true;
  });

  const limit = Math.max(1, Math.min(200, options?.limit ?? 120));
  return {
    totalCount: entries.length,
    matchedCount: matched.length,
    appliedDateLabel,
    categoryCounts,
    topTags,
    entries: matched.slice(0, limit),
  };
}
