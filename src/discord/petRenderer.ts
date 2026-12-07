import zlib from "node:zlib";
import type {
  GuildPetAccessory,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetEvolutionRoute,
  GuildPetFrame,
  GuildPetHomecomingVisit,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
  GuildPetState,
  GuildPetWeatherCondition,
} from "../state/types.js";
import { encodeAnimatedGif, type GifFrameInput } from "./gifEncoder.js";

const LOGICAL_W = 128;
const LOGICAL_H = 72;
const SCALE = 4;
const GIF_SCALE = 3;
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

type RGBA = readonly [number, number, number, number];

class PixelCanvas {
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

function encodePng(width: number, height: number, rawScanlines: Buffer): Buffer {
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

function resolveStageFromLevel(level: number): number {
  if (level >= 15) return 3;
  if (level >= 7) return 2;
  if (level >= 3) return 1;
  return 0;
}

interface SpeciesColors {
  main: RGBA;
  sub: RGBA;
  accent: RGBA;
  dark: RGBA;
  cheek: RGBA;
}

const SPECIES_COLORS: Record<GuildPetSpecies, SpeciesColors> = {
  cat: {
    main: [248, 184, 112, 255],
    sub: [255, 240, 218, 255],
    accent: [216, 122, 58, 255],
    dark: [52, 36, 28, 255],
    cheek: [255, 148, 168, 255],
  },
  dog: {
    main: [222, 164, 102, 255],
    sub: [255, 244, 224, 255],
    accent: [152, 92, 48, 255],
    dark: [48, 34, 24, 255],
    cheek: [255, 146, 156, 255],
  },
  dragon: {
    main: [94, 198, 138, 255],
    sub: [246, 232, 156, 255],
    accent: [232, 92, 74, 255],
    dark: [32, 56, 44, 255],
    cheek: [255, 152, 142, 255],
  },
  slime: {
    main: [96, 196, 252, 255],
    sub: [212, 244, 255, 255],
    accent: [252, 212, 72, 255],
    dark: [34, 68, 104, 255],
    cheek: [255, 148, 192, 255],
  },
  penguin: {
    main: [64, 92, 142, 255],
    sub: [248, 250, 255, 255],
    accent: [252, 174, 58, 255],
    dark: [28, 38, 62, 255],
    cheek: [255, 154, 174, 255],
  },
  rabbit: {
    main: [252, 236, 244, 255],
    sub: [255, 255, 255, 255],
    accent: [252, 162, 192, 255],
    dark: [78, 52, 68, 255],
    cheek: [255, 136, 176, 255],
  },
  fox: {
    main: [242, 128, 54, 255],
    sub: [255, 244, 228, 255],
    accent: [168, 52, 34, 255],
    dark: [54, 30, 22, 255],
    cheek: [255, 156, 148, 255],
  },
  panda: {
    main: [248, 248, 250, 255],
    sub: [234, 246, 234, 255],
    accent: [44, 48, 56, 255],
    dark: [26, 28, 34, 255],
    cheek: [255, 148, 168, 255],
  },
  owl: {
    main: [164, 126, 94, 255],
    sub: [244, 230, 206, 255],
    accent: [242, 178, 56, 255],
    dark: [48, 36, 26, 255],
    cheek: [255, 162, 156, 255],
  },
  robot: {
    main: [152, 186, 218, 255],
    sub: [226, 240, 252, 255],
    accent: [72, 234, 212, 255],
    dark: [34, 46, 66, 255],
    cheek: [255, 134, 198, 255],
  },
};

// レア色違い（シャイニー）専用パレット
const SHINY_COLORS: Record<GuildPetSpecies, SpeciesColors> = {
  cat: {
    main: [255, 204, 224, 255], // サクラネコ
    sub: [255, 248, 252, 255],
    accent: [255, 126, 178, 255],
    dark: [74, 38, 58, 255],
    cheek: [255, 112, 162, 255],
  },
  dog: {
    main: [246, 244, 252, 255], // 白銀イヌ
    sub: [214, 234, 255, 255],
    accent: [128, 178, 255, 255],
    dark: [36, 46, 72, 255],
    cheek: [255, 154, 186, 255],
  },
  dragon: {
    main: [148, 112, 244, 255], // アメジストドラゴン
    sub: [255, 234, 146, 255],
    accent: [255, 192, 64, 255],
    dark: [46, 28, 78, 255],
    cheek: [255, 148, 198, 255],
  },
  slime: {
    main: [255, 142, 196, 255], // ピーチスライム
    sub: [255, 228, 242, 255],
    accent: [118, 238, 255, 255],
    dark: [86, 36, 68, 255],
    cheek: [255, 96, 158, 255],
  },
  penguin: {
    main: [76, 178, 196, 255], // アイスミントペンギン
    sub: [246, 255, 255, 255],
    accent: [255, 206, 74, 255],
    dark: [26, 62, 74, 255],
    cheek: [255, 148, 182, 255],
  },
  rabbit: {
    main: [188, 212, 255, 255], // スターライトウサギ
    sub: [248, 252, 255, 255],
    accent: [255, 216, 86, 255],
    dark: [42, 54, 92, 255],
    cheek: [255, 148, 196, 255],
  },
  fox: {
    main: [248, 244, 255, 255], // 白狐
    sub: [255, 228, 236, 255],
    accent: [242, 78, 96, 255],
    dark: [68, 32, 46, 255],
    cheek: [255, 134, 158, 255],
  },
  panda: {
    main: [255, 242, 218, 255], // ゴールデンパンダ
    sub: [255, 250, 236, 255],
    accent: [164, 98, 52, 255],
    dark: [68, 42, 24, 255],
    cheek: [255, 144, 162, 255],
  },
  owl: {
    main: [236, 242, 252, 255], // シロフクロウ
    sub: [255, 255, 255, 255],
    accent: [112, 202, 255, 255],
    dark: [42, 54, 78, 255],
    cheek: [255, 158, 184, 255],
  },
  robot: {
    main: [255, 206, 86, 255], // ゴールドロボ
    sub: [255, 244, 196, 255],
    accent: [255, 92, 134, 255],
    dark: [68, 46, 24, 255],
    cheek: [255, 128, 168, 255],
  },
};

const CUSTOM_COLOR_PALETTES: Record<
  Exclude<GuildPetColorVariant, "default">,
  SpeciesColors
> = {
  sakura: {
    main: [255, 186, 212, 255],
    sub: [255, 244, 249, 255],
    accent: [242, 108, 158, 255],
    dark: [78, 38, 56, 255],
    cheek: [255, 118, 168, 255],
  },
  mint: {
    main: [126, 224, 196, 255],
    sub: [236, 255, 248, 255],
    accent: [122, 78, 54, 255],
    dark: [36, 62, 54, 255],
    cheek: [255, 154, 182, 255],
  },
  midnight: {
    main: [58, 72, 124, 255],
    sub: [208, 220, 252, 255],
    accent: [248, 206, 82, 255],
    dark: [22, 26, 48, 255],
    cheek: [255, 136, 186, 255],
  },
  lemon: {
    main: [255, 228, 98, 255],
    sub: [255, 252, 228, 255],
    accent: [246, 154, 48, 255],
    dark: [76, 56, 24, 255],
    cheek: [255, 148, 152, 255],
  },
  lavender: {
    main: [192, 162, 246, 255],
    sub: [246, 240, 255, 255],
    accent: [132, 86, 216, 255],
    dark: [52, 36, 82, 255],
    cheek: [255, 148, 198, 255],
  },
  crimson: {
    main: [228, 76, 86, 255],
    sub: [255, 232, 228, 255],
    accent: [255, 198, 68, 255],
    dark: [68, 24, 28, 255],
    cheek: [255, 158, 168, 255],
  },
  snow: {
    main: [244, 248, 254, 255],
    sub: [255, 255, 255, 255],
    accent: [132, 196, 248, 255],
    dark: [54, 68, 92, 255],
    cheek: [255, 156, 184, 255],
  },
};

const EGG_SPRITE = [
  "......kkkk......",
  "....kkMMMMkk....",
  "...kMMAAAAAMk...",
  "..kMMAAAAAAMMk..",
  "..kMMMMMMMMMMk..",
  ".kMMMSSSSSSMMMk.",
  ".kMMSSSSSSSSMMk.",
  ".kMMMMAAAAMMMMk.",
  ".kMMAAAMMMAAAMk.",
  ".kMMMMMMMMMMMMk.",
  ".kMMMMMMMMMMMMk.",
  "..kMMMMMMMMMMk..",
  "..kMMSSSSSSMMk..",
  "...kMMMMMMMMk...",
  "....kkMMMMkk....",
  "......kkkk......",
];

const BABY_SPRITES: Record<GuildPetSpecies, string[]> = {
  cat: [
    "................",
    "...kk......kk...",
    "..kMMk....kMMk..",
    "..kMAk....kAMk..",
    "..kMMkkkkkkMMk..",
    ".kMMMMMMMMMMMMk.",
    ".kMMMMMMMMMMMMk.",
    ".kMM11MMMM22MMk.",
    ".kMC11MMMM22CMk.",
    ".kMMMMMkkMMMMMk.",
    "..kMMSSSSSSMMk..",
    "..kMMSSSSSSMMk..",
    "...kMMMMMMMMk...",
    "...kMMk..kMMk...",
    "....kk....kk....",
    "................",
  ],
  dog: [
    "................",
    "................",
    "..kkk......kkk..",
    ".kAAk.kkkk.kAAk.",
    ".kAAkkMMMMkkAAk.",
    ".kAAkMMMMMMkAAk.",
    ".kAAkM11M22kAAk.",
    "..kkMC11M22Ckk..",
    "...kMMSSkSSMMk..",
    "...kMMSSSSSMMk..",
    "...kMMMMMMMMMk..",
    "...kMMSSSSSMMk..",
    "....kMMMMMMMk...",
    "....kMMk.kMMk...",
    ".....kk...kk....",
    "................",
  ],
  dragon: [
    "................",
    "....kA....Ak....",
    "...kAAk..kAAk...",
    "....kMkkkkMk....",
    "...kMMMMMMMMk...",
    "..kMMMMMMMMMMk..",
    ".kAkMM11M22MkAk.",
    ".kAAkC11M22CkAAk",
    "..kkMMMkkMMMkk..",
    "...kMMSSSSMMk...",
    "...kMMSSSSMMk...",
    "..kMkMMMMMMkMk..",
    "...kMMMMMMMMk...",
    "...kMMk..kMMk...",
    "....kk....kk....",
    "................",
  ],
  slime: [
    "................",
    "................",
    "................",
    "......kkkk......",
    "....kkMMMMkk....",
    "...kMMSSSSMMk...",
    "..kMMSSMMMMMMk..",
    ".kMMMMMMMMMMMMk.",
    ".kMMM11MM22MMMk.",
    ".kMMC11MM22CMMk.",
    ".kMMMMMkkMMMMMk.",
    ".kMMMMMMMMMMMMk.",
    "..kMMMMMMMMMMk..",
    "...kkkkkkkkkk...",
    "................",
    "................",
  ],
  penguin: [
    "................",
    ".....kkkkkk.....",
    "...kkMMMMMMkk...",
    "..kMMMMMMMMMMk..",
    "..kMMSSSSSSMMk..",
    ".kMMSS11SS22MMk.",
    ".kMMSC11AA22CMk.",
    ".kMMSSSAASSSMMk.",
    ".kMkMSSSSSSMkMk.",
    ".kMkMSSSSSSMkMk.",
    "..kMMSSSSSSMMk..",
    "..kMMMMMMMMMMk..",
    "...kMMMMMMMMk...",
    "...kAAk..kAAk...",
    "....kk....kk....",
    "................",
  ],
  rabbit: [
    "....kk....kk....",
    "...kMAk..kAMk...",
    "...kMAk..kAMk...",
    "...kMMk..kMMk...",
    "...kMMkkkkMMk...",
    "..kMMMMMMMMMMk..",
    "..kMM11MM22MMk..",
    "..kMC11AA22CMk..",
    "..kMMMMMMMMMMk..",
    "...kMMSSSSMMk...",
    "...kMMSSSSMMk...",
    "...kMMMMMMMMk...",
    "...kMMk..kMMk...",
    "....kk....kk....",
    "................",
    "................",
  ],
  fox: [
    "................",
    "..kk........kk..",
    ".kAAk......kAAk.",
    ".kAMkk....kkMAk.",
    "..kMMMkkkkMMMk..",
    ".kMMMMMMMMMMMMk.",
    ".kMM11MMMM22MMk.",
    ".kMC11MkkM22CMk.",
    "..kMMSSSSSSMMk..",
    "...kMMSSSSMMk...",
    "..kMkMMMMMMkSk..",
    "...kMMMMMMkSSk..",
    "...kAAk..kAAk...",
    "....kk....kk....",
    "................",
    "................",
  ],
  panda: [
    "................",
    "..kkk......kkk..",
    ".kAAAk....kAAAk.",
    ".kAAAkkkkkkAAAk.",
    "..kMMMMMMMMMMk..",
    ".kMMAA1MM2AAMMk.",
    ".kMCAA1kk2AACMk.",
    ".kMMMMMMMMMMMMk.",
    "..kAAAMMMMAAAk..",
    "..kAAMSSSSMAAk..",
    "...kMMSSSSMMk...",
    "...kAAk..kAAk...",
    "....kk....kk....",
    "................",
    "................",
    "................",
  ],
  owl: [
    "................",
    "...kk......kk...",
    "..kMMkkkkkkMMk..",
    ".kMMMMMMMMMMMMk.",
    ".kMMSS1MM2SSMMk.",
    ".kMMSC1AA2CSMMk.",
    ".kMMSSSAASSSMMk.",
    ".kMkMMSSSSMMkMk.",
    ".kMkMMSSSSMMkMk.",
    "..kMMMSSSSMMMk..",
    "...kMMMMMMMMk...",
    "...kAAk..kAAk...",
    "....kk....kk....",
    "................",
    "................",
    "................",
  ],
  robot: [
    ".......kA.......",
    ".......kk.......",
    "....kkkkkkkk....",
    "...kMMMMMMMMk...",
    "..kMMSSSSSSMMk..",
    "..kMS11SS22SMk..",
    "..kMC11SS22CMk..",
    "..kMMSSkkSSMMk..",
    "...kMMMMMMMMk...",
    "..kAkMMAAAMkAk..",
    "..kAkMMMMMMkAk..",
    "...kMMMMMMMMk...",
    "...kMMk..kMMk...",
    "....kk....kk....",
    "................",
    "................",
  ],
};

const YOUNG_SPRITES: Record<GuildPetSpecies, string[]> = {
  cat: [
    "..kk........kk..",
    ".kMMk......kMMk.",
    ".kMAkk....kkAMk.",
    ".kMMMMkkkkMMMMk.",
    ".kMMAAAMMMAAAMk.",
    ".kMMMMMMMMMMMMk.",
    ".kMM11MMMM22MMk.",
    ".kMC11MkkM22CMk.",
    ".kMMMMSSSSMMMMk.",
    "..kMMSSSSSSMMk..",
    ".kMkMSSSSSSMkMk.",
    "..kMMMMMMMMMMk..",
    "..kMMkMMMMkMMk..",
    "..kMMk....kMMk..",
    "...kk......kk...",
    "................",
  ],
  dog: [
    "..kk........kk..",
    ".kAAk......kAAk.",
    ".kAMk.kkkk.kMAk.",
    ".kAMkkMMMMkkMAk.",
    "..kMMMMMMMMMMk..",
    ".kMM11MMMM22MMk.",
    ".kMC11MkkM22CMk.",
    ".kMMMMSSSSMMMMk.",
    "..kMMSSSSSSMMk..",
    "..kMMMMMMMMMMk..",
    ".kMkMSSSSSSMkMk.",
    "..kMMMMMMMMMMk..",
    "..kMMk....kMMk..",
    "..kSSk....kSSk..",
    "...kk......kk...",
    "................",
  ],
  dragon: [
    "...kA......Ak...",
    "..kAAk....kAAk..",
    "...kMMkkkkMMk...",
    "..kMMMMMMMMMMk..",
    ".kAAkMMMMMMkAAk.",
    "kAAkMM11M22MkAAk",
    "kAAkMC11M22CkAAk",
    ".kkMMMkkkkMMMkk.",
    "..kMMMSSSSMMMk..",
    ".kMkMMSSSSMMkMk.",
    "..kMMMSSSSMMMk..",
    "..kMMMMMMMMMMk..",
    "..kMMk....kMMk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
  ],
  slime: [
    "....kAk..kAk....",
    "....kAAkkAAk....",
    "....kAAAAAAk....",
    ".....kkkkkk.....",
    "...kkMMMMMMkk...",
    "..kMMSSMMMMMMk..",
    ".kMMSSMMMMMMMMk.",
    ".kMMM11MM22MMMk.",
    ".kMMC11MM22CMMk.",
    ".kMMMMMkkMMMMMk.",
    ".kMMMMMMMMMMMMk.",
    ".kMMMMMMMMMMMMk.",
    "..kMMMMMMMMMMk..",
    "...kkkkkkkkkk...",
    "................",
    "................",
  ],
  penguin: [
    "....kkkkkkkk....",
    "..kkMMMMMMMMkk..",
    ".kMMMMMMMMMMMMk.",
    ".kMMSSSSSSSSMMk.",
    ".kMMS11SS22SMMk.",
    ".kMMC11AA22CMMk.",
    ".kMMSSSAASSSMMk.",
    "kMMkMSSSSSSMkMMk",
    "kMMkMSSSSSSMkMMk",
    ".kkMMSSSSSSMMkk.",
    "..kMMSSSSSSMMk..",
    "..kMMMMMMMMMMk..",
    "..kAAk....kAAk..",
    ".kAAAk....kAAAk.",
    "..kkk......kkk..",
    "................",
  ],
  rabbit: [
    "...kk......kk...",
    "..kMAk....kAMk..",
    "..kMAk....kAMk..",
    "..kMMk....kMMk..",
    "..kMMkkkkkkMMk..",
    ".kMMMMMMMMMMMMk.",
    ".kMM11MMMM22MMk.",
    ".kMC11MAMM22CMk.",
    ".kMMMMMMMMMMMMk.",
    "..kMMSSSSSSMMk..",
    ".kMkMSSSSSSMkMk.",
    "..kMMMMMMMMMMk..",
    "..kMMk....kMMk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
  ],
  fox: [
    ".kk..........kk.",
    ".kAAk......kAAk.",
    ".kAMMkk..kkMMAk.",
    ".kMMMMMkkMMMMMk.",
    ".kMMMMMMMMMMMMk.",
    ".kMM11MMMM22MMk.",
    ".kMC11MkkM22CMk.",
    ".kMMMSSSSSSMMMk.",
    "..kMMSSSSSSMMk..",
    ".kMkMSSSSSSMkSk.",
    "..kMMMMMMMMkSSk.",
    "..kAAkMMMMkSSk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
    "................",
  ],
  panda: [
    ".kkk........kkk.",
    "kAAAk......kAAAk",
    "kAAAkkkkkkkkAAAk",
    ".kMMMMMMMMMMMMk.",
    ".kMMAA1MM2AAMMk.",
    ".kMCAA1kk2AACMk.",
    ".kMMMMMMMMMMMMk.",
    ".kAAAAMMMMAAAAk.",
    "kAAkMMSSSSMMkAAk",
    ".kkMMMSSSSMMMkk.",
    "..kMMMMMMMMMMk..",
    "..kAAk....kAAk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
    "................",
  ],
  owl: [
    "..kk........kk..",
    ".kAAk.kkkk.kAAk.",
    ".kMMkkMMMMkkMMk.",
    ".kMMMMMMMMMMMMk.",
    ".kMMSS1MM2SSMMk.",
    ".kMMSC1AA2CSMMk.",
    ".kMMSSSAASSSMMk.",
    "kMMkMMSSSSMMkMMk",
    "kMMkMMSSSSMMkMMk",
    ".kkMMMSSSSMMMkk.",
    "..kMMMMMMMMMMk..",
    "..kAAk....kAAk..",
    ".kAAAk....kAAAk.",
    "..kkk......kkk..",
    "................",
    "................",
  ],
  robot: [
    "....kA....Ak....",
    "....kk....kk....",
    "...kkkkkkkkkk...",
    "..kMMMMMMMMMMk..",
    ".kMMSSSSSSSSMMk.",
    ".kMS11SSSS22SMk.",
    ".kMC11SSSS22CMk.",
    ".kMMSSkkkkSSMMk.",
    "..kMMMMMMMMMMk..",
    "kAAkMMAAAAMMkAAk",
    "kAAkMMMMMMMMkAAk",
    ".kkMMMMMMMMMMkk.",
    "..kMMk....kMMk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
  ],
};

const MASTER_SPRITES: Record<GuildPetSpecies, string[]> = {
  cat: [
    "....kGk..kGk....",
    "...kGGGGGGGGk...",
    "..kAAkkkkkkAAk..",
    ".kAAAAMMMMAAAAk.",
    ".kAAAMMMMMMAAAk.",
    ".kAAM11MM22MAAk.",
    ".kAAC11kk22CAAk.",
    ".kAAAMSSSSMAAAk.",
    "..kAAASSSSAAAk..",
    "..kMMSSSSSSMMk..",
    ".kMkMMMMMMMMkMk.",
    "..kMMMMMMMMMMk..",
    "..kMMk....kMMk..",
    "..kGGk....kGGk..",
    "...kk......kk...",
    "................",
  ],
  dog: [
    "..kGk.kGGk.kGk..",
    "..kSSkkkkkkSSk..",
    ".kSSSMMMMMMSSSk.",
    ".kSSMMMMMMMMSSk.",
    ".kSSM11MM22MSSk.",
    ".kSSC11kk22CSSk.",
    ".kSSMMSSSSMMSSk.",
    "..kSSSSSSSSSSk..",
    ".kGkMMMMMMMMkGk.",
    ".kMkMSSSSSSMkMk.",
    "..kMMMMMMMMMMk..",
    "..kMMk....kMMk..",
    "..kSSk....kSSk..",
    "..kGGk....kGGk..",
    "...kk......kk...",
    "................",
  ],
  dragon: [
    "..kGk......kGk..",
    ".kAGAk....kAGAk.",
    "kAAkMMkkkkMMkAAk",
    "kAGkMMMMMMMMkGAk",
    "kAAkMM11M22MkAAk",
    "kAGkMC11M22CkGAk",
    ".kkMMMkkkkMMMkk.",
    "..kMMMSSSSMMMk..",
    ".kGkMMGGGGMMkGk.",
    ".kMkMMSSSSMMkMk.",
    "..kMMMMMMMMMMk..",
    "..kMMk....kMMk..",
    "..kGGk....kGGk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
  ],
  slime: [
    "...kGk.kGk.kGk..",
    "...kGGGGGGGGGk..",
    "...kGAGAGAGAGk..",
    "....kkkkkkkkk...",
    "..kkGGGGGGGGkk..",
    ".kGGSSGGGGGGGGk.",
    ".kGGSSGGGGGGGGk.",
    ".kGGG11GG22GGGk.",
    ".kGGC11GG22CGGk.",
    ".kGGGGGkkGGGGGk.",
    ".kGGGGGGGGGGGGk.",
    ".kGGGGGGGGGGGGk.",
    "..kGGGGGGGGGGk..",
    "...kkkkkkkkkk...",
    "................",
    "................",
  ],
  penguin: [
    "....kGk..kGk....",
    "....kGGGGGGk....",
    "..kkMMMMMMMMkk..",
    ".kMMMMMMMMMMMMk.",
    ".kMMSSSSSSSSMMk.",
    ".kMMS11SS22SMMk.",
    ".kMMC11AA22CMMk.",
    "kAAkMSSSSSSMkAAk",
    "kAGkMSSSSSSMkGAk",
    "kAAkMSSSSSSMkAAk",
    ".kkMMSSSSSSMMkk.",
    "..kMMMMMMMMMMk..",
    "..kGGk....kGGk..",
    ".kAAAk....kAAAk.",
    "..kkk......kkk..",
    "................",
  ],
  rabbit: [
    "..kGk..kk..kGk..",
    "..kMAk.GG.kAMk..",
    "..kMAkkGGkkAMk..",
    "..kMMkkkkkkMMk..",
    ".kMMMMMMMMMMMMk.",
    ".kMM11MMMM22MMk.",
    ".kMC11MAMM22CMk.",
    ".kMMGGGGGGGGMMk.",
    ".kGkMMSSSSMMkGk.",
    ".kMkMSSSSSSMkMk.",
    "..kMMMMMMMMMMk..",
    "..kGGk....kGGk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
    "................",
  ],
  fox: [
    ".kGk........kGk.",
    ".kAAk.kGGk.kAAk.",
    ".kAMMkkGGkkMMAk.",
    ".kMMMMMMMMMMMMk.",
    ".kMM11MMMM22MMk.",
    ".kMC11MkkM22CMk.",
    ".kMMMSSSSSSMMMk.",
    "kSSkMMSSSSMMkSSk",
    "kSGkMMGGGGMMkGSk",
    "kSSkMMMMMMMMkSSk",
    ".kkMMMMMMMMMMkk.",
    "..kGGk....kGGk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
    "................",
  ],
  panda: [
    "..kGk.kGGk.kGk..",
    "kAAAkkkkkkkkAAAk",
    ".kMMGGGGGGGGMMk.",
    ".kMMAA1MM2AAMMk.",
    ".kMCAA1kk2AACMk.",
    ".kMMMMMMMMMMMMk.",
    ".kAAAAMMMMAAAAk.",
    "kAAkMMGGGGMMkAAk",
    "kAGkMMSSSSMMkGAk",
    ".kkMMMSSSSMMMkk.",
    "..kMMMMMMMMMMk..",
    "..kGGk....kGGk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
    "................",
  ],
  owl: [
    "....kGk..kGk....",
    "..kAkGGGGGGkAk..",
    ".kMMkkkkkkkkMMk.",
    ".kMMMMMMMMMMMMk.",
    ".kMMSS1MM2SSMMk.",
    ".kMMSC1AA2CSMMk.",
    ".kMMSSSAASSSMMk.",
    "kGGkMMSSSSMMkGGk",
    "kMMkMMGGGGMMkMMk",
    "kGGkMMSSSSMMkGGk",
    ".kkMMMMMMMMMMkk.",
    "..kGGk....kGGk..",
    ".kAAAk....kAAAk.",
    "..kkk......kkk..",
    "................",
    "................",
  ],
  robot: [
    "...kGk.GG.kGk...",
    "...kGGGGGGGGk...",
    "..kkkkkkkkkkkk..",
    ".kMMMMMMMMMMMMk.",
    ".kMMSSSSSSSSMMk.",
    ".kMS11SSSS22SMk.",
    ".kMC11SSSS22CMk.",
    ".kMMSSGGGGSSMMk.",
    "kGGkMMMMMMMMkGGk",
    "kAAkMMAAAAMMkAAk",
    "kGGkMMMMMMMMkGGk",
    ".kkMMMMMMMMMMkk.",
    "..kGGk....kGGk..",
    "..kAAk....kAAk..",
    "...kk......kk...",
    "................",
  ],
};

function getSkyColors(timeOfDay: PetTimeOfDay, mood: PetMood): {
  top: RGBA;
  bottom: RGBA;
  celestial: RGBA;
  isNight: boolean;
} {
  if (timeOfDay === "night") {
    return {
      top: [22, 32, 68, 255],
      bottom: [42, 58, 108, 255],
      celestial: [255, 244, 168, 255],
      isNight: true,
    };
  }
  if (timeOfDay === "evening") {
    return {
      top: [198, 102, 132, 255],
      bottom: [255, 174, 112, 255],
      celestial: [255, 212, 92, 255],
      isNight: false,
    };
  }
  if (timeOfDay === "morning") {
    return {
      top: [134, 196, 252, 255],
      bottom: [255, 224, 196, 255],
      celestial: [255, 236, 128, 255],
      isNight: false,
    };
  }
  // day
  if (mood === "hungry" || mood === "sulky") {
    return {
      top: [154, 172, 194, 255],
      bottom: [196, 206, 218, 255],
      celestial: [232, 236, 242, 255],
      isNight: false,
    };
  }
  return {
    top: [96, 194, 255, 255],
    bottom: [168, 226, 255, 255],
    celestial: [255, 232, 92, 255],
    isNight: false,
  };
}

function drawSkyWindow(
  canvas: PixelCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  timeOfDay: PetTimeOfDay,
  mood: PetMood,
): void {
  const sky = getSkyColors(timeOfDay, mood);
  const mid = Math.floor(h / 2);
  canvas.fillRect(x, y, w, mid, sky.top);
  canvas.fillRect(x, y + mid, w, h - mid, sky.bottom);

  if (sky.isNight) {
    // 三日月と星
    canvas.fillRect(x + 3, y + 3, 4, 4, sky.celestial);
    canvas.fillRect(x + 5, y + 3, 2, 2, sky.top);
    canvas.setPixel(x + 12, y + 4, [255, 255, 255, 255]);
    canvas.setPixel(x + 17, y + 7, [255, 246, 180, 255]);
    canvas.setPixel(x + 14, y + 12, [255, 255, 255, 255]);
  } else {
    canvas.fillRect(x + 3, y + 3, 5, 5, sky.celestial);
    canvas.fillRect(x + 11, y + 9, 8, 3, [255, 255, 255, 255]);
    canvas.fillRect(x + 13, y + 7, 4, 2, [255, 255, 255, 255]);
  }
}

function drawRoomBackground(
  canvas: PixelCanvas,
  theme: GuildPetRoomTheme,
  timeOfDay: PetTimeOfDay,
  mood: PetMood,
  stage: number,
  cleanliness: number,
  hunger: number,
): void {
  if (theme === "beach") {
    const sky = getSkyColors(timeOfDay, mood);
    canvas.fillRect(0, 0, LOGICAL_W, 20, sky.top);
    canvas.fillRect(0, 20, LOGICAL_W, 18, sky.bottom);
    if (sky.isNight) {
      canvas.fillRect(16, 8, 6, 6, sky.celestial);
      canvas.fillRect(19, 8, 3, 4, sky.top);
      canvas.setPixel(40, 10, [255, 255, 255, 255]);
      canvas.setPixel(76, 7, [255, 248, 196, 255]);
      canvas.setPixel(104, 12, [255, 255, 255, 255]);
    } else {
      canvas.fillRect(16, 8, 8, 8, sky.celestial);
    }
    // 海
    canvas.fillRect(0, 38, LOGICAL_W, 12, sky.isNight ? [28, 72, 124, 255] : [48, 168, 228, 255]);
    canvas.fillRect(0, 48, LOGICAL_W, 2, [224, 248, 255, 255]); // 波打ち際
    // 砂浜
    canvas.fillRect(0, 50, LOGICAL_W, 22, [246, 224, 168, 255]);
    // ヤシの木（右）
    canvas.fillRect(108, 28, 4, 26, [146, 98, 56, 255]);
    canvas.fillRect(98, 24, 12, 4, [64, 168, 82, 255]);
    canvas.fillRect(110, 22, 12, 4, [78, 186, 94, 255]);
    canvas.fillRect(102, 20, 10, 4, [92, 198, 106, 255]);
  } else if (theme === "camp") {
    const sky = getSkyColors(timeOfDay, mood);
    canvas.fillRect(0, 0, LOGICAL_W, 24, sky.top);
    canvas.fillRect(0, 24, LOGICAL_W, 20, sky.bottom);
    if (sky.isNight) {
      canvas.fillRect(96, 8, 6, 6, sky.celestial);
      canvas.fillRect(99, 8, 3, 4, sky.top);
      canvas.setPixel(20, 9, [255, 255, 255, 255]);
      canvas.setPixel(52, 6, [255, 248, 180, 255]);
      canvas.setPixel(78, 14, [255, 255, 255, 255]);
    } else {
      canvas.fillRect(96, 8, 7, 7, sky.celestial);
    }
    // 山の稜線
    for (let i = 0; i < 20; i++) {
      canvas.fillRect(10 + i, 44 - i, 40 - i * 2, 1, [62, 104, 88, 255]);
      canvas.fillRect(72 + i, 44 - Math.floor(i * 0.8), 44 - i * 2, 1, [54, 92, 78, 255]);
    }
    // 草原
    canvas.fillRect(0, 44, LOGICAL_W, 28, [88, 168, 86, 255]);
    // テント（左）
    for (let r = 0; r < 14; r++) {
      canvas.fillRect(8 + r, 52 - r, 28 - r * 2, 1, [238, 118, 68, 255]);
    }
    canvas.fillRect(19, 44, 6, 8, [68, 42, 34, 255]);
    // 焚き火（右）
    canvas.fillRect(100, 56, 12, 3, [122, 76, 44, 255]);
    canvas.fillRect(103, 50, 6, 6, [255, 134, 42, 255]);
    canvas.fillRect(104, 52, 4, 4, [255, 224, 72, 255]);
  } else if (theme === "tatami") {
    // 砂壁
    canvas.fillRect(0, 0, LOGICAL_W, 48, [232, 220, 192, 255]);
    canvas.fillRect(0, 46, LOGICAL_W, 2, [142, 102, 64, 255]);
    // 障子窓（左上）
    canvas.fillRect(10, 8, 28, 24, [136, 96, 58, 255]);
    drawSkyWindow(canvas, 12, 10, 24, 20, timeOfDay, mood);
    canvas.fillRect(18, 10, 1, 20, [242, 236, 220, 255]);
    canvas.fillRect(28, 10, 1, 20, [242, 236, 220, 255]);
    canvas.fillRect(12, 17, 24, 1, [242, 236, 220, 255]);
    canvas.fillRect(12, 24, 24, 1, [242, 236, 220, 255]);
    // 畳
    canvas.fillRect(0, 48, LOGICAL_W, 24, [158, 186, 112, 255]);
    canvas.fillRect(0, 59, LOGICAL_W, 2, [58, 92, 68, 255]); // 畳の縁
    canvas.fillRect(62, 48, 2, 24, [58, 92, 68, 255]);
    // 座布団（中央）
    canvas.fillRect(42, 54, 44, 12, [196, 62, 72, 255]);
    canvas.fillRect(44, 56, 40, 8, [218, 84, 92, 255]);
    // 盆栽（右）
    canvas.fillRect(102, 42, 12, 6, [74, 82, 98, 255]);
    canvas.fillRect(107, 34, 3, 8, [122, 82, 52, 255]);
    canvas.fillRect(101, 29, 14, 6, [64, 134, 76, 255]);
  } else if (theme === "cyber") {
    // ダークサイバー壁
    canvas.fillRect(0, 0, LOGICAL_W, 48, [22, 26, 48, 255]);
    // ネオンライン
    canvas.fillRect(0, 12, LOGICAL_W, 1, [64, 238, 255, 255]);
    canvas.fillRect(0, 46, LOGICAL_W, 2, [255, 76, 196, 255]);
    // モニター窓（左）
    canvas.fillRect(10, 16, 26, 20, [48, 56, 92, 255]);
    drawSkyWindow(canvas, 12, 18, 22, 16, timeOfDay, mood);
    // ホログラムパネル（右）
    canvas.fillRect(96, 18, 22, 16, [34, 62, 96, 255]);
    canvas.fillRect(98, 21, 14, 2, [72, 242, 226, 255]);
    canvas.fillRect(98, 25, 18, 2, [255, 96, 198, 255]);
    canvas.fillRect(98, 29, 10, 2, [72, 242, 226, 255]);
    // グリッド床
    canvas.fillRect(0, 48, LOGICAL_W, 24, [18, 20, 38, 255]);
    for (let y = 52; y < LOGICAL_H; y += 6) {
      canvas.fillRect(0, y, LOGICAL_W, 1, [54, 42, 104, 255]);
    }
    for (let x = 0; x < LOGICAL_W; x += 16) {
      canvas.fillRect(x, 48, 1, 24, [54, 42, 104, 255]);
    }
  } else if (theme === "space") {
    // 宇宙ステーション壁
    canvas.fillRect(0, 0, LOGICAL_W, 48, [34, 40, 62, 255]);
    canvas.fillRect(0, 46, LOGICAL_W, 2, [96, 114, 152, 255]);
    // 大きな宇宙展望窓
    canvas.fillRect(14, 6, 100, 34, [72, 86, 118, 255]);
    canvas.fillRect(16, 8, 96, 30, [10, 14, 34, 255]);
    // 宇宙の星々
    const stars = [
      [22, 12], [35, 22], [48, 14], [62, 11], [96, 15], [104, 26], [30, 32],
    ];
    for (const [sx, sy] of stars) {
      canvas.setPixel(sx, sy, [255, 252, 212, 255]);
    }
    // 青い地球（右寄り）
    canvas.fillRect(76, 14, 16, 16, [44, 128, 228, 255]);
    canvas.fillRect(78, 12, 12, 20, [44, 128, 228, 255]);
    canvas.fillRect(79, 16, 6, 5, [76, 188, 98, 255]);
    canvas.fillRect(85, 22, 5, 4, [76, 188, 98, 255]);
    canvas.fillRect(77, 15, 5, 2, [255, 255, 255, 200]);
    // メタリック床
    canvas.fillRect(0, 48, LOGICAL_W, 24, [54, 62, 88, 255]);
    for (let x = 0; x < LOGICAL_W; x += 24) {
      canvas.fillRect(x, 48, 2, 24, [74, 86, 118, 255]);
    }
  } else if (theme === "library") {
    // 魔法書庫の壁＆本棚
    canvas.fillRect(0, 0, LOGICAL_W, 48, [64, 42, 34, 255]);
    for (let sx = 4; sx < LOGICAL_W; sx += 26) {
      canvas.fillRect(sx, 6, 22, 40, [88, 56, 40, 255]);
      canvas.fillRect(sx + 2, 10, 18, 8, [52, 34, 26, 255]);
      canvas.fillRect(sx + 2, 22, 18, 8, [52, 34, 26, 255]);
      canvas.fillRect(sx + 2, 34, 18, 8, [52, 34, 26, 255]);
      // 魔導書背表紙
      canvas.fillRect(sx + 3, 11, 3, 7, [178, 52, 68, 255]);
      canvas.fillRect(sx + 7, 12, 3, 6, [64, 128, 198, 255]);
      canvas.fillRect(sx + 11, 11, 4, 7, [142, 74, 188, 255]);
      canvas.fillRect(sx + 4, 23, 4, 7, [218, 168, 56, 255]);
      canvas.fillRect(sx + 10, 24, 3, 6, [58, 152, 98, 255]);
      canvas.fillRect(sx + 14, 23, 4, 7, [178, 52, 68, 255]);
    }
    // 紫絨毯の床
    canvas.fillRect(0, 48, LOGICAL_W, 24, [82, 46, 112, 255]);
    canvas.fillRect(0, 48, LOGICAL_W, 2, [218, 178, 72, 255]);
    canvas.fillRect(28, 54, 72, 12, [108, 62, 146, 255]);
  } else if (theme === "onsen") {
    // 露天風呂（空＋竹垣＋岩風呂）
    const sky = getSkyColors(timeOfDay, mood);
    canvas.fillRect(0, 0, LOGICAL_W, 18, sky.top);
    canvas.fillRect(0, 18, LOGICAL_W, 16, sky.bottom);
    if (sky.isNight) {
      canvas.fillRect(98, 6, 6, 6, sky.celestial);
      canvas.fillRect(101, 6, 3, 4, sky.top);
    } else {
      canvas.fillRect(98, 6, 6, 6, sky.celestial);
    }
    // 竹垣
    for (let bx = 0; bx < LOGICAL_W; bx += 6) {
      canvas.fillRect(bx, 28, 5, 20, [132, 158, 86, 255]);
      canvas.fillRect(bx + 5, 28, 1, 20, [92, 114, 58, 255]);
    }
    canvas.fillRect(0, 34, LOGICAL_W, 2, [102, 82, 54, 255]);
    // 提灯（左）
    canvas.fillRect(14, 16, 10, 14, [242, 82, 68, 255]);
    canvas.fillRect(16, 14, 6, 2, [42, 34, 30, 255]);
    canvas.fillRect(16, 30, 6, 2, [42, 34, 30, 255]);
    canvas.fillRect(17, 19, 4, 8, [255, 224, 134, 255]);
    // 岩風呂＆お湯
    canvas.fillRect(0, 48, LOGICAL_W, 24, [138, 136, 132, 255]);
    canvas.fillRect(10, 52, 108, 18, [138, 214, 232, 255]);
    canvas.fillRect(18, 56, 24, 2, [224, 248, 255, 200]);
    canvas.fillRect(78, 60, 28, 2, [224, 248, 255, 200]);
  } else if (theme === "sky") {
    // 天空のお城（空＋雲海＋白大理石＆黄金柱）
    const sky = getSkyColors(timeOfDay, mood);
    canvas.fillRect(0, 0, LOGICAL_W, 24, sky.top);
    canvas.fillRect(0, 24, LOGICAL_W, 24, sky.bottom);
    // 雲海
    canvas.fillRect(0, 38, LOGICAL_W, 12, [242, 248, 255, 255]);
    canvas.fillRect(8, 34, 26, 6, [255, 255, 255, 255]);
    canvas.fillRect(88, 33, 30, 7, [255, 255, 255, 255]);
    // 黄金の柱（左右）
    canvas.fillRect(10, 12, 8, 38, [246, 244, 238, 255]);
    canvas.fillRect(8, 10, 12, 3, [248, 206, 76, 255]);
    canvas.fillRect(110, 12, 8, 38, [246, 244, 238, 255]);
    canvas.fillRect(108, 10, 12, 3, [248, 206, 76, 255]);
    // 白い大理石床
    canvas.fillRect(0, 48, LOGICAL_W, 24, [244, 246, 252, 255]);
    canvas.fillRect(0, 48, LOGICAL_W, 2, [248, 206, 76, 255]);
  } else if (theme === "amusement") {
    // 遊園地（空＋観覧車＋サーカステント＋万国旗）
    const sky = getSkyColors(timeOfDay, mood);
    canvas.fillRect(0, 0, LOGICAL_W, 24, sky.top);
    canvas.fillRect(0, 24, LOGICAL_W, 24, sky.bottom);
    // 観覧車（右奥）
    canvas.fillRect(92, 16, 20, 2, [255, 112, 152, 255]);
    canvas.fillRect(92, 34, 20, 2, [255, 112, 152, 255]);
    canvas.fillRect(90, 18, 2, 16, [255, 112, 152, 255]);
    canvas.fillRect(112, 18, 2, 16, [255, 112, 152, 255]);
    canvas.fillRect(101, 25, 2, 23, [196, 198, 212, 255]);
    // サーカステント（左奥）
    for (let r = 0; r < 14; r++) {
      canvas.fillRect(8 + r, 46 - r, 28 - r * 2, 1, r % 2 === 0 ? [238, 74, 86, 255] : [255, 248, 236, 255]);
    }
    // 万国旗
    const flagColors: RGBA[] = [
      [255, 86, 98, 255],
      [255, 214, 68, 255],
      [82, 198, 255, 255],
      [98, 214, 112, 255],
    ];
    for (let i = 0; i < 12; i++) {
      canvas.fillRect(4 + i * 10, 8 + (i % 2), 6, 4, flagColors[i % flagColors.length]);
    }
    // カラフルタイル床
    canvas.fillRect(0, 48, LOGICAL_W, 24, [242, 232, 212, 255]);
    for (let x = 0; x < LOGICAL_W; x += 16) {
      canvas.fillRect(x, 48, 8, 12, [252, 222, 228, 255]);
      canvas.fillRect(x + 8, 60, 8, 12, [222, 238, 255, 255]);
    }
  } else {
    // default: ナチュラルルーム
    const wallA: RGBA =
      stage === 3 ? [255, 246, 218, 255] : [236, 244, 255, 255];
    const wallB: RGBA =
      stage === 3 ? [248, 236, 198, 255] : [224, 236, 252, 255];
    for (let x = 0; x < LOGICAL_W; x++) {
      canvas.fillRect(x, 0, 1, 48, Math.floor(x / 8) % 2 === 0 ? wallA : wallB);
    }
    canvas.fillRect(0, 46, LOGICAL_W, 2, [196, 166, 132, 255]);
    canvas.fillRect(0, 48, LOGICAL_W, 24, [218, 178, 130, 255]);
    for (let y = 52; y < LOGICAL_H; y += 6) {
      canvas.fillRect(0, y, LOGICAL_W, 1, [196, 154, 108, 255]);
    }
    canvas.fillRect(36, 52, 56, 16, [252, 224, 228, 255]);
    canvas.fillRect(38, 54, 52, 12, [255, 240, 242, 255]);
    canvas.fillRect(10, 8, 26, 22, [156, 114, 78, 255]);
    drawSkyWindow(canvas, 12, 10, 22, 18, timeOfDay, mood);
    canvas.fillRect(22, 10, 2, 18, [156, 114, 78, 255]);
    canvas.fillRect(12, 18, 22, 2, [156, 114, 78, 255]);
    // 観葉植物
    canvas.fillRect(104, 38, 10, 9, [198, 114, 76, 255]);
    canvas.fillRect(103, 37, 12, 2, [218, 132, 92, 255]);
    canvas.fillRect(108, 30, 2, 8, [68, 148, 78, 255]);
    canvas.fillRect(104, 28, 5, 4, [82, 176, 94, 255]);
    canvas.fillRect(109, 26, 6, 5, [94, 192, 104, 255]);
    canvas.fillRect(106, 24, 4, 4, [108, 206, 116, 255]);
  }

  // ごはん皿（共通・左下）
  canvas.fillRect(14, 58, 14, 5, [238, 98, 106, 255]);
  canvas.fillRect(16, 59, 10, 2, [255, 255, 255, 255]);
  if (hunger >= 30) {
    canvas.fillRect(17, 56, 8, 3, [178, 112, 58, 255]);
    canvas.fillRect(19, 55, 4, 2, [214, 146, 82, 255]);
  }

  // 汚れ（cleanliness < 40）
  if (cleanliness < 40) {
    const dustA: RGBA = [132, 120, 114, 255];
    const dustB: RGBA = [164, 152, 144, 255];
    canvas.fillRect(94, 57, 5, 3, dustA);
    canvas.fillRect(95, 56, 3, 2, dustB);
    canvas.fillRect(28, 63, 4, 2, dustA);
    if (cleanliness < 25) {
      canvas.fillRect(104, 62, 6, 3, dustA);
      canvas.fillRect(105, 61, 4, 2, dustB);
    }
  }
}

function drawRoomDecor(canvas: PixelCanvas, decor: GuildPetDecor): void {
  if (decor === "none") return;

  if (decor === "arcade") {
    // レトロゲーム筐体（左奥）
    canvas.fillRect(10, 32, 16, 22, [64, 72, 118, 255]);
    canvas.fillRect(12, 35, 12, 9, [26, 32, 48, 255]);
    canvas.fillRect(13, 36, 10, 7, [76, 232, 212, 255]);
    canvas.fillRect(15, 38, 3, 3, [255, 92, 128, 255]);
    canvas.fillRect(12, 46, 12, 2, [238, 86, 98, 255]);
    canvas.fillRect(14, 45, 2, 2, [255, 224, 72, 255]);
  } else if (decor === "aquarium") {
    // アクアリウム水槽（左奥）
    canvas.fillRect(8, 38, 22, 14, [82, 96, 116, 255]);
    canvas.fillRect(10, 40, 18, 10, [68, 186, 242, 255]);
    canvas.fillRect(10, 48, 18, 2, [234, 212, 152, 255]); // 砂利
    canvas.fillRect(13, 43, 4, 2, [255, 146, 56, 255]); // 熱帯魚1
    canvas.fillRect(20, 45, 4, 2, [255, 224, 72, 255]); // 熱帯魚2
    canvas.setPixel(16, 41, [234, 252, 255, 255]);
    canvas.setPixel(22, 42, [234, 252, 255, 255]);
  } else if (decor === "bookshelf") {
    // カラフルな本棚（左奥）
    canvas.fillRect(8, 30, 18, 22, [142, 96, 58, 255]);
    canvas.fillRect(10, 32, 14, 7, [98, 66, 40, 255]);
    canvas.fillRect(10, 41, 14, 7, [98, 66, 40, 255]);
    // 本
    canvas.fillRect(11, 33, 3, 6, [232, 82, 92, 255]);
    canvas.fillRect(15, 34, 3, 5, [76, 178, 232, 255]);
    canvas.fillRect(19, 33, 4, 6, [92, 198, 112, 255]);
    canvas.fillRect(11, 42, 4, 6, [248, 196, 68, 255]);
    canvas.fillRect(16, 43, 3, 5, [178, 108, 232, 255]);
    canvas.fillRect(20, 42, 3, 6, [242, 126, 76, 255]);
  } else if (decor === "plushie") {
    // くまのぬいぐるみ（右前）
    canvas.fillRect(92, 46, 12, 12, [196, 134, 82, 255]);
    canvas.fillRect(91, 44, 4, 4, [196, 134, 82, 255]);
    canvas.fillRect(101, 44, 4, 4, [196, 134, 82, 255]);
    canvas.fillRect(94, 52, 8, 5, [238, 198, 154, 255]);
    canvas.setPixel(95, 49, [48, 32, 22, 255]);
    canvas.setPixel(100, 49, [48, 32, 22, 255]);
    canvas.fillRect(96, 50, 4, 2, [238, 198, 154, 255]);
    canvas.fillRect(97, 50, 2, 1, [48, 32, 22, 255]);
  } else if (decor === "cake") {
    // イチゴのケーキ台（右前）
    canvas.fillRect(92, 54, 14, 3, [238, 242, 248, 255]);
    canvas.fillRect(97, 57, 4, 3, [212, 218, 228, 255]);
    canvas.fillRect(94, 47, 10, 7, [255, 248, 242, 255]);
    canvas.fillRect(94, 50, 10, 2, [255, 134, 158, 255]);
    canvas.fillRect(95, 45, 2, 2, [238, 58, 72, 255]);
    canvas.fillRect(98, 45, 2, 2, [238, 58, 72, 255]);
    canvas.fillRect(101, 45, 2, 2, [238, 58, 72, 255]);
  }
}

function drawBuddy(
  canvas: PixelCanvas,
  buddy: GuildPetBuddy,
  frame: number,
): void {
  if (buddy === "none") return;
  const bob = frame % 2 === 0 ? 0 : -2;
  const bx = 84;
  const by = 44 + bob;

  if (buddy === "chick") {
    const sprite = [
      "..kkkk..",
      ".kYYYYk.",
      "kYkYYkYk",
      "kYYAAYYk",
      ".kYYYYk.",
      "..kAkAk.",
    ];
    canvas.drawSprite(
      bx,
      by + 2,
      sprite,
      {
        k: [58, 42, 24, 255],
        Y: [255, 226, 76, 255],
        A: [246, 134, 42, 255],
      },
      2,
    );
  } else if (buddy === "fairy") {
    const sprite = [
      "w..pp..w",
      "wwpPPpww",
      ".wPkkPw.",
      "..pPPp..",
      "..pBBp..",
      "...pp...",
    ];
    canvas.drawSprite(
      bx,
      by - 6,
      sprite,
      {
        w: [224, 248, 255, 220],
        p: [255, 168, 212, 255],
        P: [255, 228, 206, 255],
        k: [48, 36, 48, 255],
        B: [134, 216, 255, 255],
      },
      2,
    );
  } else if (buddy === "ghost") {
    const sprite = [
      "..kkkk..",
      ".kWWWWk.",
      "kWkWWkWk",
      "kWWWWWWk",
      "kWWWWWWk",
      "kW.WW.Wk",
    ];
    canvas.drawSprite(
      bx,
      by - 4,
      sprite,
      {
        k: [96, 104, 138, 220],
        W: [246, 248, 255, 230],
      },
      2,
    );
  } else if (buddy === "drone") {
    const sprite = [
      "...kk...",
      ".kkkkkk.",
      "kMMMMMMk",
      "kMCCCCMk",
      ".kkkkkk.",
      "..k..k..",
    ];
    canvas.drawSprite(
      bx,
      by - 6,
      sprite,
      {
        k: [36, 44, 62, 255],
        M: [164, 184, 212, 255],
        C: frame % 2 === 0 ? [72, 242, 226, 255] : [255, 112, 186, 255],
      },
      2,
    );
  } else if (buddy === "butterfly") {
    const wingsOpen = frame % 2 === 0;
    const sprite = wingsOpen
      ? [
          "bb....bb",
          "bBb..bBb",
          "bBbk.bBb",
          ".bbkkbb.",
          "..b..b..",
        ]
      : [
          "..b..b..",
          ".bBkkBb.",
          ".bBkkBb.",
          "..b..b..",
        ];
    canvas.drawSprite(
      bx,
      by - 8,
      sprite,
      {
        k: [48, 36, 56, 255],
        b: [128, 168, 255, 255],
        B: [255, 186, 232, 255],
      },
      2,
    );
  }
}

function drawSeasonOverlay(
  canvas: PixelCanvas,
  season: Exclude<GuildPetSeason, "auto">,
  frame = 0,
): void {
  if (season === "none") return;

  if (season === "sakura") {
    const petalA: RGBA = [255, 182, 212, 230];
    const petalB: RGBA = [255, 216, 232, 230];
    const spots = [
      [14, 10], [34, 18], [56, 8], [78, 14], [102, 10],
      [22, 34], [92, 28], [114, 24], [42, 60], [88, 62],
    ];
    for (let i = 0; i < spots.length; i++) {
      const x = (spots[i][0] + frame * 3) % LOGICAL_W;
      const y = (spots[i][1] + frame * 4) % LOGICAL_H;
      canvas.fillRect(x, y, 2, 2, i % 2 === 0 ? petalA : petalB);
    }
  } else if (season === "rain") {
    const drop: RGBA = [124, 194, 255, 190];
    const drops = [
      [12, 6], [28, 14], [44, 8], [66, 12], [84, 6], [104, 16],
      [18, 28], [38, 34], [94, 30], [116, 26], [30, 52], [100, 50],
    ];
    for (const [bx, by] of drops) {
      const x = (bx - frame * 3 + LOGICAL_W) % LOGICAL_W;
      const y = (by + frame * 6) % LOGICAL_H;
      canvas.setPixel(x, y, drop);
      canvas.setPixel(x - 1, y + 1, drop);
      canvas.setPixel(x - 2, y + 2, drop);
    }
  } else if (season === "autumn") {
    const colors: RGBA[] = [
      [232, 82, 52, 235],
      [246, 148, 48, 235],
      [242, 196, 62, 235],
    ];
    const spots = [
      [16, 12], [38, 10], [64, 16], [88, 10], [110, 18],
      [24, 36], [96, 34], [32, 60], [92, 62],
    ];
    for (let i = 0; i < spots.length; i++) {
      const x = (spots[i][0] + frame * 2) % LOGICAL_W;
      const y = (spots[i][1] + frame * 4) % LOGICAL_H;
      canvas.fillRect(x, y, 3, 2, colors[i % colors.length]);
    }
  } else if (season === "snow") {
    const snow: RGBA = [255, 255, 255, 235];
    const flakes = [
      [10, 8], [26, 16], [48, 6], [70, 12], [92, 8], [114, 14],
      [18, 32], [40, 24], [88, 26], [108, 32],
    ];
    for (const [fx, fy] of flakes) {
      const x = (fx + (frame % 2 === 0 ? 0 : 2)) % LOGICAL_W;
      const y = (fy + frame * 4) % LOGICAL_H;
      canvas.fillRect(x, y, 2, 2, snow);
    }
    canvas.fillRect(108, 52, 10, 8, [246, 250, 255, 255]);
    canvas.fillRect(110, 46, 6, 6, [255, 255, 255, 255]);
    canvas.fillRect(110, 51, 6, 1, [232, 68, 76, 255]);
    canvas.setPixel(111, 48, [34, 38, 48, 255]);
    canvas.setPixel(114, 48, [34, 38, 48, 255]);
    canvas.fillRect(112, 49, 2, 1, [246, 142, 46, 255]);
  } else if (season === "halloween") {
    canvas.fillRect(106, 48, 12, 10, [242, 126, 34, 255]);
    canvas.fillRect(111, 45, 2, 3, [68, 134, 58, 255]);
    const glow: RGBA = frame % 2 === 0 ? [255, 236, 98, 255] : [255, 196, 64, 255];
    canvas.fillRect(108, 51, 2, 2, glow);
    canvas.fillRect(114, 51, 2, 2, glow);
    canvas.fillRect(109, 55, 6, 2, glow);
    const batY = 10 + (frame % 2 === 0 ? 0 : -2);
    canvas.fillRect(82, batY, 6, 2, [48, 32, 64, 255]);
    canvas.fillRect(84, batY - 1, 2, 3, [48, 32, 64, 255]);
  } else if (season === "christmas") {
    canvas.fillRect(111, 53, 4, 6, [122, 76, 44, 255]);
    canvas.fillRect(105, 47, 16, 6, [44, 138, 72, 255]);
    canvas.fillRect(107, 41, 12, 6, [52, 154, 82, 255]);
    canvas.fillRect(109, 36, 8, 5, [62, 168, 92, 255]);
    canvas.fillRect(112, 33, 2, 3, frame % 2 === 0 ? [255, 224, 72, 255] : [255, 250, 180, 255]);
    canvas.setPixel(109, 49, [255, 76, 92, 255]);
    canvas.setPixel(116, 48, [255, 224, 72, 255]);
    canvas.setPixel(111, 43, [96, 198, 255, 255]);
    canvas.setPixel(114, 39, [255, 76, 92, 255]);
    canvas.fillRect(20, (10 + frame * 4) % LOGICAL_H, 2, 2, [255, 255, 255, 220]);
    canvas.fillRect(58, (8 + frame * 4) % LOGICAL_H, 2, 2, [255, 255, 255, 220]);
    canvas.fillRect(92, (14 + frame * 4) % LOGICAL_H, 2, 2, [255, 255, 255, 220]);
  }
}

function drawPetAccessoryBehind(
  canvas: PixelCanvas,
  accessory: GuildPetAccessory,
  petX: number,
  petY: number,
): void {
  if (accessory === "cape") {
    canvas.fillRect(petX + 3, petY + 18, 26, 13, [212, 48, 62, 255]);
    canvas.fillRect(petX + 5, petY + 20, 22, 10, [236, 68, 82, 255]);
    canvas.fillRect(petX + 3, petY + 30, 26, 2, [255, 214, 72, 255]);
  }
}

function drawPetAccessory(
  canvas: PixelCanvas,
  accessory: GuildPetAccessory,
  petX: number,
  petY: number,
): void {
  if (accessory === "none" || accessory === "cape") return;

  if (accessory === "ribbon") {
    const ribbon = [
      "pp...pp",
      "ppp.ppp",
      ".ppRpp.",
      "ppp.ppp",
      "pp...pp",
    ];
    canvas.drawSprite(
      petX + 18,
      petY + 2,
      ribbon,
      { p: [255, 104, 168, 255], R: [255, 224, 240, 255] },
      1,
    );
  } else if (accessory === "tophat") {
    canvas.fillRect(petX + 10, petY - 8, 12, 9, [38, 42, 56, 255]);
    canvas.fillRect(petX + 10, petY - 2, 12, 2, [232, 64, 82, 255]);
    canvas.fillRect(petX + 7, petY, 18, 2, [38, 42, 56, 255]);
  } else if (accessory === "sunglasses") {
    canvas.fillRect(petX + 7, petY + 12, 18, 2, [28, 30, 38, 255]);
    canvas.fillRect(petX + 8, petY + 12, 6, 4, [24, 28, 42, 255]);
    canvas.fillRect(petX + 18, petY + 12, 6, 4, [24, 28, 42, 255]);
    canvas.fillRect(petX + 9, petY + 13, 2, 1, [146, 224, 255, 255]);
    canvas.fillRect(petX + 19, petY + 13, 2, 1, [146, 224, 255, 255]);
  } else if (accessory === "scarf") {
    canvas.fillRect(petX + 8, petY + 20, 16, 3, [232, 68, 76, 255]);
    canvas.fillRect(petX + 10, petY + 20, 4, 3, [255, 224, 128, 255]);
    canvas.fillRect(petX + 18, petY + 23, 4, 5, [232, 68, 76, 255]);
  } else if (accessory === "flower") {
    const crown = [
      ".p.y.b.p.",
      "ggggggggg",
    ];
    canvas.drawSprite(
      petX + 7,
      petY + 1,
      crown,
      {
        g: [84, 182, 94, 255],
        p: [255, 136, 186, 255],
        y: [255, 228, 86, 255],
        b: [128, 206, 255, 255],
      },
      2,
    );
  } else if (accessory === "halo") {
    canvas.fillRect(petX + 9, petY - 6, 14, 2, [255, 232, 92, 255]);
    canvas.fillRect(petX + 7, petY - 5, 2, 2, [255, 232, 92, 255]);
    canvas.fillRect(petX + 23, petY - 5, 2, 2, [255, 232, 92, 255]);
    canvas.fillRect(petX + 9, petY - 4, 14, 1, [255, 248, 178, 255]);
  } else if (accessory === "horns") {
    canvas.fillRect(petX + 8, petY - 3, 4, 4, [212, 48, 68, 255]);
    canvas.fillRect(petX + 7, petY - 5, 2, 3, [212, 48, 68, 255]);
    canvas.fillRect(petX + 20, petY - 3, 4, 4, [212, 48, 68, 255]);
    canvas.fillRect(petX + 23, petY - 5, 2, 3, [212, 48, 68, 255]);
  } else if (accessory === "headphones") {
    canvas.fillRect(petX + 6, petY + 1, 20, 2, [48, 56, 78, 255]);
    canvas.fillRect(petX + 4, petY + 3, 2, 12, [48, 56, 78, 255]);
    canvas.fillRect(petX + 26, petY + 3, 2, 12, [48, 56, 78, 255]);
    canvas.fillRect(petX + 3, petY + 10, 4, 7, [76, 212, 248, 255]);
    canvas.fillRect(petX + 25, petY + 10, 4, 7, [76, 212, 248, 255]);
  } else if (accessory === "wizard") {
    canvas.fillRect(petX + 5, petY, 22, 2, [68, 52, 138, 255]);
    canvas.fillRect(petX + 9, petY - 4, 14, 4, [78, 60, 158, 255]);
    canvas.fillRect(petX + 12, petY - 8, 8, 4, [88, 68, 176, 255]);
    canvas.fillRect(petX + 14, petY - 11, 4, 3, [98, 76, 194, 255]);
    canvas.fillRect(petX + 10, petY - 2, 12, 2, [255, 216, 72, 255]);
    canvas.setPixel(petX + 15, petY - 6, [255, 242, 128, 255]);
  } else if (accessory === "glasses") {
    const rim: RGBA = [58, 44, 36, 255];
    canvas.fillRect(petX + 8, petY + 12, 6, 1, rim);
    canvas.fillRect(petX + 8, petY + 16, 6, 1, rim);
    canvas.fillRect(petX + 8, petY + 12, 1, 5, rim);
    canvas.fillRect(petX + 13, petY + 12, 1, 5, rim);
    canvas.fillRect(petX + 18, petY + 12, 6, 1, rim);
    canvas.fillRect(petX + 18, petY + 16, 6, 1, rim);
    canvas.fillRect(petX + 18, petY + 12, 1, 5, rim);
    canvas.fillRect(petX + 23, petY + 12, 1, 5, rim);
    canvas.fillRect(petX + 14, petY + 14, 4, 1, rim);
  } else if (accessory === "crown") {
    const gold: RGBA = [255, 212, 58, 255];
    canvas.fillRect(petX + 10, petY - 3, 12, 4, gold);
    canvas.fillRect(petX + 10, petY - 6, 2, 3, gold);
    canvas.fillRect(petX + 15, petY - 7, 2, 4, gold);
    canvas.fillRect(petX + 20, petY - 6, 2, 3, gold);
    canvas.fillRect(petX + 15, petY - 2, 2, 2, [238, 64, 86, 255]);
  }
}

function drawStatusEffects(
  canvas: PixelCanvas,
  mood: PetMood,
  isShiny: boolean,
  effect?: PetEffectKind,
  animFrame = 0,
): void {
  const heart = [
    ".rr.rr.",
    "rrrrrrr",
    "rrrrrrr",
    ".rrrrr.",
    "..rrr..",
    "...r...",
  ];
  const sparkle = [
    "..y..",
    "..y..",
    "yyyyy",
    "..y..",
    "..y..",
  ];

  const heartPalette: Record<string, RGBA> = { r: [255, 92, 128, 255] };
  const sparklePalette: Record<string, RGBA> = { y: [255, 224, 72, 255] };
  const shinyPalette: Record<string, RGBA> = { y: [148, 238, 255, 255] };

  if (isShiny) {
    canvas.drawSprite(40, 24, sparkle, shinyPalette, 1);
    canvas.drawSprite(84, 34, sparkle, shinyPalette, 1);
  }

  if (mood === "ecstatic" || effect === "evolve") {
    canvas.drawSprite(84, 16, heart, heartPalette, 1);
    canvas.drawSprite(38, 18, sparkle, sparklePalette, 1);
    canvas.drawSprite(90, 28, sparkle, sparklePalette, 1);
  }

  if (mood === "hungry") {
    canvas.fillRect(82, 12, 16, 11, [255, 255, 255, 255]);
    canvas.fillRect(83, 23, 3, 2, [255, 255, 255, 255]);
    canvas.fillRect(86, 15, 8, 5, [212, 134, 72, 255]);
    canvas.fillRect(84, 17, 2, 2, [242, 236, 224, 255]);
    canvas.fillRect(94, 17, 2, 2, [242, 236, 224, 255]);
  } else if (mood === "sulky") {
    canvas.fillRect(84, 16, 2, 6, [238, 86, 86, 255]);
    canvas.fillRect(82, 18, 6, 2, [238, 86, 86, 255]);
  } else if (mood === "dirty") {
    canvas.fillRect(84, 18, 3, 5, [96, 188, 255, 255]);
    canvas.fillRect(85, 16, 1, 2, [96, 188, 255, 255]);
  }

  if (effect === "celebrate") {
    // クラッカー紙吹雪（フレーム連動で舞う）
    const confettiColors: RGBA[] = [
      [255, 86, 118, 255],
      [255, 224, 72, 255],
      [76, 212, 255, 255],
      [118, 232, 134, 255],
      [204, 132, 255, 255],
    ];
    const confetti = [
      [12, 8], [26, 14], [42, 6], [62, 10], [82, 8], [102, 12], [114, 6],
      [20, 26], [38, 22], [90, 24], [108, 28],
    ];
    for (let i = 0; i < confetti.length; i++) {
      const cx = (confetti[i][0] + animFrame * 2) % LOGICAL_W;
      const cy = (confetti[i][1] + animFrame * 4) % 52;
      canvas.fillRect(cx, cy, 2, 2, confettiColors[i % confettiColors.length]);
    }
    // お祝い2段バースデーケーキ（左前）
    canvas.fillRect(22, 54, 18, 6, [255, 248, 240, 255]);
    canvas.fillRect(22, 57, 18, 2, [255, 132, 168, 255]);
    canvas.fillRect(25, 48, 12, 6, [255, 248, 240, 255]);
    canvas.fillRect(25, 51, 12, 2, [255, 132, 168, 255]);
    // ろうそく＆ゆらめく炎
    canvas.fillRect(30, 44, 2, 4, [96, 198, 255, 255]);
    canvas.fillRect(
      30,
      animFrame % 2 === 0 ? 41 : 42,
      2,
      3,
      [255, 196, 56, 255],
    );
    canvas.drawSprite(84, 14, heart, heartPalette, 1);
    canvas.drawSprite(38, 16, sparkle, sparklePalette, 1);
  } else if (effect === "feed") {
    canvas.drawSprite(84, 14, heart, heartPalette, 1);
  } else if (effect === "play") {
    canvas.fillRect(86, 54, 6, 6, [255, 212, 64, 255]);
    canvas.fillRect(87, 55, 2, 2, [255, 246, 184, 255]);
    canvas.drawSprite(86, 14, sparkle, sparklePalette, 1);
  } else if (effect === "clean") {
    // シャボン玉まみれ
    const bubbles = [
      [38, 22, 5],
      [84, 18, 6],
      [90, 42, 4],
      [42, 44, 4],
    ];
    for (const [bx, by, bs] of bubbles) {
      canvas.fillRect(bx, by, bs, bs, [168, 232, 255, 175]);
      canvas.fillRect(bx + 1, by + 1, 1, 1, [255, 255, 255, 255]);
    }
    canvas.drawSprite(38, 16, sparkle, sparklePalette, 1);
    canvas.drawSprite(88, 28, sparkle, sparklePalette, 1);
  }
}

function drawCardFrame(
  canvas: PixelCanvas,
  frameStyle: GuildPetFrame,
  animFrame: number,
): void {
  if (frameStyle === "none") return;

  if (frameStyle === "handheld") {
    // 携帯育成ゲーム機風ベゼル（たまごっち風）
    const bodyA: RGBA = [255, 214, 102, 255];
    const bodyB: RGBA = [232, 182, 68, 255];
    const bezel: RGBA = [68, 76, 98, 255];
    canvas.fillRect(0, 0, LOGICAL_W, 5, bodyA);
    canvas.fillRect(0, LOGICAL_H - 9, LOGICAL_W, 9, bodyA);
    canvas.fillRect(0, 0, 6, LOGICAL_H, bodyA);
    canvas.fillRect(LOGICAL_W - 6, 0, 6, LOGICAL_H, bodyA);
    // 立体ライン
    canvas.fillRect(0, 0, LOGICAL_W, 1, bodyB);
    canvas.fillRect(0, LOGICAL_H - 1, LOGICAL_W, 1, bodyB);
    canvas.fillRect(5, 4, LOGICAL_W - 10, 1, bezel);
    canvas.fillRect(5, LOGICAL_H - 10, LOGICAL_W - 10, 1, bezel);
    canvas.fillRect(5, 4, 1, LOGICAL_H - 13, bezel);
    canvas.fillRect(LOGICAL_W - 6, 4, 1, LOGICAL_H - 13, bezel);
    // 左上電源LED（点滅）
    canvas.fillRect(
      2,
      8,
      2,
      2,
      animFrame % 2 === 0 ? [92, 242, 134, 255] : [48, 168, 86, 255],
    );
    // 下部 A / B / C 3つのボタン
    canvas.fillRect(46, LOGICAL_H - 6, 5, 4, [242, 92, 118, 255]);
    canvas.fillRect(61, LOGICAL_H - 6, 6, 4, [76, 184, 248, 255]);
    canvas.fillRect(77, LOGICAL_H - 6, 5, 4, [104, 214, 122, 255]);
  } else if (frameStyle === "polaroid") {
    // ポラロイド写真風白枠
    const white: RGBA = [250, 249, 245, 255];
    const shadow: RGBA = [218, 214, 206, 255];
    canvas.fillRect(0, 0, LOGICAL_W, 4, white);
    canvas.fillRect(0, 0, 5, LOGICAL_H, white);
    canvas.fillRect(LOGICAL_W - 5, 0, 5, LOGICAL_H, white);
    canvas.fillRect(0, LOGICAL_H - 10, LOGICAL_W, 10, white);
    canvas.fillRect(4, 3, LOGICAL_W - 8, 1, shadow);
    canvas.fillRect(4, LOGICAL_H - 11, LOGICAL_W - 8, 1, shadow);
    canvas.fillRect(4, 3, 1, LOGICAL_H - 13, shadow);
    canvas.fillRect(LOGICAL_W - 5, 3, 1, LOGICAL_H - 13, shadow);
    // 下部ワンポイントスタンプ
    canvas.fillRect(10, LOGICAL_H - 6, 3, 2, [255, 112, 152, 255]);
    canvas.fillRect(16, LOGICAL_H - 6, 2, 2, [255, 208, 72, 255]);
    canvas.fillRect(LOGICAL_W - 18, LOGICAL_H - 6, 10, 2, [196, 192, 186, 255]);
  } else if (frameStyle === "gold") {
    // 豪華ゴールド額縁＋四隅の宝石
    const goldDark: RGBA = [168, 118, 32, 255];
    const goldMid: RGBA = [238, 192, 64, 255];
    const goldHi: RGBA = [255, 236, 134, 255];
    canvas.fillRect(0, 0, LOGICAL_W, 4, goldMid);
    canvas.fillRect(0, LOGICAL_H - 4, LOGICAL_W, 4, goldMid);
    canvas.fillRect(0, 0, 4, LOGICAL_H, goldMid);
    canvas.fillRect(LOGICAL_W - 4, 0, 4, LOGICAL_H, goldMid);
    canvas.fillRect(0, 0, LOGICAL_W, 1, goldDark);
    canvas.fillRect(0, LOGICAL_H - 1, LOGICAL_W, 1, goldDark);
    canvas.fillRect(0, 0, 1, LOGICAL_H, goldDark);
    canvas.fillRect(LOGICAL_W - 1, 0, 1, LOGICAL_H, goldDark);
    canvas.fillRect(3, 3, LOGICAL_W - 6, 1, goldDark);
    canvas.fillRect(3, LOGICAL_H - 4, LOGICAL_W - 6, 1, goldDark);
    canvas.fillRect(3, 3, 1, LOGICAL_H - 6, goldDark);
    canvas.fillRect(LOGICAL_W - 4, 3, 1, LOGICAL_H - 6, goldDark);
    canvas.fillRect(1, 1, LOGICAL_W - 2, 1, goldHi);
    // 四隅のルビー宝石（フレームでキラッ）
    const gem: RGBA =
      animFrame % 2 === 0 ? [232, 52, 78, 255] : [255, 132, 154, 255];
    canvas.fillRect(1, 1, 2, 2, gem);
    canvas.fillRect(LOGICAL_W - 3, 1, 2, 2, gem);
    canvas.fillRect(1, LOGICAL_H - 3, 2, 2, gem);
    canvas.fillRect(LOGICAL_W - 3, LOGICAL_H - 3, 2, 2, gem);
  } else if (frameStyle === "neon") {
    // サイバーネオン枠（シアン⇔マゼンタ脈動）
    const darkBg: RGBA = [18, 20, 38, 255];
    const c1: RGBA =
      animFrame % 2 === 0 ? [64, 242, 255, 255] : [255, 76, 198, 255];
    const c2: RGBA =
      animFrame % 2 === 0 ? [255, 76, 198, 255] : [64, 242, 255, 255];
    canvas.fillRect(0, 0, LOGICAL_W, 4, darkBg);
    canvas.fillRect(0, LOGICAL_H - 4, LOGICAL_W, 4, darkBg);
    canvas.fillRect(0, 0, 4, LOGICAL_H, darkBg);
    canvas.fillRect(LOGICAL_W - 4, 0, 4, LOGICAL_H, darkBg);
    canvas.fillRect(1, 1, LOGICAL_W - 2, 1, c1);
    canvas.fillRect(1, LOGICAL_H - 2, LOGICAL_W - 2, 1, c2);
    canvas.fillRect(1, 1, 1, LOGICAL_H - 2, c1);
    canvas.fillRect(LOGICAL_W - 2, 1, 1, LOGICAL_H - 2, c2);
    canvas.fillRect(3, 3, LOGICAL_W - 6, 1, c2);
    canvas.fillRect(3, LOGICAL_H - 4, LOGICAL_W - 6, 1, c1);
  }
}

function drawSickOverlay(
  canvas: PixelCanvas,
  petX: number,
  petY: number,
  animFrame: number,
): void {
  // おでこの冷えピタ（水色）
  canvas.fillRect(petX + 11, petY + 8, 10, 3, [126, 212, 255, 255]);
  canvas.fillRect(petX + 12, petY + 9, 8, 1, [206, 242, 255, 255]);
  // 口元の白いマスク
  canvas.fillRect(petX + 10, petY + 17, 12, 6, [246, 250, 255, 255]);
  canvas.fillRect(petX + 10, petY + 19, 12, 1, [212, 224, 238, 255]);
  canvas.fillRect(petX + 7, petY + 18, 3, 1, [224, 232, 242, 255]);
  canvas.fillRect(petX + 22, petY + 18, 3, 1, [224, 232, 242, 255]);
  // 体温計（右上に浮かぶ）
  const ty = 18 + (animFrame % 2 === 0 ? 0 : -1);
  canvas.fillRect(84, ty, 3, 11, [248, 250, 255, 255]);
  canvas.fillRect(83, ty + 9, 5, 4, [238, 64, 78, 255]); // 赤い球部
  canvas.fillRect(85, ty + 3, 1, 7, [238, 64, 78, 255]); // 水銀柱
}

function drawEvolutionRouteAura(
  canvas: PixelCanvas,
  route: GuildPetEvolutionRoute,
  animFrame: number,
): void {
  const pulse = animFrame % 2 === 0;
  if (route === "sun") {
    // 太陽ルート：黄金の光輪＆放射光芒
    const outer: RGBA = pulse ? [255, 214, 72, 110] : [255, 184, 52, 130];
    const inner: RGBA = [255, 244, 168, 125];
    canvas.fillRect(42, 22, 44, 34, outer);
    canvas.fillRect(48, 26, 32, 26, inner);
    const ray: RGBA = [255, 232, 92, 255];
    // 頭上・左右の太陽光線ドット
    canvas.fillRect(63, pulse ? 10 : 12, 2, 7, ray);
    canvas.fillRect(pulse ? 33 : 35, 36, 7, 2, ray);
    canvas.fillRect(pulse ? 88 : 86, 36, 7, 2, ray);
    canvas.fillRect(43, pulse ? 16 : 18, 3, 3, ray);
    canvas.fillRect(82, pulse ? 16 : 18, 3, 3, ray);
  } else if (route === "moon") {
    // 月ルート：蒼月の幻想オーラ＋三日月＆星くず
    const outer: RGBA = pulse ? [92, 132, 242, 110] : [134, 108, 248, 125];
    const inner: RGBA = [184, 214, 255, 115];
    canvas.fillRect(42, 22, 44, 34, outer);
    canvas.fillRect(48, 26, 32, 26, inner);
    // 右上に浮かぶ三日月
    const moonY = pulse ? 13 : 14;
    const moonGold: RGBA = [248, 242, 178, 255];
    canvas.fillRect(86, moonY, 5, 1, moonGold);
    canvas.fillRect(84, moonY + 1, 4, 2, moonGold);
    canvas.fillRect(83, moonY + 3, 3, 3, moonGold);
    canvas.fillRect(84, moonY + 6, 4, 2, moonGold);
    canvas.fillRect(86, moonY + 8, 5, 1, moonGold);
    // きらめく星くず
    const star: RGBA = [226, 240, 255, 255];
    canvas.fillRect(36, pulse ? 18 : 20, 2, 2, star);
    canvas.fillRect(92, pulse ? 28 : 26, 2, 2, star);
    canvas.fillRect(40, pulse ? 44 : 42, 1, 3, star);
    canvas.fillRect(39, pulse ? 45 : 43, 3, 1, star);
  } else {
    // 伝説ルート：虹色＆神聖ゴールドオーラ＋舞い上がる星
    const rainbow: RGBA[] = [
      [255, 116, 152, 115],
      [255, 214, 78, 115],
      [98, 232, 198, 115],
      [152, 124, 255, 115],
    ];
    const outer = rainbow[animFrame % rainbow.length];
    const inner = rainbow[(animFrame + 1) % rainbow.length];
    canvas.fillRect(40, 20, 48, 38, outer);
    canvas.fillRect(46, 24, 36, 30, inner);
    const sparkle: RGBA = [255, 252, 224, 255];
    const gold: RGBA = [255, 216, 72, 255];
    const pts: Array<[number, number]> = pulse
      ? [
          [38, 18],
          [88, 18],
          [34, 38],
          [92, 38],
          [63, 11],
        ]
      : [
          [42, 15],
          [84, 15],
          [36, 33],
          [90, 33],
          [63, 13],
        ];
    for (const [sx, sy] of pts) {
      canvas.fillRect(sx, sy - 1, 1, 3, sparkle);
      canvas.fillRect(sx - 1, sy, 3, 1, gold);
    }
  }
}

const PIXEL_GLYPHS_5X5: Record<string, string[]> = {
  // ひらがな
  お: ["..#..", "#####", ".#.#.", "#..#.", ".##.#"],
  な: [".#...", "###.#", ".#..#", "#.##.", "..##."],
  か: [".#...", "####.", ".#..#", ".#.#.", "#..#."],
  す: ["..#..", "#####", "..##.", "..##.", ".#..."],
  い: ["#...#", "#...#", "#...#", "#..#.", ".##.."],
  た: [".#...", "####.", ".#..#", "#..##", "#...."],
  し: [".#...", ".#...", ".#...", ".#..#", "..##."],
  ん: [".#...", ".#...", "#.##.", "#..#.", "#..##"],
  め: [".#.#.", "#.###", "#.#.#", "#.#.#", ".#.#."],
  で: ["#####", "...#.", "..#.#", "..#..", "...##"],
  と: [".#...", ".#.#.", ".##..", ".#...", "..###"],
  う: [".###.", ".....", ".###.", "....#", ".###."],
  や: [".#.#.", "#####", ".#..#", ".#.#.", "..#.."],
  そ: ["###..", "..#..", "#####", "..#..", "...##"],
  じ: [".#.#.", ".#...", ".#...", ".#..#", "..##."],
  て: ["#####", "...#.", "..#..", "..#..", "...##"],
  あ: ["..#..", "#####", "..#.#", ".#.#.", ".##.#"],
  ぼ: ["#.#.#", "#####", "#.#..", "#.##.", "#.##."],
  け: ["#..#.", "#.###", "#..#.", "#..#.", ".#.#."],
  ち: ["..#..", "#####", ".###.", "...#.", ".##.."],
  ゅ: [".....", ".#.#.", ".###.", ".#.#.", "..###"],
  せ: [".#.#.", "#####", ".#.#.", ".#...", "..###"],
  ぱ: ["#.#.#", "#.###", "#..#.", "#.##.", "#.##."],
  だ: [".#.#.", "####.", ".#..#", "#..##", "#...."],
  ゆ: [".#.#.", "#.###", "#.#.#", "#.##.", "...#."],
  き: ["#####", "..#..", "#####", "...#.", ".##.."],
  る: [".###.", "...#.", "..##.", "#..#.", ".##.."],
  ま: ["#####", "..#..", "#####", ".##..", ".##.#"],
  ふ: ["..#..", ".###.", "....#", "#.#.#", ".#.#."],
  り: ["#..#.", "#..#.", "#..#.", "...#.", "..#.."],
  さ: ["#####", "..#..", ".###.", "#....", ".###."],
  こ: [".###.", ".....", ".....", "#...#", ".###."],
  げ: ["#.#.#", "#.###", "#..#.", "#..#.", ".#.#."],
  よ: ["..#..", "..###", "..#..", ".##..", ".##.#"],
  わ: [".#...", "####.", ".#..#", "#...#", "#..#."],
  // カタカナ
  ヤ: [".#...", "#####", ".#.#.", "..#..", "..#.."],
  ッ: [".....", "#.#.#", "...#.", "..#..", ".#..."],
  タ: [".###.", "#..#.", ".##..", "..#..", ".#..."],
  ピ: ["#..#.", "####.", "#....", "#....", ".###."],
  カ: ["..#..", "#####", "..#.#", ".#..#", "#..#."],
  ゴ: ["###.#", "...#.", "...#.", "...#.", "####."],
  ホ: ["..#..", "#####", "..#..", "#.#.#", "#.#.#"],
  キ: ["#####", "..#..", "#####", "..#..", "..#.."],
  // 記号
  "!": ["..#..", "..#..", "..#..", ".....", "..#.."],
  "ー": [".....", ".....", "#####", ".....", "....."],
  "…": [".....", ".....", "#.#.#", ".....", "....."],
  " ": [".....", ".....", ".....", ".....", "....."],
};

export function resolvePetSpeechBubbleText(
  pet: GuildPetState,
  mood: PetMood,
  effect?: PetEffectKind,
  isSleeping = false,
): string {
  const stage = resolveStageFromLevel(pet.level);
  if (effect === "celebrate") return "おめでとう!";
  if (effect === "evolve") return "しんかした!";
  if (effect === "feed") return "おいしー!";
  if (effect === "play") return "ヤッター!";
  if (effect === "clean") return "ピカピカ!";
  if (pet.isSick) return "ゴホッ…";
  if (isSleeping) return "すやすや…";
  if (pet.activeAdventure) return "ぼうけんちゅう!";
  if (pet.visitingAlumni) return "せんぱいだ!";
  if (pet.weatherCondition === "rain") return "あめふり!";
  if (pet.weatherCondition === "snow") return "ゆきだるま!";
  if (stage === 0) return "ピキッ…";
  if (mood === "hungry") return "おなかすいた";
  if (mood === "dirty") return "そうじして";
  if (mood === "sulky") return "あそんでー";
  if (mood === "ecstatic") return "さいこう!";
  return "げんきだよ!";
}

function drawSpeechBubble(
  canvas: PixelCanvas,
  text: string,
  animFrame: number,
): void {
  const chars = Array.from(text).slice(0, 9);
  if (chars.length === 0) return;

  const charW = 5;
  const charGap = 1;
  const textW = chars.length * (charW + charGap) - charGap;
  const padX = 4;
  const padY = 2;
  const boxW = textW + padX * 2;
  const boxH = 5 + padY * 2; // 9px

  const bx = Math.max(6, Math.min(LOGICAL_W - boxW - 6, Math.floor((LOGICAL_W - boxW) / 2)));
  const by = 5 + (animFrame % 2 === 0 ? 0 : 1);

  const bg: RGBA = [254, 253, 246, 245];
  const border: RGBA = [44, 38, 56, 255];
  const ink: RGBA = [44, 38, 56, 255];

  // レトロゲーム風ドット吹き出し本体（角丸1px欠け）
  canvas.fillRect(bx + 1, by, boxW - 2, boxH, bg);
  canvas.fillRect(bx, by + 1, boxW, boxH - 2, bg);
  // 外枠
  canvas.fillRect(bx + 1, by, boxW - 2, 1, border);
  canvas.fillRect(bx + 1, by + boxH - 1, boxW - 2, 1, border);
  canvas.fillRect(bx, by + 1, 1, boxH - 2, border);
  canvas.fillRect(bx + boxW - 1, by + 1, 1, boxH - 2, border);

  // 吹き出しのしっぽ（ペット側・中央下向き）
  const tailX = Math.floor(LOGICAL_W / 2) - 1;
  canvas.fillRect(tailX, by + boxH - 1, 3, 1, bg);
  canvas.fillRect(tailX - 1, by + boxH, 1, 1, border);
  canvas.fillRect(tailX, by + boxH, 3, 1, bg);
  canvas.fillRect(tailX + 3, by + boxH, 1, 1, border);
  canvas.fillRect(tailX, by + boxH + 1, 1, 1, border);
  canvas.fillRect(tailX + 1, by + boxH + 1, 1, 1, bg);
  canvas.fillRect(tailX + 2, by + boxH + 1, 1, 1, border);
  canvas.fillRect(tailX + 1, by + boxH + 2, 1, 1, border);

  // 5x5 ドット文字描画
  let cursorX = bx + padX;
  const textY = by + padY;
  for (const ch of chars) {
    const glyph = PIXEL_GLYPHS_5X5[ch];
    if (glyph) {
      for (let gy = 0; gy < glyph.length; gy++) {
        const row = glyph[gy];
        for (let gx = 0; gx < row.length; gx++) {
          if (row[gx] === "#") {
            canvas.setPixel(cursorX + gx, textY + gy, ink);
          }
        }
      }
    } else {
      // 未登録文字は小さなドットで表現
      canvas.fillRect(cursorX + 1, textY + 2, 2, 2, ink);
    }
    cursorX += charW + charGap;
  }
}

function drawRoomAmbientAnimations(
  canvas: PixelCanvas,
  theme: GuildPetRoomTheme,
  decor: GuildPetDecor,
  isSleeping: boolean,
  frame: number,
): void {
  // 1. 部屋テーマ固有の動く背景エフェクト
  if (theme === "default" || theme === "tatami") {
    // 暖炉の火の粉／和室のあったかお茶湯気
    const spark1: RGBA = theme === "default" ? [255, 168, 56, 235] : [255, 250, 240, 190];
    const spark2: RGBA = theme === "default" ? [255, 224, 96, 235] : [236, 226, 212, 170];
    const rise = (frame * 3) % 12;
    canvas.fillRect(14 + (frame % 2), 44 - rise, 2, 2, spark1);
    canvas.fillRect(20 - (frame % 2), 48 - ((rise + 5) % 12), 2, 2, spark2);
    canvas.fillRect(17, 46 - ((rise + 8) % 12), 1, 2, spark1);
  } else if (theme === "space") {
    // 流れ星＆瞬く星々
    const sx = 20 + frame * 18;
    const sy = 10 + frame * 4;
    canvas.fillRect(sx, sy, 3, 1, [255, 252, 224, 255]);
    canvas.fillRect(sx - 4, sy - 1, 4, 1, [212, 236, 255, 190]);
    canvas.fillRect(sx - 7, sy - 2, 3, 1, [148, 198, 255, 120]);
    if (frame % 2 === 0) {
      canvas.fillRect(35, 21, 1, 3, [255, 252, 212, 240]);
      canvas.fillRect(34, 22, 3, 1, [255, 252, 212, 240]);
    } else {
      canvas.fillRect(96, 14, 1, 3, [255, 252, 212, 240]);
      canvas.fillRect(95, 15, 3, 1, [255, 252, 212, 240]);
    }
  } else if (theme === "amusement") {
    // 観覧車（中心 101, 25）のゴンドラ回転＆ネオン点滅
    const cx = 101;
    const cy = 25;
    const r = 10;
    const gondolaColors: RGBA[] = [
      [255, 224, 72, 255],
      [96, 218, 255, 255],
      [118, 236, 128, 255],
      [255, 132, 198, 255],
    ];
    for (let i = 0; i < 4; i++) {
      const angle = ((i * 2 + frame) * Math.PI) / 4;
      const gx = Math.round(cx + Math.cos(angle) * r) - 1;
      const gy = Math.round(cy + Math.sin(angle) * r) - 1;
      canvas.fillRect(gx, gy, 3, 3, gondolaColors[i]);
    }
  } else if (theme === "onsen") {
    // 露天風呂から立ち上る湯気
    const steam: RGBA = [255, 255, 255, 165];
    const lift = (frame * 3) % 10;
    canvas.fillRect(24 + (frame % 2), 48 - lift, 3, 4, steam);
    canvas.fillRect(92 - (frame % 2), 50 - ((lift + 4) % 10), 3, 4, steam);
    canvas.fillRect(36, 52 - ((lift + 7) % 10), 2, 3, steam);
  } else if (theme === "beach") {
    // 波打ち際のきらめき＆波しぶき
    const waveX = frame % 2 === 0 ? 0 : 3;
    const foam: RGBA = [242, 252, 255, 220];
    canvas.fillRect(10 + waveX, 46, 18, 2, foam);
    canvas.fillRect(88 - waveX, 46, 22, 2, foam);
    canvas.fillRect(42 + waveX, 43, 6, 1, [255, 252, 212, 220]);
  } else if (theme === "camp") {
    // キャンプ場の焚き火の火の粉＆ホタル
    const spark: RGBA = [255, 178, 62, 240];
    const firefly: RGBA = [232, 255, 138, 235];
    const dy = frame % 2 === 0 ? 0 : -2;
    canvas.fillRect(22 + frame, 26 + dy, 2, 2, firefly);
    canvas.fillRect(98 - frame, 30 - dy, 2, 2, firefly);
    canvas.fillRect(34, 42 - (frame * 2) % 8, 2, 2, spark);
  } else if (theme === "library") {
    // 魔法書庫の浮遊マナ粒子
    const mana1: RGBA = [212, 152, 255, 235];
    const mana2: RGBA = [255, 224, 118, 235];
    const dy = frame % 2 === 0 ? 0 : -2;
    canvas.fillRect(26, 24 + dy, 2, 2, mana1);
    canvas.fillRect(96, 20 - dy, 2, 2, mana2);
    canvas.fillRect(84, 38 + dy, 2, 2, mana1);
  } else if (theme === "sky") {
    // 天空のお城の光の羽根＆流れる雲
    const feather: RGBA = [255, 252, 240, 230];
    canvas.fillRect(24 + frame * 2, 16 + frame * 3, 3, 1, feather);
    canvas.fillRect(94 - frame * 2, 22 + frame * 2, 3, 1, feather);
  } else if (theme === "cyber") {
    // 電脳空間の落下ネオンデータ粒
    const neon1: RGBA = [64, 246, 255, 220];
    const neon2: RGBA = [255, 78, 204, 220];
    const dy = (frame * 5) % 30;
    canvas.fillRect(16, 10 + dy, 2, 4, neon1);
    canvas.fillRect(108, 12 + ((dy + 12) % 30), 2, 4, neon2);
    canvas.fillRect(32, 8 + ((dy + 20) % 30), 1, 3, neon1);
  }

  // 2. 家具固有の環境アニメーション（各家具の描画座標に同期）
  if (decor === "aquarium") {
    // 左奥水槽 (x:10..28, y:40..50) の中で泡がぷくぷく上昇＋熱帯魚の遊泳
    const bubble: RGBA = [232, 252, 255, 240];
    const rise = (frame * 2) % 8;
    canvas.fillRect(14, 47 - rise, 1, 1, bubble);
    canvas.fillRect(23, 48 - ((rise + 4) % 8), 2, 1, bubble);
    const fishX = 12 + (frame % 4) * 3;
    canvas.fillRect(fishX, 42, 3, 2, [255, 134, 62, 255]);
  } else if (decor === "arcade") {
    // 左奥ゲーム筐体 (x:13..23, y:36..43) の画面ドット点滅
    const screenColor: RGBA =
      frame % 2 === 0 ? [84, 242, 255, 255] : [255, 108, 184, 255];
    canvas.fillRect(14 + (frame % 4), 38, 3, 2, screenColor);
    canvas.fillRect(19, 40 - (frame % 2), 2, 2, [255, 226, 76, 255]);
  } else if (decor === "cake") {
    // 右前ケーキ (x:94..104, y:45..54) のロウソク炎ゆらぎ
    const flame: RGBA =
      frame % 2 === 0 ? [255, 236, 98, 255] : [255, 168, 52, 255];
    canvas.fillRect(98, 42 + (frame % 2), 2, 2, flame);
  } else if (decor === "plushie") {
    // 右前ぬいぐるみ (x:92..104, y:44..58) の頭上にミニハート
    const hy = 39 + (frame % 2 === 0 ? 0 : -1);
    canvas.fillRect(97, hy, 2, 2, [255, 134, 178, 230]);
  } else if (decor === "bookshelf") {
    // 左奥本棚 (x:8..26, y:30..52) のキラキラ光粒
    if (frame % 2 === 0) {
      canvas.fillRect(12, 33, 2, 2, [255, 236, 152, 220]);
      canvas.fillRect(21, 44, 2, 2, [255, 236, 152, 220]);
    }
  }

  // 3. BGM 風ドット音符アイコン（右下・フレーム内側）
  const noteColor: RGBA = isSleeping
    ? [164, 206, 255, 210]
    : frame % 2 === 0
      ? [255, 232, 92, 240]
      : [122, 238, 255, 240];
  const nx = 113;
  const ny = 58 + (frame % 2 === 0 ? 0 : -1);
  // 8分音符（♪）ドットアイコン
  canvas.fillRect(nx + 2, ny, 4, 1, noteColor);
  canvas.fillRect(nx + 2, ny + 1, 1, 5, noteColor);
  canvas.fillRect(nx + 5, ny + 1, 1, 4, noteColor);
  canvas.fillRect(nx, ny + 4, 3, 2, noteColor);
  canvas.fillRect(nx + 3, ny + 3, 3, 2, noteColor);
  // ミニイコライザー（起床時のみピョコピョコ）
  if (!isSleeping) {
    const h1 = frame % 2 === 0 ? 4 : 2;
    const h2 = frame % 2 === 0 ? 2 : 5;
    canvas.fillRect(nx - 5, 64 - h1, 2, h1, noteColor);
    canvas.fillRect(nx - 2, 64 - h2, 2, h2, noteColor);
  }
}

function drawVisitingAlumni(
  canvas: PixelCanvas,
  alumni: GuildPetHomecomingVisit | undefined,
  animFrame: number,
): void {
  if (!alumni) return;

  const sprite = MASTER_SPRITES[alumni.species] ?? MASTER_SPRITES.cat;
  const colors = alumni.isShiny
    ? (SHINY_COLORS[alumni.species] ?? SHINY_COLORS.cat)
    : (SPECIES_COLORS[alumni.species] ?? SPECIES_COLORS.cat);

  const bob = animFrame % 2 === 0 ? 0 : -1;
  const ax = 86;
  const ay = 30 + bob;

  // 足元の影
  canvas.fillRect(88, 60, 26, 3, [120, 100, 96, 100]);

  const palette: Record<string, RGBA> = {
    k: colors.dark,
    M: colors.main,
    S: colors.sub,
    A: colors.accent,
    C: colors.cheek,
    G: [255, 214, 64, 255],
    "1": [44, 34, 46, 255],
    "2": [44, 34, 46, 255],
  };

  // 殿堂入り先輩ペットを隣に描画
  canvas.drawSprite(ax, ay, sprite, palette, 2);

  // 先輩ペットとの仲良しハート＆キラキラ
  const heartY = animFrame % 2 === 0 ? 22 : 20;
  const pink: RGBA = [255, 112, 162, 255];
  canvas.fillRect(81, heartY, 2, 2, pink);
  canvas.fillRect(84, heartY, 2, 2, pink);
  canvas.fillRect(81, heartY + 2, 5, 2, pink);
  canvas.fillRect(82, heartY + 4, 3, 1, pink);
  canvas.fillRect(83, heartY + 5, 1, 1, pink);

  // 殿堂入りの金星バッジ（頭上）
  const starColor: RGBA =
    alumni.evolutionRoute === "moon"
      ? [164, 206, 255, 255]
      : [255, 224, 86, 255];
  canvas.fillRect(ax + 15, ay - 5, 2, 4, starColor);
  canvas.fillRect(ax + 14, ay - 4, 4, 2, starColor);
}

function drawWeatherEventOverlay(
  canvas: PixelCanvas,
  weather: GuildPetWeatherCondition | undefined,
  petX: number,
  petY: number,
  stage: number,
  animFrame: number,
): void {
  if (!weather || weather === "cloudy") return;

  if (weather === "rain") {
    // 雨の日は黄色いカッパ（フード＆ポンチョ）を自動装備
    if (stage >= 1) {
      const coat: RGBA = [252, 212, 46, 255];
      const coatShade: RGBA = [226, 176, 22, 255];
      const button: RGBA = [244, 112, 52, 255];
      // フード上部
      canvas.fillRect(petX + 6, petY + 3, 20, 4, coat);
      canvas.fillRect(petX + 5, petY + 6, 3, 8, coat);
      canvas.fillRect(petX + 24, petY + 6, 3, 8, coat);
      canvas.fillRect(petX + 7, petY + 2, 18, 1, coatShade);
      // ポンチョ胴体カバー
      canvas.fillRect(petX + 5, petY + 21, 22, 7, coat);
      canvas.fillRect(petX + 5, petY + 27, 22, 1, coatShade);
      canvas.fillRect(petX + 15, petY + 22, 2, 2, button);
      canvas.fillRect(petX + 15, petY + 25, 2, 2, button);
    }
    // 雨しずくアニメーション
    const drop: RGBA = [118, 184, 248, 210];
    const dy = (animFrame * 4) % 12;
    for (let x = 10; x < LOGICAL_W - 8; x += 14) {
      const y = 8 + ((x * 3 + dy) % 44);
      canvas.fillRect(x, y, 1, 4, drop);
      canvas.fillRect(x - 1, y + 3, 1, 2, drop);
    }
  } else if (weather === "snow") {
    // 雪の日はお部屋に雪だるまが出現！
    const sx = 16;
    const sy = 40;
    const snow: RGBA = [248, 252, 255, 255];
    const snowShade: RGBA = [212, 226, 242, 255];
    const scarf: RGBA = [232, 62, 78, 255];
    const hat: RGBA = [72, 118, 188, 255];
    const eye: RGBA = [36, 40, 52, 255];
    const carrot: RGBA = [248, 134, 42, 255];
    // 影
    canvas.fillRect(sx, sy + 18, 12, 2, [120, 110, 120, 95]);
    // 下の雪玉
    canvas.fillRect(sx + 1, sy + 10, 10, 8, snow);
    canvas.fillRect(sx + 2, sy + 17, 8, 1, snowShade);
    // 上の雪玉（頭）
    canvas.fillRect(sx + 2, sy + 3, 8, 7, snow);
    // バケツ帽子
    canvas.fillRect(sx + 3, sy, 6, 3, hat);
    canvas.fillRect(sx + 2, sy + 2, 8, 1, hat);
    // 目＆にんじん鼻
    canvas.fillRect(sx + 4, sy + 5, 1, 1, eye);
    canvas.fillRect(sx + 7, sy + 5, 1, 1, eye);
    canvas.fillRect(sx + 5, sy + 6, 3, 1, carrot);
    // 赤いマフラー（ゆらゆら）
    canvas.fillRect(sx + 2, sy + 9, 8, 2, scarf);
    canvas.fillRect(sx + (animFrame % 2 === 0 ? 8 : 9), sy + 11, 2, 3, scarf);

    // 舞い落ちる雪の結晶
    const flake: RGBA = [250, 252, 255, 235];
    const dy = (animFrame * 3) % 16;
    for (let x = 8; x < LOGICAL_W - 6; x += 15) {
      const y = 6 + ((x * 5 + dy) % 48);
      const drift = animFrame % 2 === 0 ? 0 : 1;
      canvas.fillRect(x + drift, y, 2, 2, flake);
    }
  } else if (weather === "clear") {
    // 晴れの日のきらめく日差し
    const sunRay: RGBA = [255, 244, 152, animFrame % 2 === 0 ? 110 : 145];
    canvas.fillRect(98, 6, 16, 4, sunRay);
    canvas.fillRect(92, 10, 14, 4, sunRay);
    canvas.fillRect(86, 14, 12, 4, sunRay);
  }
}

function drawSleepZzz(canvas: PixelCanvas, frame = 0): void {
  const zColor: RGBA = [176, 212, 255, 255];
  const zMini = ["zzz", "..z", ".z.", "zzz"];
  const lift = frame % 2 === 0 ? 0 : -2;
  canvas.drawSprite(82, 22 + lift, zMini, { z: zColor }, 1);
  canvas.drawSprite(88, 14 + lift, zMini, { z: [212, 232, 255, 255] }, 1);
}

function renderPetFrameCanvas(
  pet: GuildPetState,
  effect: PetEffectKind,
  now: Date,
  frame: number,
): PixelCanvas {
  const canvas = new PixelCanvas(LOGICAL_W, LOGICAL_H);
  const stage = resolveStageFromLevel(pet.level);
  const mood = resolvePetMood(pet);
  const timeOfDay = resolvePetTimeOfDay(now);
  const theme: GuildPetRoomTheme = pet.roomTheme ?? "default";
  const accessory: GuildPetAccessory = pet.accessory ?? "none";
  const decor: GuildPetDecor = pet.decor ?? "none";
  const buddy: GuildPetBuddy = pet.buddy ?? "none";
  const effectiveSeason = resolveEffectiveSeason(pet.season, now);
  const isShiny = Boolean(pet.isShiny);
  const isSleeping = stage >= 1 && isPetSleepingTime(now) && !effect;

  drawRoomBackground(
    canvas,
    theme,
    timeOfDay,
    mood,
    stage,
    pet.cleanliness,
    pet.hunger,
  );
  drawRoomDecor(canvas, decor);
  drawRoomAmbientAnimations(canvas, theme, decor, isSleeping, frame);

  const jumpOffsets = [0, -5, -7, -2];
  const idleOffsets = [0, -1, 0, -1];
  const yOffset = isSleeping
    ? 0
    : effect === "play"
      ? jumpOffsets[frame % 4]
      : idleOffsets[frame % 4];

  if (isSleeping) {
    canvas.fillRect(42, 54, 44, 10, [132, 166, 232, 255]);
    canvas.fillRect(44, 52, 12, 5, [255, 252, 244, 255]);
  } else if (yOffset <= -4) {
    canvas.fillRect(54, 60, 20, 3, [120, 100, 96, 95]);
  } else {
    canvas.fillRect(48, 59, 32, 4, [120, 100, 96, 110]);
  }

  if (stage === 3 && pet.evolutionRoute) {
    drawEvolutionRouteAura(canvas, pet.evolutionRoute, frame);
  }

  const colorVariant: GuildPetColorVariant = pet.colorVariant ?? "default";
  const colors =
    colorVariant !== "default"
      ? CUSTOM_COLOR_PALETTES[colorVariant]
      : isShiny
        ? (SHINY_COLORS[pet.species] ?? SHINY_COLORS.cat)
        : (SPECIES_COLORS[pet.species] ?? SPECIES_COLORS.cat);

  const eyeColor: RGBA =
    mood === "sulky"
      ? [164, 48, 48, 255]
      : mood === "ecstatic"
        ? [44, 34, 46, 255]
        : colors.dark;

  const palette: Record<string, RGBA> = {
    k: colors.dark,
    M: colors.main,
    S: colors.sub,
    A: colors.accent,
    C:
      mood === "ecstatic" || effect === "feed" || effect === "play"
        ? colors.cheek
        : colors.main,
    G: [255, 214, 64, 255],
    "1": eyeColor,
    "2": eyeColor,
  };

  let sprite: string[];
  if (stage === 0) {
    sprite = EGG_SPRITE;
  } else if (stage === 1) {
    sprite = BABY_SPRITES[pet.species] ?? BABY_SPRITES.cat;
  } else if (stage === 2) {
    sprite = YOUNG_SPRITES[pet.species] ?? YOUNG_SPRITES.cat;
  } else {
    sprite = MASTER_SPRITES[pet.species] ?? MASTER_SPRITES.cat;
  }

  const petX = 48;
  const petY = (isSleeping ? 30 : 28) + yOffset;

  if (stage >= 1) {
    drawPetAccessoryBehind(canvas, accessory, petX, petY);
  }

  canvas.drawSprite(petX, petY, sprite, palette, 2);

  if (stage >= 1) {
    const isBlinking = !isSleeping && frame === 2 && mood !== "sulky";
    if (isSleeping) {
      canvas.fillRect(petX + 8, petY + 12, 16, 4, colors.main);
      canvas.fillRect(petX + 9, petY + 15, 4, 1, colors.dark);
      canvas.fillRect(petX + 19, petY + 15, 4, 1, colors.dark);
      canvas.fillRect(44, 56, 40, 8, [164, 194, 248, 255]);
      canvas.fillRect(44, 56, 40, 2, [255, 255, 255, 255]);
      drawSleepZzz(canvas, frame);
    } else if (isBlinking) {
      // まばたき
      canvas.fillRect(petX + 8, petY + 12, 16, 4, colors.main);
      canvas.fillRect(petX + 9, petY + 15, 4, 1, colors.dark);
      canvas.fillRect(petX + 19, petY + 15, 4, 1, colors.dark);
    } else if (mood === "ecstatic") {
      canvas.fillRect(petX + 10, petY + 14, 2, 2, [255, 255, 255, 255]);
      canvas.fillRect(petX + 20, petY + 14, 2, 2, [255, 255, 255, 255]);
    } else if (mood === "sulky") {
      canvas.fillRect(petX + 8, petY + 12, 16, 2, colors.main);
    }
    drawPetAccessory(canvas, accessory, petX, petY);
    if (pet.isSick) {
      drawSickOverlay(canvas, petX, petY, frame);
    }
  }

  drawBuddy(canvas, buddy, frame);
  drawVisitingAlumni(canvas, pet.visitingAlumni, frame);
  drawWeatherEventOverlay(canvas, pet.weatherCondition, petX, petY, stage, frame);
  drawSeasonOverlay(canvas, effectiveSeason, frame);
  drawStatusEffects(canvas, mood, isShiny, effect, frame);
  const bubbleText = resolvePetSpeechBubbleText(pet, mood, effect, isSleeping);
  drawSpeechBubble(canvas, bubbleText, frame);
  drawCardFrame(canvas, pet.frame ?? "none", frame);

  return canvas;
}

export function renderPetCardPng(
  pet: GuildPetState,
  effect?: PetEffectKind,
  now: Date = new Date(),
): Buffer {
  return renderPetFrameCanvas(pet, effect, now, 0).toUpscaledPng(SCALE);
}

export function renderPetCardGif(
  pet: GuildPetState,
  effect?: PetEffectKind,
  now: Date = new Date(),
): Buffer {
  const frames: GifFrameInput[] = [];
  const delayCs = effect === "play" ? 22 : 34;
  for (let f = 0; f < 4; f++) {
    const canvas = renderPetFrameCanvas(pet, effect, now, f);
    frames.push({
      rgba: canvas.toUpscaledRgba(GIF_SCALE),
      delayCs,
    });
  }
  return encodeAnimatedGif(PET_GIF_WIDTH, PET_GIF_HEIGHT, frames);
}
