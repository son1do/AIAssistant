import type {
  GuildPetAccessory,
  GuildPetBuddy,
  GuildPetDecor,
  GuildPetEvolutionRoute,
  GuildPetFrame,
  GuildPetHomecomingVisit,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetState,
  GuildPetWeatherCondition,
} from "../../../state/types.js";
import {
  LOGICAL_H,
  LOGICAL_W,
  type PetEffectKind,
  type PetMood,
  type PetTimeOfDay,
  type PixelCanvas,
  resolveStageFromLevel,
  type RGBA,
} from "./canvas.js";
import {
  BABY_SPRITES,
  CUSTOM_COLOR_PALETTES,
  MASTER_SPRITES,
  PIXEL_GLYPHS_5X5,
  SHINY_COLORS,
  SPECIES_COLORS,
} from "./sprites.js";

export function getSkyColors(timeOfDay: PetTimeOfDay, mood: PetMood): {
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

export function drawSkyWindow(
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

export function drawRoomBackground(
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

export function drawRoomDecor(canvas: PixelCanvas, decor: GuildPetDecor): void {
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

export function drawBuddy(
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

export function drawSeasonOverlay(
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

export function drawPetAccessoryBehind(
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

export function drawPetAccessory(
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

export function drawStatusEffects(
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

export function drawCardFrame(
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

export function drawSickOverlay(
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

export function drawEvolutionRouteAura(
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

export function drawSpeechBubble(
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

export function drawRoomAmbientAnimations(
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

export function drawVisitingAlumni(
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

export function drawWeatherEventOverlay(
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

export function drawSleepZzz(canvas: PixelCanvas, frame = 0): void {
  const zColor: RGBA = [176, 212, 255, 255];
  const zMini = ["zzz", "..z", ".z.", "zzz"];
  const lift = frame % 2 === 0 ? 0 : -2;
  canvas.drawSprite(82, 22 + lift, zMini, { z: zColor }, 1);
  canvas.drawSprite(88, 14 + lift, zMini, { z: [212, 232, 255, 255] }, 1);
}

