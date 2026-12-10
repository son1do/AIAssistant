import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { GoogleGenAI } from "@google/genai";
import { config } from "../config.js";
import { assertGeminiBillingEnabled } from "../gemini/core.js";
import { recordGeminiUsage, type TtsEngineType } from "../state.js";

const execFileAsync = promisify(execFile);

export const DISCORD_SAMPLE_RATE = 48_000;
export const DISCORD_CHANNELS = 2;
export const GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";

export interface TtsVoicePreset {
  id: string;
  label: string;
  engine: TtsEngineType;
}

export const GEMINI_TTS_VOICES: readonly TtsVoicePreset[] = [
  { id: "Kore", label: "Kore（明るく明瞭）", engine: "gemini" },
  { id: "Puck", label: "Puck（軽快・親しみやすい）", engine: "gemini" },
  { id: "Zephyr", label: "Zephyr（爽やか）", engine: "gemini" },
  { id: "Aoede", label: "Aoede（穏やか・自然）", engine: "gemini" },
  { id: "Charon", label: "Charon（落ち着いた低音）", engine: "gemini" },
  { id: "Fenrir", label: "Fenrir（力強い）", engine: "gemini" },
  { id: "Leda", label: "Leda（柔らかい）", engine: "gemini" },
  { id: "Orus", label: "Orus（知的・クリア）", engine: "gemini" },
];

export const VOICEVOX_TTS_VOICES: readonly TtsVoicePreset[] = [
  { id: "3", label: "3: ずんだもん（ノーマル）", engine: "voicevox" },
  { id: "2", label: "2: 四国めたん（ノーマル）", engine: "voicevox" },
  { id: "8", label: "8: 春日部つむぎ（ノーマル）", engine: "voicevox" },
  { id: "14", label: "14: 冥鳴ひまり（ノーマル）", engine: "voicevox" },
  { id: "13", label: "13: 青山龍星（ノーマル）", engine: "voicevox" },
];

export const LOCAL_TTS_VOICES: readonly TtsVoicePreset[] = [
  { id: "default", label: "Windows 標準（自動）", engine: "local" },
  { id: "Haruka", label: "Haruka（女性・日本語）", engine: "local" },
  { id: "Ayumi", label: "Ayumi（女性・日本語）", engine: "local" },
  { id: "Ichiro", label: "Ichiro（男性・日本語）", engine: "local" },
  { id: "Sayaka", label: "Sayaka（女性・日本語）", engine: "local" },
];

export interface NormalizeTtsTextOptions {
  maxLength?: number;
  dictionary?: Record<string, string>;
  resolveUserName?: (userId: string) => string | undefined;
  resolveChannelName?: (channelId: string) => string | undefined;
  resolveRoleName?: (roleId: string) => string | undefined;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Discord メッセージを読み上げに適したテキストへ整形する
 */
export function normalizeTtsText(
  rawText: string,
  options: NormalizeTtsTextOptions = {},
): string {
  const maxLength = Math.max(20, Math.min(300, options.maxLength ?? 120));
  let text = String(rawText ?? "");

  // コードブロック → 省略
  text = text.replace(/```[\s\S]*?```/g, " コード省略 ");
  // インラインコードの中身は残す
  text = text.replace(/`([^`]+)`/g, "$1");
  // スポイラー → ネタバレ
  text = text.replace(/\|\|[\s\S]*?\|\|/g, " ネタバレ ");
  // URL → 省略
  text = text.replace(/https?:\/\/\S+/gi, " URL省略 ");
  // ユーザーメンション
  text = text.replace(/<@!?(\d+)>/g, (_, id: string) => {
    const name = options.resolveUserName?.(id);
    return name ? `${name}さん` : "";
  });
  // チャンネルメンション
  text = text.replace(/<#(\d+)>/g, (_, id: string) => {
    const name = options.resolveChannelName?.(id);
    return name ? `${name}` : "";
  });
  // ロールメンション
  text = text.replace(/<@&(\d+)>/g, (_, id: string) => {
    const name = options.resolveRoleName?.(id);
    return name ? `${name}` : "";
  });
  // カスタム絵文字・アニメーション絵文字を除去
  text = text.replace(/<a?:\w+:\d+>/g, " ");
  // Markdown 装飾記号を除去
  text = text.replace(/[*_~>#]+/g, " ");

  // サーバー別読み方辞書（長い語を優先適用）
  const dict = options.dictionary ?? {};
  const entries = Object.entries(dict)
    .filter(([k, v]) => k.trim().length > 0 && v.trim().length > 0)
    .sort((a, b) => b[0].length - a[0].length);
  for (const [word, reading] of entries) {
    text = text.replace(new RegExp(escapeRegExp(word), "gi"), reading);
  }

  // 連続する w / ｗ を自然に読む（3文字以上）
  text = text.replace(/[wｗ]{3,}/gi, "わらわら");

  // 改行・連続空白を整理
  text = text.replace(/\r?\n+/g, "、").replace(/\s+/g, " ").trim();
  if (!text) return "";

  if (text.length > maxLength) {
    return `${text.slice(0, maxLength)}、以下省略`;
  }
  return text;
}

export interface ParsedWavPcm {
  pcm: Buffer;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}

/**
 * RIFF/WAVE バッファから PCM データとフォーマット情報を抽出する（16-bit PCM 対応）
 */
export function parseWavToPcm(wav: Buffer): ParsedWavPcm {
  if (
    wav.length < 44 ||
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error("不正な WAV フォーマットです");
  }

  let offset = 12;
  let sampleRate = 24_000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataChunk: Buffer | null = null;

  while (offset + 8 <= wav.length) {
    const chunkId = wav.toString("ascii", offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(wav.length, bodyStart + chunkSize);

    if (chunkId === "fmt " && bodyEnd - bodyStart >= 16) {
      channels = wav.readUInt16LE(bodyStart + 2);
      sampleRate = wav.readUInt32LE(bodyStart + 4);
      bitsPerSample = wav.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataChunk = wav.subarray(bodyStart, bodyEnd);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (!dataChunk || dataChunk.length === 0) {
    throw new Error("WAV 内に data チャンクが見つかりません");
  }
  if (bitsPerSample !== 16) {
    throw new Error(`未対応のビット深度です: ${bitsPerSample}bit`);
  }

  return {
    pcm: dataChunk,
    sampleRate,
    channels,
    bitsPerSample,
  };
}

/**
 * 16-bit Signed LE PCM を Discord VC 仕様（48kHz / 16-bit Signed LE / Stereo）へ変換する
 */
export function resamplePcmToDiscord48kStereo(
  pcm: Buffer,
  sourceSampleRate: number,
  sourceChannels: number,
): Buffer {
  const ch = Math.max(1, Math.min(2, sourceChannels));
  const bytesPerFrame = ch * 2;
  const sourceFrames = Math.floor(pcm.length / bytesPerFrame);
  if (sourceFrames === 0) return Buffer.alloc(0);

  if (sourceSampleRate === DISCORD_SAMPLE_RATE && ch === DISCORD_CHANNELS) {
    return Buffer.from(pcm.subarray(0, sourceFrames * bytesPerFrame));
  }

  const ratio = sourceSampleRate / DISCORD_SAMPLE_RATE;
  const targetFrames = Math.max(
    1,
    Math.round((sourceFrames * DISCORD_SAMPLE_RATE) / sourceSampleRate),
  );
  const out = Buffer.allocUnsafe(targetFrames * 4);

  for (let i = 0; i < targetFrames; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.min(sourceFrames - 1, Math.floor(srcPos));
    const idx1 = Math.min(sourceFrames - 1, idx0 + 1);
    const frac = srcPos - idx0;

    if (ch === 1) {
      const s0 = pcm.readInt16LE(idx0 * 2);
      const s1 = pcm.readInt16LE(idx1 * 2);
      const val = Math.max(
        -32768,
        Math.min(32767, Math.round(s0 + (s1 - s0) * frac)),
      );
      out.writeInt16LE(val, i * 4);
      out.writeInt16LE(val, i * 4 + 2);
    } else {
      const l0 = pcm.readInt16LE(idx0 * 4);
      const r0 = pcm.readInt16LE(idx0 * 4 + 2);
      const l1 = pcm.readInt16LE(idx1 * 4);
      const r1 = pcm.readInt16LE(idx1 * 4 + 2);
      const l = Math.max(-32768, Math.min(32767, Math.round(l0 + (l1 - l0) * frac)));
      const r = Math.max(-32768, Math.min(32767, Math.round(r0 + (r1 - r0) * frac)));
      out.writeInt16LE(l, i * 4);
      out.writeInt16LE(r, i * 4 + 2);
    }
  }

  return out;
}

/**
 * Windows 標準音声（System.Speech）で WAV を生成し Discord PCM へ変換する（無料・追加ソフト不要）
 */
async function synthesizeWithWindowsSapi(
  text: string,
  speed: number,
  voiceHint: string,
): Promise<Buffer> {
  if (process.platform !== "win32") {
    throw new Error("Windows 標準音声は Windows 環境でのみ利用できます");
  }

  const outPath = join(tmpdir(), `discord-tts-${randomUUID()}.wav`);
  // speed (0.5〜2.0) → SAPI Rate (-6〜6)
  const sapiRate = Math.max(-6, Math.min(6, Math.round((speed - 1.0) * 6)));

  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Speech",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    `$s.Rate = ${sapiRate}`,
    "$hint = $env:TTS_VOICE_HINT",
    "try {",
    "  $voices = $s.GetInstalledVoices()",
    "  if ($hint -and $hint -ne 'default') {",
    "    $m = $voices | Where-Object { $_.Enabled -and $_.VoiceInfo.Name -like ('*' + $hint + '*') } | Select-Object -First 1",
    "    if ($m) { $s.SelectVoice($m.VoiceInfo.Name) }",
    "  } else {",
    "    $jp = $voices | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'ja*' } | Select-Object -First 1",
    "    if ($jp) { $s.SelectVoice($jp.VoiceInfo.Name) }",
    "  }",
    "} catch {}",
    "$s.SetOutputToWaveFile($env:TTS_OUT_PATH)",
    "$s.Speak($env:TTS_INPUT_TEXT)",
    "$s.Dispose()",
  ].join("; ");

  try {
    await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", psScript],
      {
        timeout: 15_000,
        windowsHide: true,
        env: {
          ...process.env,
          TTS_INPUT_TEXT: text,
          TTS_OUT_PATH: outPath,
          TTS_VOICE_HINT: voiceHint || "default",
        },
      },
    );
    const wav = await readFile(outPath);
    const parsed = parseWavToPcm(wav);
    return resamplePcmToDiscord48kStereo(
      parsed.pcm,
      parsed.sampleRate,
      parsed.channels,
    );
  } finally {
    await unlink(outPath).catch(() => {});
  }
}

/**
 * ローカル VOICEVOX Engine で WAV を生成し Discord PCM へ変換する
 */
async function synthesizeWithVoicevox(
  text: string,
  voice: string,
  speed: number,
): Promise<Buffer> {
  const baseUrl = (process.env.VOICEVOX_URL || "http://127.0.0.1:50021").replace(
    /\/+$/,
    "",
  );
  const speakerId = /^\d+$/.test(voice.trim()) ? Number(voice.trim()) : 3;

  const queryRes = await fetch(
    `${baseUrl}/audio_query?text=${encodeURIComponent(text)}&speaker=${speakerId}`,
    { method: "POST", signal: AbortSignal.timeout(8_000) },
  );
  if (!queryRes.ok) {
    throw new Error(`VOICEVOX audio_query 失敗: HTTP ${queryRes.status}`);
  }
  const queryJson = (await queryRes.json()) as Record<string, unknown>;
  queryJson.speedScale = Math.max(0.5, Math.min(2.0, speed));

  const synthRes = await fetch(
    `${baseUrl}/synthesis?speaker=${speakerId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(queryJson),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!synthRes.ok) {
    throw new Error(`VOICEVOX synthesis 失敗: HTTP ${synthRes.status}`);
  }
  const wav = Buffer.from(await synthRes.arrayBuffer());
  const parsed = parseWavToPcm(wav);
  return resamplePcmToDiscord48kStereo(
    parsed.pcm,
    parsed.sampleRate,
    parsed.channels,
  );
}

let geminiTtsClient: GoogleGenAI | null = null;
function getGeminiTtsClient(): GoogleGenAI {
  if (!geminiTtsClient) {
    geminiTtsClient = new GoogleGenAI({ apiKey: config.geminiApiKey });
  }
  return geminiTtsClient;
}

function parseSampleRateFromMime(mimeType?: string): number {
  if (!mimeType) return 24_000;
  const m = /rate=(\d+)/i.exec(mimeType);
  if (m) {
    const rate = Number(m[1]);
    if (Number.isFinite(rate) && rate >= 8_000 && rate <= 96_000) return rate;
  }
  return 24_000;
}

/**
 * Gemini TTS（gemini-2.5-flash-preview-tts）で音声を生成し Discord PCM へ変換する
 */
async function synthesizeWithGeminiTts(
  text: string,
  voice: string,
  speed: number,
  guildId?: string,
): Promise<Buffer> {
  assertGeminiBillingEnabled(guildId);
  const validVoice = GEMINI_TTS_VOICES.some((v) => v.id === voice)
    ? voice
    : "Kore";
  const speedInstruction =
    speed >= 1.25
      ? "やや早口で自然に読み上げてください: "
      : speed <= 0.8
        ? "ゆっくり丁寧に読み上げてください: "
        : "自然な日本語で読み上げてください: ";

  const ai = getGeminiTtsClient();
  const res = await ai.models.generateContent({
    model: GEMINI_TTS_MODEL,
    contents: [
      {
        role: "user",
        parts: [{ text: `${speedInstruction}${text}` }],
      },
    ],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: validVoice,
          },
        },
      },
    },
  });

  if (res.usageMetadata) {
    recordGeminiUsage(GEMINI_TTS_MODEL, res.usageMetadata, "VC読み上げ(TTS)");
  }

  const parts = res.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find(
    (p) => p.inlineData?.data && p.inlineData.data.length > 0,
  );
  if (!audioPart?.inlineData?.data) {
    throw new Error("Gemini TTS から音声データが返されませんでした");
  }

  const rawBuf = Buffer.from(audioPart.inlineData.data, "base64");
  const mime = audioPart.inlineData.mimeType ?? "";
  if (mime.includes("wav")) {
    const parsed = parseWavToPcm(rawBuf);
    return resamplePcmToDiscord48kStereo(
      parsed.pcm,
      parsed.sampleRate,
      parsed.channels,
    );
  }
  const sampleRate = parseSampleRateFromMime(mime);
  return resamplePcmToDiscord48kStereo(rawBuf, sampleRate, 1);
}

export interface SynthesizeTtsResult {
  pcm48kStereo: Buffer;
  usedEngine: TtsEngineType;
  fallbackFrom?: TtsEngineType;
}

/**
 * 設定エンジンで音声合成し、外部エンジン失敗時は自動で無料ローカル音声へフォールバックする
 */
export async function synthesizeTtsToDiscordPcm(input: {
  text: string;
  engine: TtsEngineType;
  voice: string;
  speed: number;
  guildId?: string;
}): Promise<SynthesizeTtsResult> {
  const { text, engine, voice, speed, guildId } = input;

  if (engine === "gemini") {
    try {
      const pcm = await synthesizeWithGeminiTts(text, voice, speed, guildId);
      return { pcm48kStereo: pcm, usedEngine: "gemini" };
    } catch (err) {
      console.warn(
        `[TTS] Gemini TTS 失敗のためローカル音声へフォールバック: ${err instanceof Error ? err.message : String(err)}`,
      );
      const pcm = await synthesizeWithWindowsSapi(text, speed, "default");
      return {
        pcm48kStereo: pcm,
        usedEngine: "local",
        fallbackFrom: "gemini",
      };
    }
  }

  if (engine === "voicevox") {
    try {
      const pcm = await synthesizeWithVoicevox(text, voice, speed);
      return { pcm48kStereo: pcm, usedEngine: "voicevox" };
    } catch (err) {
      console.warn(
        `[TTS] VOICEVOX 接続失敗のためローカル音声へフォールバック: ${err instanceof Error ? err.message : String(err)}`,
      );
      const pcm = await synthesizeWithWindowsSapi(text, speed, "default");
      return {
        pcm48kStereo: pcm,
        usedEngine: "local",
        fallbackFrom: "voicevox",
      };
    }
  }

  const pcm = await synthesizeWithWindowsSapi(text, speed, voice);
  return { pcm48kStereo: pcm, usedEngine: "local" };
}
