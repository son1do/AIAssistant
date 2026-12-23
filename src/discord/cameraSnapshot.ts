import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { AttachmentBuilder, type Client } from "discord.js";
import ffmpegPath from "ffmpeg-static";
import { STATE_FILE_PATH } from "../state/persistence.js";

const execFileAsync = promisify(execFile);

export type CameraSourceKind = "http_image" | "rtsp" | "desktop";

export interface CameraSourceEntry {
  id: string;
  name: string;
  kind: CameraSourceKind;
  url?: string;
  createdAt: number;
}

export interface CameraSourcePublicView {
  id: string;
  name: string;
  kind: CameraSourceKind;
  maskedUrl: string;
  createdAt: number;
}

export interface CapturedSnapshot {
  buffer: Buffer;
  contentType: string;
  ext: string;
  capturedAt: number;
  sizeKb: number;
}

let cachedSources: CameraSourceEntry[] | null = null;
let cachedPath = "";

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "camera-sources.json");
}

function loadSources(): CameraSourceEntry[] {
  const fp = getStorePath();
  if (cachedSources && cachedPath === fp) return cachedSources;
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as unknown;
      if (Array.isArray(parsed)) {
        cachedSources = parsed as CameraSourceEntry[];
        return cachedSources;
      }
    }
  } catch {
    // ignore
  }
  cachedSources = [];
  return cachedSources;
}

function saveSources(list: CameraSourceEntry[]): void {
  const fp = getStorePath();
  cachedPath = fp;
  cachedSources = list;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(list, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
}

export function maskCameraUrl(raw?: string): string {
  if (!raw) return "(サブ PC デスクトップ画面)";
  try {
    const u = new URL(raw);
    if (u.username || u.password) {
      u.username = u.username ? "***" : "";
      u.password = u.password ? "***" : "";
    }
    return u.toString();
  } catch {
    return raw.slice(0, 48);
  }
}

export function listCameraSourcesPublic(): CameraSourcePublicView[] {
  return loadSources().map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    maskedUrl: maskCameraUrl(s.url),
    createdAt: s.createdAt,
  }));
}

export function getCameraSourceById(id: string): CameraSourceEntry | null {
  const found = loadSources().find((s) => s.id === id);
  return found ? { ...found } : null;
}

export function addCameraSource(input: {
  name: string;
  kind: CameraSourceKind;
  url?: string;
}): CameraSourceEntry {
  const name = input.name.trim();
  if (!name) throw new Error("カメラ/ソース名を入力してください");
  if (
    input.kind !== "http_image" &&
    input.kind !== "rtsp" &&
    input.kind !== "desktop"
  ) {
    throw new Error("種別は http_image / rtsp / desktop のいずれかを指定してください");
  }
  const url = input.url?.trim();
  if (input.kind === "http_image" && (!url || !/^https?:\/\//i.test(url))) {
    throw new Error("HTTP 画像 URL (http:// または https://) を指定してください");
  }
  if (input.kind === "rtsp" && (!url || !/^rtsps?:\/\//i.test(url))) {
    throw new Error("RTSP URL (rtsp://) を指定してください");
  }
  const entry: CameraSourceEntry = {
    id: `cam-${crypto.randomBytes(4).toString("hex")}`,
    name: name.slice(0, 60),
    kind: input.kind,
    ...(url ? { url } : {}),
    createdAt: Date.now(),
  };
  saveSources([...loadSources(), entry]);
  return { ...entry };
}

export function removeCameraSource(id: string): boolean {
  const list = loadSources();
  const next = list.filter((s) => s.id !== id);
  if (next.length === list.length) return false;
  saveSources(next);
  return true;
}

function resolveFfmpegBin(): string {
  if (typeof ffmpegPath === "string" && ffmpegPath && fs.existsSync(ffmpegPath)) {
    return ffmpegPath;
  }
  return process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
}

export async function captureCameraSnapshot(
  source: CameraSourceEntry,
): Promise<CapturedSnapshot> {
  if (source.kind === "http_image") {
    if (!source.url) throw new Error("画像 URL が未設定です");
    const res = await fetch(source.url, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`スナップショット取得失敗 (HTTP ${res.status})`);
    const raw = Buffer.from(await res.arrayBuffer());
    if (raw.length === 0 || raw.length > 10 * 1024 * 1024) {
      throw new Error("画像サイズが不正です");
    }
    const ct = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
    const ext = ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg";
    return {
      buffer: raw,
      contentType: ct.startsWith("image/") ? ct : "image/jpeg",
      ext,
      capturedAt: Date.now(),
      sizeKb: Math.max(1, Math.round((raw.length / 1024) * 10) / 10),
    };
  }

  const bin = resolveFfmpegBin();
  const args =
    source.kind === "rtsp"
      ? [
          "-y",
          "-rtsp_transport",
          "tcp",
          "-i",
          source.url || "",
          "-frames:v",
          "1",
          "-q:v",
          "4",
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ]
      : process.platform === "win32"
        ? [
            "-y",
            "-f",
            "gdigrab",
            "-i",
            "desktop",
            "-frames:v",
            "1",
            "-q:v",
            "5",
            "-f",
            "image2pipe",
            "-vcodec",
            "mjpeg",
            "pipe:1",
          ]
        : [
            "-y",
            "-f",
            "x11grab",
            "-i",
            process.env.DISPLAY || ":0.0",
            "-frames:v",
            "1",
            "-q:v",
            "5",
            "-f",
            "image2pipe",
            "-vcodec",
            "mjpeg",
            "pipe:1",
          ];

  const { stdout } = await execFileAsync(bin, args, {
    encoding: "buffer",
    maxBuffer: 12 * 1024 * 1024,
    timeout: 15_000,
    windowsHide: true,
  });
  const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
  if (buf.length < 100) {
    throw new Error("スナップショット画像の取得に失敗しました");
  }
  return {
    buffer: buf,
    contentType: "image/jpeg",
    ext: "jpg",
    capturedAt: Date.now(),
    sizeKb: Math.max(1, Math.round((buf.length / 1024) * 10) / 10),
  };
}

export async function sendCameraSnapshotToChannel(
  client: Client,
  channelId: string,
  sourceId: string,
): Promise<{ fileName: string; sizeKb: number }> {
  const src = getCameraSourceById(sourceId);
  if (!src) throw new Error("カメラソースが見つかりません");
  const ch = await client.channels.fetch(channelId);
  if (!ch?.isTextBased() || !("send" in ch)) {
    throw new Error("送信可能なテキストチャンネルが見つかりません");
  }
  const snap = await captureCameraSnapshot(src);
  const stamp = new Date(snap.capturedAt)
    .toISOString()
    .replace(/[:T]/g, "-")
    .slice(0, 16);
  const fileName = `snapshot-${src.id}-${stamp}.${snap.ext}`;
  const file = new AttachmentBuilder(snap.buffer, { name: fileName });
  await ch.send({
    content: `📷 **${src.name}** のスナップショット（${new Date(snap.capturedAt).toLocaleString("ja-JP")} / ${snap.sizeKb} KB）`,
    files: [file],
  });
  return { fileName, sizeKb: snap.sizeKb };
}

export function resetCameraSourcesForTests(): void {
  cachedSources = null;
  cachedPath = "";
}
