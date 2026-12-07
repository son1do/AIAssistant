import zlib from "node:zlib";
import type {
  GuildPetAccessory,
  GuildPetRoomTheme,
  GuildPetSpecies,
  GuildPetState,
} from "../state/types.js";

const LOGICAL_W = 128;
const LOGICAL_H = 72;
const SCALE = 4;
export const PET_IMAGE_WIDTH = LOGICAL_W * SCALE; // 512
export const PET_IMAGE_HEIGHT = LOGICAL_H * SCALE; // 288

export type PetMood = "ecstatic" | "normal" | "hungry" | "sulky" | "dirty";
export type PetTimeOfDay = "morning" | "day" | "evening" | "night";
export type PetEffectKind = "feed" | "play" | "clean" | "evolve" | undefined;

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

function drawPetAccessory(
  canvas: PixelCanvas,
  accessory: GuildPetAccessory,
  petX: number,
  petY: number,
): void {
  if (accessory === "none") return;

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
  }
}

function drawStatusEffects(
  canvas: PixelCanvas,
  mood: PetMood,
  isShiny: boolean,
  effect?: PetEffectKind,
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

  if (effect === "feed") {
    canvas.drawSprite(84, 14, heart, heartPalette, 1);
  } else if (effect === "play") {
    canvas.fillRect(86, 54, 6, 6, [255, 212, 64, 255]);
    canvas.fillRect(87, 55, 2, 2, [255, 246, 184, 255]);
    canvas.drawSprite(86, 18, sparkle, sparklePalette, 1);
  } else if (effect === "clean") {
    canvas.drawSprite(38, 20, sparkle, sparklePalette, 1);
    canvas.drawSprite(86, 18, sparkle, sparklePalette, 1);
    canvas.drawSprite(92, 40, sparkle, sparklePalette, 1);
  }
}

export function renderPetCardPng(
  pet: GuildPetState,
  effect?: PetEffectKind,
  now: Date = new Date(),
): Buffer {
  const canvas = new PixelCanvas(LOGICAL_W, LOGICAL_H);
  const stage = resolveStageFromLevel(pet.level);
  const mood = resolvePetMood(pet);
  const timeOfDay = resolvePetTimeOfDay(now);
  const theme: GuildPetRoomTheme = pet.roomTheme ?? "default";
  const accessory: GuildPetAccessory = pet.accessory ?? "none";
  const isShiny = Boolean(pet.isShiny);

  drawRoomBackground(
    canvas,
    theme,
    timeOfDay,
    mood,
    stage,
    pet.cleanliness,
    pet.hunger,
  );

  canvas.fillRect(48, 59, 32, 4, [120, 100, 96, 110]);

  const colors = isShiny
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
  const petY = 28;
  canvas.drawSprite(petX, petY, sprite, palette, 2);

  if (stage >= 1) {
    if (mood === "ecstatic") {
      canvas.fillRect(petX + 10, petY + 14, 2, 2, [255, 255, 255, 255]);
      canvas.fillRect(petX + 20, petY + 14, 2, 2, [255, 255, 255, 255]);
    } else if (mood === "sulky") {
      canvas.fillRect(petX + 8, petY + 12, 16, 2, colors.main);
    }
    drawPetAccessory(canvas, accessory, petX, petY);
  }

  drawStatusEffects(canvas, mood, isShiny, effect);

  return canvas.toUpscaledPng(SCALE);
}
