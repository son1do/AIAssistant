import type { Attachment } from "discord.js";
import type { AttachmentInput } from "./gemini.js";

const DISCORD_MAX_LENGTH = 2000;
const MAX_INLINE_BYTES = 20 * 1024 * 1024; // 20MB (画像 / PDF)
const MAX_TEXT_BYTES = 200 * 1024; // 200KB (テキスト / コード)

const SUPPORTED_INLINE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const EXTENSION_TO_INLINE_TYPE: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
};

const SUPPORTED_TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".xml",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".env",
  ".log",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".less",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".py",
  ".java",
  ".c",
  ".cpp",
  ".cc",
  ".h",
  ".hpp",
  ".cs",
  ".go",
  ".rs",
  ".rb",
  ".php",
  ".swift",
  ".kt",
  ".kts",
  ".scala",
  ".lua",
  ".r",
  ".sh",
  ".bash",
  ".zsh",
  ".ps1",
  ".bat",
  ".cmd",
  ".sql",
  ".graphql",
  ".vue",
  ".svelte",
  ".dockerfile",
]);

/**
 * Discordの2000文字制限に合わせてメッセージを自然な位置で分割する
 */
export function splitMessage(text: string, maxLength = DISCORD_MAX_LENGTH): string[] {
  if (text.length <= maxLength) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > maxLength) {
    let splitIndex = remaining.lastIndexOf("\n", maxLength);
    if (splitIndex <= 0 || splitIndex < maxLength * 0.5) {
      splitIndex = remaining.lastIndexOf(" ", maxLength);
    }
    if (splitIndex <= 0) {
      splitIndex = maxLength;
    }

    chunks.push(remaining.slice(0, splitIndex).trimEnd());
    remaining = remaining.slice(splitIndex).trimStart();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}

function getExtension(filename: string): string {
  const lower = filename.toLowerCase();
  const dotIndex = lower.lastIndexOf(".");
  return dotIndex >= 0 ? lower.slice(dotIndex) : "";
}

/**
 * Discordの添付ファイルから対応ファイル（画像 / PDF / テキスト / コード）を取得する
 */
export async function extractAttachments(
  attachments: Iterable<Attachment>,
): Promise<AttachmentInput[]> {
  const results: AttachmentInput[] = [];

  for (const attachment of attachments) {
    const name = attachment.name || "attachment";
    const ext = getExtension(name);
    const contentType = attachment.contentType?.split(";")[0]?.trim().toLowerCase();

    // 1. 画像・PDF（バイナリとしてネイティブ送信）
    const inlineMimeType =
      (contentType && SUPPORTED_INLINE_TYPES.has(contentType) ? contentType : undefined) ??
      EXTENSION_TO_INLINE_TYPE[ext];

    if (inlineMimeType) {
      if (attachment.size > MAX_INLINE_BYTES) {
        console.warn(`[Attachment] サイズ上限超過のためスキップ: ${name} (${attachment.size} bytes)`);
        continue;
      }

      const res = await fetch(attachment.url);
      if (!res.ok) continue;

      const arrayBuffer = await res.arrayBuffer();
      results.push({
        kind: "inline",
        name,
        mimeType: inlineMimeType,
        base64Data: Buffer.from(arrayBuffer).toString("base64"),
      });
      continue;
    }

    // 2. テキスト・ソースコード（UTF-8文字列として読み込み）
    const isTextMime =
      contentType?.startsWith("text/") ||
      contentType === "application/json" ||
      contentType === "application/xml" ||
      contentType === "application/javascript";

    if (isTextMime || SUPPORTED_TEXT_EXTENSIONS.has(ext)) {
      if (attachment.size > MAX_TEXT_BYTES) {
        console.warn(`[Attachment] テキストサイズ上限超過のためスキップ: ${name} (${attachment.size} bytes)`);
        continue;
      }

      const res = await fetch(attachment.url);
      if (!res.ok) continue;

      const text = await res.text();
      results.push({
        kind: "text",
        name,
        content: text,
      });
    }
  }

  return results;
}
