export interface ParsedYouTubeUrl {
  videoId: string;
  canonicalUrl: string;
}

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeUrl | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let videoId: string | null = null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    const seg = parsed.pathname.split("/").filter(Boolean)[0];
    videoId = seg ?? null;
  } else {
    const pathParts = parsed.pathname.split("/").filter(Boolean);
    if (pathParts[0] === "watch") {
      videoId = parsed.searchParams.get("v");
    } else if (
      (pathParts[0] === "shorts" ||
        pathParts[0] === "live" ||
        pathParts[0] === "embed") &&
      pathParts[1]
    ) {
      videoId = pathParts[1];
    }
  }

  if (!videoId || !VIDEO_ID_REGEX.test(videoId)) {
    return null;
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export function timestampToSeconds(ts: string): number | null {
  const parts = ts.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) return null;
  if (parts.length === 2) {
    const [m, s] = parts;
    if (s >= 60) return null;
    return m * 60 + s;
  }
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (m >= 60 || s >= 60) return null;
    return h * 3600 + m * 60 + s;
  }
  return null;
}

/**
 * 箇条書きや行内のタイムスタンプ（例: 01:23 / 1:02:34）をクリック可能な
 * YouTube ジャンプURL（Discord 埋め込み展開抑制の <> 付き）へ変換する
 */
export function linkifyYouTubeTimestamps(
  text: string,
  canonicalUrl: string,
): string {
  return text.replace(
    /(^|[\s・\-•*（(【\[])(\d{1,2}:\d{2}(?::\d{2})?)(?=[\s）)】\]、。,.:：\-—]|$)/gm,
    (full, prefix: string, ts: string) => {
      const seconds = timestampToSeconds(ts);
      if (seconds === null) return full;
      const sep = canonicalUrl.includes("?") ? "&" : "?";
      return `${prefix}[${ts}](<${canonicalUrl}${sep}t=${seconds}s>)`;
    },
  );
}
