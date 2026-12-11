import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const BIN_DIR = path.join(PROJECT_ROOT, "tools", "bin");

function getYtDlpAssetInfo() {
  if (process.platform === "win32") {
    return {
      fileName: "yt-dlp.exe",
      url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
    };
  }
  if (process.platform === "darwin") {
    return {
      fileName: "yt-dlp",
      url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos",
    };
  }
  return {
    fileName: "yt-dlp",
    url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp",
  };
}

async function downloadFile(url, destPath) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: { "User-Agent": "discord-gemini-bot-postinstall/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100_000) {
      throw new Error(`Downloaded file too small (${buf.length} bytes)`);
    }
    const tmpPath = `${destPath}.tmp`;
    await fsp.writeFile(tmpPath, buf);
    await fsp.rename(tmpPath, destPath);
    if (process.platform !== "win32") {
      await fsp.chmod(destPath, 0o755);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function ensureFfmpegStatic() {
  const ffmpegPkgDir = path.join(PROJECT_ROOT, "node_modules", "ffmpeg-static");
  const ffmpegBinName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const ffmpegBinPath = path.join(ffmpegPkgDir, ffmpegBinName);
  const installScript = path.join(ffmpegPkgDir, "install.js");

  if (!fs.existsSync(installScript)) {
    return;
  }
  if (fs.existsSync(ffmpegBinPath)) {
    const stat = fs.statSync(ffmpegBinPath);
    if (stat.size > 1_000_000) {
      console.log(`[postinstall] ffmpeg は既に配置済みです: ${ffmpegBinPath}`);
      return;
    }
  }
  console.log("[postinstall] ffmpeg-static のバイナリをダウンロード中...");
  try {
    await execFileAsync(process.execPath, [installScript], {
      cwd: ffmpegPkgDir,
      timeout: 120_000,
      windowsHide: true,
    });
    if (fs.existsSync(ffmpegBinPath)) {
      console.log(`[postinstall] ffmpeg の配置が完了しました: ${ffmpegBinPath}`);
    }
  } catch (err) {
    console.warn(
      `[postinstall] ffmpeg の自動ダウンロードに失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function main() {
  if (
    process.env.CI === "true" ||
    process.env.SKIP_MEDIA_TOOLS_INSTALL === "1"
  ) {
    console.log("[postinstall] CI / SKIP 指定のため ffmpeg / yt-dlp 自動取得をスキップします。");
    return;
  }

  await ensureFfmpegStatic();

  const { fileName, url } = getYtDlpAssetInfo();
  const destPath = path.join(BIN_DIR, fileName);

  if (fs.existsSync(destPath)) {
    const stat = fs.statSync(destPath);
    if (stat.size > 100_000) {
      console.log(`[postinstall] yt-dlp は既に配置済みです: ${destPath}`);
      return;
    }
  }

  await fsp.mkdir(BIN_DIR, { recursive: true });
  console.log(`[postinstall] yt-dlp をダウンロード中... (${url})`);
  try {
    await downloadFile(url, destPath);
    console.log(`[postinstall] yt-dlp の配置が完了しました: ${destPath}`);
  } catch (err) {
    console.warn(
      `[postinstall] yt-dlp の自動ダウンロードに失敗しました（オフライン等の場合は手動導入可）: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

main().catch((err) => {
  console.warn(
    `[postinstall] 予期しないエラー（npm install は継続します）: ${err instanceof Error ? err.message : String(err)}`,
  );
});
