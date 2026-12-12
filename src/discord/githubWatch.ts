import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";
import { EmbedBuilder, type Client } from "discord.js";
import { config } from "../config.js";
import {
  getAllGitHubWatches,
  saveGitHubWatch,
  type GitHubWatchEntry,
  type GitHubWatchMode,
} from "../state.js";
import { fetchResponseWithTimeout } from "../utils/http.js";
import {
  buildBriefingEmbedFields,
  generateEnglishUpdateBriefing,
  isLikelyEnglishText,
} from "./patchNotesBriefing.js";

const CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10分おき

export const GITHUB_MODE_LABELS: Record<GitHubWatchMode, string> = {
  releases: "🏷️ 最新リリース（タグ）",
  prs: "🔀 新着 Pull Request",
};

export interface GitHubLatestItem {
  id: string;
  title: string;
  url: string;
  author?: string;
  body?: string;
  publishedAt?: string;
}

export function parseGitHubRepoInput(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.git$/i, "");
  if (!trimmed) return null;

  const directMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(trimmed);
  if (directMatch) {
    return `${directMatch[1]}/${directMatch[2]}`;
  }

  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      return null;
    }
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
      return null;
    }
    return `${owner}/${repo}`;
  } catch {
    return null;
  }
}

async function fetchGitHubJson<T>(
  apiPath: string,
  token = config.githubToken,
): Promise<{ status: number; data: T | null }> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetchResponseWithTimeout(`https://api.github.com${apiPath}`, {
    headers,
  });
  if (res.status === 404) {
    return { status: 404, data: null };
  }
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

export async function verifyGitHubRepo(repo: string): Promise<void> {
  const res = await fetchGitHubJson<{ full_name?: string }>(`/repos/${repo}`);
  if (res.status === 404 || !res.data) {
    throw new Error(
      `リポジトリ \`${repo}\` が見つかりません（非公開リポジトリの場合は .env に GITHUB_TOKEN が必要です）。`,
    );
  }
}

export async function fetchLatestGitHubItem(
  repo: string,
  mode: GitHubWatchMode,
): Promise<GitHubLatestItem | null> {
  if (mode === "releases") {
    const rel = await fetchGitHubJson<{
      tag_name?: string;
      name?: string;
      html_url?: string;
      body?: string;
      published_at?: string;
      author?: { login?: string };
    }>(`/repos/${repo}/releases/latest`);

    if (rel.data?.tag_name) {
      return {
        id: `rel:${rel.data.tag_name}`,
        title: rel.data.name?.trim() || rel.data.tag_name,
        url:
          rel.data.html_url ||
          `https://github.com/${repo}/releases/tag/${rel.data.tag_name}`,
        author: rel.data.author?.login,
        body: rel.data.body?.trim(),
        publishedAt: rel.data.published_at,
      };
    }

    // リリース未作成のリポジトリは最新タグへフォールバック
    const tags = await fetchGitHubJson<Array<{ name?: string }>>(
      `/repos/${repo}/tags?per_page=1`,
    );
    const firstTag = tags.data?.[0];
    if (firstTag?.name) {
      return {
        id: `tag:${firstTag.name}`,
        title: `Tag ${firstTag.name}`,
        url: `https://github.com/${repo}/releases/tag/${firstTag.name}`,
      };
    }
    return null;
  }

  // mode === "prs"
  const prs = await fetchGitHubJson<
    Array<{
      number?: number;
      title?: string;
      html_url?: string;
      body?: string;
      created_at?: string;
      user?: { login?: string };
    }>
  >(`/repos/${repo}/pulls?state=open&sort=created&direction=desc&per_page=1`);

  const latestPr = prs.data?.[0];
  if (!latestPr?.number) return null;

  return {
    id: `pr:${latestPr.number}`,
    title: `#${latestPr.number} ${latestPr.title || "(無題 PR)"}`,
    url:
      latestPr.html_url ||
      `https://github.com/${repo}/pull/${latestPr.number}`,
    author: latestPr.user?.login,
    body: latestPr.body?.trim(),
    publishedAt: latestPr.created_at,
  };
}

export async function checkSingleGitHubWatch(
  client: Client,
  entry: GitHubWatchEntry,
): Promise<{ notified: boolean }> {
  const latest = await fetchLatestGitHubItem(entry.repo, entry.mode);
  if (!latest) return { notified: false };

  if (!entry.lastItemId) {
    saveGitHubWatch({ ...entry, lastItemId: latest.id });
    return { notified: false };
  }

  if (latest.id === entry.lastItemId) {
    return { notified: false };
  }

  saveGitHubWatch({ ...entry, lastItemId: latest.id });

  const channel = await client.channels.fetch(entry.channelId);
  if (channel && channel.isTextBased() && "send" in channel) {
    const isRelease = entry.mode === "releases";
    const briefing = isLikelyEnglishText(latest.title, latest.body ?? "")
      ? await generateEnglishUpdateBriefing({
          sourceName: entry.repo,
          sourceKind: "github_release",
          title: latest.title,
          body: latest.body ?? "",
        })
      : null;

    const snippet = latest.body
      ? latest.body.length > 500
        ? `${latest.body.slice(0, 500)}…`
        : latest.body
      : undefined;

    const embed = new EmbedBuilder()
      .setColor(isRelease ? 0x2da44e : 0x8250df)
      .setAuthor({
        name: isRelease
          ? `🐙 GitHub 新着リリース — ${entry.repo}`
          : `🐙 GitHub 新着 PR — ${entry.repo}`,
      })
      .setTitle((briefing ? briefing.translatedTitle : latest.title).slice(0, 250))
      .setURL(latest.url)
      .setDescription(
        briefing
          ? `原文: ${latest.title.slice(0, 220)}`
          : snippet || "詳細はリンクから確認してください。",
      )
      .setFooter({
        text: latest.author
          ? `by ${latest.author}｜${briefing ? "英語自動翻訳＆5行まとめ｜" : ""}GitHub 監視 (/github)`
          : `${briefing ? "英語自動翻訳＆5行まとめ｜" : ""}GitHub 監視 (/github)`,
      })
      .setTimestamp(
        latest.publishedAt ? new Date(latest.publishedAt) : new Date(),
      );

    if (briefing) {
      embed.addFields(buildBriefingEmbedFields(briefing));
    }

    const mention = entry.mentionRoleId ? `<@&${entry.mentionRoleId}> ` : "";
    await channel.send({
      content: `${mention}🐙 **${entry.repo}** に新しい${isRelease ? "リリース" : "PR"}があります！\n<${latest.url}>`,
      embeds: [embed],
    });
  }

  return { notified: true };
}

let isPolling = false;

export async function runGitHubWatchPollCycle(
  client: Client,
  channelIdFilter?: string,
): Promise<{ checked: number; notified: number; errors: number }> {
  if (isPolling) return { checked: 0, notified: 0, errors: 0 };
  isPolling = true;
  let checked = 0;
  let notified = 0;
  let errors = 0;

  try {
    const list = getAllGitHubWatches().filter(
      (g) => !channelIdFilter || g.channelId === channelIdFilter,
    );
    for (const entry of list) {
      if (!channelIdFilter && !externalApiBreaker.canAttempt("github-watch")) {
        break;
      }
      checked += 1;
      try {
        const res = await checkSingleGitHubWatch(client, entry);
        externalApiBreaker.recordSuccess("github-watch");
        if (res.notified) notified += 1;
      } catch (error) {
        errors += 1;
        const fb = externalApiBreaker.recordFailure("github-watch", error);
        if (!fb.opened) {
          console.error(
            `[GitHubWatch] チェックエラー (${entry.repo}/${entry.mode}):`,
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

export function startGitHubWatchScheduler(client: Client): void {
  registerInterval("github-watch", CHECK_INTERVAL_MS, () => {
    void runGitHubWatchPollCycle(client);
  });
}
