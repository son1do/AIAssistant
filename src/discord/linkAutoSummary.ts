import {
  EmbedBuilder,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import { generateWithRetry } from "../gemini.js";
import { isGeminiBillingEnabled } from "../state.js";
import { detectPhishingUrlInText } from "./antiRaidDefense.js";

export type UrlSafetyLevel = "safe" | "caution" | "danger";

export interface UrlSafetyAssessment {
  level: UrlSafetyLevel;
  label: string;
  host: string;
  warnings: string[];
  allowFetch: boolean;
}

export interface LinkSummaryResult {
  title: string;
  summaryLines: string[];
  keyPoints: string[];
  sourceKind: "web" | "youtube" | "pdf";
}

const SUMMARY_EMOJI = "📝";
const URL_PATTERN = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i;
const SHORTENER_HOSTS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "cutt.ly",
  "rb.gy",
]);
const processedMessages = new Set<string>();
const MAX_PROCESSED_CACHE = 300;

export function extractFirstHttpUrl(text: string): string | null {
  const m = text.match(URL_PATTERN);
  if (!m) return null;
  return m[0].replace(/[.,!?;:'"」』）\]]+$/, "");
}

function isPrivateOrLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h === "::1" ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return true;
    }
  }
  return false;
}

export function assessUrlSafety(urlStr: string): UrlSafetyAssessment {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return {
      level: "danger",
      label: "🔴 不正な URL",
      host: "",
      warnings: ["URL の形式が正しくありません"],
      allowFetch: false,
    };
  }
  const host = parsed.hostname.toLowerCase();
  const warnings: string[] = [];

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      level: "danger",
      label: "🔴 非対応プロトコル",
      host,
      warnings: ["HTTP/HTTPS 以外のリンクは安全性検証・取得できません"],
      allowFetch: false,
    };
  }

  if (isPrivateOrLocalHost(host)) {
    return {
      level: "danger",
      label: "🔴 内部ネットワーク URL",
      host,
      warnings: ["ローカル / プライベート IP 宛てのため取得をブロックしました"],
      allowFetch: false,
    };
  }

  const phishing =
    detectPhishingUrlInText(urlStr) ||
    (/(dlscord|discorcl|disc0rd|discrod|discord-nitro|discord-gift|discordgift|steamcommunlty|steampowerd)/i.test(
      host,
    )
      ? `偽装ドメインの疑いがあります (${host})`
      : null);
  if (phishing) {
    return {
      level: "danger",
      label: "🔴 危険・フィッシング疑い",
      host,
      warnings: [phishing],
      allowFetch: false,
    };
  }

  if (parsed.protocol === "http:") {
    warnings.push("HTTPS ではなく暗号化されていない HTTP 通信です");
  }
  if (host.includes("xn--")) {
    warnings.push("国際化ドメイン (Punycode) が含まれています（なりすまし注意）");
  }
  if (SHORTENER_HOSTS.has(host)) {
    warnings.push("短縮 URL のため遷移先の最終ドメインを確認してください");
  }
  if (parsed.username || parsed.password) {
    warnings.push("URL 内に認証情報 (@) が含まれています");
  }

  if (warnings.length > 0) {
    return {
      level: "caution",
      label: "🟡 注意が必要",
      host,
      warnings,
      allowFetch: true,
    };
  }

  return {
    level: "safe",
    label: "🟢 安全（異常なし）",
    host,
    warnings: [],
    allowFetch: true,
  };
}

export function extractReadableHtmlSummarySource(html: string): {
  title: string;
  text: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitleMatch = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
  );
  const ogDescMatch = html.match(
    /<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]+content=["']([^"']+)["']/i,
  );
  const title = (ogTitleMatch?.[1] || titleMatch?.[1] || "")
    .replace(/\s+/g, " ")
    .trim();
  const htmlEntityMap: Record<string, string> = {
    "&nbsp;": " ",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&amp;": "&",
  };
  let stripped = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\b[^>]*>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript\b[^>]*>/gi, " ");
  let prev = "";
  while (stripped !== prev) {
    prev = stripped;
    stripped = stripped.replace(/<[^>]+>/g, " ");
  }
  const cleaned = stripped
    .replace(/&(?:nbsp|lt|gt|quot|#39|amp);/gi, (m) => htmlEntityMap[m.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
  const desc = ogDescMatch?.[1]?.trim() || "";
  const combined = desc ? `${desc}\n${cleaned}` : cleaned;
  return { title: title.slice(0, 140), text: combined.slice(0, 5500) };
}

function isYouTubeUrl(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return (
      host === "youtu.be" ||
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host === "youtube-nocookie.com" ||
      host.endsWith(".youtube-nocookie.com")
    );
  } catch {
    return false;
  }
}

async function fetchLinkSource(urlStr: string): Promise<{
  title: string;
  text: string;
  sourceKind: "web" | "youtube" | "pdf";
}> {
  if (isYouTubeUrl(urlStr)) {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(urlStr)}`;
      const res = await fetch(oembedUrl, {
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          title?: string;
          author_name?: string;
        };
        const title = data.title || "YouTube 動画";
        const author = data.author_name ? `チャンネル: ${data.author_name}` : "";
        return {
          title,
          text: `YouTube 動画タイトル: ${title}\n${author}\nURL: ${urlStr}`,
          sourceKind: "youtube",
        };
      }
    } catch {
      // fallback to HTML fetch
    }
  }

  const res = await fetch(urlStr, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; DiscordGeminiBot/1.0)",
      Accept: "text/html,application/xhtml+xml,text/plain,application/pdf",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("application/pdf") || /\.pdf($|\?)/i.test(urlStr)) {
    const len = Number(res.headers.get("content-length") || "0");
    const sizeText = len > 0 ? `約 ${Math.round(len / 1024)} KB` : "サイズ不明";
    return {
      title: decodeURIComponent(new URL(urlStr).pathname.split("/").pop() || "PDF文書"),
      text: `PDF ドキュメント (${sizeText}) / URL: ${urlStr}`,
      sourceKind: "pdf",
    };
  }
  const raw = (await res.text()).slice(0, 180_000);
  const extracted = extractReadableHtmlSummarySource(raw);
  return {
    title: extracted.title || new URL(urlStr).hostname,
    text: extracted.text,
    sourceKind: "web",
  };
}

export function parseLinkSummaryJson(
  rawText: string,
  fallbackTitle: string,
  sourceKind: "web" | "youtube" | "pdf",
): LinkSummaryResult | null {
  const m = rawText.trim().match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[0]) as {
      title?: unknown;
      summaryLines?: unknown;
      keyPoints?: unknown;
    };
    const summaryLines = Array.isArray(parsed.summaryLines)
      ? parsed.summaryLines
          .map((s) => String(s).replace(/^[•・\-*\d.)\s]+/, "").trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];
    const keyPoints = Array.isArray(parsed.keyPoints)
      ? parsed.keyPoints
          .map((s) => String(s).replace(/^[•・\-*\d.)\s]+/, "").trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];
    if (summaryLines.length === 0) return null;
    return {
      title:
        typeof parsed.title === "string" && parsed.title.trim()
          ? parsed.title.trim().slice(0, 120)
          : fallbackTitle,
      summaryLines,
      keyPoints,
      sourceKind,
    };
  } catch {
    return null;
  }
}

async function summarizeSourceWithGemini(source: {
  url: string;
  title: string;
  text: string;
  sourceKind: "web" | "youtube" | "pdf";
}): Promise<LinkSummaryResult> {
  if (!isGeminiBillingEnabled() || source.text.trim().length < 20) {
    return {
      title: source.title,
      summaryLines: [source.text.slice(0, 180) || "本文を取得できませんでした。"],
      keyPoints: [],
      sourceKind: source.sourceKind,
    };
  }
  const prompt = [
    "以下の Web ページ / 動画 / 文書の内容を、日本語で簡潔に 3 行で要約し、重要ポイントを 2〜3 点挙げてください。",
    "出力は JSON のみ（マークダウン不要）:",
    '{"title":"日本語タイトル","summaryLines":["1行目","2行目","3行目"],"keyPoints":["ポイント1","ポイント2"]}',
    "",
    `URL: ${source.url}`,
    `元タイトル: ${source.title}`,
    `本文抜粋:\n${source.text.slice(0, 4500)}`,
  ].join("\n");

  const { text } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      label: "linkAutoSummary",
      systemInstruction:
        "あなたは正確な日本語ニュース要約アシスタントです。指定された JSON 形式のみを返してください。",
    },
  );
  const parsed = parseLinkSummaryJson(
    text ?? "",
    source.title,
    source.sourceKind,
  );
  if (parsed) return parsed;
  return {
    title: source.title,
    summaryLines: [source.text.slice(0, 180) || "要約を生成できませんでした。"],
    keyPoints: [],
    sourceKind: source.sourceKind,
  };
}

export async function handleLinkSummaryReaction(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<boolean> {
  if (user.bot) return false;
  if (reaction.emoji.name !== SUMMARY_EMOJI) return false;

  try {
    if (reaction.partial) await reaction.fetch();
    if (reaction.message.partial) await reaction.message.fetch();
  } catch {
    return false;
  }

  const msg = reaction.message;
  const content = msg.content || "";
  const url = extractFirstHttpUrl(content);
  if (!url) return false;

  const cacheKey = `${msg.id}:${url}`;
  if (processedMessages.has(cacheKey)) return false;
  processedMessages.add(cacheKey);
  if (processedMessages.size > MAX_PROCESSED_CACHE) {
    const oldest = processedMessages.values().next().value;
    if (oldest) processedMessages.delete(oldest);
  }

  const safety = assessUrlSafety(url);
  if (!safety.allowFetch) {
    const warnEmbed = new EmbedBuilder()
      .setColor(0xef4444)
      .setTitle("🛡️ リンク安全チェック警告")
      .setDescription(
        `対象 URL の取得を安全のためブロックしました。\n**判定**: ${safety.label}\n` +
          safety.warnings.map((w) => `• ${w}`).join("\n"),
      )
      .setFooter({ text: "📝 リアクション自動要約＆安全チェック" })
      .setTimestamp();
    await msg.reply({ embeds: [warnEmbed] });
    return true;
  }

  try {
    const source = await fetchLinkSource(url);
    const summary = await summarizeSourceWithGemini({ url, ...source });
    const color =
      safety.level === "safe"
        ? 0x22c55e
        : safety.level === "caution"
          ? 0xf59e0b
          : 0xef4444;
    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(`📝 ${summary.title}`)
      .setURL(url)
      .setDescription(
        summary.summaryLines.map((l, i) => `**${i + 1}.** ${l}`).join("\n"),
      )
      .addFields({
        name: "🛡️ URL 安全チェック",
        value:
          safety.warnings.length > 0
            ? `${safety.label}\n${safety.warnings.map((w) => `• ${w}`).join("\n")}`
            : `${safety.label} (\`${safety.host}\`)`,
      })
      .setFooter({ text: "📝 リアクションで自動3行要約" })
      .setTimestamp();

    if (summary.keyPoints.length > 0) {
      embed.addFields({
        name: "💡 重要ポイント",
        value: summary.keyPoints.map((p) => `• ${p}`).join("\n"),
      });
    }
    await msg.reply({ embeds: [embed] });
    return true;
  } catch (err) {
    const errEmbed = new EmbedBuilder()
      .setColor(0xf59e0b)
      .setTitle("📝 リンク要約エラー")
      .setDescription(
        `ページの取得または要約に失敗しました: ${err instanceof Error ? err.message : String(err)}\n**安全チェック**: ${safety.label}`,
      );
    await msg.reply({ embeds: [errEmbed] });
    return true;
  }
}
