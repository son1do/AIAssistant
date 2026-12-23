import { createHash } from "node:crypto";
import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllWebDiffWatches,
  upsertWebDiffWatch,
  type WebDiffWatchEntry,
} from "../state.js";
import { matchesWatchKeywords } from "./blueskyWatcher.js";
import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";

const WEBDIFF_BREAKER_KEY = "watch:webdiff";
const WEBDIFF_POLL_INTERVAL_MS = 10 * 60 * 1000;

/**
 * 監視対象 Web URL を検証する（SSRF 対策: http/https のみ許可、ローカル／プライベート IP 拒否）
 */
export function validateMonitorWebUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return null;
  }
  // IPv4 プライベート・ループバック・リンクローカル帯を拒否
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return null;
    }
  }
  return u;
}

/**
 * HTML から本文の可視テキストを抽出・正規化する
 */
export function extractVisibleTextFromHtml(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6]|br|section|article|header|footer)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const entityMap: Record<string, string> = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
  };
  s = s.replace(
    /&(?:nbsp|amp|lt|gt|quot|#39);/gi,
    (m) => entityMap[m.toLowerCase()] ?? m,
  );

  const lines = s
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);

  return lines.join("\n").slice(0, 60_000);
}

export function computeTextSha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export interface LineDiffSummary {
  added: string[];
  removed: string[];
}

export function computeLineDiffSummary(
  prevText: string,
  nextText: string,
): LineDiffSummary {
  const prevLines = prevText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const nextLines = nextText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const prevSet = new Set(prevLines);
  const nextSet = new Set(nextLines);

  const added = nextLines.filter((l) => !prevSet.has(l)).slice(0, 6);
  const removed = prevLines.filter((l) => !nextSet.has(l)).slice(0, 3);
  return { added, removed };
}

export interface WebDiffEvalResult {
  changed: boolean;
  reason: "keyword_appeared" | "content_changed" | "unchanged";
  nextHash: string;
  matchedKeywords: string[];
  newlyMatchedKeywords: string[];
  diff: LineDiffSummary;
}

export function evaluateWebDiffChange(
  entry: WebDiffWatchEntry,
  nextText: string,
): WebDiffEvalResult {
  const nextHash = computeTextSha256(nextText);
  const matchedKeywords = matchesWatchKeywords(nextText, entry.keywords);
  const prevMatched = new Set(entry.lastMatchedKeywords ?? []);
  const newlyMatchedKeywords = matchedKeywords.filter((k) => !prevMatched.has(k));
  const diff = computeLineDiffSummary(entry.lastSnippet ?? "", nextText);

  if (entry.keywords.length > 0) {
    if (newlyMatchedKeywords.length > 0) {
      return {
        changed: true,
        reason: "keyword_appeared",
        nextHash,
        matchedKeywords,
        newlyMatchedKeywords,
        diff,
      };
    }
    return {
      changed: false,
      reason: "unchanged",
      nextHash,
      matchedKeywords,
      newlyMatchedKeywords: [],
      diff,
    };
  }

  if (entry.lastHash && entry.lastHash !== nextHash) {
    return {
      changed: true,
      reason: "content_changed",
      nextHash,
      matchedKeywords,
      newlyMatchedKeywords: [],
      diff,
    };
  }

  return {
    changed: false,
    reason: "unchanged",
    nextHash,
    matchedKeywords,
    newlyMatchedKeywords: [],
    diff,
  };
}

export async function fetchWebPageNormalizedText(url: string): Promise<string> {
  const validated = validateMonitorWebUrl(url);
  if (!validated) {
    throw new Error("監視できない URL です");
  }
  const res = await fetch(validated.toString(), {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; DiscordGeminiBot/1.0; +https://github.com/)",
      Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const html = await res.text();
  return extractVisibleTextFromHtml(html);
}

export async function pollWebDiffWatches(
  client: Client,
  onlyChannelId?: string,
): Promise<{ checked: number; notified: number; errors: number }> {
  const all = getAllWebDiffWatches().filter(
    (w) => !onlyChannelId || w.channelId === onlyChannelId,
  );
  if (all.length === 0) return { checked: 0, notified: 0, errors: 0 };
  if (!externalApiBreaker.canAttempt(WEBDIFF_BREAKER_KEY)) {
    return { checked: 0, notified: 0, errors: 0 };
  }

  let checked = 0;
  let notified = 0;
  let errors = 0;

  for (const watch of all) {
    try {
      const nextText = await fetchWebPageNormalizedText(watch.url);
      externalApiBreaker.recordSuccess(WEBDIFF_BREAKER_KEY);
      checked++;

      const evalRes = evaluateWebDiffChange(watch, nextText);
      const now = Date.now();

      if (evalRes.changed) {
        const ch = await client.channels.fetch(watch.channelId).catch(() => null);
        if (ch?.isTextBased() && "send" in ch) {
          const isKw = evalRes.reason === "keyword_appeared";
          const addedText = evalRes.diff.added
            .map((l) => `+ ${l.slice(0, 140)}`)
            .join("\n");
          const removedText = evalRes.diff.removed
            .map((l) => `- ${l.slice(0, 120)}`)
            .join("\n");

          const embed = new EmbedBuilder()
            .setColor(isKw ? 0xf59e0b : 0x34d399)
            .setTitle(
              isKw
                ? `🚨 キーワード出現検知: ${watch.label}`
                : `🔔 Web ページ更新検知: ${watch.label}`,
            )
            .setURL(watch.url)
            .setDescription(
              [
                isKw
                  ? `**新規出現キーワード**: ${evalRes.newlyMatchedKeywords.map((k) => `\`${k}\``).join(" / ")}`
                  : "ページ本文の変更を検知しました。",
                addedText ? `\n**追加・変更された内容（抜粋）**\n\`\`\`diff\n${addedText}\n\`\`\`` : "",
                removedText ? `**消えた内容（抜粋）**\n\`\`\`diff\n${removedText}\n\`\`\`` : "",
              ]
                .filter(Boolean)
                .join("\n")
                .slice(0, 3900),
            )
            .setFooter({ text: `Web 差分監視 • ID: ${watch.id}` })
            .setTimestamp(now);

          const content = watch.mentionRoleId
            ? `<@&${watch.mentionRoleId}>`
            : undefined;
          await ch.send({ content, embeds: [embed] }).catch(() => {});
          notified++;
        }
      }

      upsertWebDiffWatch({
        ...watch,
        lastHash: evalRes.nextHash,
        lastSnippet: nextText.slice(0, 4000),
        lastMatchedKeywords: evalRes.matchedKeywords,
        lastCheckedAt: now,
      });
    } catch (err) {
      errors++;
      externalApiBreaker.recordFailure(
        WEBDIFF_BREAKER_KEY,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return { checked, notified, errors };
}

export function startWebDiffWatchScheduler(client: Client): void {
  registerInterval("webdiff-watch", WEBDIFF_POLL_INTERVAL_MS, async () => {
    await pollWebDiffWatches(client);
  });
}
