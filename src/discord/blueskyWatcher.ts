import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllBlueskyWatches,
  upsertBlueskyWatch,
  type BlueskyWatchEntry,
} from "../state.js";
import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";

const BSKY_API_BASE = "https://public.api.bsky.app/xrpc";
const BSKY_BREAKER_KEY = "watch:bluesky";
const BSKY_POLL_INTERVAL_MS = 5 * 60 * 1000;

export interface BlueskyPostItem {
  uri: string;
  postUrl: string;
  authorHandle: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAt?: string;
  isRepost: boolean;
  imageUrl?: string;
}

/**
 * Bluesky のハンドル・@付きハンドル・プロフィール URL を正規化する
 */
export function normalizeBlueskyHandle(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  const urlMatch = /^https?:\/\/bsky\.app\/profile\/([^/?#]+)/i.exec(s);
  if (urlMatch) {
    s = urlMatch[1];
  }
  s = s.replace(/^@+/, "").trim().toLowerCase();
  // did:plc:... または domain.tld 形式を許可
  if (/^did:[a-z]+:[a-z0-9._:%-]+$/i.test(s)) return s;
  if (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(s)) {
    return s;
  }
  return null;
}

export function parseWatchKeywords(raw?: string | null): string[] {
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(/[,、\n]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
  ].slice(0, 15);
}

export function matchesWatchKeywords(
  text: string,
  keywords: readonly string[],
): string[] {
  if (keywords.length === 0) return [];
  const lower = text.toLowerCase();
  return keywords.filter((kw) => lower.includes(kw.toLowerCase()));
}

export async function fetchBlueskyAuthorFeed(
  handle: string,
  limit = 6,
): Promise<{ displayName?: string; posts: BlueskyPostItem[] }> {
  const url = `${BSKY_API_BASE}/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(handle)}&limit=${Math.max(1, Math.min(20, limit))}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "DiscordGeminiBot/1.0" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`Bluesky API HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    feed?: Array<{
      reason?: { $type?: string };
      post?: {
        uri?: string;
        author?: { handle?: string; displayName?: string; avatar?: string };
        record?: { text?: string; createdAt?: string };
        embed?: {
          images?: Array<{ thumb?: string; fullsize?: string }>;
          media?: { images?: Array<{ thumb?: string; fullsize?: string }> };
        };
      };
    }>;
  };

  let displayName: string | undefined;
  const posts: BlueskyPostItem[] = [];

  for (const item of data.feed ?? []) {
    const post = item.post;
    const uri = post?.uri;
    if (!uri) continue;
    const authorHandle = post.author?.handle || handle;
    const authorName = post.author?.displayName || authorHandle;
    const isRepost = Boolean(item.reason?.$type?.includes("reasonRepost"));
    if (!isRepost && !displayName && post.author?.displayName) {
      displayName = post.author.displayName;
    }
    const rkey = uri.split("/").pop() ?? "";
    const postUrl = rkey
      ? `https://bsky.app/profile/${authorHandle}/post/${rkey}`
      : `https://bsky.app/profile/${authorHandle}`;
    const imgs = post.embed?.images ?? post.embed?.media?.images ?? [];
    const imageUrl = imgs[0]?.fullsize || imgs[0]?.thumb;

    posts.push({
      uri,
      postUrl,
      authorHandle,
      authorName,
      authorAvatar: post.author?.avatar,
      text: post.record?.text ?? "",
      createdAt: post.record?.createdAt,
      isRepost,
      imageUrl,
    });
  }

  return { displayName, posts };
}

export async function pollBlueskyWatches(
  client: Client,
  onlyChannelId?: string,
): Promise<{ checked: number; notified: number; errors: number }> {
  const all = getAllBlueskyWatches().filter(
    (w) => !onlyChannelId || w.channelId === onlyChannelId,
  );
  if (all.length === 0) return { checked: 0, notified: 0, errors: 0 };
  if (!externalApiBreaker.canAttempt(BSKY_BREAKER_KEY)) {
    return { checked: 0, notified: 0, errors: 0 };
  }

  let checked = 0;
  let notified = 0;
  let errors = 0;

  for (const watch of all) {
    try {
      const { displayName, posts } = await fetchBlueskyAuthorFeed(watch.handle, 6);
      externalApiBreaker.recordSuccess(BSKY_BREAKER_KEY);
      checked++;

      const seenSet = new Set(watch.seenPostUris);
      const nextSeen = [...watch.seenPostUris];
      const freshPosts = posts
        .filter((p) => !seenSet.has(p.uri))
        .reverse(); // 古い順から通知

      let mutated = false;
      if (displayName && displayName !== watch.displayName) {
        watch.displayName = displayName;
        mutated = true;
      }

      for (const p of freshPosts) {
        nextSeen.push(p.uri);
        mutated = true;

        if (watch.excludeReposts && p.isRepost) continue;
        const matchedKws = matchesWatchKeywords(p.text, watch.keywords);
        if (watch.keywords.length > 0 && matchedKws.length === 0) continue;

        const ch = await client.channels.fetch(watch.channelId).catch(() => null);
        if (!ch?.isTextBased() || !("send" in ch)) continue;

        const embed = new EmbedBuilder()
          .setColor(0x0085ff)
          .setAuthor({
            name: `${p.authorName} (@${p.authorHandle})`,
            iconURL: p.authorAvatar,
            url: `https://bsky.app/profile/${p.authorHandle}`,
          })
          .setTitle(p.isRepost ? "🔁 Bluesky リポスト" : "🦋 Bluesky 新着投稿")
          .setURL(p.postUrl)
          .setDescription((p.text || "（画像・メディア投稿）").slice(0, 3800))
          .setFooter({
            text:
              matchedKws.length > 0
                ? `Bluesky 監視 • 一致キーワード: ${matchedKws.join(", ")}`
                : "Bluesky 監視",
          });

        if (p.createdAt) {
          const ts = Date.parse(p.createdAt);
          if (Number.isFinite(ts)) embed.setTimestamp(ts);
        }
        if (p.imageUrl) {
          embed.setImage(p.imageUrl);
        }

        const content = watch.mentionRoleId
          ? `<@&${watch.mentionRoleId}>`
          : undefined;
        await ch.send({ content, embeds: [embed] }).catch(() => {});
        notified++;
      }

      if (mutated) {
        const updated: BlueskyWatchEntry = {
          ...watch,
          seenPostUris: nextSeen.slice(-30),
        };
        upsertBlueskyWatch(updated);
      }
    } catch (err) {
      errors++;
      externalApiBreaker.recordFailure(
        BSKY_BREAKER_KEY,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return { checked, notified, errors };
}

export function startBlueskyWatchScheduler(client: Client): void {
  registerInterval("bluesky-watch", BSKY_POLL_INTERVAL_MS, async () => {
    await pollBlueskyWatches(client);
  });
}
