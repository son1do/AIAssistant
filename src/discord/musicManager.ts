import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { AudioPlayerStatus } from "@discordjs/voice";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  type Attachment,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
} from "discord.js";
import { recordGuildMusicPlayStat } from "../state.js";
import {
  decodeAudioBufferToDiscordPcm,
  resolveFfmpegBinary,
} from "./audioDecoder.js";
import {
  fadeOutActiveMusicPlayer,
  getTtsAudioPlayerStatus,
  getTtsSessionInfo,
  isTtsActiveInGuild,
  joinTtsChannel,
  leaveTtsChannel,
  onVoiceSpeakingChange,
  pauseTtsPlayer,
  playMusicPcmOnTtsPlayer,
  recreateTtsAudioPlayer,
  registerVoiceSessionCleanupHook,
  setActiveMusicPlayerVolume,
  skipTtsCurrent,
  unpauseTtsPlayer,
} from "./ttsManager.js";

const execFileAsync = promisify(execFile);

export const MUSIC_BUTTON_PREFIX = "music:";
export const DEFAULT_MUSIC_VOLUME = 40;
export const DEFAULT_AUTO_DUCK_HOLD_SEC = 2;
const DEFAULT_AUTO_DUCK_VOLUME_PCT = 15;
const MAX_QUEUE_LENGTH = 30;
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024; // 25MB
const MAX_MUSIC_DECODE_SECONDS = 600; // 最大10分

export type MusicLoopMode = "off" | "track" | "queue";

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  sourceLabel: string;
  requestedBy: string;
  durationSec: number;
  pcm: Buffer;
  url?: string;
  thumbnail?: string;
  themeColor?: string;
  themeColorRgb?: string;
  waveform?: number[];
  /** 0.2秒刻み・8周波数帯(0..15)の軽量 FFT スペクトラム（base64、1フレーム=4バイト） */
  spectrum?: { stepMs: number; bands: number; data: string };
  /** 一時ディスクへ退避した生 PCM ファイルパス（RAM 削減用） */
  pcmDiskPath?: string;
}

export type MusicAudioEffect =
  | "normal"
  | "nightcore"
  | "lofi"
  | "bass"
  | "vaporwave"
  | "hall"
  | "underwater"
  | "karaoke"
  | "radio";

export const MUSIC_EQ_FREQUENCIES = [
  31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
] as const;
export const DEFAULT_MUSIC_EQ_Q = 1.4;

export interface MusicEqSettings {
  bands: number[];
  q: number;
  bassDb: number;
  midDb: number;
  trebleDb: number;
}

const DEFAULT_MUSIC_EQ: MusicEqSettings = {
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  q: DEFAULT_MUSIC_EQ_Q,
  bassDb: 0,
  midDb: 0,
  trebleDb: 0,
};

function cloneEqSettings(eq: MusicEqSettings): MusicEqSettings {
  return {
    bands: [...eq.bands],
    q: eq.q,
    bassDb: eq.bassDb,
    midDb: eq.midDb,
    trebleDb: eq.trebleDb,
  };
}

function clampEqDb(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-12, Math.min(12, Math.round(n)));
}

function clampEqQ(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_MUSIC_EQ_Q;
  return Math.max(0.5, Math.min(5.0, Math.round(n * 10) / 10));
}

function summarizeEqBands(bands: number[]): {
  bassDb: number;
  midDb: number;
  trebleDb: number;
} {
  const avg = (slice: number[]) =>
    Math.round(slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length));
  return {
    bassDb: avg(bands.slice(0, 3)),
    midDb: avg(bands.slice(3, 7)),
    trebleDb: avg(bands.slice(7, 10)),
  };
}

function normalizeEqSettings(
  input?: Partial<MusicEqSettings> & { bandIndex?: number; gainDb?: number },
  prev?: MusicEqSettings,
): MusicEqSettings {
  const baseBands = prev?.bands?.length === 10
    ? [...prev.bands]
    : [...DEFAULT_MUSIC_EQ.bands];
  let bands: number[];
  if (Array.isArray(input?.bands) && input.bands.length > 0) {
    bands = MUSIC_EQ_FREQUENCIES.map((_, i) => clampEqDb(input.bands?.[i] ?? 0));
  } else if (
    typeof input?.bandIndex === "number" &&
    Number.isInteger(input.bandIndex) &&
    input.bandIndex >= 0 &&
    input.bandIndex < MUSIC_EQ_FREQUENCIES.length &&
    typeof input?.gainDb === "number"
  ) {
    bands = [...baseBands];
    bands[input.bandIndex] = clampEqDb(input.gainDb);
  } else if (
    input?.bassDb !== undefined ||
    input?.midDb !== undefined ||
    input?.trebleDb !== undefined
  ) {
    bands = [...baseBands];
    if (input.bassDb !== undefined) {
      const b = clampEqDb(input.bassDb);
      bands[0] = b;
      bands[1] = b;
      bands[2] = b;
    }
    if (input.midDb !== undefined) {
      const m = clampEqDb(input.midDb);
      bands[3] = m;
      bands[4] = m;
      bands[5] = m;
      bands[6] = m;
    }
    if (input.trebleDb !== undefined) {
      const t = clampEqDb(input.trebleDb);
      bands[7] = t;
      bands[8] = t;
      bands[9] = t;
    }
  } else {
    bands = baseBands;
  }
  const q = input?.q !== undefined ? clampEqQ(input.q) : (prev?.q ?? DEFAULT_MUSIC_EQ_Q);
  const summary = summarizeEqBands(bands);
  return { bands, q, ...summary };
}

function formatEqKey(eq: MusicEqSettings): string {
  return `${eq.bands.join(",")}@${eq.q}`;
}

function isFlatEq(eq: MusicEqSettings): boolean {
  return eq.bands.every((g) => g === 0);
}

export interface MusicHallSettings {
  reverbPct: number;
  roomSizePct: number;
  widthPct: number;
}

const DEFAULT_MUSIC_HALL: MusicHallSettings = {
  reverbPct: 60,
  roomSizePct: 60,
  widthPct: 60,
};

function clampPct(v: unknown, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeHallSettings(
  input?: Partial<MusicHallSettings>,
  prev?: MusicHallSettings,
): MusicHallSettings {
  const base = prev ?? DEFAULT_MUSIC_HALL;
  return {
    reverbPct: input?.reverbPct !== undefined ? clampPct(input.reverbPct, base.reverbPct) : base.reverbPct,
    roomSizePct: input?.roomSizePct !== undefined ? clampPct(input.roomSizePct, base.roomSizePct) : base.roomSizePct,
    widthPct: input?.widthPct !== undefined ? clampPct(input.widthPct, base.widthPct) : base.widthPct,
  };
}

function formatHallKey(hall: MusicHallSettings): string {
  return `${hall.reverbPct},${hall.roomSizePct},${hall.widthPct}`;
}

function formatProcessingKey(
  eq: MusicEqSettings,
  normalizeVolume: boolean,
  pitchSemitones = 0,
  hall: MusicHallSettings = DEFAULT_MUSIC_HALL,
): string {
  return `${formatEqKey(eq)}:${normalizeVolume ? 1 : 0}:${pitchSemitones}:${formatHallKey(hall)}`;
}

export const MIN_PITCH_SEMITONES = -6;
export const MAX_PITCH_SEMITONES = 6;

export function clampPitchSemitones(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(
    MIN_PITCH_SEMITONES,
    Math.min(MAX_PITCH_SEMITONES, Math.round(value)),
  );
}
export type MusicSleepTimerMode = "off" | "after_track" | "after_queue" | "duration";

const MAX_HISTORY_LENGTH = 20;
const PCM_BYTES_PER_SEC = 48_000 * 2 * 2; // 192,000 bytes/sec

export interface MusicHistoryItem {
  id: string;
  title: string;
  artist: string;
  sourceLabel: string;
  durationSec: number;
  url?: string;
  query: string;
  playedAt: number;
}

export interface MusicSleepTimerState {
  mode: MusicSleepTimerMode;
  endsAtMs?: number;
  leaveVc: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export interface MusicGuildState {
  guildId: string;
  current: MusicTrack | null;
  queue: MusicTrack[];
  paused: boolean;
  loopMode: MusicLoopMode;
  volumePct: number;
  autoDuckEnabled: boolean;
  autoDuckHoldSec: number;
  autoDuckVolumePct: number;
  autoDuckActive: boolean;
  activeSpeakers: Set<string>;
  autoDuckReleaseTimer?: ReturnType<typeof setTimeout>;
  playGeneration: number;
  startedAtMs: number;
  seekBaseSec: number;
  pausedAtSec: number;
  activeDurationSec: number;
  wasPlayingInVc: boolean;
  effect: MusicAudioEffect;
  eq: MusicEqSettings;
  hall: MusicHallSettings;
  normalizeVolume: boolean;
  pitchSemitones: number;
  effectPcmCache?: {
    trackId: string;
    effect: MusicAudioEffect;
    eqKey: string;
    pcm: Buffer;
    durationSec: number;
  };
  history: MusicHistoryItem[];
  previousTracks: MusicTrack[];
  sleepTimer: MusicSleepTimerState;
}

const guildMusicStates = new Map<string, MusicGuildState>();

function ensureGuildMusicState(guildId: string): MusicGuildState {
  let st = guildMusicStates.get(guildId);
  if (!st) {
    st = {
      guildId,
      current: null,
      queue: [],
      paused: false,
      loopMode: "off",
      volumePct: DEFAULT_MUSIC_VOLUME,
      autoDuckEnabled: false,
      autoDuckHoldSec: DEFAULT_AUTO_DUCK_HOLD_SEC,
      autoDuckVolumePct: DEFAULT_AUTO_DUCK_VOLUME_PCT,
      autoDuckActive: false,
      activeSpeakers: new Set<string>(),
      playGeneration: 0,
      startedAtMs: 0,
      seekBaseSec: 0,
      pausedAtSec: 0,
      activeDurationSec: 0,
      wasPlayingInVc: false,
      effect: "normal",
      eq: cloneEqSettings(DEFAULT_MUSIC_EQ),
      hall: { ...DEFAULT_MUSIC_HALL },
      normalizeVolume: true,
      pitchSemitones: 0,
      history: [],
      previousTracks: [],
      sleepTimer: { mode: "off", leaveVc: false },
    };
    guildMusicStates.set(guildId, st);
  }
  return st;
}

export function getMusicGuildState(guildId: string): MusicGuildState | null {
  return guildMusicStates.get(guildId) ?? null;
}

export interface MusicTrackSummary {
  id: string;
  title: string;
  artist: string;
  sourceLabel: string;
  requestedBy: string;
  durationSec: number;
  url?: string;
  thumbnail?: string;
  themeColor?: string;
  themeColorRgb?: string;
  waveform?: number[];
  /** 0.2秒刻み・8周波数帯(0..15)の軽量 FFT スペクトラム（base64、1フレーム=4バイト） */
  spectrum?: { stepMs: number; bands: number; data: string };
  /** 一時ディスクへ退避した生 PCM ファイルパス（RAM 削減用） */
  pcmDiskPath?: string;
}

export interface MusicGuildSnapshot {
  current: MusicTrackSummary | null;
  queue: MusicTrackSummary[];
  paused: boolean;
  loopMode: MusicLoopMode;
  volumePct: number;
  listenerCount: number;
  recentReactions: Array<{ id: string; emoji: DjReactionEmoji; ts: number }>;
  autoDuck: {
    enabled: boolean;
    holdSec: number;
    active: boolean;
    speakerCount: number;
  };
  elapsedSec: number;
  activeDurationSec: number;
  effect: MusicAudioEffect;
  eq: MusicEqSettings;
  hall: MusicHallSettings;
  normalizeVolume: boolean;
  pitchSemitones: number;
  history: MusicHistoryItem[];
  sleepTimer: {
    mode: MusicSleepTimerMode;
    endsAtMs: number | null;
    leaveVc: boolean;
  };
}

function summarizeTrack(t: MusicTrack): MusicTrackSummary {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    sourceLabel: t.sourceLabel,
    requestedBy: t.requestedBy,
    durationSec: t.durationSec,
    url: t.url,
    thumbnail: t.thumbnail,
    themeColor: t.themeColor,
    themeColorRgb: t.themeColorRgb,
    waveform: t.waveform,
    spectrum: t.spectrum,
  };
}

/**
 * 512-pt Radix-2 Cooley-Tukey FFT（in-place）。
 */
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
}

const SPECTRUM_FFT_SIZE = 512;
const SPECTRUM_STEP_MS = 200; // 0.2秒刻み（4分曲で約1200フレーム＝約4.8KB）
const SPECTRUM_BAND_RANGES: ReadonlyArray<readonly [number, number]> = [
  [1, 1], // ~94Hz: サブベース・キック
  [2, 2], // ~188Hz: ベース・キック芯
  [3, 4], // ~280-375Hz: 低中域
  [5, 8], // ~470-750Hz: 中域ボディ
  [9, 16], // ~840-1.5kHz: ボーカル芯
  [17, 32], // ~1.6-3.0kHz: プレゼンス
  [33, 64], // ~3.1-6.0kHz: アタック・スネア
  [65, 140], // ~6.1-13.1kHz: ハイハット・シンバル
];
const HANN_WINDOW_512 = Float64Array.from({ length: SPECTRUM_FFT_SIZE }, (_, i) =>
  0.5 * (1 - Math.cos((2 * Math.PI * i) / (SPECTRUM_FFT_SIZE - 1))),
);

/**
 * 48kHz Stereo 16-bit LE PCM バッファから 0.2秒刻み×8周波数帯のスペクトラムを抽出する。
 * 各フレームは 8 バンド × 4-bit (0..15) = 4バイトへ圧縮し base64 で返す。
 */
export function computePcmSpectrumData(
  pcm: Buffer,
  stepMs = SPECTRUM_STEP_MS,
): { stepMs: number; bands: number; data: string } | undefined {
  const totalSamples = Math.floor(pcm.length / 4);
  if (totalSamples < SPECTRUM_FFT_SIZE) return undefined;
  const safeStepMs = Math.max(100, Math.min(500, Math.round(stepMs)));
  const stepSamples = Math.max(SPECTRUM_FFT_SIZE, Math.round((48_000 * safeStepMs) / 1000));
  const frameCount = Math.min(
    3200,
    Math.max(1, Math.floor((totalSamples - SPECTRUM_FFT_SIZE) / stepSamples) + 1),
  );
  const bandsCount = SPECTRUM_BAND_RANGES.length;
  const rawFrames = new Float32Array(frameCount * bandsCount);
  const bandPeaks = new Float32Array(bandsCount);
  const re = new Float64Array(SPECTRUM_FFT_SIZE);
  const im = new Float64Array(SPECTRUM_FFT_SIZE);

  for (let f = 0; f < frameCount; f++) {
    const startSample = f * stepSamples;
    for (let i = 0; i < SPECTRUM_FFT_SIZE; i++) {
      const byteOff = (startSample + i) * 4;
      const l = pcm.readInt16LE(byteOff) / 32768;
      const r = pcm.readInt16LE(byteOff + 2) / 32768;
      re[i] = (l + r) * 0.5 * HANN_WINDOW_512[i];
      im[i] = 0;
    }
    fftRadix2(re, im);

    const frameOffset = f * bandsCount;
    for (let b = 0; b < bandsCount; b++) {
      const [lo, hi] = SPECTRUM_BAND_RANGES[b];
      let sum = 0;
      for (let k = lo; k <= hi; k++) {
        sum += Math.hypot(re[k], im[k]);
      }
      const avgMag = sum / (hi - lo + 1);
      const logVal = Math.log1p(avgMag * 0.85);
      rawFrames[frameOffset + b] = logVal;
      if (logVal > bandPeaks[b]) bandPeaks[b] = logVal;
    }
  }

  let globalPeak = 1e-6;
  for (let b = 0; b < bandsCount; b++) {
    if (bandPeaks[b] > globalPeak) globalPeak = bandPeaks[b];
  }

  const packed = Buffer.alloc(frameCount * 4);
  for (let f = 0; f < frameCount; f++) {
    const frameOffset = f * bandsCount;
    for (let b = 0; b < bandsCount; b += 2) {
      const ref0 = Math.max(1e-6, bandPeaks[b] * 0.65 + globalPeak * 0.35);
      const ref1 = Math.max(1e-6, bandPeaks[b + 1] * 0.65 + globalPeak * 0.35);
      const q0 = Math.max(
        0,
        Math.min(15, Math.round((rawFrames[frameOffset + b] / ref0) * 15)),
      );
      const q1 = Math.max(
        0,
        Math.min(15, Math.round((rawFrames[frameOffset + b + 1] / ref1) * 15)),
      );
      packed[f * 4 + (b >> 1)] = (q0 << 4) | q1;
    }
  }

  return {
    stepMs: safeStepMs,
    bands: bandsCount,
    data: packed.toString("base64"),
  };
}

/**
 * 48kHz Stereo 16-bit LE PCM バッファからビジュアライザー用の正規化エネルギー配列 (0..100) を高速抽出する。
 */
export function computePcmWaveformBars(
  pcm: Buffer,
  barCount = 96,
): number[] {
  const safeCount = Math.max(8, Math.min(160, Math.floor(barCount)));
  const totalFrames = Math.floor(pcm.length / 4);
  if (totalFrames <= 0) return [];
  const framesPerBar = Math.max(1, Math.floor(totalFrames / safeCount));
  const raw: number[] = [];
  let maxRms = 0;

  for (let b = 0; b < safeCount; b++) {
    const startFrame = b * framesPerBar;
    const endFrame = Math.min(totalFrames, startFrame + framesPerBar);
    const span = Math.max(1, endFrame - startFrame);
    const step = Math.max(1, Math.floor(span / 128));
    let sumSq = 0;
    let samples = 0;
    for (let f = startFrame; f < endFrame; f += step) {
      const byteOff = f * 4;
      if (byteOff + 3 >= pcm.length) break;
      const l = pcm.readInt16LE(byteOff) / 32768;
      const r = pcm.readInt16LE(byteOff + 2) / 32768;
      const mono = (l + r) * 0.5;
      sumSq += mono * mono;
      samples += 1;
    }
    const rms = samples > 0 ? Math.sqrt(sumSq / samples) : 0;
    raw.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms <= 1e-6) {
    return raw.map(() => 10);
  }
  return raw.map((v) =>
    Math.max(8, Math.min(100, Math.round((v / maxRms) * 100))),
  );
}

export interface ArtworkThemeColor {
  hex: string;
  rgb: string;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, tIn: number) => {
    let t = tIn;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * RGB24 ピクセル配列からガラス UI で映える鮮やかな代表色（HEX + "r, g, b"）を抽出する。
 */
export function pickVibrantAccentFromRgb24(
  rgb: Buffer,
): ArtworkThemeColor | null {
  if (rgb.length < 3) return null;
  const buckets = Array.from({ length: 24 }, () => ({
    weight: 0,
    r: 0,
    g: 0,
    b: 0,
  }));
  let totalR = 0;
  let totalG = 0;
  let totalB = 0;
  let count = 0;

  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const r = rgb[i];
    const g = rgb[i + 1];
    const b = rgb[i + 2];
    totalR += r;
    totalG += g;
    totalB += b;
    count += 1;
    const [h, s, l] = rgbToHsl(r, g, b);
    if (s < 0.16 || l < 0.12 || l > 0.88) continue;
    const w = s * s * Math.max(0.15, 1 - Math.abs(l - 0.52) * 1.4);
    const idx = Math.min(23, Math.floor(h * 24));
    const bk = buckets[idx];
    bk.weight += w;
    bk.r += r * w;
    bk.g += g * w;
    bk.b += b * w;
  }

  let best = buckets[0];
  for (const bk of buckets) {
    if (bk.weight > best.weight) best = bk;
  }

  let r: number;
  let g: number;
  let b: number;
  if (best.weight > 0.05) {
    r = best.r / best.weight;
    g = best.g / best.weight;
    b = best.b / best.weight;
    const [h, s, l] = rgbToHsl(r, g, b);
    const tunedS = Math.max(0.55, Math.min(0.92, s));
    const tunedL = Math.max(0.46, Math.min(0.64, l));
    [r, g, b] = hslToRgb(h, tunedS, tunedL);
  } else if (count > 0) {
    // 無彩色ジャケット向けフォールバック（上品なスレートブルー寄り）
    const avg = Math.round((totalR + totalG + totalB) / (count * 3));
    if (avg < 40 || avg > 220) return null;
    r = Math.min(220, Math.max(90, Math.round(totalR / count)));
    g = Math.min(220, Math.max(90, Math.round(totalG / count)));
    b = Math.min(235, Math.max(110, Math.round(totalB / count)));
  } else {
    return null;
  }

  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const cr = clampByte(r);
  const cg = clampByte(g);
  const cb = clampByte(b);
  const hex = `#${cr.toString(16).padStart(2, "0")}${cg.toString(16).padStart(2, "0")}${cb.toString(16).padStart(2, "0")}`;
  return { hex, rgb: `${cr}, ${cg}, ${cb}` };
}

const artworkColorCache = new Map<string, ArtworkThemeColor | null>();
const artworkColorInFlight = new Map<string, Promise<ArtworkThemeColor | null>>();

export async function extractArtworkThemeColor(
  imageUrl: string,
): Promise<ArtworkThemeColor | null> {
  const key = imageUrl.trim();
  if (!key || !isSafePublicAudioUrl(key)) return null;
  if (artworkColorCache.has(key)) return artworkColorCache.get(key) ?? null;
  const existing = artworkColorInFlight.get(key);
  if (existing) return existing;

  const task = (async (): Promise<ArtworkThemeColor | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await fetch(key, { signal: controller.signal });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > 2 * 1024 * 1024) return null;
      const imgBuf = Buffer.from(arr);
      const ffmpegBin = resolveFfmpegBinary();
      const rgb24 = await new Promise<Buffer | null>((resolve) => {
        try {
          const child = spawn(
            ffmpegBin,
            [
              "-hide_banner",
              "-loglevel",
              "error",
              "-i",
              "pipe:0",
              "-frames:v",
              "1",
              "-vf",
              "scale=16:16",
              "-f",
              "rawvideo",
              "-pix_fmt",
              "rgb24",
              "pipe:1",
            ],
            { windowsHide: true },
          );
          const chunks: Buffer[] = [];
          const killTimer = setTimeout(() => {
            try {
              child.kill("SIGKILL");
            } catch {}
            resolve(null);
          }, 3_000);
          child.stdout.on("data", (d: Buffer) => chunks.push(d));
          child.on("error", () => {
            clearTimeout(killTimer);
            resolve(null);
          });
          child.on("close", (code) => {
            clearTimeout(killTimer);
            resolve(code === 0 && chunks.length > 0 ? Buffer.concat(chunks) : null);
          });
          child.stdin.on("error", () => {});
          child.stdin.end(imgBuf);
        } catch {
          resolve(null);
        }
      });
      const color = rgb24 ? pickVibrantAccentFromRgb24(rgb24) : null;
      if (artworkColorCache.size >= 200) {
        const firstKey = artworkColorCache.keys().next().value;
        if (firstKey) artworkColorCache.delete(firstKey);
      }
      artworkColorCache.set(key, color);
      return color;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      artworkColorInFlight.delete(key);
    }
  })();

  artworkColorInFlight.set(key, task);
  return task;
}

export function getMusicElapsedSeconds(
  st: MusicGuildState,
  nowMs = Date.now(),
): number {
  if (!st.current) return 0;
  const maxDur = Math.max(1, st.activeDurationSec || st.current.durationSec || 1);
  if (st.paused) {
    return Math.max(0, Math.min(maxDur, Math.floor(st.pausedAtSec)));
  }
  if (!st.startedAtMs) return Math.max(0, Math.min(maxDur, Math.floor(st.seekBaseSec)));
  const elapsed = st.seekBaseSec + Math.max(0, (nowMs - st.startedAtMs) / 1000);
  return Math.max(0, Math.min(maxDur, Math.floor(elapsed)));
}

export function getMusicSnapshot(guildId: string): MusicGuildSnapshot {
  const st = guildMusicStates.get(guildId);
  if (!st) {
    return {
      current: null,
      queue: [],
      paused: false,
      loopMode: "off",
      volumePct: DEFAULT_MUSIC_VOLUME,
      listenerCount: getDjListenerCount(guildId),
      recentReactions: getRecentDjReactions(guildId),
      autoDuck: {
        enabled: false,
        holdSec: DEFAULT_AUTO_DUCK_HOLD_SEC,
        active: false,
        speakerCount: 0,
      },
      elapsedSec: 0,
      activeDurationSec: 0,
      effect: "normal",
      eq: cloneEqSettings(DEFAULT_MUSIC_EQ),
      hall: { ...DEFAULT_MUSIC_HALL },
      normalizeVolume: true,
      pitchSemitones: 0,
      history: [],
      sleepTimer: { mode: "off", endsAtMs: null, leaveVc: false },
    };
  }
  const activeDurationSec = st.current
    ? Math.max(1, st.activeDurationSec || st.current.durationSec || 1)
    : 0;
  return {
    current: st.current ? summarizeTrack(st.current) : null,
    queue: st.queue.map(summarizeTrack),
    paused: st.paused,
    loopMode: st.loopMode,
    volumePct: st.volumePct,
    listenerCount: getDjListenerCount(guildId),
    recentReactions: getRecentDjReactions(guildId),
    autoDuck: {
      enabled: st.autoDuckEnabled,
      holdSec: st.autoDuckHoldSec,
      active: st.autoDuckActive,
      speakerCount: st.activeSpeakers.size,
    },
    elapsedSec: getMusicElapsedSeconds(st),
    activeDurationSec,
    effect: st.effect,
    eq: cloneEqSettings(st.eq),
    hall: { ...st.hall },
    normalizeVolume: st.normalizeVolume,
    pitchSemitones: st.pitchSemitones,
    history: st.history.map((h) => ({ ...h })),
    sleepTimer: {
      mode: st.sleepTimer.mode,
      endsAtMs: st.sleepTimer.endsAtMs ?? null,
      leaveVc: st.sleepTimer.leaveVc,
    },
  };
}

const MUSIC_PCM_CACHE_DIR = path.join(
  os.tmpdir(),
  `aiassistant-music-pcm-${process.pid}`,
);

function isTrackReferencedInState(
  st: MusicGuildState,
  track: MusicTrack,
): boolean {
  return (
    st.current === track ||
    st.queue.includes(track) ||
    st.previousTracks.includes(track)
  );
}

function cleanupDiskFile(filePath?: string): void {
  if (!filePath) return;
  void fsp.unlink(filePath).catch(() => {});
}

function releaseUnusedTrackDiskFile(
  st: MusicGuildState,
  track?: MusicTrack | null,
): void {
  if (!track) return;
  if (isTrackReferencedInState(st, track)) return;
  const diskPath = track.pcmDiskPath;
  track.pcmDiskPath = undefined;
  track.pcm = Buffer.alloc(0);
  cleanupDiskFile(diskPath);
}

function releaseAllStateTrackDiskFiles(st: MusicGuildState): void {
  const seen = new Set<MusicTrack>();
  const all: Array<MusicTrack | null | undefined> = [
    st.current,
    ...st.queue,
    ...st.previousTracks,
  ];
  for (const t of all) {
    if (!t || seen.has(t)) continue;
    seen.add(t);
    const diskPath = t.pcmDiskPath;
    t.pcmDiskPath = undefined;
    t.pcm = Buffer.alloc(0);
    cleanupDiskFile(diskPath);
  }
}

/**
 * 待機中・履歴トラックの生 PCM を一時ディスクへ退避し、RAM（RSS）から解放する。
 * すでに退避済みなら即座に RAM 側バッファを解放する。
 */
export async function offloadTrackPcmToDisk(
  guildId: string,
  track: MusicTrack,
): Promise<boolean> {
  if (!track.pcm || track.pcm.length === 0) {
    return Boolean(track.pcmDiskPath);
  }
  const st = guildMusicStates.get(guildId);
  if (st && st.current === track) return false;

  if (track.pcmDiskPath && fs.existsSync(track.pcmDiskPath)) {
    track.pcm = Buffer.alloc(0);
    return true;
  }

  const pcmBuf = track.pcm;
  const safeId = track.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  const diskPath = path.join(
    MUSIC_PCM_CACHE_DIR,
    `${safeId}-${crypto.randomBytes(6).toString("hex")}.pcm`,
  );
  try {
    await fsp.mkdir(MUSIC_PCM_CACHE_DIR, { recursive: true, mode: 0o700 });
    await fsp.writeFile(diskPath, pcmBuf, { flag: "wx", mode: 0o600 });
    const latestSt = guildMusicStates.get(guildId);
    if (!latestSt || !isTrackReferencedInState(latestSt, track)) {
      cleanupDiskFile(diskPath);
      return false;
    }
    track.pcmDiskPath = diskPath;
    if (latestSt.current !== track) {
      track.pcm = Buffer.alloc(0);
    }
    return true;
  } catch {
    cleanupDiskFile(diskPath);
    return false;
  }
}

/**
 * ディスク退避済みトラックの生 PCM を再生直前に RAM へ復元する。
 */
export function hydrateTrackPcmFromDisk(track: MusicTrack): boolean {
  if (track.pcm && track.pcm.length > 0) return true;
  if (!track.pcmDiskPath) return false;
  try {
    const buf = fs.readFileSync(track.pcmDiskPath);
    if (buf.length > 0) {
      track.pcm = buf;
      return true;
    }
  } catch {
    // 読み込み失敗時は false
  }
  return false;
}

process.once("exit", () => {
  try {
    fs.rmSync(MUSIC_PCM_CACHE_DIR, { recursive: true, force: true });
  } catch {}
});

export function removeMusicQueueItem(
  guildId: string,
  index: number,
): MusicTrack | null {
  const st = guildMusicStates.get(guildId);
  if (!st || index < 0 || index >= st.queue.length) return null;
  const [removed] = st.queue.splice(index, 1);
  releaseUnusedTrackDiskFile(st, removed);
  return removed ?? null;
}

export function moveMusicQueueItem(
  guildId: string,
  fromIndex: number,
  toIndex: number,
): boolean {
  const st = guildMusicStates.get(guildId);
  if (
    !st ||
    fromIndex < 0 ||
    fromIndex >= st.queue.length ||
    toIndex < 0 ||
    toIndex >= st.queue.length ||
    fromIndex === toIndex
  ) {
    return false;
  }
  const [item] = st.queue.splice(fromIndex, 1);
  if (!item) return false;
  st.queue.splice(toIndex, 0, item);
  return true;
}

export const ALLOWED_DJ_REACTION_EMOJIS = ["🔥", "👏", "❤️", "🎵", "✨"] as const;
export type DjReactionEmoji = (typeof ALLOWED_DJ_REACTION_EMOJIS)[number];

export type DjLiveEvent =
  | { type: "reaction"; id: string; emoji: DjReactionEmoji; ts: number }
  | { type: "listeners"; count: number; ts: number }
  | { type: "volume"; volumePct: number; ts: number };

const DJ_LISTENER_TTL_MS = 25_000;
const djListenersByGuild = new Map<string, Map<string, number>>();
const djEventSubscribersByGuild = new Map<string, Set<(ev: DjLiveEvent) => void>>();

function pruneExpiredDjListeners(guildId: string, nowMs = Date.now()): Map<string, number> {
  let map = djListenersByGuild.get(guildId);
  if (!map) {
    map = new Map<string, number>();
    djListenersByGuild.set(guildId, map);
  }
  for (const [id, ts] of map) {
    if (nowMs - ts > DJ_LISTENER_TTL_MS) {
      map.delete(id);
    }
  }
  return map;
}

function broadcastDjEvent(guildId: string, ev: DjLiveEvent): void {
  const subs = djEventSubscribersByGuild.get(guildId);
  if (!subs || subs.size === 0) return;
  for (const fn of subs) {
    try {
      fn(ev);
    } catch {}
  }
}

export function getDjListenerCount(guildId: string, nowMs = Date.now()): number {
  const map = djListenersByGuild.get(guildId);
  if (!map) return 0;
  let count = 0;
  for (const [id, ts] of map) {
    if (nowMs - ts <= DJ_LISTENER_TTL_MS) {
      count += 1;
    } else {
      map.delete(id);
    }
  }
  return count;
}

export function touchDjListener(
  guildId: string,
  listenerId: string,
  nowMs = Date.now(),
): number {
  const cleanId = listenerId.trim().slice(0, 64);
  if (!cleanId) return getDjListenerCount(guildId, nowMs);
  const map = pruneExpiredDjListeners(guildId, nowMs);
  const prevCount = map.size;
  map.set(cleanId, nowMs);
  const nextCount = map.size;
  if (nextCount !== prevCount) {
    broadcastDjEvent(guildId, { type: "listeners", count: nextCount, ts: nowMs });
  }
  return nextCount;
}

export function removeDjListener(
  guildId: string,
  listenerId: string,
  nowMs = Date.now(),
): number {
  const map = djListenersByGuild.get(guildId);
  if (!map) return 0;
  const deleted = map.delete(listenerId.trim().slice(0, 64));
  const nextCount = getDjListenerCount(guildId, nowMs);
  if (deleted) {
    broadcastDjEvent(guildId, { type: "listeners", count: nextCount, ts: nowMs });
  }
  return nextCount;
}

export function subscribeDjEvents(
  guildId: string,
  listenerId: string,
  onEvent: (ev: DjLiveEvent) => void,
): () => void {
  let subs = djEventSubscribersByGuild.get(guildId);
  if (!subs) {
    subs = new Set();
    djEventSubscribersByGuild.set(guildId, subs);
  }
  subs.add(onEvent);
  touchDjListener(guildId, listenerId);
  return () => {
    subs?.delete(onEvent);
    if (subs && subs.size === 0) {
      djEventSubscribersByGuild.delete(guildId);
    }
    removeDjListener(guildId, listenerId);
  };
}

const DJ_REACTION_HISTORY_TTL_MS = 15_000;
const DJ_REACTION_HISTORY_MAX = 40;
const djRecentReactionsByGuild = new Map<
  string,
  Array<{ id: string; emoji: DjReactionEmoji; ts: number }>
>();

export function getRecentDjReactions(
  guildId: string,
  nowMs = Date.now(),
): Array<{ id: string; emoji: DjReactionEmoji; ts: number }> {
  const list = djRecentReactionsByGuild.get(guildId);
  if (!list || list.length === 0) return [];
  const fresh = list.filter((item) => nowMs - item.ts <= DJ_REACTION_HISTORY_TTL_MS);
  if (fresh.length === 0) {
    djRecentReactionsByGuild.delete(guildId);
    return [];
  }
  if (fresh.length !== list.length) {
    djRecentReactionsByGuild.set(guildId, fresh);
  }
  return fresh.map((item) => ({ ...item }));
}

export function emitDjReaction(
  guildId: string,
  emoji: string,
): { ok: true; event: Extract<DjLiveEvent, { type: "reaction" }> } | { ok: false; error: string } {
  const trimmed = emoji.trim() as DjReactionEmoji;
  if (!(ALLOWED_DJ_REACTION_EMOJIS as readonly string[]).includes(trimmed)) {
    return { ok: false, error: "対応していないリアクション絵文字です" };
  }
  const nowMs = Date.now();
  const event: Extract<DjLiveEvent, { type: "reaction" }> = {
    type: "reaction",
    id: `rx-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    emoji: trimmed,
    ts: nowMs,
  };
  const prev = djRecentReactionsByGuild.get(guildId) ?? [];
  const next = prev.filter((item) => nowMs - item.ts <= DJ_REACTION_HISTORY_TTL_MS);
  next.push({ id: event.id, emoji: event.emoji, ts: event.ts });
  if (next.length > DJ_REACTION_HISTORY_MAX) {
    next.splice(0, next.length - DJ_REACTION_HISTORY_MAX);
  }
  djRecentReactionsByGuild.set(guildId, next);
  broadcastDjEvent(guildId, event);
  return { ok: true, event };
}

export function resetMusicStatesForTests(): void {
  for (const st of guildMusicStates.values()) {
    clearSleepTimerInternal(st);
    clearAutoDuckTimerInternal(st);
    releaseAllStateTrackDiskFiles(st);
  }
  guildMusicStates.clear();
  djListenersByGuild.clear();
  djEventSubscribersByGuild.clear();
  djRecentReactionsByGuild.clear();
}

export function isYouTubeUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    const h = u.hostname.toLowerCase();
    return (
      h === "youtu.be" ||
      h === "youtube.com" ||
      h.endsWith(".youtube.com")
    );
  } catch {
    return false;
  }
}

export function isSafePublicAudioUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "127.0.0.1" ||
      h === "::1" ||
      h === "[::1]" ||
      h.endsWith(".local") ||
      h.startsWith("10.") ||
      h.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      /^169\.254\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function formatTrackDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
}

export function formatLoopModeLabel(mode: MusicLoopMode): string {
  if (mode === "track") return "🔂 1曲ループ";
  if (mode === "queue") return "🔁 全曲ループ";
  return "➡️ ループOFF";
}

function estimatePcmDurationSec(pcm: Buffer): number {
  return Math.max(1, Math.round(pcm.length / (48_000 * 4)));
}

async function downloadAudioUrlBuffer(
  url: string,
): Promise<{ buffer: Buffer; ext: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "DiscordGeminiBot/1.0" },
    });
    if (!res.ok) return null;
    const lenHeader = Number(res.headers.get("content-length") ?? "0");
    if (lenHeader > MAX_DOWNLOAD_BYTES) return null;
    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > MAX_DOWNLOAD_BYTES) return null;
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    let ext = "m4a";
    if (ct.includes("mpeg") || /\.mp3(\?|$)/i.test(url)) ext = "mp3";
    else if (ct.includes("wav") || /\.wav(\?|$)/i.test(url)) ext = "wav";
    else if (ct.includes("ogg") || /\.ogg(\?|$)/i.test(url)) ext = "ogg";
    else if (ct.includes("flac") || /\.flac(\?|$)/i.test(url)) ext = "flac";
    return { buffer: Buffer.from(ab), ext };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function resolveYtDlpBinary(): string {
  const custom = process.env.YT_DLP_PATH?.trim();
  if (custom) return custom;
  const localBinName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  const projectLocalBin = path.resolve(
    process.cwd(),
    "tools",
    "bin",
    localBinName,
  );
  if (fs.existsSync(projectLocalBin)) return projectLocalBin;
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || "";
    const userProfile = process.env.USERPROFILE || "";
    const candidates = [
      localAppData
        ? path.join(localAppData, "Microsoft", "WinGet", "Links", "yt-dlp.exe")
        : "",
      userProfile
        ? path.join(userProfile, "scoop", "shims", "yt-dlp.exe")
        : "",
      "C:\\ProgramData\\chocolatey\\bin\\yt-dlp.exe",
    ].filter(Boolean);
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    if (localAppData) {
      const pkgDir = path.join(localAppData, "Microsoft", "WinGet", "Packages");
      try {
        for (const d of fs.readdirSync(pkgDir)) {
          if (!d.toLowerCase().includes("yt-dlp")) continue;
          const exe = path.join(pkgDir, d, "yt-dlp.exe");
          if (fs.existsSync(exe)) return exe;
        }
      } catch {
        // ignore
      }
    }
  }
  return "yt-dlp";
}

type YtDlpResolveResult =
  | { ok: true; track: MusicTrack }
  | { ok: false; notInstalled?: boolean; error: string };

export function buildYtDlpCookieArgs(env: NodeJS.ProcessEnv = process.env): string[] {
  const cookieFile = env.YT_DLP_COOKIES_FILE?.trim();
  if (cookieFile && fs.existsSync(cookieFile)) {
    return ["--cookies", cookieFile];
  }
  const browser = env.YT_DLP_COOKIES_FROM_BROWSER?.trim();
  if (browser) {
    return ["--cookies-from-browser", browser];
  }
  return [];
}

export interface YtDlpAttemptProfile {
  name: string;
  format: string;
  extraArgs: string[];
}

export function buildYtDlpAttemptProfiles(): YtDlpAttemptProfile[] {
  return [
    {
      name: "default",
      format: "bestaudio[ext=m4a]/bestaudio[ext=mp4]/18/bestaudio",
      extraArgs: [],
    },
    {
      name: "android-tv-ipv4",
      format: "bestaudio/best",
      extraArgs: [
        "--force-ipv4",
        "--extractor-args",
        "youtube:player_client=android,tv_embedded",
      ],
    },
    {
      name: "ios-mweb-ipv4",
      format: "bestaudio/best",
      extraArgs: [
        "--force-ipv4",
        "--extractor-args",
        "youtube:player_client=ios,mweb",
      ],
    },
  ];
}

export function shouldRetryYtDlpError(stderrOrMsg: string): boolean {
  const s = stderrOrMsg.toLowerCase();
  if (
    s.includes("larger than max-filesize") ||
    s.includes("private video") ||
    s.includes("video unavailable")
  ) {
    return false;
  }
  return (
    s.includes("403") ||
    s.includes("forbidden") ||
    s.includes("unable to download") ||
    s.includes("requested format is not available") ||
    s.includes("sabr") ||
    s.includes("sign in") ||
    s.includes("timed out")
  );
}

const YT_DLP_SELF_UPDATE_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6時間
const YT_DLP_SELF_UPDATE_THRESHOLD = 2;
let ytDlpConsecutiveFailures = 0;
let lastYtDlpSelfUpdateAtMs = 0;
let ytDlpSelfUpdateInFlight: Promise<boolean> | null = null;

export function shouldTriggerYtDlpSelfUpdate(
  consecutiveFailures: number,
  lastAttemptMs: number,
  nowMs = Date.now(),
  cooldownMs = YT_DLP_SELF_UPDATE_COOLDOWN_MS,
): boolean {
  if (consecutiveFailures < YT_DLP_SELF_UPDATE_THRESHOLD) return false;
  if (lastAttemptMs > 0 && nowMs - lastAttemptMs < cooldownMs) return false;
  return true;
}

async function trySelfUpdateYtDlp(ytDlpBin: string): Promise<boolean> {
  if (ytDlpSelfUpdateInFlight) return ytDlpSelfUpdateInFlight;
  lastYtDlpSelfUpdateAtMs = Date.now();
  ytDlpSelfUpdateInFlight = (async () => {
    try {
      console.warn(
        `[MusicSelfHeal] yt-dlp 連続失敗 (${ytDlpConsecutiveFailures}回) のため自動アップデート (-U) を実行します: ${ytDlpBin}`,
      );
      const { stdout, stderr } = await execFileAsync(ytDlpBin, ["-U"], {
        timeout: 30_000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
      const summary = String(stdout || stderr || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-2)
        .join(" | ");
      console.info(
        `[MusicSelfHeal] yt-dlp 自動アップデート完了: ${summary || "OK"}`,
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[MusicSelfHeal] yt-dlp 自動アップデート失敗: ${msg.slice(0, 200)}`);
      return false;
    } finally {
      ytDlpSelfUpdateInFlight = null;
    }
  })();
  return ytDlpSelfUpdateInFlight;
}

async function resolveWithYtDlp(
  target: string,
  requestedBy: string,
  allowAutoUpdate = true,
): Promise<YtDlpResolveResult> {
  const ytDlpBin = resolveYtDlpBinary();
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "music-ytdlp-"));
  const outTpl = path.join(tmpDir, "track.%(ext)s");
  let shouldRetryAfterSelfUpdate = false;
  try {
    const ffmpegBin = resolveFfmpegBinary();
    const cookieArgs = buildYtDlpCookieArgs();
    const profiles = buildYtDlpAttemptProfiles();
    let stdout = "";
    let lastErr: { code?: string; stderr?: string; message?: string } | null = null;
    let lastStderrLine = "";
    let lastCombinedErr = "";

    for (let i = 0; i < profiles.length; i++) {
      const profile = profiles[i];
      if (i > 0) {
        // 前回試行の途中ファイルを掃除してから別クライアントで再試行
        const leftovers = await fsp.readdir(tmpDir).catch(() => []);
        for (const f of leftovers) {
          await fsp.rm(path.join(tmpDir, f), { force: true }).catch(() => {});
        }
      }
      const ytArgs = [
        "--no-playlist",
        "--no-simulate",
        "--no-warnings",
        ...(ffmpegBin !== "ffmpeg" ? ["--ffmpeg-location", ffmpegBin] : []),
        ...cookieArgs,
        ...profile.extraArgs,
        "-f",
        profile.format,
        "--max-filesize",
        "25M",
        "-o",
        outTpl,
        "--print-json",
        target,
      ];
      try {
        const res = await execFileAsync(ytDlpBin, ytArgs, {
          timeout: 60_000,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        });
        stdout = res.stdout;
        lastErr = null;
        ytDlpConsecutiveFailures = 0;
        if (i > 0) {
          console.log(`[Music] yt-dlp フォールバック (${profile.name}) で取得成功`);
        }
        break;
      } catch (err) {
        const e = err as { code?: string; stderr?: string; message?: string };
        lastErr = e;
        if (e?.code === "ENOENT") {
          return {
            ok: false,
            notInstalled: true,
            error:
              "YouTube URL の直接再生には `yt-dlp` のインストールが必要です（PowerShell で `winget install yt-dlp.yt-dlp` 実行後、Bot を再起動してください）。",
          };
        }
        const combined = String(e?.stderr || e?.message || "");
        lastCombinedErr = combined;
        lastStderrLine =
          combined
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .pop() || "";
        const canRetry =
          i < profiles.length - 1 && shouldRetryYtDlpError(combined);
        if (canRetry) {
          console.warn(
            `[Music] yt-dlp (${profile.name}) 失敗のため別クライアントで再試行します: ${lastStderrLine}`,
          );
          continue;
        }
        break;
      }
    }

    if (lastErr) {
      if (shouldRetryYtDlpError(lastCombinedErr)) {
        ytDlpConsecutiveFailures += 1;
        if (
          allowAutoUpdate &&
          shouldTriggerYtDlpSelfUpdate(
            ytDlpConsecutiveFailures,
            lastYtDlpSelfUpdateAtMs,
          )
        ) {
          const updated = await trySelfUpdateYtDlp(ytDlpBin);
          if (updated) {
            shouldRetryAfterSelfUpdate = true;
          }
        }
      }
      if (!shouldRetryAfterSelfUpdate) {
        console.warn(
          `[Music] yt-dlp 実行エラー (${ytDlpBin}):`,
          lastStderrLine || lastErr,
        );
        return {
          ok: false,
          error: `yt-dlp での取得に失敗しました${lastStderrLine ? `: ${lastStderrLine.slice(0, 180)}` : ""}`,
        };
      }
    }

    if (!shouldRetryAfterSelfUpdate) {
      const jsonLine = stdout
        .trim()
        .split(/\r?\n/)
        .reverse()
        .find((l) => l.trim().startsWith("{"));
      const meta = JSON.parse(jsonLine || "{}") as {
        id?: string;
        title?: string;
        uploader?: string;
        channel?: string;
        webpage_url?: string;
        thumbnail?: string;
        ext?: string;
      };
      const files = await fsp.readdir(tmpDir);
      const audioFile = files.find(
        (f) => f.startsWith("track.") && !f.endsWith(".part") && !f.endsWith(".ytdl"),
      );
      if (!audioFile) {
        return {
          ok: false,
          error: "yt-dlp で音声ファイルをダウンロードできませんでした（25MB上限超過や非公開動画の可能性があります）。",
        };
      }
      const filePath = path.join(tmpDir, audioFile);
      const rawBuf = await fsp.readFile(filePath);
      const ext = path.extname(audioFile).replace(".", "") || meta.ext || "m4a";
      const pcm = await decodeAudioBufferToDiscordPcm(
        rawBuf,
        ext,
        MAX_MUSIC_DECODE_SECONDS,
      );
      if (!pcm) {
        console.warn(`[Music] yt-dlp デコード失敗 (ext=${ext}, size=${rawBuf.length})`);
        return {
          ok: false,
          error: `音声ファイル (.${ext}) のデコードに失敗しました。\`ffmpeg\` をインストールすると全形式（webm/opus 等）が再生できるようになります（PowerShell: \`winget install Gyan.FFmpeg\`）。`,
        };
      }
      return {
        ok: true,
        track: {
          id: `yt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: meta.title?.trim() || "YouTube トラック",
          artist: meta.uploader?.trim() || meta.channel?.trim() || "YouTube",
          sourceLabel: "YouTube",
          requestedBy,
          durationSec: estimatePcmDurationSec(pcm),
          pcm,
          url: meta.webpage_url || (isYouTubeUrl(target) ? target : undefined),
          thumbnail:
            meta.thumbnail ||
            (meta.id ? `https://i.ytimg.com/vi/${meta.id}/mqdefault.jpg` : undefined),
        },
      };
    }
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
  return resolveWithYtDlp(target, requestedBy, false);
}

async function searchItunesTrack(
  query: string,
  requestedBy: string,
): Promise<MusicTrack | null> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&country=jp&limit=3`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        previewUrl?: string;
        trackViewUrl?: string;
        artworkUrl100?: string;
      }>;
    };
    const hit = (json.results ?? []).find((r) => Boolean(r.previewUrl));
    if (!hit?.previewUrl) return null;

    const dl = await downloadAudioUrlBuffer(hit.previewUrl);
    if (!dl) return null;
    const pcm = await decodeAudioBufferToDiscordPcm(dl.buffer, dl.ext, 60);
    if (!pcm) return null;
    return {
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: hit.trackName?.trim() || query,
      artist: hit.artistName?.trim() || "Unknown Artist",
      sourceLabel: "iTunes 試聴",
      requestedBy,
      durationSec: estimatePcmDurationSec(pcm),
      pcm,
      url: hit.trackViewUrl,
      thumbnail: hit.artworkUrl100,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 添付ファイル・音声URL・YouTube URL・曲名検索から再生可能な MusicTrack を解決する。
 */
export async function resolveMusicTrack(input: {
  query?: string;
  attachment?: Attachment | null;
  requestedBy: string;
  allowItunesFallback?: boolean;
}): Promise<{ ok: boolean; track?: MusicTrack; error?: string }> {
  const { attachment, requestedBy } = input;
  const allowItunesFallback = input.allowItunesFallback !== false;
  const query = input.query?.trim() || "";

  // 1. 添付音楽ファイル
  if (attachment) {
    const ct = (attachment.contentType ?? "").toLowerCase();
    const ext = path.extname(attachment.name ?? "").replace(".", "").toLowerCase();
    const isAudio =
      ct.startsWith("audio/") ||
      ["mp3", "m4a", "wav", "ogg", "flac", "aac", "webm"].includes(ext);
    if (!isAudio) {
      return {
        ok: false,
        error: "音声ファイル（.mp3 / .m4a / .wav / .ogg / .flac）を添付してください。",
      };
    }
    const dl = await downloadAudioUrlBuffer(attachment.url);
    if (!dl) {
      return {
        ok: false,
        error: "添付音声ファイルのダウンロードに失敗しました（上限 25MB）。",
      };
    }
    const pcm = await decodeAudioBufferToDiscordPcm(
      dl.buffer,
      ext || dl.ext,
      MAX_MUSIC_DECODE_SECONDS,
    );
    if (!pcm) {
      return {
        ok: false,
        error: "音声ファイルのデコードに失敗しました（対応形式: MP3 / M4A / WAV）。",
      };
    }
    const baseTitle = (attachment.name || "添付オーディオ").replace(/\.[^.]+$/, "");
    return {
      ok: true,
      track: {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: baseTitle.slice(0, 80),
        artist: requestedBy,
        sourceLabel: "添付ファイル",
        requestedBy,
        durationSec: estimatePcmDurationSec(pcm),
        pcm,
      },
    };
  }

  if (!query) {
    return {
      ok: false,
      error: "曲名・音声 URL・YouTube URL を指定するか、音楽ファイルを添付してください。",
    };
  }

  // 2. YouTube URL
  if (isYouTubeUrl(query)) {
    const ytRes = await resolveWithYtDlp(query, requestedBy);
    if (ytRes.ok) return { ok: true, track: ytRes.track };
    return {
      ok: false,
      error: ytRes.error,
    };
  }

  // 3. 直接音声 URL
  if (/^https?:\/\//i.test(query)) {
    if (!isSafePublicAudioUrl(query)) {
      return {
        ok: false,
        error: "この URL はセキュリティ制限により再生できません（公開 http/https URL のみ対応）。",
      };
    }
    const dl = await downloadAudioUrlBuffer(query);
    if (!dl) {
      return {
        ok: false,
        error: "指定された URL から音声ファイルを取得できませんでした（上限 25MB）。",
      };
    }
    const pcm = await decodeAudioBufferToDiscordPcm(
      dl.buffer,
      dl.ext,
      MAX_MUSIC_DECODE_SECONDS,
    );
    if (!pcm) {
      return {
        ok: false,
        error: "取得した音声のデコードに失敗しました（MP3 / M4A / WAV の直接 URL を指定してください）。",
      };
    }
    let title = "音声 URL";
    try {
      const u = new URL(query);
      title = decodeURIComponent(path.basename(u.pathname) || u.hostname).slice(
        0,
        80,
      );
    } catch {}
    return {
      ok: true,
      track: {
        id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        artist: "Direct URL",
        sourceLabel: "URL",
        requestedBy,
        durationSec: estimatePcmDurationSec(pcm),
        pcm,
        url: query,
      },
    };
  }

  // 4. 曲名・アーティスト検索（yt-dlp フル尺優先。Web DJ 等では iTunes 試聴フォールバック無効）
  const ytSearch = await resolveWithYtDlp(`ytsearch1:${query}`, requestedBy);
  if (ytSearch.ok) return { ok: true, track: ytSearch.track };

  if (allowItunesFallback) {
    const itunesTrack = await searchItunesTrack(query, requestedBy);
    if (itunesTrack) return { ok: true, track: itunesTrack };
  }

  return {
    ok: false,
    error:
      !allowItunesFallback && ytSearch.error
        ? ytSearch.error
        : `「${query}」に一致する再生可能な楽曲が見つかりませんでした。別のキーワードや音声ファイル添付でお試しください。`,
  };
}

export function getFfmpegAudioFilterForEffect(
  effect: MusicAudioEffect,
  eq: MusicEqSettings = DEFAULT_MUSIC_EQ,
  normalizeVolume = false,
  pitchSemitones = 0,
  hall: MusicHallSettings = DEFAULT_MUSIC_HALL,
): string | null {
  const parts: string[] = [];
  switch (effect) {
    case "nightcore":
      parts.push("asetrate=48000*1.2,aresample=48000");
      break;
    case "lofi":
      parts.push("asetrate=48000*0.85,aresample=48000,lowpass=f=3800");
      break;
    case "bass":
      parts.push("bass=g=8:f=110:w=0.6,acompressor=threshold=0.5:ratio=3");
      break;
    case "vaporwave":
      parts.push("asetrate=48000*0.92,aresample=48000,aecho=0.8:0.88:60:0.4");
      break;
    case "hall": {
      const h = normalizeHallSettings(hall);
      const wRatio = h.widthPct / 100;
      const rRatio = h.roomSizePct / 100;
      const revRatio = h.reverbPct / 100;
      const stereoM = (1.0 + wRatio * 0.8).toFixed(2);
      const bassG = (wRatio * 7.0).toFixed(1);
      const trebleG = (wRatio * 3.5).toFixed(1);
      const hallParts: string[] = [];
      if (wRatio > 0) {
        hallParts.push(`extrastereo=m=${stereoM}`);
        hallParts.push(`bass=g=${bassG}:f=95:w=0.7`);
        hallParts.push(`treble=g=${trebleG}:f=7000:w=0.6`);
      }
      if (revRatio > 0) {
        const d1 = Math.round(18 + rRatio * 30);
        const d2 = Math.round(42 + rRatio * 65);
        const d3 = Math.round(75 + rRatio * 115);
        const a1 = (0.08 + revRatio * 0.45).toFixed(2);
        const a2 = (0.05 + revRatio * 0.34).toFixed(2);
        const a3 = (0.03 + revRatio * 0.22).toFixed(2);
        const d4 = Math.round(30 + rRatio * 48);
        const d5 = Math.round(65 + rRatio * 90);
        const a4 = (0.05 + revRatio * 0.30).toFixed(2);
        const a5 = (0.03 + revRatio * 0.18).toFixed(2);
        hallParts.push(`aecho=0.8:0.88:${d1}|${d2}|${d3}:${a1}|${a2}|${a3}`);
        hallParts.push(`aecho=0.85:0.82:${d4}|${d5}:${a4}|${a5}`);
      }
      if (hallParts.length > 0) {
        parts.push(hallParts.join(","));
      }
      break;
    }
    case "underwater":
      parts.push("lowpass=f=500");
      break;
    case "karaoke":
      parts.push("stereotools=mlev=0.03");
      break;
    case "radio":
      parts.push("highpass=f=300,lowpass=f=3000");
      break;
    default:
      break;
  }
  const pitch = clampPitchSemitones(pitchSemitones);
  if (pitch !== 0) {
    const ratio = 2 ** (pitch / 12);
    const rate = Math.round(48_000 * ratio);
    const tempo = (1 / ratio).toFixed(6);
    parts.push(`asetrate=${rate},aresample=48000,atempo=${tempo}`);
  }
  const normalizedEq = normalizeEqSettings(eq);
  for (let i = 0; i < MUSIC_EQ_FREQUENCIES.length; i++) {
    const gain = normalizedEq.bands[i] ?? 0;
    if (gain !== 0) {
      parts.push(
        `equalizer=f=${MUSIC_EQ_FREQUENCIES[i]}:width_type=q:width=${normalizedEq.q}:g=${gain}`,
      );
    }
  }
  if (normalizeVolume) {
    parts.push("dynaudnorm=f=150:g=15");
  }
  return parts.length > 0 ? parts.join(",") : null;
}

export async function applyAudioEffectToPcm(
  pcm: Buffer,
  effect: MusicAudioEffect,
  eq: MusicEqSettings = DEFAULT_MUSIC_EQ,
  normalizeVolume = false,
  pitchSemitones = 0,
  hall: MusicHallSettings = DEFAULT_MUSIC_HALL,
): Promise<Buffer> {
  const filter = getFfmpegAudioFilterForEffect(
    effect,
    eq,
    normalizeVolume,
    pitchSemitones,
    hall,
  );
  if (!filter || pcm.length === 0) return pcm;
  const ffmpegBin = resolveFfmpegBinary();
  return await new Promise<Buffer>((resolve) => {
    try {
      const child = spawn(
        ffmpegBin,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "s16le",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-i",
          "pipe:0",
          "-af",
          filter,
          "-f",
          "s16le",
          "-ar",
          "48000",
          "-ac",
          "2",
          "pipe:1",
        ],
        { windowsHide: true },
      );
      const chunks: Buffer[] = [];
      let total = 0;
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        resolve(pcm);
      }, 20_000);
      child.stdout.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        total += chunk.length;
      });
      child.on("error", () => {
        clearTimeout(timer);
        resolve(pcm);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0 && total > 0) {
          resolve(Buffer.concat(chunks, total));
        } else {
          resolve(pcm);
        }
      });
      child.stdin.on("error", () => {});
      child.stdin.end(pcm);
    } catch {
      resolve(pcm);
    }
  });
}

function recordHistoryEntry(st: MusicGuildState, track: MusicTrack): void {
  const query = track.url || `${track.title} ${track.artist}`.trim();
  const top = st.history[0];
  if (top && top.id === track.id) return;
  st.history.unshift({
    id: track.id,
    title: track.title,
    artist: track.artist,
    sourceLabel: track.sourceLabel,
    durationSec: track.durationSec,
    url: track.url,
    query,
    playedAt: Date.now(),
  });
  if (st.history.length > MAX_HISTORY_LENGTH) {
    st.history.length = MAX_HISTORY_LENGTH;
  }
  recordGuildMusicPlayStat(st.guildId, {
    title: track.title,
    artist: track.artist,
    query,
    url: track.url,
    durationSec: track.durationSec,
  });
}

function getPlayablePcmForState(st: MusicGuildState): {
  pcm: Buffer;
  durationSec: number;
} | null {
  if (!st.current) return null;
  const needsFx =
    st.effect !== "normal" ||
    !isFlatEq(st.eq) ||
    st.normalizeVolume ||
    st.pitchSemitones !== 0;
  const eqKey = formatProcessingKey(st.eq, st.normalizeVolume, st.pitchSemitones, st.hall);
  if (
    needsFx &&
    st.effectPcmCache &&
    st.effectPcmCache.trackId === st.current.id &&
    st.effectPcmCache.effect === st.effect &&
    st.effectPcmCache.eqKey === eqKey
  ) {
    return {
      pcm: st.effectPcmCache.pcm,
      durationSec: st.effectPcmCache.durationSec,
    };
  }
  return { pcm: st.current.pcm, durationSec: st.current.durationSec };
}

function startPlayingCurrentTrack(
  guildId: string,
  seekSec = 0,
  recordHistory = true,
): boolean {
  const st = ensureGuildMusicState(guildId);
  if (!st.current) return false;
  hydrateTrackPcmFromDisk(st.current);
  if (st.effectPcmCache && st.effectPcmCache.trackId !== st.current.id) {
    st.effectPcmCache = undefined;
  }
  if (!st.current.waveform && st.current.pcm.length > 0) {
    st.current.waveform = computePcmWaveformBars(st.current.pcm, 96);
  }
  if (!st.current.spectrum && st.current.pcm.length > 0) {
    st.current.spectrum = computePcmSpectrumData(st.current.pcm);
  }
  if (st.current.thumbnail && !st.current.themeColor) {
    const trackRef = st.current;
    void extractArtworkThemeColor(st.current.thumbnail).then((col) => {
      if (col) {
        trackRef.themeColor = col.hex;
        trackRef.themeColorRgb = col.rgb;
      }
    });
  }
  if (recordHistory) {
    recordHistoryEntry(st, st.current);
  }
  const playable = getPlayablePcmForState(st);
  if (!playable) return false;

  const clampedSeek = Math.max(
    0,
    Math.min(Math.max(0, playable.durationSec - 1), Math.floor(seekSec)),
  );
  st.activeDurationSec = playable.durationSec;
  st.seekBaseSec = clampedSeek;
  st.pausedAtSec = clampedSeek;
  st.startedAtMs = Date.now();
  st.paused = false;

  if (!isTtsActiveInGuild(guildId)) {
    // テスト環境等で VC 未接続でも状態・シーク位置は保持
    return false;
  }

  // エフェクト・EQ・音量均一化・ピッチ変更が有効かつ未キャッシュなら非同期変換して再適用
  const needsFx =
    st.effect !== "normal" ||
    !isFlatEq(st.eq) ||
    st.normalizeVolume ||
    st.pitchSemitones !== 0;
  const targetEqKey = formatProcessingKey(
    st.eq,
    st.normalizeVolume,
    st.pitchSemitones,
    st.hall,
  );
  if (
    needsFx &&
    (!st.effectPcmCache ||
      st.effectPcmCache.trackId !== st.current.id ||
      st.effectPcmCache.effect !== st.effect ||
      st.effectPcmCache.eqKey !== targetEqKey)
  ) {
    const targetTrack = st.current;
    const targetEffect = st.effect;
    const targetEq = cloneEqSettings(st.eq);
    const targetNorm = st.normalizeVolume;
    const targetPitch = st.pitchSemitones;
    const targetHall = { ...st.hall };
    const targetGen = ++st.playGeneration;
    void applyAudioEffectToPcm(
      targetTrack.pcm,
      targetEffect,
      targetEq,
      targetNorm,
      targetPitch,
      targetHall,
    ).then((fxPcm) => {
      const latest = guildMusicStates.get(guildId);
      if (
        !latest ||
        latest.playGeneration !== targetGen ||
        latest.current?.id !== targetTrack.id ||
        latest.effect !== targetEffect ||
        formatProcessingKey(
          latest.eq,
          latest.normalizeVolume,
          latest.pitchSemitones,
          latest.hall,
        ) !== targetEqKey
      ) {
        return;
      }
      const fxDur = estimatePcmDurationSec(fxPcm);
      latest.effectPcmCache = {
        trackId: targetTrack.id,
        effect: targetEffect,
        eqKey: targetEqKey,
        pcm: fxPcm,
        durationSec: fxDur,
      };
      startPlayingCurrentTrack(guildId, clampedSeek, false);
    });
    return true;
  }

  const gen = ++st.playGeneration;
  const startByteOffset = Math.floor(clampedSeek * PCM_BYTES_PER_SEC);
  const started = playMusicPcmOnTtsPlayer(
    guildId,
    playable.pcm,
    () => {
      const latest = guildMusicStates.get(guildId);
      if (!latest || latest.playGeneration !== gen) return;
      handleTrackFinished(guildId);
    },
    getEffectiveMusicVolumePct(st),
    startByteOffset,
  );
  if (started) {
    st.wasPlayingInVc = true;
    ensureMusicWatchdogStarted();
  }
  return started;
}

const MUSIC_HEALTH_CHECK_INTERVAL_MS = 15_000;
const MUSIC_STALL_GRACE_SEC = 15;
let musicWatchdogTimer: ReturnType<typeof setInterval> | null = null;

/**
 * VC 切断・セッション破棄時に音楽プレイヤー側の状態不整合を自動クリーンアップする。
 */
registerVoiceSessionCleanupHook((guildId) => {
  const st = guildMusicStates.get(guildId);
  if (!st || (!st.current && st.queue.length === 0 && !st.wasPlayingInVc)) return;
  console.warn(
    `[MusicSelfHeal] VC セッション終了に伴い音楽状態をクリーンアップします (guild=${guildId})`,
  );
  st.playGeneration += 1;
  releaseAllStateTrackDiskFiles(st);
  st.current = null;
  st.queue.length = 0;
  st.previousTracks.length = 0;
  st.paused = false;
  st.startedAtMs = 0;
  st.seekBaseSec = 0;
  st.pausedAtSec = 0;
  st.activeDurationSec = 0;
  st.wasPlayingInVc = false;
  st.effectPcmCache = undefined;
  clearSleepTimerInternal(st);
  clearAutoDuckTimerInternal(st);
  st.autoDuckActive = false;
});

/**
 * 音楽再生のスタック・VC セッション不整合を検知して自動復旧する。
 */
export function runMusicHealthCheckOnce(nowMs = Date.now()): number {
  let recovered = 0;
  for (const [guildId, st] of guildMusicStates) {
    if (!st.current) continue;
    const vcActive = isTtsActiveInGuild(guildId);
    if (!vcActive) {
      if (st.wasPlayingInVc) {
        console.warn(
          `[MusicSelfHeal] VC 未接続のまま再生中状態が残っていたため自動クリーンアップします (guild=${guildId})`,
        );
        stopMusicPlayer(guildId, false);
        recovered += 1;
      }
      continue;
    }
    if (st.paused) continue;

    const elapsedSec =
      st.seekBaseSec + Math.max(0, (nowMs - st.startedAtMs) / 1000);
    const durationSec = st.activeDurationSec || st.current.durationSec || 0;
    const playerStatus = getTtsAudioPlayerStatus(guildId);
    const overranDuration =
      durationSec > 0 && elapsedSec > durationSec + MUSIC_STALL_GRACE_SEC;
    const idleStuck =
      nowMs - st.startedAtMs > 10_000 &&
      playerStatus === AudioPlayerStatus.Idle;

    if (overranDuration || idleStuck) {
      console.warn(
        `[MusicSelfHeal] 再生スタックを検知したため AudioPlayer を再初期化し次曲へ進めます (guild=${guildId}, reason=${overranDuration ? "duration_overrun" : "idle_stuck"})`,
      );
      recreateTtsAudioPlayer(guildId);
      st.playGeneration += 1;
      handleTrackFinished(guildId);
      recovered += 1;
    }
  }
  return recovered;
}

function ensureMusicWatchdogStarted(): void {
  if (musicWatchdogTimer) return;
  musicWatchdogTimer = setInterval(() => {
    try {
      runMusicHealthCheckOnce();
    } catch (err) {
      console.warn(
        "[MusicSelfHeal] ヘルスチェック実行エラー:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }, MUSIC_HEALTH_CHECK_INTERVAL_MS);
  musicWatchdogTimer.unref?.();
}

function clearSleepTimerInternal(st: MusicGuildState): void {
  if (st.sleepTimer.timer) {
    clearTimeout(st.sleepTimer.timer);
  }
  st.sleepTimer = { mode: "off", leaveVc: false };
}

function handleTrackFinished(guildId: string): void {
  const st = guildMusicStates.get(guildId);
  if (!st) return;
  const finished = st.current;

  if (st.sleepTimer.mode === "after_track") {
    const leaveVc = st.sleepTimer.leaveVc;
    clearSleepTimerInternal(st);
    stopMusicPlayer(guildId, leaveVc);
    return;
  }

  if (finished && st.loopMode === "track") {
    startPlayingCurrentTrack(guildId, 0, false);
    return;
  }
  if (finished && st.loopMode === "queue") {
    st.queue.push(finished);
  }
  if (finished) {
    st.previousTracks.push(finished);
    if (st.previousTracks.length > 5) {
      const evicted = st.previousTracks.shift();
      releaseUnusedTrackDiskFile(st, evicted);
    }
  }

  const next = st.queue.shift() ?? null;
  if (!next && st.sleepTimer.mode === "after_queue") {
    const leaveVc = st.sleepTimer.leaveVc;
    clearSleepTimerInternal(st);
    stopMusicPlayer(guildId, leaveVc);
    return;
  }
  st.current = next;
  st.effectPcmCache = undefined;
  if (finished && finished !== next) {
    void offloadTrackPcmToDisk(guildId, finished);
  }
  st.paused = false;
  if (next) {
    startPlayingCurrentTrack(guildId, 0, true);
  } else {
    st.startedAtMs = 0;
    st.seekBaseSec = 0;
    st.pausedAtSec = 0;
    st.activeDurationSec = 0;
  }
}

export async function ensureVcJoinedForMusic(input: {
  guild: Guild;
  member: GuildMember | null;
  textChannelId?: string;
  moveIfDifferent?: boolean;
}): Promise<{
  ok: boolean;
  vcId?: string;
  alreadyJoined?: boolean;
  moved?: boolean;
  error?: string;
}> {
  const { guild, member, textChannelId, moveIfDifferent = false } = input;
  const existing = getTtsSessionInfo(guild.id);
  const vc = member?.voice.channel;
  if (existing) {
    if (!moveIfDifferent) {
      return { ok: true, vcId: existing.voiceChannelId, alreadyJoined: true };
    }
    if (!vc) {
      return {
        ok: false,
        error: "先にボイスチャンネルに参加してから実行してください。",
      };
    }
    if (existing.voiceChannelId === vc.id) {
      return { ok: true, vcId: existing.voiceChannelId, alreadyJoined: true };
    }
  }

  if (!vc) {
    return {
      ok: false,
      error: "先にボイスチャンネルに参加してから実行してください。",
    };
  }
  const me = guild.members.me;
  const perms = me ? vc.permissionsFor(me) : null;
  if (
    perms &&
    (!perms.has(PermissionFlagsBits.Connect) ||
      !perms.has(PermissionFlagsBits.Speak))
  ) {
    return {
      ok: false,
      error: "Bot に VC の「接続」または「発言」権限がありません。",
    };
  }
  try {
    await joinTtsChannel({
      voiceChannel: vc,
      extraTextChannelId: textChannelId,
      announceGreeting: false,
    });
    return {
      ok: true,
      vcId: vc.id,
      moved: Boolean(existing && existing.voiceChannelId !== vc.id),
    };
  } catch (err) {
    return {
      ok: false,
      error: `VC 接続に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function enqueueMusicTrack(
  guildId: string,
  track: MusicTrack,
): { startedImmediately: boolean; position: number; error?: string } {
  const st = ensureGuildMusicState(guildId);
  if (!st.current) {
    st.current = track;
    startPlayingCurrentTrack(guildId);
    return { startedImmediately: true, position: 0 };
  }
  if (st.queue.length >= MAX_QUEUE_LENGTH) {
    return {
      startedImmediately: false,
      position: st.queue.length,
      error: `キューの上限（${MAX_QUEUE_LENGTH} 曲）に達しています。`,
    };
  }
  st.queue.push(track);
  void offloadTrackPcmToDisk(guildId, track);
  return { startedImmediately: false, position: st.queue.length };
}

export function skipMusicTrack(guildId: string): MusicTrack | null {
  const st = guildMusicStates.get(guildId);
  if (!st || !st.current) return null;
  const skipped = st.current;
  st.playGeneration += 1;
  if (st.loopMode === "queue") {
    st.queue.push(skipped);
  }
  st.previousTracks.push(skipped);
  if (st.previousTracks.length > 5) {
    const evicted = st.previousTracks.shift();
    releaseUnusedTrackDiskFile(st, evicted);
  }
  const next = st.queue.shift() ?? null;
  st.current = next;
  st.effectPcmCache = undefined;
  if (skipped !== next) {
    void offloadTrackPcmToDisk(guildId, skipped);
  }
  st.paused = false;
  if (next) {
    startPlayingCurrentTrack(guildId);
  } else {
    skipTtsCurrent(guildId, true);
  }
  return skipped;
}

export function previousMusicTrack(
  guildId: string,
): { ok: boolean; mode: "restart" | "previous" | "none" } {
  const st = guildMusicStates.get(guildId);
  if (!st) return { ok: false, mode: "none" };
  if (st.current) {
    const elapsed = getMusicElapsedSeconds(st);
    if (elapsed >= 3 || st.previousTracks.length === 0) {
      startPlayingCurrentTrack(guildId, 0, false);
      return { ok: true, mode: "restart" };
    }
    const prev = st.previousTracks.pop()!;
    const pushedBack = st.current;
    st.playGeneration += 1;
    st.queue.unshift(pushedBack);
    st.current = prev;
    st.effectPcmCache = undefined;
    void offloadTrackPcmToDisk(guildId, pushedBack);
    st.paused = false;
    startPlayingCurrentTrack(guildId, 0, false);
    return { ok: true, mode: "previous" };
  }
  if (st.previousTracks.length > 0) {
    const prev = st.previousTracks.pop()!;
    st.current = prev;
    st.paused = false;
    startPlayingCurrentTrack(guildId, 0, false);
    return { ok: true, mode: "previous" };
  }
  return { ok: false, mode: "none" };
}

export function toggleMusicPause(guildId: string): boolean | null {
  const st = guildMusicStates.get(guildId);
  if (!st || !st.current) return null;
  if (!st.paused) {
    st.pausedAtSec = getMusicElapsedSeconds(st);
    pauseTtsPlayer(guildId);
    st.paused = true;
  } else {
    st.seekBaseSec = st.pausedAtSec;
    st.startedAtMs = Date.now();
    unpauseTtsPlayer(guildId);
    st.paused = false;
  }
  return st.paused;
}

export function seekMusicTrack(
  guildId: string,
  input: { seconds?: number; deltaSec?: number },
): { ok: boolean; elapsedSec: number; durationSec: number } {
  const st = guildMusicStates.get(guildId);
  if (!st || !st.current) {
    return { ok: false, elapsedSec: 0, durationSec: 0 };
  }
  const dur = Math.max(1, st.activeDurationSec || st.current.durationSec || 1);
  const cur = getMusicElapsedSeconds(st);
  const target =
    typeof input.seconds === "number" && Number.isFinite(input.seconds)
      ? input.seconds
      : cur + (Number(input.deltaSec) || 0);
  const clamped = Math.max(0, Math.min(Math.max(0, dur - 1), Math.floor(target)));
  startPlayingCurrentTrack(guildId, clamped, false);
  return { ok: true, elapsedSec: clamped, durationSec: dur };
}

export function shuffleMusicQueue(guildId: string): number {
  const st = guildMusicStates.get(guildId);
  if (!st || st.queue.length < 2) return st?.queue.length ?? 0;
  for (let i = st.queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [st.queue[i], st.queue[j]] = [st.queue[j], st.queue[i]];
  }
  return st.queue.length;
}

export async function fadeOutAndStopMusic(
  guildId: string,
  disconnectVc = false,
  fadeMs = 1500,
): Promise<boolean> {
  await fadeOutActiveMusicPlayer(guildId, fadeMs);
  return stopMusicPlayer(guildId, disconnectVc);
}

export function setMusicSleepTimer(
  guildId: string,
  input: {
    mode: MusicSleepTimerMode;
    minutes?: number;
    leaveVc?: boolean;
  },
): { mode: MusicSleepTimerMode; endsAtMs: number | null; leaveVc: boolean } {
  const st = ensureGuildMusicState(guildId);
  clearSleepTimerInternal(st);
  const leaveVc = Boolean(input.leaveVc);
  if (input.mode === "off") {
    return { mode: "off", endsAtMs: null, leaveVc: false };
  }
  if (input.mode === "duration") {
    const mins = Math.max(1, Math.min(240, Math.round(Number(input.minutes) || 30)));
    const ms = mins * 60_000;
    const endsAtMs = Date.now() + ms;
    const timer = setTimeout(() => {
      const latest = guildMusicStates.get(guildId);
      if (!latest) return;
      clearSleepTimerInternal(latest);
      void fadeOutAndStopMusic(guildId, leaveVc, 1500);
    }, ms);
    timer.unref();
    st.sleepTimer = { mode: "duration", endsAtMs, leaveVc, timer };
    return { mode: "duration", endsAtMs, leaveVc };
  }
  st.sleepTimer = { mode: input.mode, leaveVc };
  return { mode: input.mode, endsAtMs: null, leaveVc };
}

async function reapplyAudioProcessingForCurrentTrack(
  guildId: string,
  st: MusicGuildState,
): Promise<void> {
  if (!st.current) return;
  const prevDur = Math.max(1, st.activeDurationSec || st.current.durationSec || 1);
  const curRatio = Math.min(0.99, getMusicElapsedSeconds(st) / prevDur);
  const needsFx =
    st.effect !== "normal" ||
    !isFlatEq(st.eq) ||
    st.normalizeVolume ||
    st.pitchSemitones !== 0;
  if (!needsFx) {
    st.effectPcmCache = undefined;
    const newSeek = Math.floor(st.current.durationSec * curRatio);
    startPlayingCurrentTrack(guildId, newSeek, false);
    return;
  }
  const eqKey = formatProcessingKey(st.eq, st.normalizeVolume, st.pitchSemitones, st.hall);
  const fxPcm = await applyAudioEffectToPcm(
    st.current.pcm,
    st.effect,
    st.eq,
    st.normalizeVolume,
    st.pitchSemitones,
    st.hall,
  );
  const fxDur = estimatePcmDurationSec(fxPcm);
  st.effectPcmCache = {
    trackId: st.current.id,
    effect: st.effect,
    eqKey,
    pcm: fxPcm,
    durationSec: fxDur,
  };
  const newSeek = Math.floor(fxDur * curRatio);
  startPlayingCurrentTrack(guildId, newSeek, false);
}

export async function setMusicAudioEffect(
  guildId: string,
  effect: MusicAudioEffect,
): Promise<MusicAudioEffect> {
  const st = ensureGuildMusicState(guildId);
  const valid: MusicAudioEffect[] = [
    "normal",
    "nightcore",
    "lofi",
    "bass",
    "vaporwave",
    "hall",
    "underwater",
    "karaoke",
    "radio",
  ];
  const next: MusicAudioEffect = valid.includes(effect) ? effect : "normal";
  const prevEffect = st.effect;
  st.effect = next;
  if (prevEffect === next || !st.current) {
    return st.effect;
  }
  await reapplyAudioProcessingForCurrentTrack(guildId, st);
  return st.effect;
}

export async function setMusicHallSettings(
  guildId: string,
  hall: Partial<MusicHallSettings>,
): Promise<MusicHallSettings> {
  const st = ensureGuildMusicState(guildId);
  const prevKey = formatHallKey(st.hall);
  st.hall = normalizeHallSettings(hall, st.hall);
  if (prevKey === formatHallKey(st.hall) || st.effect !== "hall" || !st.current) {
    return { ...st.hall };
  }
  await reapplyAudioProcessingForCurrentTrack(guildId, st);
  return { ...st.hall };
}

export async function setMusicEq(
  guildId: string,
  eq: Partial<MusicEqSettings> & { bandIndex?: number; gainDb?: number },
): Promise<MusicEqSettings> {
  const st = ensureGuildMusicState(guildId);
  const prevKey = formatEqKey(st.eq);
  st.eq = normalizeEqSettings(eq, st.eq);
  if (prevKey === formatEqKey(st.eq) || !st.current) {
    return cloneEqSettings(st.eq);
  }
  await reapplyAudioProcessingForCurrentTrack(guildId, st);
  return cloneEqSettings(st.eq);
}

export async function setMusicNormalizeVolume(
  guildId: string,
  enabled?: boolean,
): Promise<boolean> {
  const st = ensureGuildMusicState(guildId);
  const next = typeof enabled === "boolean" ? enabled : !st.normalizeVolume;
  if (st.normalizeVolume === next) {
    return st.normalizeVolume;
  }
  st.normalizeVolume = next;
  if (!st.current) {
    return st.normalizeVolume;
  }
  await reapplyAudioProcessingForCurrentTrack(guildId, st);
  return st.normalizeVolume;
}

export async function setMusicPitch(
  guildId: string,
  semitones: number,
): Promise<number> {
  const st = ensureGuildMusicState(guildId);
  const next = clampPitchSemitones(semitones);
  if (st.pitchSemitones === next) {
    return st.pitchSemitones;
  }
  st.pitchSemitones = next;
  if (!st.current) {
    return st.pitchSemitones;
  }
  await reapplyAudioProcessingForCurrentTrack(guildId, st);
  return st.pitchSemitones;
}

export function setMusicLoopMode(
  guildId: string,
  mode: MusicLoopMode,
): MusicLoopMode {
  const st = ensureGuildMusicState(guildId);
  st.loopMode = mode;
  return st.loopMode;
}

export function cycleMusicLoopMode(guildId: string): MusicLoopMode {
  const st = ensureGuildMusicState(guildId);
  const next: MusicLoopMode =
    st.loopMode === "off"
      ? "track"
      : st.loopMode === "track"
        ? "queue"
        : "off";
  st.loopMode = next;
  return next;
}

export function getEffectiveMusicVolumePct(st: {
  volumePct: number;
  autoDuckActive: boolean;
  autoDuckVolumePct: number;
}): number {
  const base = Math.max(0, Math.min(100, Math.round(st.volumePct)));
  if (base === 0 || !st.autoDuckActive) return base;
  const rel = Math.max(1, Math.round(base * 0.3));
  return Math.max(1, Math.min(base, Math.min(st.autoDuckVolumePct, rel)));
}

function clearAutoDuckTimerInternal(st: MusicGuildState): void {
  if (st.autoDuckReleaseTimer) {
    clearTimeout(st.autoDuckReleaseTimer);
    st.autoDuckReleaseTimer = undefined;
  }
}

export function setMusicVolume(guildId: string, volumePct: number): number {
  const st = ensureGuildMusicState(guildId);
  st.volumePct = Math.max(0, Math.min(100, Math.round(volumePct)));
  setActiveMusicPlayerVolume(guildId, getEffectiveMusicVolumePct(st));
  broadcastDjEvent(guildId, {
    type: "volume",
    volumePct: st.volumePct,
    ts: Date.now(),
  });
  return st.volumePct;
}

export function setMusicAutoDuck(
  guildId: string,
  opts: { enabled?: boolean; holdSec?: number; duckVolumePct?: number },
): { enabled: boolean; holdSec: number; active: boolean; speakerCount: number } {
  const st = ensureGuildMusicState(guildId);
  if (typeof opts.holdSec === "number" && Number.isFinite(opts.holdSec)) {
    st.autoDuckHoldSec = Math.max(1, Math.min(10, Math.round(opts.holdSec)));
  }
  if (typeof opts.duckVolumePct === "number" && Number.isFinite(opts.duckVolumePct)) {
    st.autoDuckVolumePct = Math.max(1, Math.min(50, Math.round(opts.duckVolumePct)));
  }
  if (typeof opts.enabled === "boolean") {
    st.autoDuckEnabled = opts.enabled;
  }
  if (!st.autoDuckEnabled) {
    clearAutoDuckTimerInternal(st);
    if (st.autoDuckActive) {
      st.autoDuckActive = false;
      setActiveMusicPlayerVolume(guildId, getEffectiveMusicVolumePct(st));
    }
  } else if (st.activeSpeakers.size > 0 && !st.autoDuckActive) {
    clearAutoDuckTimerInternal(st);
    st.autoDuckActive = true;
    setActiveMusicPlayerVolume(guildId, getEffectiveMusicVolumePct(st));
  } else if (st.autoDuckActive) {
    setActiveMusicPlayerVolume(guildId, getEffectiveMusicVolumePct(st));
  }
  return {
    enabled: st.autoDuckEnabled,
    holdSec: st.autoDuckHoldSec,
    active: st.autoDuckActive,
    speakerCount: st.activeSpeakers.size,
  };
}

/**
 * VC の発話開始・終了イベントを受けてオートダッキングの減音・自動復帰を制御する
 */
export function handleVoiceSpeakingChange(
  guildId: string,
  userId: string | null,
  speaking: boolean,
): void {
  const st = guildMusicStates.get(guildId);
  if (!st) return;
  if (userId === null) {
    st.activeSpeakers.clear();
    clearAutoDuckTimerInternal(st);
    if (st.autoDuckActive) {
      st.autoDuckActive = false;
      setActiveMusicPlayerVolume(guildId, getEffectiveMusicVolumePct(st));
    }
    return;
  }
  if (speaking) {
    st.activeSpeakers.add(userId);
    clearAutoDuckTimerInternal(st);
    if (st.autoDuckEnabled && !st.autoDuckActive) {
      st.autoDuckActive = true;
      setActiveMusicPlayerVolume(guildId, getEffectiveMusicVolumePct(st));
    }
  } else {
    st.activeSpeakers.delete(userId);
    if (st.activeSpeakers.size === 0 && st.autoDuckActive) {
      clearAutoDuckTimerInternal(st);
      const holdMs = Math.max(1, st.autoDuckHoldSec) * 1000;
      st.autoDuckReleaseTimer = setTimeout(() => {
        const latest = guildMusicStates.get(guildId);
        if (!latest) return;
        latest.autoDuckReleaseTimer = undefined;
        if (latest.activeSpeakers.size > 0) return;
        if (latest.autoDuckActive) {
          latest.autoDuckActive = false;
          setActiveMusicPlayerVolume(guildId, getEffectiveMusicVolumePct(latest));
        }
      }, holdMs);
      if (typeof st.autoDuckReleaseTimer.unref === "function") {
        st.autoDuckReleaseTimer.unref();
      }
    }
  }
}

onVoiceSpeakingChange(handleVoiceSpeakingChange);

export function stopMusicPlayer(guildId: string, disconnectVc = false): boolean {
  const st = guildMusicStates.get(guildId);
  const hadTrack = Boolean(st?.current || (st?.queue.length ?? 0) > 0);
  if (st) {
    st.playGeneration += 1;
    releaseAllStateTrackDiskFiles(st);
    st.current = null;
    st.queue.length = 0;
    st.previousTracks.length = 0;
    st.paused = false;
    st.startedAtMs = 0;
    st.seekBaseSec = 0;
    st.pausedAtSec = 0;
    st.activeDurationSec = 0;
    st.wasPlayingInVc = false;
    st.effectPcmCache = undefined;
    clearSleepTimerInternal(st);
    clearAutoDuckTimerInternal(st);
    st.autoDuckActive = false;
  }
  if (disconnectVc) {
    leaveTtsChannel(guildId);
  } else {
    skipTtsCurrent(guildId, true);
  }
  return hadTrack || disconnectVc;
}

export function buildMusicQueueText(guildId: string): string {
  const st = guildMusicStates.get(guildId);
  if (!st || (!st.current && st.queue.length === 0)) {
    return "🎵 現在再生中・待機中の曲はありません（`/music play` で曲を追加できます）。";
  }
  const lines: string[] = [];
  if (st.current) {
    lines.push(
      `▶️ **再生中**: **${st.current.title}** — ${st.current.artist} (${formatTrackDuration(st.current.durationSec)} / ${st.current.sourceLabel})`,
    );
  }
  if (st.queue.length > 0) {
    lines.push("", `📋 **待機キュー (${st.queue.length} 曲)**:`);
    for (const [i, t] of st.queue.slice(0, 10).entries()) {
      lines.push(
        `${i + 1}. **${t.title}** — ${t.artist} (${formatTrackDuration(t.durationSec)}) — 依頼: ${t.requestedBy}`,
      );
    }
    if (st.queue.length > 10) {
      lines.push(`…ほか ${st.queue.length - 10} 曲`);
    }
  } else {
    lines.push("", "📋 待機キューは空です。");
  }
  lines.push(
    "",
    `設定: ${formatLoopModeLabel(st.loopMode)} ｜ 🔊 音量 **${st.volumePct}%**`,
  );
  return lines.join("\n");
}

export function buildMusicPanelV2Payload(guildId: string) {
  const st = ensureGuildMusicState(guildId);
  const vcSession = getTtsSessionInfo(guildId);
  const cur = st.current;

  const statusText = cur
    ? [
        `### 🎵 VC 音楽プレイヤー — ${st.paused ? "⏸️ 一時停止中" : "▶️ 再生中"}`,
        `• **曲名**: **${cur.title}**`,
        `• **アーティスト**: ${cur.artist}（${cur.sourceLabel} / ${formatTrackDuration(cur.durationSec)}）`,
        `• **リクエスト**: ${cur.requestedBy} ｜ **待機キュー**: ${st.queue.length} 曲`,
        `• **設定**: ${formatLoopModeLabel(st.loopMode)} ｜ 🔊 音量 **${st.volumePct}%**${vcSession ? ` ｜ <#${vcSession.voiceChannelId}>` : ""}`,
      ].join("\n")
    : [
        "### 🎵 VC 音楽プレイヤー — ⏹️ 停止中",
        "`/music play` で曲名検索・音声ファイル添付・音声 URL・YouTube URL から再生できます。",
      ].join("\n");

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}pause`)
      .setLabel(st.paused ? "▶️ 再開" : "⏸️ 一時停止")
      .setStyle(st.paused ? ButtonStyle.Success : ButtonStyle.Primary)
      .setDisabled(!cur),
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}skip`)
      .setLabel("⏭️ スキップ")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!cur),
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}loop`)
      .setLabel(formatLoopModeLabel(st.loopMode))
      .setStyle(st.loopMode === "off" ? ButtonStyle.Secondary : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}vol:-5`)
      .setLabel("🔉 -5%")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}vol:+5`)
      .setLabel("🔊 +5%")
      .setStyle(ButtonStyle.Secondary),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}queue`)
      .setLabel(`📋 キュー (${st.queue.length})`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}stop`)
      .setLabel("⏹️ 停止＆キュー消去")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!cur && st.queue.length === 0),
    new ButtonBuilder()
      .setCustomId(`${MUSIC_BUTTON_PREFIX}leave`)
      .setLabel("👋 VC切断")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!vcSession),
  );

  const container = new ContainerBuilder()
    .setAccentColor(cur ? (st.paused ? 0xf59e0b : 0x1db954) : 0x64748b)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(statusText))
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(row1, row2)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# 音量変更は次の曲から反映 ・ /music play でキュー追加可能",
      ),
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
  };
}

export async function handleMusicButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(MUSIC_BUTTON_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const action = interaction.customId.slice(MUSIC_BUTTON_PREFIX.length);
  const gid = interaction.guildId;

  if (action === "pause") {
    toggleMusicPause(gid);
    await interaction.update(buildMusicPanelV2Payload(gid));
    return true;
  }
  if (action === "skip") {
    skipMusicTrack(gid);
    await interaction.update(buildMusicPanelV2Payload(gid));
    return true;
  }
  if (action === "loop") {
    cycleMusicLoopMode(gid);
    await interaction.update(buildMusicPanelV2Payload(gid));
    return true;
  }
  if (action.startsWith("vol:")) {
    const delta = Number(action.slice(4));
    const curVol = ensureGuildMusicState(gid).volumePct;
    setMusicVolume(gid, curVol + (Number.isFinite(delta) ? delta : 0));
    await interaction.update(buildMusicPanelV2Payload(gid));
    return true;
  }
  if (action === "queue") {
    await interaction.reply({
      content: buildMusicQueueText(gid),
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (action === "stop") {
    stopMusicPlayer(gid, false);
    await interaction.update(buildMusicPanelV2Payload(gid));
    return true;
  }
  if (action === "leave") {
    stopMusicPlayer(gid, true);
    await interaction.update(buildMusicPanelV2Payload(gid));
    return true;
  }
  return true;
}

export interface MusicSearchCandidate {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  thumbnail?: string;
  url: string;
  source: "youtube";
}

export async function searchMusicCandidates(
  query: string,
  limit = 5,
): Promise<MusicSearchCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const safeLimit = Math.max(1, Math.min(8, Math.floor(limit)));

  // 1. yt-dlp による YouTube 検索（サムネイル・再生時間・投稿者付き）
  try {
    const ytDlpBin = resolveYtDlpBinary();
    const { stdout } = await execFileAsync(
      ytDlpBin,
      [
        "--flat-playlist",
        "--dump-json",
        "--no-warnings",
        `ytsearch${safeLimit}:${trimmed}`,
      ],
      { timeout: 25_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
    );
    const results: MusicSearchCandidate[] = [];
    for (const line of stdout.trim().split(/\r?\n/)) {
      const l = line.trim();
      if (!l.startsWith("{")) continue;
      try {
        const rec = JSON.parse(l) as {
          id?: string;
          title?: string;
          uploader?: string;
          channel?: string;
          duration?: number;
          url?: string;
          webpage_url?: string;
          thumbnails?: Array<{ url?: string }>;
          thumbnail?: string;
        };
        const vid = rec.id || "";
        const videoUrl =
          rec.webpage_url ||
          (rec.url?.startsWith("http")
            ? rec.url
            : vid
              ? `https://www.youtube.com/watch?v=${vid}`
              : "");
        if (!videoUrl || !rec.title) continue;
        const thumb =
          rec.thumbnail ||
          rec.thumbnails?.[rec.thumbnails.length - 1]?.url ||
          (vid ? `https://i.ytimg.com/vi/${vid}/mqdefault.jpg` : undefined);
        results.push({
          id: vid || `yt-${results.length}`,
          title: rec.title.trim(),
          artist: (rec.channel || rec.uploader || "YouTube").trim(),
          durationSec:
            typeof rec.duration === "number" && Number.isFinite(rec.duration)
              ? Math.max(0, Math.round(rec.duration))
              : 0,
          thumbnail: thumb,
          url: videoUrl,
          source: "youtube",
        });
      } catch {
        // skip malformed line
      }
    }
    if (results.length > 0) return results.slice(0, safeLimit);
  } catch {
    return [];
  }
  return [];
}

export function isYouTubePlaylistUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase();
    if (
      host !== "youtube.com" &&
      host !== "www.youtube.com" &&
      host !== "m.youtube.com" &&
      host !== "music.youtube.com" &&
      host !== "youtu.be"
    ) {
      return false;
    }
    return Boolean(u.searchParams.get("list")?.trim());
  } catch {
    return false;
  }
}

export function parseSpotifyPlaylistOrAlbumUrl(
  raw: string,
): { kind: "playlist" | "album"; id: string } | null {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase();
    if (host !== "open.spotify.com" && host !== "play.spotify.com") {
      return null;
    }
    const m = u.pathname.match(
      /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album)\/([A-Za-z0-9]+)/i,
    );
    if (!m) return null;
    return { kind: m[1].toLowerCase() as "playlist" | "album", id: m[2] };
  } catch {
    return null;
  }
}

export function isSpotifyPlaylistUrl(raw: string): boolean {
  return parseSpotifyPlaylistOrAlbumUrl(raw) !== null;
}

export function isAppleMusicPlaylistUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase();
    if (host !== "music.apple.com" && host !== "geo.music.apple.com") {
      return false;
    }
    return /^\/(?:[a-z]{2}\/)?(?:playlist|album)\//i.test(u.pathname);
  } catch {
    return false;
  }
}

export function isSupportedExternalPlaylistUrl(raw: string): boolean {
  return (
    isYouTubePlaylistUrl(raw) ||
    isSpotifyPlaylistUrl(raw) ||
    isAppleMusicPlaylistUrl(raw)
  );
}

function parseIsoDurationSec(iso?: string): number {
  if (!iso || typeof iso !== "string") return 0;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const s = Number(m[3] || 0);
  return Math.max(0, Math.round(h * 3600 + min * 60 + s));
}

function decodeHtmlEntitiesBasic(str: string): string {
  const entityMap: Record<string, string> = {
    "&amp;": "&",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&lt;": "<",
    "&gt;": ">",
  };
  return str.replace(
    /&(?:amp|quot|#39|apos|lt|gt);|&#x([0-9a-fA-F]+);|&#(\d+);/g,
    (m, hex?: string, dec?: string) => {
      if (hex !== undefined) {
        return String.fromCodePoint(Number.parseInt(hex, 16));
      }
      if (dec !== undefined) {
        return String.fromCodePoint(Number.parseInt(dec, 10));
      }
      return entityMap[m] ?? m;
    },
  );
}

export interface ExtractedPlaylistEntry {
  title: string;
  artist: string;
  url: string;
  durationSec: number;
}

export function parseSpotifyEmbedHtml(
  html: string,
  maxItems = 20,
): { playlistTitle?: string; entries: ExtractedPlaylistEntry[] } {
  const safeMax = Math.max(1, Math.min(20, Math.floor(maxItems)));
  const entries: ExtractedPlaylistEntry[] = [];
  let playlistTitle: string | undefined;

  const nextDataMatch = html.match(
    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (nextDataMatch?.[1]) {
    try {
      const data = JSON.parse(nextDataMatch[1]) as {
        props?: {
          pageProps?: {
            state?: {
              data?: {
                entity?: {
                  name?: string;
                  title?: string;
                  subtitle?: string;
                  trackList?: Array<{
                    title?: string;
                    subtitle?: string;
                    duration?: number;
                  }>;
                };
              };
            };
          };
        };
      };
      const entity = data?.props?.pageProps?.state?.data?.entity;
      if (entity) {
        playlistTitle = (entity.name || entity.title || "").trim() || undefined;
        const defaultArtist = (entity.subtitle || "").trim();
        for (const t of entity.trackList ?? []) {
          if (entries.length >= safeMax) break;
          const title = (t.title || "").trim();
          if (!title) continue;
          const artist = (t.subtitle || defaultArtist || "Spotify")
            .replace(/\u00a0/g, " ")
            .trim();
          const query =
            artist && artist !== "Spotify" ? `${title} ${artist}` : title;
          const durationSec =
            typeof t.duration === "number" && Number.isFinite(t.duration)
              ? Math.max(0, Math.round(t.duration / 1000))
              : 0;
          entries.push({ title, artist, url: query, durationSec });
        }
      }
    } catch {
      // JSON parse failure falls through to empty
    }
  }

  return { playlistTitle, entries };
}

export function parseAppleMusicHtml(
  html: string,
  maxItems = 20,
): { playlistTitle?: string; entries: ExtractedPlaylistEntry[] } {
  const safeMax = Math.max(1, Math.min(20, Math.floor(maxItems)));
  const entries: ExtractedPlaylistEntry[] = [];
  let playlistTitle: string | undefined;

  // 1. JSON-LD (MusicPlaylist / MusicAlbum)
  const ldRegex =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(ldRegex)) {
    if (entries.length >= safeMax) break;
    try {
      const raw = JSON.parse(m[1].trim());
      const nodes = Array.isArray(raw) ? raw : [raw];
      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const n = node as {
          "@type"?: string;
          name?: string;
          byArtist?: { name?: string } | Array<{ name?: string }>;
          track?: Array<{
            name?: string;
            duration?: string;
            byArtist?: { name?: string } | Array<{ name?: string }>;
            author?: { name?: string };
          }>;
        };
        if (n.name && !playlistTitle) {
          playlistTitle = decodeHtmlEntitiesBasic(String(n.name)).trim();
        }
        const albumArtist = Array.isArray(n.byArtist)
          ? n.byArtist.map((a) => a?.name).filter(Boolean).join(", ")
          : n.byArtist?.name || "";
        if (!Array.isArray(n.track)) continue;
        for (const t of n.track) {
          if (entries.length >= safeMax) break;
          const title = decodeHtmlEntitiesBasic(String(t?.name || "")).trim();
          if (!title) continue;
          const rawArtist = Array.isArray(t?.byArtist)
            ? t.byArtist.map((a) => a?.name).filter(Boolean).join(", ")
            : t?.byArtist?.name || t?.author?.name || albumArtist || "Apple Music";
          const artist = decodeHtmlEntitiesBasic(String(rawArtist)).trim();
          const query =
            artist && artist !== "Apple Music" ? `${title} ${artist}` : title;
          entries.push({
            title,
            artist,
            url: query,
            durationSec: parseIsoDurationSec(t?.duration),
          });
        }
      }
    } catch {
      // skip invalid JSON-LD block
    }
  }

  // 2. フォールバック: og:title と serialized-server-data 内のトラック抽出
  if (!playlistTitle) {
    const ogTitle = html.match(
      /<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i,
    );
    if (ogTitle?.[1]) {
      playlistTitle = decodeHtmlEntitiesBasic(ogTitle[1])
        .replace(/\s*[-–|]\s*Apple Music.*$/i, "")
        .trim();
    }
  }
  if (entries.length === 0) {
    const serverDataMatch = html.match(
      /<script[^>]*id=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i,
    );
    if (serverDataMatch?.[1]) {
      try {
        const parsed = JSON.parse(serverDataMatch[1]);
        const stack: unknown[] = [parsed];
        const seen = new Set<string>();
        while (stack.length > 0 && entries.length < safeMax) {
          const cur = stack.pop();
          if (!cur || typeof cur !== "object") continue;
          if (Array.isArray(cur)) {
            for (let i = cur.length - 1; i >= 0; i--) stack.push(cur[i]);
            continue;
          }
          const obj = cur as Record<string, unknown>;
          if (
            typeof obj.title === "string" &&
            Array.isArray(obj.subtitleLinks) &&
            obj.subtitleLinks.length > 0 &&
            typeof (obj.subtitleLinks[0] as { title?: unknown })?.title === "string"
          ) {
            const title = obj.title.trim();
            const artist = String(
              (obj.subtitleLinks[0] as { title: string }).title,
            ).trim();
            const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
            if (title && !seen.has(key)) {
              seen.add(key);
              const durationSec =
                typeof obj.duration === "number" && Number.isFinite(obj.duration)
                  ? Math.max(0, Math.round(obj.duration / 1000))
                  : 0;
              entries.push({
                title,
                artist: artist || "Apple Music",
                url: artist ? `${title} ${artist}` : title,
                durationSec,
              });
            }
          }
          for (const val of Object.values(obj)) {
            if (val && typeof val === "object") stack.push(val);
          }
        }
      } catch {
        // ignore parse failure
      }
    }
  }

  return { playlistTitle, entries };
}

export async function extractSpotifyPlaylistEntries(
  playlistUrl: string,
  maxItems = 20,
): Promise<{
  ok: boolean;
  sourceLabel: "Spotify";
  playlistTitle?: string;
  entries: ExtractedPlaylistEntry[];
  error?: string;
}> {
  const parsed = parseSpotifyPlaylistOrAlbumUrl(playlistUrl);
  if (!parsed) {
    return {
      ok: false,
      sourceLabel: "Spotify",
      entries: [],
      error: "有効な Spotify プレイリスト／アルバム URL（open.spotify.com/playlist/... または /album/...）を入力してください。",
    };
  }
  const embedUrl = `https://open.spotify.com/embed/${parsed.kind}/${parsed.id}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(embedUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        sourceLabel: "Spotify",
        entries: [],
        error: `Spotify ページの取得に失敗しました (HTTP ${res.status})。公開プレイリストか確認してください。`,
      };
    }
    const html = await res.text();
    const { playlistTitle, entries } = parseSpotifyEmbedHtml(html, maxItems);
    if (entries.length === 0) {
      return {
        ok: false,
        sourceLabel: "Spotify",
        entries: [],
        error: "Spotify から曲一覧を抽出できませんでした（非公開プレイリストまたは構造変更の可能性があります）。",
      };
    }
    return { ok: true, sourceLabel: "Spotify", playlistTitle, entries };
  } catch (err) {
    return {
      ok: false,
      sourceLabel: "Spotify",
      entries: [],
      error: `Spotify プレイリストの取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function extractAppleMusicPlaylistEntries(
  playlistUrl: string,
  maxItems = 20,
): Promise<{
  ok: boolean;
  sourceLabel: "Apple Music";
  playlistTitle?: string;
  entries: ExtractedPlaylistEntry[];
  error?: string;
}> {
  if (!isAppleMusicPlaylistUrl(playlistUrl)) {
    return {
      ok: false,
      sourceLabel: "Apple Music",
      entries: [],
      error: "有効な Apple Music プレイリスト／アルバム URL（music.apple.com/.../playlist/... または /album/...）を入力してください。",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(playlistUrl.trim(), {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        sourceLabel: "Apple Music",
        entries: [],
        error: `Apple Music ページの取得に失敗しました (HTTP ${res.status})。公開プレイリストか確認してください。`,
      };
    }
    const html = await res.text();
    const { playlistTitle, entries } = parseAppleMusicHtml(html, maxItems);
    if (entries.length === 0) {
      return {
        ok: false,
        sourceLabel: "Apple Music",
        entries: [],
        error: "Apple Music から曲一覧を抽出できませんでした（非公開プレイリストまたは構造変更の可能性があります）。",
      };
    }
    return { ok: true, sourceLabel: "Apple Music", playlistTitle, entries };
  } catch (err) {
    return {
      ok: false,
      sourceLabel: "Apple Music",
      entries: [],
      error: `Apple Music プレイリストの取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * YouTube / Spotify / Apple Music のプレイリスト（またはアルバム）URL から曲一覧を抽出する統一エントリーポイント。
 * Spotify / Apple Music は曲名＋アーティスト名を検索クエリとして返し、YouTube 経由でフル尺再生できる。
 */
export async function extractExternalPlaylistEntries(
  playlistUrl: string,
  maxItems = 20,
): Promise<{
  ok: boolean;
  sourceLabel?: "YouTube" | "Spotify" | "Apple Music";
  playlistTitle?: string;
  entries: ExtractedPlaylistEntry[];
  error?: string;
}> {
  if (isYouTubePlaylistUrl(playlistUrl)) {
    const yt = await extractYouTubePlaylistEntries(playlistUrl, maxItems);
    return { ...yt, sourceLabel: "YouTube" };
  }
  if (isSpotifyPlaylistUrl(playlistUrl)) {
    return extractSpotifyPlaylistEntries(playlistUrl, maxItems);
  }
  if (isAppleMusicPlaylistUrl(playlistUrl)) {
    return extractAppleMusicPlaylistEntries(playlistUrl, maxItems);
  }
  return {
    ok: false,
    entries: [],
    error:
      "YouTube（list=...）・Spotify（open.spotify.com/playlist|album/...）・Apple Music（music.apple.com/.../playlist|album/...）の公開 URL を入力してください。",
  };
}

export async function extractYouTubePlaylistEntries(
  playlistUrl: string,
  maxItems = 20,
): Promise<{
  ok: boolean;
  playlistTitle?: string;
  entries: Array<{ title: string; artist: string; url: string; durationSec: number }>;
  error?: string;
}> {
  if (!isYouTubePlaylistUrl(playlistUrl)) {
    return {
      ok: false,
      entries: [],
      error: "有効な YouTube 再生リスト URL（list=... を含む URL）を入力してください。",
    };
  }
  const safeMax = Math.max(1, Math.min(20, Math.floor(maxItems)));
  const ytDlpBin = resolveYtDlpBinary();
  try {
    const { stdout } = await execFileAsync(
      ytDlpBin,
      [
        "--flat-playlist",
        "--dump-json",
        "--no-warnings",
        "--playlist-end",
        String(safeMax),
        playlistUrl.trim(),
      ],
      { timeout: 30_000, maxBuffer: 6 * 1024 * 1024, windowsHide: true },
    );
    const entries: Array<{
      title: string;
      artist: string;
      url: string;
      durationSec: number;
    }> = [];
    let playlistTitle: string | undefined;
    for (const line of stdout.trim().split(/\r?\n/)) {
      const l = line.trim();
      if (!l.startsWith("{")) continue;
      try {
        const rec = JSON.parse(l) as {
          id?: string;
          title?: string;
          uploader?: string;
          channel?: string;
          playlist_title?: string;
          duration?: number;
          url?: string;
          webpage_url?: string;
        };
        if (!playlistTitle && rec.playlist_title) {
          playlistTitle = rec.playlist_title.trim();
        }
        const vid = rec.id || "";
        const videoUrl =
          rec.webpage_url ||
          (rec.url?.startsWith("http")
            ? rec.url
            : vid
              ? `https://www.youtube.com/watch?v=${vid}`
              : "");
        if (!videoUrl || !rec.title) continue;
        entries.push({
          title: rec.title.trim(),
          artist: (rec.channel || rec.uploader || "YouTube").trim(),
          url: videoUrl,
          durationSec:
            typeof rec.duration === "number" && Number.isFinite(rec.duration)
              ? Math.max(0, Math.round(rec.duration))
              : 0,
        });
      } catch {
        // skip
      }
    }
    if (entries.length === 0) {
      return {
        ok: false,
        entries: [],
        error: "再生リストから曲を取得できませんでした（非公開プレイリストの可能性があります）。",
      };
    }
    return { ok: true, playlistTitle, entries: entries.slice(0, safeMax) };
  } catch (err) {
    return {
      ok: false,
      entries: [],
      error: `再生リストの読み込みに失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function createTrackFromUploadedBuffer(input: {
  fileName: string;
  buffer: Buffer;
  requestedBy: string;
}): Promise<{ ok: true; track: MusicTrack } | { ok: false; error: string }> {
  const safeName = input.fileName.trim() || "upload.mp3";
  const ext = path.extname(safeName).replace(".", "").toLowerCase() || "mp3";
  if (!["mp3", "wav", "m4a", "ogg", "flac", "webm", "aac", "opus"].includes(ext)) {
    return {
      ok: false,
      error: "対応している音声形式は .mp3 / .wav / .m4a / .ogg / .flac / .webm です。",
    };
  }
  if (input.buffer.length === 0 || input.buffer.length > 16 * 1024 * 1024) {
    return {
      ok: false,
      error: "音声ファイルは 16MB 以下にしてください。",
    };
  }
  const pcm = await decodeAudioBufferToDiscordPcm(
    input.buffer,
    ext,
    MAX_MUSIC_DECODE_SECONDS,
  );
  if (!pcm) {
    return {
      ok: false,
      error: `ローカル音声ファイル (.${ext}) のデコードに失敗しました。`,
    };
  }
  const baseTitle = path.basename(safeName, path.extname(safeName)) || safeName;
  return {
    ok: true,
    track: {
      id: `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: baseTitle.slice(0, 100),
      artist: "ローカルファイル",
      sourceLabel: "Upload",
      requestedBy: input.requestedBy,
      durationSec: estimatePcmDurationSec(pcm),
      pcm,
    },
  };
}

export function isYtDlpAvailable(): boolean {
  const bin = resolveYtDlpBinary();
  return bin !== "yt-dlp" && fs.existsSync(bin);
}
