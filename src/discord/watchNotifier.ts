import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";
import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllWatchSubscriptions,
  saveWatchSubscription,
  type WatchPlatform,
  type WatchSubscription,
} from "../state.js";
import { fetchTextWithTimeout as fetchTextShared } from "../utils/http.js";

const CHECK_INTERVAL_MS = 3 * 60 * 1000; // 3分おき
const MAX_SEEN_VIDEO_IDS = 30;
const RECENT_NOTIFY_DEDUP_MS = 24 * 60 * 60 * 1000;
const recentlyNotifiedChannelVideos = new Map<string, number>();

export function resetWatchDedupCacheForTests(): void {
  recentlyNotifiedChannelVideos.clear();
}

function mergeSeenItemIds(
  existing: string[] | undefined,
  ...ids: Array<string | undefined>
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (id?: string) => {
    const clean = id?.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  for (const id of ids) add(id);
  for (const id of existing ?? []) add(id);
  return out.slice(0, MAX_SEEN_VIDEO_IDS);
}

function markAndCheckChannelVideoDedup(
  channelId: string,
  videoId: string,
  nowMs = Date.now(),
): boolean {
  const key = `${channelId}:${videoId}`;
  const prev = recentlyNotifiedChannelVideos.get(key);
  if (prev && nowMs - prev < RECENT_NOTIFY_DEDUP_MS) {
    return true; // すでに同一チャンネルへ通知済み
  }
  recentlyNotifiedChannelVideos.set(key, nowMs);
  if (recentlyNotifiedChannelVideos.size > 500) {
    for (const [k, ts] of recentlyNotifiedChannelVideos.entries()) {
      if (nowMs - ts >= RECENT_NOTIFY_DEDUP_MS) {
        recentlyNotifiedChannelVideos.delete(k);
      }
    }
  }
  return false;
}

export interface YouTubeFeedItem {
  videoId: string;
  title: string;
  link: string;
  author: string;
  published?: string;
  thumbnailUrl: string;
  isShort?: boolean;
}

export function isYouTubeShortsLink(link: string): boolean {
  try {
    const u = new URL(link);
    const host = u.hostname.toLowerCase();
    return (
      (host === "youtube.com" || host.endsWith(".youtube.com")) &&
      /^\/shorts\/[A-Za-z0-9_-]+/i.test(u.pathname)
    );
  } catch {
    return /\/shorts\/[A-Za-z0-9_-]+/i.test(link);
  }
}

export async function isYouTubeShortVideo(
  videoId: string,
  link?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (link && isYouTubeShortsLink(link)) return true;
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(
      `https://www.youtube.com/shorts/${encodeURIComponent(videoId)}`,
      {
        method: "HEAD",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0",
        },
      },
    );
    // Shorts 動画は /shorts/<id> で 200 を返し、通常動画は 303 等で /watch へリダイレクトされる
    return res.status === 200;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function isYouTubeLiveHtml(html: string): boolean {
  return (
    /"isLiveContent"\s*:\s*true/i.test(html) ||
    /"isLiveBroadcast"\s*:\s*true/i.test(html) ||
    /"isLiveNow"\s*:\s*true/i.test(html) ||
    /"liveBroadcastDetails"\s*:\s*\{/i.test(html)
  );
}

export async function isYouTubeLiveVideo(
  videoId: string,
  fetchText: (url: string) => Promise<string> = fetchTextWithTimeout,
): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return false;
  try {
    const html = await fetchText(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    );
    return isYouTubeLiveHtml(html);
  } catch {
    return false;
  }
}

export interface TwitchLiveStatus {
  isLive: boolean;
  displayName: string;
  title?: string;
  url: string;
}

function decodeXmlEntities(text: string): string {
  const map: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
  };
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => map[m] ?? m);
}

function fetchTextWithTimeout(url: string): Promise<string> {
  return fetchTextShared(url, {
    headers: { "Accept-Language": "ja,en;q=0.8" },
  });
}

export function parseWatchInput(
  platform: WatchPlatform,
  rawInput: string,
): { normalized: string; kind: "channel_id" | "handle" | "url" | "twitch_login" } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (platform === "youtube") {
    if (/^UC[A-Za-z0-9_-]{22}$/.test(trimmed)) {
      return { normalized: trimmed, kind: "channel_id" };
    }
    if (/^@[^\s/?#]{2,60}$/.test(trimmed)) {
      return { normalized: trimmed, kind: "handle" };
    }
    try {
      const u = new URL(trimmed);
      const host = u.hostname.toLowerCase();
      const isYoutubeHost =
        host === "youtube.com" ||
        host.endsWith(".youtube.com") ||
        host === "youtu.be";
      if (!isYoutubeHost) {
        return null;
      }
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts[0] === "channel" && parts[1] && /^UC[A-Za-z0-9_-]{22}$/.test(parts[1])) {
        return { normalized: parts[1], kind: "channel_id" };
      }
      if (parts[0]?.startsWith("@")) {
        return { normalized: parts[0], kind: "handle" };
      }
      return { normalized: trimmed, kind: "url" };
    } catch {
      return null;
    }
  }

  // twitch
  let login = trimmed;
  if (login.startsWith("http://") || login.startsWith("https://")) {
    try {
      const u = new URL(login);
      if (!u.hostname.toLowerCase().includes("twitch.tv")) return null;
      const parts = u.pathname.split("/").filter(Boolean);
      if (!parts[0]) return null;
      login = parts[0];
    } catch {
      return null;
    }
  }
  login = login.replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{3,25}$/.test(login)) return null;
  return { normalized: login, kind: "twitch_login" };
}

export function parseYouTubeAtomFeed(xml: string): {
  channelTitle?: string;
  latest?: YouTubeFeedItem;
  items: YouTubeFeedItem[];
} {
  const channelTitleMatch = /<feed[\s\S]*?<title>([\s\S]*?)<\/title>/i.exec(xml);
  const channelTitle = channelTitleMatch
    ? decodeXmlEntities(channelTitleMatch[1].trim())
    : undefined;

  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  const items: YouTubeFeedItem[] = [];
  const seenIds = new Set<string>();
  for (const match of xml.matchAll(entryRegex)) {
    const entry = match[1];
    const videoIdMatch = /<yt:videoId>([^<]+)<\/yt:videoId>/i.exec(entry);
    if (!videoIdMatch) continue;
    const videoId = videoIdMatch[1].trim();
    if (!videoId || seenIds.has(videoId)) continue;
    seenIds.add(videoId);
    const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(entry);
    const linkMatch = /<link[^>]+href="([^"]+)"/i.exec(entry);
    const authorMatch = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>/i.exec(entry);
    const publishedMatch = /<published>([^<]+)<\/published>/i.exec(entry);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : "(無題)";
    const link =
      linkMatch?.[1]?.trim() || `https://www.youtube.com/watch?v=${videoId}`;
    const author = authorMatch
      ? decodeXmlEntities(authorMatch[1].trim())
      : channelTitle || "YouTube チャンネル";

    items.push({
      videoId,
      title,
      link,
      author,
      published: publishedMatch?.[1]?.trim(),
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      isShort: isYouTubeShortsLink(link),
    });
    if (items.length >= 15) break;
  }

  return {
    channelTitle,
    latest: items[0],
    items,
  };
}

export function parseTwitchLiveHtml(
  html: string,
  login: string,
): TwitchLiveStatus {
  const isLive = /"isLiveBroadcast"\s*:\s*true/i.test(html);
  const ogTitleMatch =
    /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i.exec(html);
  const descMatch =
    /<meta[^>]+name="description"[^>]+content="([^"]+)"/i.exec(html);

  const rawTitle = ogTitleMatch?.[1]
    ? decodeXmlEntities(ogTitleMatch[1]).replace(/\s*-\s*Twitch$/i, "").trim()
    : login;

  return {
    isLive,
    displayName: rawTitle || login,
    title: descMatch?.[1] ? decodeXmlEntities(descMatch[1].trim()) : undefined,
    url: `https://www.twitch.tv/${login}`,
  };
}

export function extractYouTubeChannelIdFromHtml(html: string): string | null {
  // 1. <link rel="canonical" href="https://www.youtube.com/channel/UC...">
  const canonicalTags = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi) ?? [];
  for (const tag of canonicalTags) {
    const m = /href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})["']/i.exec(tag);
    if (m) return m[1];
  }

  // 2. <link rel="alternate" type="application/rss+xml" href="...channel_id=UC...">
  const rssTags = html.match(/<link\b[^>]*type=["']application\/rss\+xml["'][^>]*>/gi) ?? [];
  for (const tag of rssTags) {
    const m = /channel_id=(UC[A-Za-z0-9_-]{22})/i.exec(tag);
    if (m) return m[1];
  }

  // 3. <meta itemprop="identifier" content="UC..."> or itemprop="channelId"
  const metaTags = html.match(/<meta\b[^>]*itemprop=["'](?:identifier|channelId)["'][^>]*>/gi) ?? [];
  for (const tag of metaTags) {
    const m = /content=["'](UC[A-Za-z0-9_-]{22})["']/i.exec(tag);
    if (m) return m[1];
  }

  // 4. ytInitialData の channelMetadataRenderer.externalId / microformatDataRenderer.urlCanonical
  const metadataMatch =
    /"channelMetadataRenderer"\s*:\s*\{[\s\S]{0,800}?"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/.exec(html) ??
    /"microformatDataRenderer"\s*:\s*\{[\s\S]{0,800}?"urlCanonical"\s*:\s*"https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/.exec(html);
  if (metadataMatch) return metadataMatch[1];

  // 5. ページ本体にのみ付与される externalId（他チャンネルの埋め込み動画の channelId 誤爆を避ける）
  const externalIdMatch = /"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/.exec(html);
  if (externalIdMatch) return externalIdMatch[1];

  return null;
}

export function toYouTubeUploadsPlaylistId(channelId: string): string | null {
  const clean = channelId.trim();
  if (/^UC[A-Za-z0-9_-]{20,}$/.test(clean)) {
    return `UU${clean.slice(2)}`;
  }
  return null;
}

export function parseYouTubeDataApiPlaylistItems(rawJson: string): {
  channelTitle?: string;
  latest?: YouTubeFeedItem;
  items: YouTubeFeedItem[];
} {
  const parsed = JSON.parse(rawJson) as {
    items?: Array<{
      snippet?: {
        title?: string;
        channelTitle?: string;
        publishedAt?: string;
        resourceId?: { videoId?: string };
        thumbnails?: {
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
      };
    }>;
  };
  const items: YouTubeFeedItem[] = [];
  let channelTitle: string | undefined;

  for (const entry of parsed.items ?? []) {
    const s = entry.snippet;
    const videoId = s?.resourceId?.videoId?.trim();
    if (!videoId) continue;
    const author = s?.channelTitle?.trim() || "YouTube";
    if (!channelTitle && author) channelTitle = author;
    const link = `https://www.youtube.com/watch?v=${videoId}`;
    const thumb =
      s?.thumbnails?.high?.url ||
      s?.thumbnails?.medium?.url ||
      s?.thumbnails?.default?.url ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    items.push({
      videoId,
      title: s?.title?.trim() || "(無題の動画)",
      link,
      author,
      published: s?.publishedAt?.trim() || undefined,
      thumbnailUrl: thumb,
      isShort: false,
    });
  }

  return {
    channelTitle,
    latest: items[0],
    items,
  };
}

export async function fetchYouTubeChannelFeed(
  channelId: string,
  fetchText: (url: string) => Promise<string> = fetchTextWithTimeout,
  youtubeApiKeyOverride?: string | null,
): Promise<{
  channelTitle?: string;
  latest?: YouTubeFeedItem;
  items: YouTubeFeedItem[];
  source: "data_api" | "atom";
}> {
  const apiKey =
    youtubeApiKeyOverride !== undefined
      ? youtubeApiKeyOverride?.trim() || ""
      : (process.env.YOUTUBE_API_KEY?.trim() ?? "");
  const uploadsId = apiKey ? toYouTubeUploadsPlaylistId(channelId) : null;

  if (apiKey && uploadsId) {
    const apiUrl =
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet` +
      `&playlistId=${encodeURIComponent(uploadsId)}&maxResults=10&key=${encodeURIComponent(apiKey)}`;
    try {
      const raw = await fetchText(apiUrl);
      const parsed = parseYouTubeDataApiPlaylistItems(raw);
      return { ...parsed, source: "data_api" };
    } catch (err) {
      console.warn(
        `[Watch] YouTube Data API v3 取得失敗のため Atom Feed へフォールバック (${channelId}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const feedXml = await fetchText(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
  );
  const feed = parseYouTubeAtomFeed(feedXml);
  return { ...feed, source: "atom" };
}

export async function resolveWatchTarget(
  platform: WatchPlatform,
  rawInput: string,
): Promise<{
  targetId: string;
  displayName: string;
  url: string;
  lastItemId?: string;
  isLive?: boolean;
}> {
  const parsed = parseWatchInput(platform, rawInput);
  if (!parsed) {
    throw new Error(
      platform === "youtube"
        ? "YouTube のチャンネル URL・`@ハンドル`・チャンネル ID (`UC...`) を指定してください。"
        : "Twitch のチャンネル URL またはユーザー名（英数字 3〜25 文字）を指定してください。",
    );
  }

  if (platform === "youtube") {
    let channelId = parsed.kind === "channel_id" ? parsed.normalized : "";
    if (!channelId) {
      const pageUrl =
        parsed.kind === "handle"
          ? `https://www.youtube.com/${encodeURI(parsed.normalized)}`
          : parsed.normalized;
      const html = await fetchTextWithTimeout(pageUrl);
      const resolvedId = extractYouTubeChannelIdFromHtml(html);
      if (!resolvedId) {
        throw new Error(
          "YouTube チャンネル ID を自動取得できませんでした。チャンネル URL または `UC...` ID を指定してください。",
        );
      }
      channelId = resolvedId;
    }

    const feed = await fetchYouTubeChannelFeed(channelId);
    return {
      targetId: channelId,
      displayName: feed.channelTitle || feed.latest?.author || channelId,
      url: `https://www.youtube.com/channel/${channelId}`,
      lastItemId: feed.latest?.videoId,
    };
  }

  // twitch
  const login = parsed.normalized;
  const html = await fetchTextWithTimeout(`https://www.twitch.tv/${login}`);
  const status = parseTwitchLiveHtml(html, login);
  return {
    targetId: login,
    displayName: status.displayName,
    url: status.url,
    isLive: status.isLive,
  };
}

export async function checkSingleWatchSubscription(
  client: Client,
  sub: WatchSubscription,
  deps?: {
    fetchText?: (url: string) => Promise<string>;
    isShortVideo?: (videoId: string, link?: string) => Promise<boolean>;
    isLiveVideo?: (videoId: string) => Promise<boolean>;
    youtubeApiKey?: string | null;
  },
): Promise<{ notified: boolean; detail: string }> {
  const fetchText = deps?.fetchText ?? fetchTextWithTimeout;
  const checkShort = deps?.isShortVideo ?? isYouTubeShortVideo;
  const checkLive =
    deps?.isLiveVideo ?? ((videoId: string) => isYouTubeLiveVideo(videoId, fetchText));

  if (sub.platform === "youtube") {
    const feed = await fetchYouTubeChannelFeed(
      sub.targetId,
      fetchText,
      deps?.youtubeApiKey,
    );
    const latest = feed.latest;
    if (!latest) return { notified: false, detail: "動画なし" };

    const feedVideoIds = feed.items.map((item) => item.videoId);
    const knownSeenSet = new Set<string>([
      ...(sub.seenItemIds ?? []),
      ...(sub.lastItemId ? [sub.lastItemId] : []),
    ]);

    if (knownSeenSet.size === 0) {
      saveWatchSubscription({
        ...sub,
        lastItemId: latest.videoId,
        seenItemIds: mergeSeenItemIds(sub.seenItemIds, ...feedVideoIds),
      });
      return { notified: false, detail: "初期ID同期" };
    }

    // すでに通知済み・既知の動画 ID（Atom Feed の順序揺れ・過去動画更新による再浮上を完全防止）
    if (knownSeenSet.has(latest.videoId)) {
      if (!sub.seenItemIds || sub.seenItemIds.length < feedVideoIds.length) {
        saveWatchSubscription({
          ...sub,
          lastItemId: sub.lastItemId || latest.videoId,
          seenItemIds: mergeSeenItemIds(
            sub.seenItemIds,
            sub.lastItemId,
            ...feedVideoIds,
          ),
        });
      }
      return { notified: false, detail: "新着なし" };
    }

    const nextSeenIds = mergeSeenItemIds(
      sub.seenItemIds,
      latest.videoId,
      sub.lastItemId,
      ...feedVideoIds,
    );

    // Shorts 除外設定（includeShorts === false）の場合は通知をスキップして履歴のみ更新
    if (sub.includeShorts === false) {
      const isShort =
        Boolean(latest.isShort) ||
        (await checkShort(latest.videoId, latest.link));
      if (isShort) {
        saveWatchSubscription({
          ...sub,
          displayName: latest.author || sub.displayName,
          lastItemId: latest.videoId,
          seenItemIds: nextSeenIds,
        });
        return { notified: false, detail: `Shorts のためスキップ: ${latest.title}` };
      }
    }

    // 配信除外設定（includeLive === false）の場合は通知をスキップして履歴のみ更新
    if (sub.includeLive === false) {
      const isLive = await checkLive(latest.videoId);
      if (isLive) {
        saveWatchSubscription({
          ...sub,
          displayName: latest.author || sub.displayName,
          lastItemId: latest.videoId,
          seenItemIds: nextSeenIds,
        });
        return { notified: false, detail: `配信のためスキップ: ${latest.title}` };
      }
    }

    // 新着動画・配信を検知！送信前に必ず履歴保存＋同一チャンネル重複送信ガード
    saveWatchSubscription({
      ...sub,
      displayName: latest.author || sub.displayName,
      lastItemId: latest.videoId,
      seenItemIds: nextSeenIds,
    });

    if (markAndCheckChannelVideoDedup(sub.channelId, latest.videoId)) {
      return { notified: false, detail: `重複通知を抑止: ${latest.title}` };
    }

    const channel = await client.channels.fetch(sub.channelId);
    if (channel && channel.isTextBased() && "send" in channel) {
      const embed = new EmbedBuilder()
        .setColor(0xff0000)
        .setAuthor({ name: `📺 YouTube 新着動画 / 配信 — ${latest.author}` })
        .setTitle(latest.title.slice(0, 250))
        .setURL(latest.link)
        .setImage(latest.thumbnailUrl)
        .setFooter({ text: "YouTube 監視通知 (/watch)" })
        .setTimestamp(latest.published ? new Date(latest.published) : new Date());

      const mention = sub.mentionRoleId ? `<@&${sub.mentionRoleId}> ` : "";
      await channel.send({
        content: `${mention}📺 **${latest.author}** が新しい動画／配信を投稿しました！\n${latest.link}`,
        embeds: [embed],
      });
    }
    return { notified: true, detail: `新着通知: ${latest.title}` };
  }

  // twitch
  const html = await fetchText(sub.url);
  const status = parseTwitchLiveHtml(html, sub.targetId);
  const wasLive = Boolean(sub.isLive);

  if (status.isLive !== wasLive) {
    saveWatchSubscription({
      ...sub,
      displayName: status.displayName || sub.displayName,
      isLive: status.isLive,
    });
  }

  if (!wasLive && status.isLive) {
    const channel = await client.channels.fetch(sub.channelId);
    if (channel && channel.isTextBased() && "send" in channel) {
      const embed = new EmbedBuilder()
        .setColor(0x9146ff)
        .setAuthor({ name: `🟣 Twitch 配信開始 — ${status.displayName}` })
        .setTitle(`${status.displayName} がライブ配信を開始しました！`)
        .setURL(status.url)
        .setDescription(status.title?.slice(0, 300) ?? "配信を見に行こう！")
        .setFooter({ text: "Twitch 監視通知 (/watch)" })
        .setTimestamp();

      const mention = sub.mentionRoleId ? `<@&${sub.mentionRoleId}> ` : "";
      await channel.send({
        content: `${mention}🟣 **${status.displayName}** の Twitch 配信が始まりました！\n${status.url}`,
        embeds: [embed],
      });
    }
    return { notified: true, detail: "配信開始を通知" };
  }

  return {
    notified: false,
    detail: status.isLive ? "配信継続中" : "オフライン",
  };
}

let isPolling = false;

export async function runWatchPollCycle(
  client: Client,
  channelIdFilter?: string,
): Promise<{ checked: number; notified: number; errors: number }> {
  if (isPolling) return { checked: 0, notified: 0, errors: 0 };
  isPolling = true;
  let checked = 0;
  let notified = 0;
  let errors = 0;

  try {
    const list = getAllWatchSubscriptions().filter(
      (s) => !channelIdFilter || s.channelId === channelIdFilter,
    );
    for (const sub of list) {
      const breakerKey = `watch:${sub.platform}`;
      if (!channelIdFilter && !externalApiBreaker.canAttempt(breakerKey)) {
        continue;
      }
      checked += 1;
      try {
        const res = await checkSingleWatchSubscription(client, sub);
        externalApiBreaker.recordSuccess(breakerKey);
        if (res.notified) notified += 1;
      } catch (error) {
        errors += 1;
        const fb = externalApiBreaker.recordFailure(breakerKey, error);
        if (!fb.opened) {
          console.error(
            `[Watch] チェックエラー (${sub.platform}:${sub.targetId}):`,
            error,
          );
        }
      }
    }
  } finally {
    isPolling = false;
  }

  return { checked, notified, errors };
}

export function startWatchNotifierScheduler(client: Client): void {
  registerInterval("watch-notifier", CHECK_INTERVAL_MS, () => {
    void runWatchPollCycle(client);
  });
}
