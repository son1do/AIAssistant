import zlib from "node:zlib";
import type { GuildPetSeason, GuildPetState } from "../../../state/types.js";

export const LOGICAL_W = 128;
export const LOGICAL_H = 72;
export const SCALE = 4;
export const GIF_SCALE = 3;
export const PET_IMAGE_WIDTH = LOGICAL_W * SCALE; // 512
export const PET_IMAGE_HEIGHT = LOGICAL_H * SCALE; // 288
export const PET_GIF_WIDTH = LOGICAL_W * GIF_SCALE; // 384
export const PET_GIF_HEIGHT = LOGICAL_H * GIF_SCALE; // 216

export type PetMood = "ecstatic" | "normal" | "hungry" | "sulky" | "dirty";
export type PetTimeOfDay = "morning" | "day" | "evening" | "night";
export type PetEffectKind =
  | "feed"
  | "play"
  | "clean"
  | "evolve"
  | "celebrate"
  | undefined;

export type RGBA = readonly [number, number, number, number];

export class PixelCanvas {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
  }

  setPixel(x: number, y: number, color: RGBA): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    const [r, g, b, a] = color;
    if (a === 0) return;
    const offset = (iy * this.width + ix) * 4;
    if (a === 255) {
      this.data[offset] = r;
      this.data[offset + 1] = g;
      this.data[offset + 2] = b;
      this.data[offset + 3] = 255;
      return;
    }
    const alpha = a / 255;
    const inv = 1 - alpha;
    this.data[offset] = Math.round(r * alpha + this.data[offset] * inv);
    this.data[offset + 1] = Math.round(g * alpha + this.data[offset + 1] * inv);
    this.data[offset + 2] = Math.round(b * alpha + this.data[offset + 2] * inv);
    this.data[offset + 3] = 255;
  }

  fillRect(x: number, y: number, w: number, h: number, color: RGBA): void {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.setPixel(x + dx, y + dy, color);
      }
    }
  }

  drawSprite(
    ox: number,
    oy: number,
    grid: string[],
    palette: Record<string, RGBA>,
    pixelSize = 1,
  ): void {
    for (let row = 0; row < grid.length; row++) {
      const line = grid[row];
      for (let col = 0; col < line.length; col++) {
        const ch = line[col];
        if (ch === "." || ch === " ") continue;
        const color = palette[ch];
        if (!color) continue;
        this.fillRect(
          ox + col * pixelSize,
          oy + row * pixelSize,
          pixelSize,
          pixelSize,
          color,
        );
      }
    }
  }

  toUpscaledPng(scale: number): Buffer {
    const outW = this.width * scale;
    const outH = this.height * scale;
    const raw = Buffer.alloc((outW * 4 + 1) * outH);

    for (let y = 0; y < outH; y++) {
      const srcY = Math.floor(y / scale);
      const rowStart = y * (outW * 4 + 1);
      raw[rowStart] = 0;
      for (let x = 0; x < outW; x++) {
        const srcX = Math.floor(x / scale);
        const srcOff = (srcY * this.width + srcX) * 4;
        const dstOff = rowStart + 1 + x * 4;
        raw[dstOff] = this.data[srcOff];
        raw[dstOff + 1] = this.data[srcOff + 1];
        raw[dstOff + 2] = this.data[srcOff + 2];
        raw[dstOff + 3] = this.data[srcOff + 3];
      }
    }

    return encodePng(outW, outH, raw);
  }

  toUpscaledRgba(scale: number): Uint8Array {
    const outW = this.width * scale;
    const outH = this.height * scale;
    const out = new Uint8Array(outW * outH * 4);
    for (let y = 0; y < outH; y++) {
      const srcY = Math.floor(y / scale);
      for (let x = 0; x < outW; x++) {
        const srcX = Math.floor(x / scale);
        const srcOff = (srcY * this.width + srcX) * 4;
        const dstOff = (y * outW + x) * 4;
        out[dstOff] = this.data[srcOff];
        out[dstOff + 1] = this.data[srcOff + 1];
        out[dstOff + 2] = this.data[srcOff + 2];
        out[dstOff + 3] = this.data[srcOff + 3];
      }
    }
    return out;
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodePng(width: number, height: number, rawScanlines: Buffer): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(rawScanlines, { level: 6 });
  return Buffer.concat([
    sig,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function resolvePetMood(pet: GuildPetState): PetMood {
  if (pet.hunger < 25) return "hungry";
  if (pet.cleanliness < 25) return "dirty";
  if (pet.happiness < 25) return "sulky";
  if (pet.hunger >= 80 && pet.happiness >= 80 && pet.cleanliness >= 80) {
    return "ecstatic";
  }
  return "normal";
}

export function resolvePetTimeOfDay(now: Date = new Date()): PetTimeOfDay {
  const hour = now.getHours();
  if (hour >= 5 && hour <= 10) return "morning";
  if (hour >= 11 && hour <= 15) return "day";
  if (hour >= 16 && hour <= 18) return "evening";
  return "night";
}

export function isPetSleepingTime(now: Date = new Date()): boolean {
  const hour = now.getHours();
  return hour >= 23 || hour < 5;
}

export function resolveEffectiveSeason(
  setting: GuildPetSeason | undefined,
  now: Date = new Date(),
): Exclude<GuildPetSeason, "auto"> {
  if (setting && setting !== "auto") return setting;
  const month = now.getMonth() + 1;
  if (month === 3 || month === 4) return "sakura";
  if (month === 6) return "rain";
  if (month === 10) return "halloween";
  if (month === 11) return "autumn";
  if (month === 12) return "christmas";
  if (month === 1 || month === 2) return "snow";
  return "none";
}

export function resolveStageFromLevel(level: number): number {
  if (level >= 15) return 3;
  if (level >= 7) return 2;
  if (level >= 3) return 1;
  return 0;
}

