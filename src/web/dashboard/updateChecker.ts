import { execFileSync } from "node:child_process";
import { config } from "../../config.js";

export interface LocalCommitEntry {
  sha: string;
  shortSha: string;
  subject: string;
  date: string;
  author: string;
}

export interface UpdateCheckResult {
  checkedAt: number;
  branch: string;
  localSha: string;
  localShortSha: string;
  repoSlug: string | null;
  remoteSha: string | null;
  remoteShortSha: string | null;
  remoteSubject: string | null;
  remoteDate: string | null;
  remoteUrl: string | null;
  status: "up_to_date" | "update_available" | "unknown";
  error?: string;
  recentCommits: LocalCommitEntry[];
}

let cachedResult: UpdateCheckResult | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000;

function runGit(args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      timeout: 3000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

export function parseGitHubRepoSlug(remoteUrl: string | null): string | null {
  if (!remoteUrl) return null;
  const m =
    /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i.exec(remoteUrl.trim());
  return m ? m[1] : null;
}

export function readLocalGitInfo(): {
  branch: string;
  localSha: string;
  repoSlug: string | null;
  recentCommits: LocalCommitEntry[];
} {
  const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"]) || "main";
  const localSha = runGit(["rev-parse", "HEAD"]) || "";
  const remoteUrl = runGit(["remote", "get-url", "origin"]);
  const repoSlug = parseGitHubRepoSlug(remoteUrl);
  const rawLog =
    runGit([
      "log",
      "-n",
      "12",
      "--pretty=format:%H\t%h\t%s\t%ad\t%an",
      "--date=short",
    ]) || "";
  const recentCommits: LocalCommitEntry[] = rawLog
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [sha = "", shortSha = "", subject = "", date = "", author = ""] =
        line.split("\t");
      return { sha, shortSha, subject, date, author };
    });

  return { branch, localSha, repoSlug, recentCommits };
}

export async function checkDashboardUpdates(options?: {
  forceRefresh?: boolean;
  fetchFn?: typeof fetch;
}): Promise<UpdateCheckResult> {
  if (
    !options?.forceRefresh &&
    cachedResult &&
    Date.now() - cachedResult.checkedAt < CACHE_TTL_MS
  ) {
    return cachedResult;
  }

  const local = readLocalGitInfo();
  const base: UpdateCheckResult = {
    checkedAt: Date.now(),
    branch: local.branch,
    localSha: local.localSha,
    localShortSha: local.localSha.slice(0, 7),
    repoSlug: local.repoSlug,
    remoteSha: null,
    remoteShortSha: null,
    remoteSubject: null,
    remoteDate: null,
    remoteUrl: local.repoSlug ? `https://github.com/${local.repoSlug}` : null,
    status: "unknown",
    recentCommits: local.recentCommits,
  };

  if (!local.repoSlug || !local.localSha) {
    cachedResult = base;
    return base;
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "Discord-Gemini-Bot-Dashboard",
    };
    if (config.githubToken) {
      headers.Authorization = `Bearer ${config.githubToken}`;
    }
    const res = await fetchImpl(
      `https://api.github.com/repos/${local.repoSlug}/commits/${encodeURIComponent(local.branch)}`,
      { headers, signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) {
      base.error = `GitHub API HTTP ${res.status}`;
      cachedResult = base;
      return base;
    }
    const data = (await res.json()) as {
      sha?: string;
      html_url?: string;
      commit?: {
        message?: string;
        committer?: { date?: string };
      };
    };
    if (data.sha) {
      base.remoteSha = data.sha;
      base.remoteShortSha = data.sha.slice(0, 7);
      base.remoteSubject =
        data.commit?.message?.split(/\r?\n/)[0]?.slice(0, 120) ?? null;
      base.remoteDate = data.commit?.committer?.date ?? null;
      base.remoteUrl = data.html_url ?? base.remoteUrl;
      base.status =
        data.sha === local.localSha ? "up_to_date" : "update_available";
    }
  } catch (error) {
    base.error = error instanceof Error ? error.message : String(error);
  }

  cachedResult = base;
  return base;
}

export function resetUpdateCheckCacheForTests(): void {
  cachedResult = null;
}
