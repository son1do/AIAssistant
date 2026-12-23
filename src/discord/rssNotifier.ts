import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";
import crypto from "node:crypto";
import { EmbedBuilder, type Client } from "discord.js";
import { summarizeRssArticle } from "../gemini.js";
import {
  buildBriefingEmbedFields,
  generateEnglishUpdateBriefing,
  isLikelyEnglishText,
} from "./patchNotesBriefing.js";
import {
  getAllRssSubscriptions,
  saveRssSubscription,
  type RssSubscriptionEntry,
} from "../state.js";
import { fetchTextWithTimeout as fetchTextShared } from "../utils/http.js";

const CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10分おき
const MAX_NOTIFY_PER_CYCLE = 3;

export interface RssFeedItem {
  id: string;
  title: string;
  link: string;
  summary: string;
  published?: string;
}

export interface ParsedFeed {
  feedTitle?: string;
  items: RssFeedItem[];
}

function decodeHtmlAndXml(text: string): string {
  const entityMap: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&nbsp;": " ",
  };
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);|&#(\d+);/g, (m, num?: string) => {
      if (num !== undefined) {
        const cp = Number(num);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
      }
      return entityMap[m] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeFeedInputUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase();
    // SSRF 防止: ローカル・プライベートアドレスは拒否
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith(".local")
    ) {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

export function discoverFeedUrlFromHtml(
  html: string,
  baseUrl: string,
): string | null {
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of linkTags) {
    if (!/rel=["'][^"']*alternate[^"']*["']/i.test(tag)) continue;
    if (!/type=["']application\/(?:rss|atom)\+xml["']/i.test(tag)) continue;
    const hrefMatch = /href=["']([^"']+)["']/i.exec(tag);
    if (!hrefMatch?.[1]) continue;
    try {
      const resolved = new URL(hrefMatch[1], baseUrl).toString();
      if (normalizeFeedInputUrl(resolved)) return resolved;
    } catch {
      continue;
    }
  }
  return null;
}

function extractTag(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
    const m = re.exec(block);
    if (m?.[1]) return m[1];
  }
  return "";
}

export function parseRssOrAtomFeed(xml: string): ParsedFeed {
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);

  if (isAtom) {
    const head = xml.split(/<entry[\s>]/i)[0] ?? xml;
    const feedTitleRaw = extractTag(head, ["title"]);
    const feedTitle = feedTitleRaw ? decodeHtmlAndXml(feedTitleRaw) : undefined;

    const entryMatches = xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
    const items: RssFeedItem[] = [];
    for (const entry of entryMatches) {
      const title = decodeHtmlAndXml(extractTag(entry, ["title"])) || "(無題)";
      const linkMatch =
        /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*>/i.exec(
          entry,
        ) ?? /<link\b[^>]*href=["']([^"']+)["'][^>]*>/i.exec(entry);
      const link = linkMatch?.[1]?.trim() || "";
      const idRaw = decodeHtmlAndXml(extractTag(entry, ["id"]));
      const id = idRaw || link || title;
      const summaryRaw = extractTag(entry, ["summary", "content"]);
      const summary = decodeHtmlAndXml(summaryRaw).slice(0, 1500);
      const published = decodeHtmlAndXml(
        extractTag(entry, ["published", "updated"]),
      );
      if (link || id) {
        items.push({ id, title, link, summary, published: published || undefined });
      }
    }
    return { feedTitle, items };
  }

  // RSS 2.0 / RDF (RSS 1.0)
  const head = xml.split(/<item[\s>]/i)[0] ?? xml;
  const feedTitleRaw = extractTag(head, ["title"]);
  const feedTitle = feedTitleRaw ? decodeHtmlAndXml(feedTitleRaw) : undefined;

  const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const items: RssFeedItem[] = [];
  for (const item of itemMatches) {
    const title = decodeHtmlAndXml(extractTag(item, ["title"])) || "(無題)";
    const link = decodeHtmlAndXml(extractTag(item, ["link"]));
    const guid = decodeHtmlAndXml(extractTag(item, ["guid"]));
    const id = guid || link || title;
    const descRaw = extractTag(item, ["content:encoded", "description"]);
    const summary = decodeHtmlAndXml(descRaw).slice(0, 1500);
    const published = decodeHtmlAndXml(extractTag(item, ["pubDate", "dc:date"]));
    if (link || id) {
      items.push({ id, title, link, summary, published: published || undefined });
    }
  }
  return { feedTitle, items };
}

function fetchTextWithTimeout(url: string): Promise<string> {
  return fetchTextShared(url, {
    headers: {
      Accept:
        "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8",
    },
  });
}

export async function resolveRssFeed(
  rawUrl: string,
): Promise<{ feedUrl: string; title: string; latestItemId?: string }> {
  const normalized = normalizeFeedInputUrl(rawUrl);
  if (!normalized) {
    throw new Error("有効な `http://` または `https://` の URL を指定してください。");
  }

  const firstBody = await fetchTextWithTimeout(normalized);
  let parsed = parseRssOrAtomFeed(firstBody);
  let feedUrl = normalized;

  if (parsed.items.length === 0) {
    const discovered = discoverFeedUrlFromHtml(firstBody, normalized);
    if (discovered) {
      const feedBody = await fetchTextWithTimeout(discovered);
      parsed = parseRssOrAtomFeed(feedBody);
      feedUrl = discovered;
    }
  }

  if (parsed.items.length === 0 && !parsed.feedTitle) {
    throw new Error(
      "RSS / Atom フィードとして読み取れませんでした。フィード URL（例: `.../rss` や `.../feed`）を直接指定してください。",
    );
  }

  const fallbackTitle = new URL(feedUrl).hostname;
  return {
    feedUrl,
    title: parsed.feedTitle || fallbackTitle,
    latestItemId: parsed.items[0]?.id,
  };
}

export function createRssSubscriptionId(): string {
  return crypto.randomBytes(4).toString("hex");
}

async function notifyNewRssItem(
  client: Client,
  sub: RssSubscriptionEntry,
  item: RssFeedItem,
): Promise<void> {
  const channel = await client.channels.fetch(sub.channelId);
  if (!channel || !channel.isTextBased() || !("send" in channel)) return;

  const isEnglish = isLikelyEnglishText(item.title, item.summary);
  let briefing = null;
  if (isEnglish) {
    const isPatchNote =
      /patch\s*note|changelog|update|hotfix|release\s*note|balance/i.test(
        `${sub.title} ${item.title}`,
      );
    briefing = await generateEnglishUpdateBriefing({
      sourceName: sub.title,
      sourceKind: isPatchNote ? "patch_notes" : "tech_article",
      title: item.title,
      body: item.summary,
    });
  }

  let summaryText = "";
  if (!briefing && sub.summarize) {
    try {
      summaryText = await summarizeRssArticle(sub.title, item.title, item.summary);
    } catch (error) {
      console.error(`[RSS] 要約生成エラー (${sub.feedUrl}):`, error);
    }
  }

  const description = briefing
    ? `原文タイトル: ${item.title.slice(0, 220)}`
    : summaryText ||
      (item.summary ? item.summary.slice(0, 350) : "新着記事が公開されました。");

  const embed = new EmbedBuilder()
    .setColor(0x0f9d58)
    .setAuthor({ name: `📰 ${sub.title}` })
    .setTitle((briefing ? briefing.translatedTitle : item.title).slice(0, 250))
    .setDescription(description)
    .setFooter({
      text: briefing
        ? "RSS 新着通知 + 英語自動翻訳＆5行まとめ (/rss)"
        : sub.summarize
          ? "RSS 新着通知 + AI 3行要約 (/rss)"
          : "RSS 新着通知 (/rss)",
    });

  if (briefing) {
    embed.addFields(buildBriefingEmbedFields(briefing));
  }

  if (item.link) {
    embed.setURL(item.link);
  }
  if (item.published) {
    const d = new Date(item.published);
    if (!Number.isNaN(d.getTime())) embed.setTimestamp(d);
  } else {
    embed.setTimestamp();
  }

  const mention = sub.mentionRoleId ? `<@&${sub.mentionRoleId}> ` : "";
  await channel.send({
    content: `${mention}📰 **${sub.title}** に新着記事が公開されました！${item.link ? `\n${item.link}` : ""}`,
    embeds: [embed],
  });
}

let isPollingRss = false;

export async function runRssPollCycle(
  client: Client,
  channelIdFilter?: string,
): Promise<{ checked: number; notified: number; errors: number }> {
  if (isPollingRss) return { checked: 0, notified: 0, errors: 0 };
  const targets = getAllRssSubscriptions().filter(
    (s) => !channelIdFilter || s.channelId === channelIdFilter,
  );
  if (targets.length === 0) return { checked: 0, notified: 0, errors: 0 };

  isPollingRss = true;
  let checked = 0;
  let notified = 0;
  let errors = 0;
  const feedCache = new Map<string, ParsedFeed>();

  try {
    for (const sub of targets) {
      let rssHost = "rss";
      try {
        rssHost = new URL(sub.feedUrl).hostname || "rss";
      } catch {
        rssHost = "rss";
      }
      const breakerKey = `rss:${rssHost}`;
      if (!channelIdFilter && !externalApiBreaker.canAttempt(breakerKey)) {
        continue;
      }
      checked += 1;
      try {
        let parsed = feedCache.get(sub.feedUrl);
        if (!parsed) {
          const xml = await fetchTextWithTimeout(sub.feedUrl);
          parsed = parseRssOrAtomFeed(xml);
          feedCache.set(sub.feedUrl, parsed);
        }
        externalApiBreaker.recordSuccess(breakerKey);

        if (parsed.items.length === 0) continue;
        const latestId = parsed.items[0].id;

        if (!sub.lastItemId) {
          saveRssSubscription({ ...sub, lastItemId: latestId });
          continue;
        }
        if (sub.lastItemId === latestId) continue;

        const idx = parsed.items.findIndex((i) => i.id === sub.lastItemId);
        const newItems = (
          idx === -1
            ? parsed.items.slice(0, 1)
            : parsed.items.slice(0, Math.min(idx, MAX_NOTIFY_PER_CYCLE))
        ).reverse();

        saveRssSubscription({
          ...sub,
          title: parsed.feedTitle || sub.title,
          lastItemId: latestId,
        });

        for (const item of newItems) {
          await notifyNewRssItem(client, sub, item);
          notified += 1;
        }
      } catch (error) {
        errors += 1;
        const fb = externalApiBreaker.recordFailure(breakerKey, error);
        if (!fb.opened) {
          console.error(`[RSS] チェックエラー (${sub.feedUrl}):`, error);
        }
      }
    }
  } finally {
    isPollingRss = false;
  }

  return { checked, notified, errors };
}

export function startRssNotifierScheduler(client: Client): void {
  registerInterval("rss-notifier", CHECK_INTERVAL_MS, () => {
    void runRssPollCycle(client);
  });
}
