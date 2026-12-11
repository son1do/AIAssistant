import { DISCORD_SAMPLE_RATE } from "./ttsEngine.js";

export type SfxId =
  | "correct"
  | "wrong"
  | "fanfare"
  | "drumroll"
  | "applause"
  | "levelup"
  | "coin"
  | "tada"
  | "shock"
  | "bell";

export interface SfxPreset {
  id: SfxId;
  emoji: string;
  label: string;
  description: string;
}

export const SFX_PRESETS: readonly SfxPreset[] = [
  { id: "correct", emoji: "⭕", label: "正解", description: "ピンポーン！（クイズ正解音）" },
  { id: "wrong", emoji: "❌", label: "不正解", description: "ブッブー！（クイズ不正解音）" },
  { id: "drumroll", emoji: "🥁", label: "ドラムロール", description: "結果発表前のドラムロール＆シンバル" },
  { id: "fanfare", emoji: "🎺", label: "ファンファーレ", description: "優勝・大成功の祝福ファンファーレ" },
  { id: "applause", emoji: "👏", label: "拍手", description: "パチパチパチ！（拍手喝采）" },
  { id: "tada", emoji: "🎉", label: "じゃじゃーん", description: "お披露目・登場のじゃじゃーん音" },
  { id: "levelup", emoji: "⬆️", label: "レベルアップ", description: "レトロゲーム風レベルアップ音" },
  { id: "coin", emoji: "🪙", label: "コイン", description: "ピコーン！（コイン獲得音）" },
  { id: "shock", emoji: "😱", label: "ガーン", description: "衝撃・ショック時の効果音" },
  { id: "bell", emoji: "🔔", label: "ベル", description: "ゴング・時間終了のベル音" },
];

export function isSfxId(val: string): val is SfxId {
  return SFX_PRESETS.some((p) => p.id === val);
}

export function getSfxPreset(id: SfxId): SfxPreset {
  return SFX_PRESETS.find((p) => p.id === id) ?? SFX_PRESETS[0];
}

const pcmCache = new Map<SfxId, Buffer>();

export const DEFAULT_SFX_GAIN = 0.5;

function clampSample(v: number): number {
  return Math.max(-32767, Math.min(32767, Math.round(v * 32767)));
}

function makeStereoBuffer(
  durationSec: number,
  renderSample: (t: number, i: number) => number | [number, number],
): Buffer {
  const frames = Math.max(1, Math.floor(durationSec * DISCORD_SAMPLE_RATE));
  const buf = Buffer.allocUnsafe(frames * 4);
  for (let i = 0; i < frames; i++) {
    const t = i / DISCORD_SAMPLE_RATE;
    const out = renderSample(t, i);
    const l = Array.isArray(out) ? out[0] : out;
    const r = Array.isArray(out) ? out[1] : out;
    buf.writeInt16LE(clampSample(l * DEFAULT_SFX_GAIN), i * 4);
    buf.writeInt16LE(clampSample(r * DEFAULT_SFX_GAIN), i * 4 + 2);
  }
  return buf;
}

function sine(freq: number, t: number): number {
  return Math.sin(2 * Math.PI * freq * t);
}

function square(freq: number, t: number): number {
  return Math.sin(2 * Math.PI * freq * t) >= 0 ? 1 : -1;
}

function saw(freq: number, t: number): number {
  const p = (freq * t) % 1;
  return 2 * p - 1;
}

// 決定的な擬似乱数（ノイズ・拍手用）
function hashNoise(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function synthCorrect(): Buffer {
  // ピン(987.77Hz B5) → ポーン(783.99Hz G5)
  return makeStereoBuffer(0.95, (t) => {
    let v = 0;
    if (t < 0.28) {
      const env = Math.min(1, t / 0.008) * Math.exp(-t * 9);
      v += (sine(987.77, t) * 0.75 + sine(1975.53, t) * 0.25) * env;
    }
    if (t >= 0.17) {
      const dt = t - 0.17;
      const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 4.5);
      v += (sine(783.99, dt) * 0.75 + sine(1567.98, dt) * 0.25) * env;
    }
    return v * 0.6;
  });
}

function synthWrong(): Buffer {
  // ブッ(0〜0.18s) ブー(0.24〜0.62s)
  return makeStereoBuffer(0.68, (t) => {
    let active = false;
    let dt = 0;
    if (t < 0.17) {
      active = true;
      dt = t;
    } else if (t >= 0.23 && t < 0.62) {
      active = true;
      dt = t - 0.23;
    }
    if (!active) return 0;
    const env = Math.min(1, dt / 0.01) * Math.exp(-dt * 2.2);
    const tone = saw(145, t) * 0.55 + square(110, t) * 0.35 + sine(73, t) * 0.2;
    return tone * env * 0.45;
  });
}

function synthFanfare(): Buffer {
  // C5 -> E5 -> G5 -> C6 盛大ブラス和音
  const notes = [
    { start: 0.0, dur: 0.16, freqs: [523.25] },
    { start: 0.16, dur: 0.16, freqs: [659.25] },
    { start: 0.32, dur: 0.16, freqs: [783.99] },
    { start: 0.5, dur: 1.05, freqs: [523.25, 659.25, 783.99, 1046.5] },
  ];
  return makeStereoBuffer(1.6, (t) => {
    let v = 0;
    for (const n of notes) {
      if (t >= n.start && t < n.start + n.dur) {
        const dt = t - n.start;
        const env =
          Math.min(1, dt / 0.015) *
          Math.exp(-dt * (n.dur > 0.5 ? 2.1 : 6.0));
        let chord = 0;
        for (const f of n.freqs) {
          chord += sine(f, dt) * 0.6 + saw(f, dt) * 0.22 + sine(f * 2, dt) * 0.18;
        }
        v += (chord / n.freqs.length) * env;
      }
    }
    return v * 0.58;
  });
}

function synthDrumroll(): Buffer {
  // 1.5秒クレッシェンド連打 + 1.52秒シンバルクラッシュ
  const hitInterval = 0.055;
  return makeStereoBuffer(2.15, (t, i) => {
    let v = 0;
    if (t < 1.5) {
      const local = t % hitInterval;
      const cresc = 0.2 + 0.8 * (t / 1.5);
      const hitEnv = Math.exp(-local * 55);
      const snare = hashNoise(i) * 0.75 + sine(195, local) * 0.35;
      v += snare * hitEnv * cresc * 0.55;
    }
    if (t >= 1.5) {
      const dt = t - 1.5;
      const crashEnv = Math.min(1, dt / 0.005) * Math.exp(-dt * 4.5);
      const kickEnv = Math.exp(-dt * 28);
      const cymbal = (hashNoise(i * 3) + hashNoise(i * 7) * 0.5) * 0.45;
      const kick = sine(95 * Math.exp(-dt * 12), dt) * kickEnv * 0.6;
      v += cymbal * crashEnv + kick;
    }
    return v * 0.65;
  });
}

function synthApplause(): Buffer {
  // 複数拍手クラスタのステレオ合成
  return makeStereoBuffer(1.85, (t, i) => {
    const overallEnv =
      Math.min(1, t / 0.12) * (t > 1.25 ? Math.max(0, 1 - (t - 1.25) / 0.6) : 1);
    let l = 0;
    let r = 0;
    const rates = [9.2, 11.7, 13.4, 15.1, 17.3];
    for (let k = 0; k < rates.length; k++) {
      const phase = (t * rates[k] + k * 0.37) % 1;
      const clapEnv = Math.exp(-phase * 22);
      const n = hashNoise(i + k * 997) * clapEnv;
      if (k % 2 === 0) {
        l += n * 0.35;
        r += n * 0.2;
      } else {
        l += n * 0.2;
        r += n * 0.35;
      }
    }
    return [l * overallEnv * 0.7, r * overallEnv * 0.7];
  });
}

function synthLevelUp(): Buffer {
  const freqs = [523.25, 587.33, 659.25, 783.99, 1046.5];
  const step = 0.095;
  return makeStereoBuffer(0.95, (t) => {
    const idx = Math.floor(t / step);
    if (idx < freqs.length - 1) {
      const dt = t - idx * step;
      const env = Math.min(1, dt / 0.006) * Math.exp(-dt * 10);
      return (square(freqs[idx], dt) * 0.3 + sine(freqs[idx], dt) * 0.7) * env * 0.5;
    }
    const dt = t - (freqs.length - 1) * step;
    const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 4.5);
    const f = freqs[freqs.length - 1];
    return (square(f, dt) * 0.25 + sine(f, dt) * 0.75) * env * 0.55;
  });
}

function synthCoin(): Buffer {
  // B5 (987.77Hz) -> E6 (1318.51Hz)
  return makeStereoBuffer(0.55, (t) => {
    if (t < 0.085) {
      return (square(987.77, t) * 0.35 + sine(987.77, t) * 0.65) * 0.45;
    }
    const dt = t - 0.085;
    const env = Math.exp(-dt * 6.5);
    return (square(1318.51, dt) * 0.3 + sine(1318.51, dt) * 0.7) * env * 0.5;
  });
}

function synthTada(): Buffer {
  return makeStereoBuffer(1.15, (t) => {
    if (t < 0.16) {
      const env = Math.min(1, t / 0.01) * Math.exp(-t * 8);
      return (sine(392, t) + sine(587.33, t) * 0.5 + saw(392, t) * 0.2) * env * 0.38;
    }
    const dt = t - 0.16;
    const env = Math.min(1, dt / 0.012) * Math.exp(-dt * 2.8);
    const chord =
      sine(523.25, dt) +
      sine(659.25, dt) +
      sine(783.99, dt) +
      sine(1046.5, dt) * 0.7 +
      saw(523.25, dt) * 0.25;
    return (chord / 4) * env * 0.65;
  });
}

function synthShock(): Buffer {
  return makeStereoBuffer(1.05, (t) => {
    const env = Math.min(1, t / 0.01) * Math.exp(-t * 2.8);
    const freq1 = 220 * Math.exp(-t * 0.9);
    const freq2 = 233 * Math.exp(-t * 0.85);
    const trem = 0.75 + 0.25 * sine(18, t);
    return (saw(freq1, t) * 0.45 + saw(freq2, t) * 0.45 + sine(freq1 * 0.5, t) * 0.3) * env * trem * 0.45;
  });
}

function synthBell(): Buffer {
  return makeStereoBuffer(1.3, (t) => {
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 3.1);
    const v =
      sine(880, t) * 0.55 +
      sine(1760, t) * 0.25 * Math.exp(-t * 2) +
      sine(2637, t) * 0.18 * Math.exp(-t * 3) +
      sine(3520, t) * 0.1 * Math.exp(-t * 5);
    return v * env * 0.65;
  });
}

/**
 * 指定 ID の効果音を 48kHz / 16-bit Signed LE / Stereo PCM バッファとして生成（キャッシュ付き）
 */
export function synthesizeSfxPcm(id: SfxId): Buffer {
  const cached = pcmCache.get(id);
  if (cached) return cached;

  let buf: Buffer;
  switch (id) {
    case "correct":
      buf = synthCorrect();
      break;
    case "wrong":
      buf = synthWrong();
      break;
    case "fanfare":
      buf = synthFanfare();
      break;
    case "drumroll":
      buf = synthDrumroll();
      break;
    case "applause":
      buf = synthApplause();
      break;
    case "levelup":
      buf = synthLevelUp();
      break;
    case "coin":
      buf = synthCoin();
      break;
    case "tada":
      buf = synthTada();
      break;
    case "shock":
      buf = synthShock();
      break;
    case "bell":
      buf = synthBell();
      break;
  }

  pcmCache.set(id, buf);
  return buf;
}
