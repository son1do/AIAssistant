import { DISCORD_SAMPLE_RATE } from "./ttsEngine.js";

export type AmbientPresetId = "rain" | "fire" | "cafe" | "lofi" | "ocean";

export interface AmbientPreset {
  id: AmbientPresetId;
  emoji: string;
  label: string;
  description: string;
}

export const AMBIENT_PRESETS: readonly AmbientPreset[] = [
  { id: "rain", emoji: "🌧️", label: "雨音", description: "穏やかな雨と水滴のリラックス音" },
  { id: "fire", emoji: "🔥", label: "焚き火", description: "パチパチ弾ける薪と炎のゆらぎ" },
  { id: "cafe", emoji: "☕", label: "カフェ雑音", description: "落ち着いたカフェの環境ノイズ" },
  { id: "lofi", emoji: "🎵", label: "Lo-Fi Chill", description: "温かみのある作業用 Lo-Fi コード進行" },
  { id: "ocean", emoji: "🌊", label: "波の音", description: "寄せては返す穏やかな海岸の波" },
];

export const DEFAULT_AMBIENT_VOLUME = 35;

export function isAmbientPresetId(val: string): val is AmbientPresetId {
  return AMBIENT_PRESETS.some((p) => p.id === val);
}

export function getAmbientPreset(id: AmbientPresetId): AmbientPreset {
  return AMBIENT_PRESETS.find((p) => p.id === id) ?? AMBIENT_PRESETS[0];
}

const baseCache = new Map<AmbientPresetId, Buffer>();

function clamp16(v: number): number {
  return Math.max(-32767, Math.min(32767, Math.round(v * 32767)));
}

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

/**
 * 末尾 0.4 秒と先頭 0.4 秒をクロスフェードして継ぎ目ゼロのループ波形へ仕上げる
 */
function applySeamlessCrossfade(
  left: Float32Array,
  right: Float32Array,
  fadeSec = 0.4,
): Buffer {
  const totalFrames = left.length;
  const fadeFrames = Math.min(
    Math.floor(fadeSec * DISCORD_SAMPLE_RATE),
    Math.floor(totalFrames / 4),
  );
  const loopFrames = totalFrames - fadeFrames;
  const out = Buffer.allocUnsafe(loopFrames * 4);

  for (let i = 0; i < loopFrames; i++) {
    let l = left[i];
    let r = right[i];
    if (i < fadeFrames) {
      const a = i / fadeFrames;
      const tailIdx = loopFrames + i;
      l = l * a + left[tailIdx] * (1 - a);
      r = r * a + right[tailIdx] * (1 - a);
    }
    out.writeInt16LE(clamp16(l), i * 4);
    out.writeInt16LE(clamp16(r), i * 4 + 2);
  }
  return out;
}

function synthRainLoop(): Buffer {
  const frames = Math.floor(8.4 * DISCORD_SAMPLE_RATE);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const rand = makeSeededRng(1001);
  let lpL = 0;
  let lpR = 0;
  let b0L = 0;
  let b1L = 0;
  let b0R = 0;
  let b1R = 0;

  for (let i = 0; i < frames; i++) {
    const t = i / DISCORD_SAMPLE_RATE;
    const swell = 0.85 + 0.15 * Math.sin((2 * Math.PI * t) / 4.0);
    const wL = rand();
    const wR = rand();
    // 簡易ピンクノイズ＋ローパス
    b0L = 0.997 * b0L + wL * 0.045;
    b1L = 0.96 * b1L + wL * 0.14;
    b0R = 0.997 * b0R + wR * 0.045;
    b1R = 0.96 * b1R + wR * 0.14;
    lpL = lpL * 0.78 + (b0L + b1L + wL * 0.06) * 0.22;
    lpR = lpR * 0.78 + (b0R + b1R + wR * 0.06) * 0.22;

    // ランダムな水滴の粒
    const drop = Math.abs(rand()) > 0.9994 ? rand() * 0.28 : 0;
    left[i] = (lpL + drop) * swell * 0.75;
    right[i] = (lpR + drop * 0.7) * swell * 0.75;
  }
  return applySeamlessCrossfade(left, right);
}

function synthFireLoop(): Buffer {
  const frames = Math.floor(8.4 * DISCORD_SAMPLE_RATE);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const rand = makeSeededRng(2002);
  let rumbleL = 0;
  let rumbleR = 0;
  let crackleEnv = 0;
  let cracklePan = 0.5;

  for (let i = 0; i < frames; i++) {
    const t = i / DISCORD_SAMPLE_RATE;
    const flicker = 0.78 + 0.22 * Math.sin(2 * Math.PI * 0.65 * t) * Math.cos(2 * Math.PI * 1.1 * t);
    rumbleL = rumbleL * 0.985 + rand() * 0.09;
    rumbleR = rumbleR * 0.985 + rand() * 0.09;

    // 薪がパチッと弾けるクラックル
    if (Math.abs(rand()) > 0.9993) {
      crackleEnv = 0.55 + Math.abs(rand()) * 0.35;
      cracklePan = (rand() + 1) * 0.5;
    }
    const crackle = crackleEnv > 0.005 ? rand() * crackleEnv : 0;
    crackleEnv *= 0.988;

    left[i] = (rumbleL * flicker * 1.6 + crackle * (1 - cracklePan * 0.6)) * 0.7;
    right[i] = (rumbleR * flicker * 1.6 + crackle * (0.4 + cracklePan * 0.6)) * 0.7;
  }
  return applySeamlessCrossfade(left, right);
}

function synthCafeLoop(): Buffer {
  const frames = Math.floor(8.4 * DISCORD_SAMPLE_RATE);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const rand = makeSeededRng(3003);
  let warmL = 0;
  let warmR = 0;
  let clinkEnv = 0;
  let clinkPhase = 0;

  for (let i = 0; i < frames; i++) {
    const t = i / DISCORD_SAMPLE_RATE;
    const chatterMod =
      0.7 +
      0.18 * Math.sin(2 * Math.PI * 0.45 * t) +
      0.12 * Math.sin(2 * Math.PI * 1.3 * t + 1.1);
    warmL = warmL * 0.93 + rand() * 0.12;
    warmR = warmR * 0.93 + rand() * 0.12;

    // 遠くのカップが小さく鳴る音
    if (i % Math.floor(DISCORD_SAMPLE_RATE * 2.9) === Math.floor(DISCORD_SAMPLE_RATE * 1.1)) {
      clinkEnv = 0.14;
      clinkPhase = 0;
    }
    const clink =
      clinkEnv > 0.001
        ? (Math.sin(clinkPhase) * 0.6 + Math.sin(clinkPhase * 2.4) * 0.4) * clinkEnv
        : 0;
    clinkPhase += (2 * Math.PI * 2450) / DISCORD_SAMPLE_RATE;
    clinkEnv *= 0.9982;

    left[i] = (warmL * chatterMod + clink * 0.6) * 0.75;
    right[i] = (warmR * chatterMod + clink * 0.9) * 0.75;
  }
  return applySeamlessCrossfade(left, right);
}

function synthLofiLoop(): Buffer {
  // 80 BPM: 1拍=0.75s, 4小節(16拍)=12.0s でシームレスループ
  const beatSec = 0.75;
  const loopSec = beatSec * 16; // 12.0s
  const frames = Math.floor(loopSec * DISCORD_SAMPLE_RATE);
  const out = Buffer.allocUnsafe(frames * 4);
  const rand = makeSeededRng(4004);

  // Fmaj7 -> Em7 -> Dm7 -> Cmaj7
  const chords = [
    [174.61, 220.0, 261.63, 329.63],
    [164.81, 196.0, 246.94, 293.66],
    [146.83, 174.61, 220.0, 261.63],
    [130.81, 164.81, 196.0, 246.94],
  ];

  let vinylLp = 0;
  for (let i = 0; i < frames; i++) {
    const t = i / DISCORD_SAMPLE_RATE;
    const bar = Math.floor(t / (beatSec * 4)) % 4;
    const barT = t % (beatSec * 4);
    const beatT = t % beatSec;
    const beatIdx = Math.floor(t / beatSec) % 4;

    // 温かいエレピ風和音（少しデチューン＋ソフト減衰）
    const chord = chords[bar];
    const chordEnv =
      Math.min(1, barT / 0.04) *
      Math.exp(-barT * 0.62) *
      (barT > beatSec * 3.85 ? Math.max(0, (beatSec * 4 - barT) / (beatSec * 0.15)) : 1);
    let epL = 0;
    let epR = 0;
    for (let k = 0; k < chord.length; k++) {
      const f = chord[k];
      const wobble = 1 + 0.002 * Math.sin(2 * Math.PI * 0.5 * t + k);
      const s1 = Math.sin(2 * Math.PI * f * wobble * t);
      const s2 = Math.sin(2 * Math.PI * f * 2 * wobble * t) * 0.18;
      epL += (s1 + s2) * (k % 2 === 0 ? 0.28 : 0.2);
      epR += (s1 + s2) * (k % 2 === 0 ? 0.2 : 0.28);
    }

    // ソフトな Lo-Fi キック（1拍目・3拍目）
    let kick = 0;
    if ((beatIdx === 0 || beatIdx === 2) && beatT < 0.18) {
      const kEnv = Math.exp(-beatT * 22);
      const kFreq = 52 + 65 * Math.exp(-beatT * 30);
      kick = Math.sin(2 * Math.PI * kFreq * beatT) * kEnv * 0.32;
    }

    // 微かなレコードのチリチリ音
    vinylLp = vinylLp * 0.88 + rand() * 0.03;
    const dust = Math.abs(rand()) > 0.9996 ? rand() * 0.09 : 0;

    const l = (epL * chordEnv * 0.72 + kick + vinylLp + dust) * 0.85;
    const r = (epR * chordEnv * 0.72 + kick + vinylLp + dust) * 0.85;
    out.writeInt16LE(clamp16(l), i * 4);
    out.writeInt16LE(clamp16(r), i * 4 + 2);
  }
  return out;
}

function synthOceanLoop(): Buffer {
  // 7.0秒周期の波のうねり（完全周期なのでシームレス）
  const periodSec = 7.0;
  const frames = Math.floor((periodSec + 0.4) * DISCORD_SAMPLE_RATE);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const rand = makeSeededRng(5005);
  let lpL = 0;
  let lpR = 0;

  for (let i = 0; i < frames; i++) {
    const t = i / DISCORD_SAMPLE_RATE;
    const wave = 0.28 + 0.72 * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / periodSec)) ** 1.6;
    const pan = 0.5 + 0.2 * Math.sin((2 * Math.PI * t) / periodSec);
    const alpha = 0.05 + 0.16 * wave;
    lpL = lpL * (1 - alpha) + rand() * alpha;
    lpR = lpR * (1 - alpha) + rand() * alpha;
    left[i] = lpL * wave * (1.2 - pan * 0.4) * 1.1;
    right[i] = lpR * wave * (0.8 + pan * 0.4) * 1.1;
  }
  return applySeamlessCrossfade(left, right);
}

/**
 * 基準音量（100%）のシームレスループ PCM バッファを取得（キャッシュ付き）
 */
export function synthesizeAmbientLoopPcm(id: AmbientPresetId): Buffer {
  const cached = baseCache.get(id);
  if (cached) return cached;

  let buf: Buffer;
  switch (id) {
    case "rain":
      buf = synthRainLoop();
      break;
    case "fire":
      buf = synthFireLoop();
      break;
    case "cafe":
      buf = synthCafeLoop();
      break;
    case "lofi":
      buf = synthLofiLoop();
      break;
    case "ocean":
      buf = synthOceanLoop();
      break;
  }
  baseCache.set(id, buf);
  return buf;
}

/**
 * 16-bit Signed LE PCM バッファに音量倍率（volumePct: 10〜100）を適用する
 */
export function scalePcmVolume(pcm: Buffer, volumePct: number): Buffer {
  const clamped = Math.max(5, Math.min(100, volumePct));
  if (clamped === 100) return pcm;
  const gain = clamped / 100;
  const out = Buffer.allocUnsafe(pcm.length);
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const s = pcm.readInt16LE(i);
    out.writeInt16LE(
      Math.max(-32768, Math.min(32767, Math.round(s * gain))),
      i,
    );
  }
  return out;
}
