import type { Attachment } from "discord.js";
import type { ImageInput } from "./gemini.js";

const DISCORD_MAX_LENGTH = 2000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
const SUPPORTED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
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

/**
 * Discordの添付ファイルから対応画像のみを取得しBase64化する
 */
export async function extractImages(
  attachments: Iterable<Attachment>,
): Promise<ImageInput[]> {
  const images: ImageInput[] = [];

  for (const attachment of attachments) {
    const contentType = attachment.contentType?.split(";")[0]?.trim().toLowerCase();
    if (!contentType || !SUPPORTED_IMAGE_TYPES.has(contentType)) {
      continue;
    }
    if (attachment.size > MAX_IMAGE_BYTES) {
      continue;
    }

    const res = await fetch(attachment.url);
    if (!res.ok) {
      continue;
    }

    const arrayBuffer = await res.arrayBuffer();
    images.push({
      mimeType: contentType,
      base64Data: Buffer.from(arrayBuffer).toString("base64"),
    });
  }

  return images;
}
