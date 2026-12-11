import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  PermissionFlagsBits,
  type Guild,
  type GuildMember,
} from "discord.js";
import {
  enqueueTtsPcm,
  getTtsSessionInfo,
  isTtsActiveInGuild,
  joinTtsChannel,
  skipTtsCurrent,
} from "./ttsManager.js";

const execFileAsync = promisify(execFile);
const requireFromHere = createRequire(import.meta.url);

export function resolveFfmpegBinary(): string {
  const custom = process.env.FFMPEG_PATH?.trim();
  if (custom) return custom;
  try {
    const staticPath = requireFromHere("ffmpeg-static") as string | null;
    if (typeof staticPath === "string" && staticPath && fs.existsSync(staticPath)) {
      return staticPath;
    }
  } catch {
    // ffmpeg-static 未導入時はシステム PATH の ffmpeg へフォールバック
  }
  return "ffmpeg";
}

/** 48kHz / 2ch / 16bit = 192,000 bytes/sec。既定 35 秒（音楽は最大 600 秒） */
const DEFAULT_MAX_SECONDS = 35;
const BYTES_PER_SEC = 48_000 * 2 * 2;

export function isWavBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WAVE"
  );
}

function parseSimpleWavToDiscordPcm(
  buf: Buffer,
  maxBytes = DEFAULT_MAX_SECONDS * BYTES_PER_SEC,
): Buffer | null {
  if (!isWavBuffer(buf) || buf.length < 44) return null;
  let offset = 12;
  let channels = 2;
  let sampleRate = 48_000;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (id === "fmt " && bodyStart + 16 <= buf.length) {
      channels = buf.readUInt16LE(bodyStart + 2);
      sampleRate = buf.readUInt32LE(bodyStart + 4);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (id === "data") {
      dataStart = bodyStart;
      dataSize = Math.min(size, buf.length - bodyStart);
      break;
    }
    offset = bodyStart + size + (size % 2);
  }

  if (dataStart < 0 || dataSize <= 0 || bitsPerSample !== 16) return null;
  const srcBytesPerFrame = channels * 2;
  const srcFrames = Math.floor(dataSize / srcBytesPerFrame);
  if (srcFrames <= 0) return null;

  if (sampleRate === 48_000 && channels === 2) {
    const end = dataStart + Math.min(dataSize, maxBytes);
    return Buffer.from(buf.subarray(dataStart, end));
  }

  const outFrames = Math.min(
    Math.floor(maxBytes / 4),
    Math.max(1, Math.round((srcFrames * 48_000) / sampleRate)),
  );
  const out = Buffer.alloc(outFrames * 4);
  for (let i = 0; i < outFrames; i++) {
    const srcIdx = Math.min(
      srcFrames - 1,
      Math.floor((i * sampleRate) / 48_000),
    );
    const srcOff = dataStart + srcIdx * srcBytesPerFrame;
    const l = buf.readInt16LE(srcOff);
    const r = channels >= 2 ? buf.readInt16LE(srcOff + 2) : l;
    out.writeInt16LE(l, i * 4);
    out.writeInt16LE(r, i * 4 + 2);
  }
  return out;
}

/**
 * PCM バッファを指定秒数以内にトリミングし、末尾に短いフェードアウトを適用する。
 */
export function trimAndFadePcm(
  pcm: Buffer,
  maxSeconds: number,
  fadeMs = 80,
): Buffer {
  const bytesPerSec = 48_000 * 4; // 48kHz stereo 16-bit
  const maxBytes = Math.max(
    4,
    Math.floor((maxSeconds * bytesPerSec) / 4) * 4,
  );
  const sliced =
    pcm.length > maxBytes ? Buffer.from(pcm.subarray(0, maxBytes)) : Buffer.from(pcm);
  const fadeSamples = Math.min(
    Math.floor(sliced.length / 4),
    Math.max(1, Math.floor((48_000 * fadeMs) / 1000)),
  );
  const totalFrames = Math.floor(sliced.length / 4);
  const startFrame = Math.max(0, totalFrames - fadeSamples);
  for (let f = startFrame; f < totalFrames; f++) {
    const ratio = (totalFrames - f) / fadeSamples;
    const off = f * 4;
    const l = Math.round(sliced.readInt16LE(off) * ratio);
    const r = Math.round(sliced.readInt16LE(off + 2) * ratio);
    sliced.writeInt16LE(Math.max(-32768, Math.min(32767, l)), off);
    sliced.writeInt16LE(Math.max(-32768, Math.min(32767, r)), off + 2);
  }
  return sliced;
}

async function decodeWithFfmpeg(
  inputPath: string,
  ffmpegBin: string,
  maxSeconds = DEFAULT_MAX_SECONDS,
): Promise<Buffer | null> {
  const maxBytes = maxSeconds * BYTES_PER_SEC;
  try {
    const { stdout } = await execFileAsync(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        inputPath,
        "-f",
        "s16le",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-t",
        String(maxSeconds),
        "pipe:1",
      ],
      {
        encoding: "buffer",
        maxBuffer: maxBytes + 1024 * 1024,
        timeout: Math.max(15_000, maxSeconds * 200),
        windowsHide: true,
      },
    );
    if (Buffer.isBuffer(stdout) && stdout.length > 0) {
      return stdout.length > maxBytes ? stdout.subarray(0, maxBytes) : stdout;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Windows 標準の Media Foundation (mfplat.dll / mfreadwrite.dll) を用いて
 * M4A / MP3 / AAC 等の音声ファイルを 48kHz Stereo 16-bit PCM へ変換する。
 */
async function decodeWithWindowsMediaFoundation(
  inputPath: string,
  outputPath: string,
  maxSeconds = DEFAULT_MAX_SECONDS,
): Promise<Buffer | null> {
  const maxBytes = maxSeconds * BYTES_PER_SEC;
  if (process.platform !== "win32") return null;

  const psScript = `
$ErrorActionPreference = 'Stop'
$code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class MfAudioDecoder {
  [DllImport("mfplat.dll", ExactSpelling = true)]
  static extern int MFStartup(int version, int flags);
  [DllImport("mfplat.dll", ExactSpelling = true)]
  static extern int MFShutdown();
  [DllImport("mfplat.dll", ExactSpelling = true)]
  static extern int MFCreateMediaType(out IMFMediaType ppMFType);
  [DllImport("mfreadwrite.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
  static extern int MFCreateSourceReaderFromURL(string pwszURL, IntPtr pAttributes, out IMFSourceReader ppSourceReader);

  static readonly Guid MF_MT_MAJOR_TYPE = new Guid("48eba18e-f8c9-4687-bf11-0a74c9f96a8f");
  static readonly Guid MF_MT_SUBTYPE = new Guid("f7e34c9a-42e8-4714-b74b-cb29d72c35e5");
  static readonly Guid MFMediaType_Audio = new Guid("73647561-0000-0010-8000-00aa00389b71");
  static readonly Guid MFAudioFormat_PCM = new Guid("00000001-0000-0010-8000-00aa00389b71");
  static readonly Guid MF_MT_AUDIO_NUM_CHANNELS = new Guid("37e48bf5-645e-4c5b-89de-ada9e29b696a");
  static readonly Guid MF_MT_AUDIO_SAMPLES_PER_SECOND = new Guid("5faeeae7-0290-4c31-9e8a-c534f68d9dba");
  static readonly Guid MF_MT_AUDIO_BITS_PER_SAMPLE = new Guid("f2deb57f-40fa-4764-aa33-ed4f2d1ff669");

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("2cd2d921-c447-44a7-a13c-4adabfc247e3")]
  interface IMFAttributes {
    void _0(); void _1(); void _2(); void _3(); void _4(); void _5(); void _6(); void _7(); void _8(); void _9();
    void _10(); void _11(); void _12(); void _13(); void _14(); void _15(); void _16(); void _17(); void _18();
    int SetUINT32([In, MarshalAs(UnmanagedType.LPStruct)] Guid guidKey, uint unValue);
    void _20(); void _21();
    int SetGUID([In, MarshalAs(UnmanagedType.LPStruct)] Guid guidKey, [In, MarshalAs(UnmanagedType.LPStruct)] Guid guidValue);
  }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("44ae0fa8-ea31-4109-8d2e-4cae4997c555")]
  interface IMFMediaType : IMFAttributes { }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("045fa593-8799-42b8-bc8d-8968c6453507")]
  interface IMFMediaBuffer {
    int Lock(out IntPtr ppbBuffer, out int pcbMaxLength, out int pcbCurrentLength);
    int Unlock();
  }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("c40a00f2-b93a-4d80-ae8c-5a1c634f58e4")]
  interface IMFSample {
    void _0(); void _1(); void _2(); void _3(); void _4(); void _5(); void _6(); void _7(); void _8(); void _9();
    void _10(); void _11(); void _12(); void _13(); void _14(); void _15(); void _16(); void _17(); void _18(); void _19();
    void _20(); void _21(); void _22(); void _23(); void _24(); void _25(); void _26(); void _27(); void _28(); void _29();
    void _30(); void _31(); void _32(); void _33(); void _34(); void _35(); void _36();
    int ConvertToContiguousBuffer(out IMFMediaBuffer ppBuffer);
  }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("70ae66f2-c809-4e4f-8915-bdcb406b7993")]
  interface IMFSourceReader {
    void _0(); void _1(); void _2(); void _3();
    int SetCurrentMediaType(uint dwStreamIndex, IntPtr pdwReserved, IMFMediaType pMediaType);
    void _5();
    int ReadSample(uint dwStreamIndex, uint dwControlFlags, out uint pdwActualStreamIndex, out uint pdwStreamFlags, out long pllTimestamp, out IMFSample ppSample);
  }

  public static void DecodeToPcm(string inPath, string outPath, int maxBytes) {
    int hr = MFStartup(0x00020070, 0);
    if (hr < 0) Marshal.ThrowExceptionForHR(hr);
    try {
      IMFSourceReader reader;
      hr = MFCreateSourceReaderFromURL(inPath, IntPtr.Zero, out reader);
      if (hr < 0) Marshal.ThrowExceptionForHR(hr);
      IMFMediaType mt;
      hr = MFCreateMediaType(out mt);
      if (hr < 0) Marshal.ThrowExceptionForHR(hr);
      mt.SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
      mt.SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
      mt.SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, 2);
      mt.SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, 48000);
      mt.SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
      hr = reader.SetCurrentMediaType(0xFFFFFFFDu, IntPtr.Zero, mt);
      if (hr < 0) Marshal.ThrowExceptionForHR(hr);

      using (var fs = new FileStream(outPath, FileMode.Create, FileAccess.Write)) {
        int written = 0;
        while (written < maxBytes) {
          uint actualIdx, flags;
          long ts;
          IMFSample sample;
          hr = reader.ReadSample(0xFFFFFFFDu, 0, out actualIdx, out flags, out ts, out sample);
          if (hr < 0) Marshal.ThrowExceptionForHR(hr);
          if ((flags & 2u) != 0) break; // MF_SOURCE_READERF_ENDOFSTREAM
          if (sample == null) continue;
          IMFMediaBuffer buf;
          hr = sample.ConvertToContiguousBuffer(out buf);
          if (hr < 0) Marshal.ThrowExceptionForHR(hr);
          IntPtr ptr; int maxLen, curLen;
          hr = buf.Lock(out ptr, out maxLen, out curLen);
          if (hr < 0) Marshal.ThrowExceptionForHR(hr);
          try {
            int toCopy = Math.Min(curLen, maxBytes - written);
            if (toCopy > 0) {
              byte[] chunk = new byte[toCopy];
              Marshal.Copy(ptr, chunk, 0, toCopy);
              fs.Write(chunk, 0, toCopy);
              written += toCopy;
            }
          } finally {
            buf.Unlock();
            Marshal.ReleaseComObject(buf);
            Marshal.ReleaseComObject(sample);
          }
        }
      }
      Marshal.ReleaseComObject(mt);
      Marshal.ReleaseComObject(reader);
    } finally {
      MFShutdown();
    }
  }
}
"@
Add-Type -TypeDefinition $code -Language CSharp
[MfAudioDecoder]::DecodeToPcm($env:MF_IN, $env:MF_OUT, [int]$env:MF_MAX)
`;

  try {
    await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", psScript],
      {
        env: {
          ...process.env,
          MF_IN: inputPath,
          MF_OUT: outputPath,
          MF_MAX: String(maxBytes),
        },
        timeout: Math.max(20_000, maxSeconds * 250),
        windowsHide: true,
      },
    );
    if (!fs.existsSync(outputPath)) return null;
    const buf = await fsp.readFile(outputPath);
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

/**
 * 音声バッファ（WAV / M4A / MP3 等）を Discord VC 再生用の 48kHz Stereo S16LE PCM へデコードする。
 * デコード手段が利用できない環境では null を返す。
 */
export async function decodeAudioBufferToDiscordPcm(
  audioBuffer: Buffer,
  ext = "m4a",
  maxSeconds = DEFAULT_MAX_SECONDS,
): Promise<Buffer | null> {
  if (!audioBuffer || audioBuffer.length === 0) return null;
  const clampedSec = Math.max(1, Math.min(600, Math.round(maxSeconds)));
  const maxBytes = clampedSec * BYTES_PER_SEC;
  if (isWavBuffer(audioBuffer)) {
    return parseSimpleWavToDiscordPcm(audioBuffer, maxBytes);
  }

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "intro-dec-"));
  const safeExt = ext.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "m4a";
  const inPath = path.join(tmpDir, `input.${safeExt}`);
  const outPath = path.join(tmpDir, "output.pcm");

  try {
    await fsp.writeFile(inPath, audioBuffer);
    const ffmpegBin = resolveFfmpegBinary();
    const fromFfmpeg = await decodeWithFfmpeg(inPath, ffmpegBin, clampedSec);
    if (fromFfmpeg) return fromFfmpeg;

    const fromMf = await decodeWithWindowsMediaFoundation(
      inPath,
      outPath,
      clampedSec,
    );
    if (fromMf) return fromMf;

    return null;
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * イントロドン／アニソン当ての試聴音源をサーバーの VC へ直接再生する。
 */
export async function playIntroAudioInVc(input: {
  guild: Guild;
  member: GuildMember | null;
  audioBuffer: Buffer;
  cachedPcm?: Buffer | null;
  ext?: string;
}): Promise<{ ok: boolean; vcId?: string; pcm?: Buffer; error?: string }> {
  const { guild, member, audioBuffer, ext } = input;
  let vcId = getTtsSessionInfo(guild.id)?.voiceChannelId;

  if (!isTtsActiveInGuild(guild.id)) {
    const vc = member?.voice.channel;
    if (!vc) {
      return {
        ok: false,
        error: "VC に参加してから VC 直接再生モードを使用してください。",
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
      await joinTtsChannel({ voiceChannel: vc, announceGreeting: false });
      vcId = vc.id;
    } catch (err) {
      return {
        ok: false,
        error: `VC 接続に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const pcm =
    input.cachedPcm ?? (await decodeAudioBufferToDiscordPcm(audioBuffer, ext));
  if (!pcm) {
    return {
      ok: false,
      error: "音声デコーダが利用できません（チャット添付へフォールバックします）。",
    };
  }

  // 前の曲が鳴っていたらスキップして即再生
  skipTtsCurrent(guild.id);
  const enqueued = enqueueTtsPcm(guild.id, pcm);
  if (!enqueued) {
    return { ok: false, error: "VC 音声再生キューへの追加に失敗しました。" };
  }
  return { ok: true, vcId, pcm };
}
