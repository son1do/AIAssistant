import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { GoogleGenAI } from "@google/genai";
import ffmpegPath from "ffmpeg-static";
import { config } from "../config.js";

const execFileAsync = promisify(execFile);

export type EmojiStudioKind = "emoji" | "sticker";

export interface EmojiProcessOptions {
  kind: EmojiStudioKind;
  removeWhiteBg?: boolean;
  roundCrop?: boolean;
}

export interface EmojiProcessResult {
  buffer: Buffer;
  width: number;
  height: number;
  sizeKb: number;
}

const DISCORD_EMOJI_MAX_BYTES = 256 * 1024;
const DISCORD_STICKER_MAX_BYTES = 512 * 1024;

export function sanitizeEmojiName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  if (cleaned.length >= 2) return cleaned;
  return `emoji_${Date.now().toString(36).slice(-4)}`;
}

export function readPngDimensions(
  buf: Buffer,
): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    return null;
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function resolveFfmpegBin(): string {
  if (typeof ffmpegPath === "string" && ffmpegPath && fs.existsSync(ffmpegPath)) {
    return ffmpegPath;
  }
  return process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
}

export async function processImageToDiscordAsset(
  inputBuffer: Buffer,
  options: EmojiProcessOptions,
): Promise<EmojiProcessResult> {
  const size = options.kind === "sticker" ? 320 : 128;
  const maxBytes =
    options.kind === "sticker"
      ? DISCORD_STICKER_MAX_BYTES
      : DISCORD_EMOJI_MAX_BYTES;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aiassistant-emoji-"));
  const inFile = path.join(tmpDir, "input.img");
  const outFile = path.join(tmpDir, "output.png");

  try {
    fs.writeFileSync(inFile, inputBuffer);
    const filters: string[] = ["format=rgba"];
    if (options.removeWhiteBg) {
      filters.push("colorkey=0xffffff:0.18:0.08");
    }
    filters.push(
      `scale=${size}:${size}:force_original_aspect_ratio=decrease:flags=lanczos`,
    );
    filters.push(
      `pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
    );
    if (options.roundCrop) {
      const r = size / 2;
      filters.push(
        `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(pow(X-${r},2)+pow(Y-${r},2),pow(${r},2)),alpha(X,Y),0)'`,
      );
    }

    const bin = resolveFfmpegBin();
    await execFileAsync(
      bin,
      [
        "-y",
        "-i",
        inFile,
        "-vf",
        filters.join(","),
        "-frames:v",
        "1",
        "-compression_level",
        "9",
        outFile,
      ],
      { timeout: 30_000, windowsHide: true },
    );

    const outBuf = fs.readFileSync(outFile);
    if (outBuf.length > maxBytes) {
      throw new Error(
        `出力サイズが Discord 上限を超えています (${Math.round(outBuf.length / 1024)} KB > ${Math.round(maxBytes / 1024)} KB)`,
      );
    }
    const dims = readPngDimensions(outBuf) ?? { width: size, height: size };
    return {
      buffer: outBuf,
      width: dims.width,
      height: dims.height,
      sizeKb: Math.max(1, Math.round((outBuf.length / 1024) * 10) / 10),
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function generateEmojiArtWithGemini(
  prompt: string,
): Promise<Buffer> {
  if (!config.geminiApiKey) {
    throw new Error("GEMINI_API_KEY が設定されていません");
  }
  const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
  const styledPrompt = [
    "Create a single cute, expressive Discord custom emoji icon illustration.",
    "Centered subject, clean bold outlines, vivid colors, solid pure white background (#FFFFFF) with no text or watermark, easy to recognize at 128x128 size.",
    `Subject: ${prompt.trim()}`,
  ].join(" ");

  const models = [
    "gemini-2.5-flash-image-preview",
    "gemini-2.0-flash-preview-image-generation",
  ];
  let lastError: unknown = null;

  for (const model of models) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: styledPrompt,
        config: {
          responseModalities: ["IMAGE", "TEXT"],
        },
      });
      const parts = res.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        const inline = part.inlineData;
        if (inline?.data && inline.mimeType?.startsWith("image/")) {
          return Buffer.from(inline.data, "base64");
        }
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(
    `AI 絵文字画像の生成に失敗しました: ${lastError instanceof Error ? lastError.message : "画像データが空でした"}`,
  );
}
