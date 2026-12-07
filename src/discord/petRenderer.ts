import zlib from "node:zlib";
import type { GuildPetSpecies, GuildPetState } from "../state/types.js";

const LOGICAL_W = 128;
const LOGICAL_H = 72;
const SCALE = 4;
export const PET_IMAGE_WIDTH = LOGICAL_W * SCALE; // 512
export const PET_IMAGE_HEIGHT = LOGICAL_H * SCALE; // 288

export type PetMood = "ecstatic" | "normal" | "hungry" | "sulky" | "dirty";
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
      raw[rowStart] = 0; // PNG filter type 0 (None)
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

// CRC32 table for PNG chunks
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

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

function resolveStageFromLevel(level: number): number {
  if (level >= 15) return 3;
  if (level >= 7) return 2;
  if (level >= 3) return 1;
  return 0;
}

// 種族別カラーパレット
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
};

// Stage 0: タマゴ (16x16)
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

// Stage 1: ベイビー（種族別 16x16）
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
};

// Stage 2: ヤング（16x16）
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
};

// Stage 3: マスター最終進化（16x16・王冠/オーラ/炎翼）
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
};

function drawRoomBackground(
  canvas: PixelCanvas,
  mood: PetMood,
  stage: number,
  cleanliness: number,
  hunger: number,
): void {
  // 壁紙（ステージ3は少し豪華なクリームゴールド調）
  const wallA: RGBA =
    stage === 3 ? [255, 246, 218, 255] : [236, 244, 255, 255];
  const wallB: RGBA =
    stage === 3 ? [248, 236, 198, 255] : [224, 236, 252, 255];

  for (let x = 0; x < LOGICAL_W; x++) {
    const col = Math.floor(x / 8) % 2 === 0 ? wallA : wallB;
    canvas.fillRect(x, 0, 1, 48, col);
  }

  // 幅木（壁と床の境界）
  canvas.fillRect(0, 46, LOGICAL_W, 2, [196, 166, 132, 255]);

  // 木目の床
  canvas.fillRect(0, 48, LOGICAL_W, 24, [218, 178, 130, 255]);
  for (let y = 52; y < LOGICAL_H; y += 6) {
    canvas.fillRect(0, y, LOGICAL_W, 1, [196, 154, 108, 255]);
  }

  // ラグマット（中央）
  canvas.fillRect(36, 52, 56, 16, [252, 224, 228, 255]);
  canvas.fillRect(38, 54, 52, 12, [255, 240, 242, 255]);

  // 窓（左上）
  const skyColor: RGBA =
    mood === "ecstatic"
      ? [112, 206, 255, 255]
      : mood === "hungry" || mood === "sulky"
        ? [164, 180, 202, 255]
        : [148, 216, 255, 255];
  canvas.fillRect(10, 8, 26, 22, [156, 114, 78, 255]); // 窓枠
  canvas.fillRect(12, 10, 22, 18, skyColor);
  // 窓の太陽 or 雲
  if (mood === "ecstatic" || mood === "normal") {
    canvas.fillRect(15, 13, 5, 5, [255, 232, 92, 255]);
    canvas.fillRect(24, 19, 8, 3, [255, 255, 255, 255]);
    canvas.fillRect(26, 17, 4, 2, [255, 255, 255, 255]);
  } else {
    canvas.fillRect(15, 16, 12, 4, [222, 228, 238, 255]);
    canvas.fillRect(18, 14, 7, 2, [222, 228, 238, 255]);
  }
  // 窓の十字格子
  canvas.fillRect(22, 10, 2, 18, [156, 114, 78, 255]);
  canvas.fillRect(12, 18, 22, 2, [156, 114, 78, 255]);

  // 観葉植物（右奥）
  canvas.fillRect(104, 38, 10, 9, [198, 114, 76, 255]); // 植木鉢
  canvas.fillRect(103, 37, 12, 2, [218, 132, 92, 255]);
  canvas.fillRect(108, 30, 2, 8, [68, 148, 78, 255]);
  canvas.fillRect(104, 28, 5, 4, [82, 176, 94, 255]);
  canvas.fillRect(109, 26, 6, 5, [94, 192, 104, 255]);
  canvas.fillRect(106, 24, 4, 4, [108, 206, 116, 255]);

  // ごはん皿（左下）
  canvas.fillRect(14, 58, 14, 5, [238, 98, 106, 255]);
  canvas.fillRect(16, 59, 10, 2, [255, 255, 255, 255]);
  if (hunger >= 30) {
    // 皿にごはんが入っている
    canvas.fillRect(17, 56, 8, 3, [178, 112, 58, 255]);
    canvas.fillRect(19, 55, 4, 2, [214, 146, 82, 255]);
  }

  // 汚れ（cleanliness < 40 なら床にほこりドット出現）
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

function drawStatusEffects(
  canvas: PixelCanvas,
  mood: PetMood,
  effect?: PetEffectKind,
): void {
  // ハート（絶好調 or feed/evolve）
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

  if (mood === "ecstatic" || effect === "evolve") {
    canvas.drawSprite(84, 16, heart, heartPalette, 1);
    canvas.drawSprite(38, 18, sparkle, sparklePalette, 1);
    canvas.drawSprite(90, 28, sparkle, sparklePalette, 1);
  }

  if (mood === "hungry") {
    // 空腹の吹き出し（白い雲＋「？」風ドット）
    canvas.fillRect(82, 12, 16, 11, [255, 255, 255, 255]);
    canvas.fillRect(83, 23, 3, 2, [255, 255, 255, 255]);
    canvas.fillRect(86, 15, 8, 5, [212, 134, 72, 255]);
    canvas.fillRect(84, 17, 2, 2, [242, 236, 224, 255]);
    canvas.fillRect(94, 17, 2, 2, [242, 236, 224, 255]);
  } else if (mood === "sulky") {
    // 拗ね・ムッとマーク
    canvas.fillRect(84, 16, 2, 6, [238, 86, 86, 255]);
    canvas.fillRect(82, 18, 6, 2, [238, 86, 86, 255]);
  } else if (mood === "dirty") {
    // 汗マーク
    canvas.fillRect(84, 18, 3, 5, [96, 188, 255, 255]);
    canvas.fillRect(85, 16, 1, 2, [96, 188, 255, 255]);
  }

  // アクション直後の演出
  if (effect === "feed") {
    canvas.drawSprite(84, 14, heart, heartPalette, 1);
  } else if (effect === "play") {
    // ボール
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
): Buffer {
  const canvas = new PixelCanvas(LOGICAL_W, LOGICAL_H);
  const stage = resolveStageFromLevel(pet.level);
  const mood = resolvePetMood(pet);

  drawRoomBackground(canvas, mood, stage, pet.cleanliness, pet.hunger);

  // ペットの影
  canvas.fillRect(48, 59, 32, 4, [186, 152, 134, 150]);

  const colors = SPECIES_COLORS[pet.species] ?? SPECIES_COLORS.cat;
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
    C: mood === "ecstatic" || effect === "feed" || effect === "play"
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

  // 16x16 スプライトを 2x (32x32 論理px) で中央に配置
  const petX = 48;
  const petY = 28;
  canvas.drawSprite(petX, petY, sprite, palette, 2);

  // 表情の微調整（にっこり目のハイライト / ジト目のまぶた）
  if (stage >= 1) {
    if (mood === "ecstatic") {
      // キラキラ白目ハイライト
      canvas.fillRect(petX + 10, petY + 14, 2, 2, [255, 255, 255, 255]);
      canvas.fillRect(petX + 20, petY + 14, 2, 2, [255, 255, 255, 255]);
    } else if (mood === "sulky") {
      // まぶたでジト目表現
      canvas.fillRect(petX + 8, petY + 12, 16, 2, colors.main);
    }
  }

  drawStatusEffects(canvas, mood, effect);

  return canvas.toUpscaledPng(SCALE);
}
