import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  getGuildCoinUser,
  getGuildMusicTopTracks,
  getGuildUserXp,
} from "../state.js";
import { GACHA_ITEMS } from "./coinManager.js";
import { getGamerCard } from "./gamerCard.js";
import { listUserShopPurchases } from "./guildShop.js";
import { findHeadlessBrowserExecutable } from "./recapNewspaper.js";

const execFileAsync = promisify(execFile);

export const WRAPPED_WIDTH = 1080;
export const WRAPPED_HEIGHT = 1350;

export interface MemberWrappedData {
  year: number;
  guildName: string;
  userId: string;
  displayName: string;
  level: number;
  xp: number;
  messageCount: number;
  coinBalance: number;
  gachaCollected: number;
  gachaTotal: number;
  shopPurchases: number;
  topTrackTitle: string | null;
  favoriteGames: string[];
  rankBadge: string;
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function pickRankBadge(data: {
  level: number;
  messageCount: number;
  coinBalance: number;
  gachaCollected: number;
}): string {
  if (data.level >= 20 || data.messageCount >= 2000) return "👑 サーバーの伝説";
  if (data.level >= 10 || data.messageCount >= 500) return "🔥 熱血コアメンバー";
  if (data.coinBalance >= 5000 || data.gachaCollected >= 10) return "💎 大富豪コレクター";
  if (data.messageCount >= 50) return "🌟 アクティブメンバー";
  return "✨ 期待のルーキー";
}

export function collectMemberWrappedData(input: {
  guildId: string;
  guildName: string;
  userId: string;
  displayName: string;
  year?: number;
}): MemberWrappedData {
  const year = input.year ?? new Date().getFullYear();
  const xpEntry = getGuildUserXp(input.guildId, input.userId);
  const coinEntry = getGuildCoinUser(input.guildId, input.userId);
  const topTracks = getGuildMusicTopTracks(input.guildId, 1);
  const gamerCard = getGamerCard(input.userId);
  const shopHistory = listUserShopPurchases(input.guildId, input.userId);

  const level = xpEntry?.level ?? 0;
  const xp = xpEntry?.xp ?? 0;
  const messageCount = xpEntry?.messages ?? 0;
  const coinBalance = coinEntry?.balance ?? 0;
  const gachaCollected = coinEntry?.collection
    ? Object.keys(coinEntry.collection).length
    : 0;
  const gachaTotal = GACHA_ITEMS.length;

  return {
    year,
    guildName: input.guildName.slice(0, 40),
    userId: input.userId,
    displayName: input.displayName.slice(0, 28),
    level,
    xp,
    messageCount,
    coinBalance,
    gachaCollected,
    gachaTotal,
    shopPurchases: shopHistory.length,
    topTrackTitle: topTracks[0]?.title?.slice(0, 42) ?? null,
    favoriteGames: gamerCard?.favoriteGames.slice(0, 4) ?? [],
    rankBadge: pickRankBadge({ level, messageCount, coinBalance, gachaCollected }),
  };
}

export function buildMemberWrappedSvg(data: MemberWrappedData): string {
  const gachaPct =
    data.gachaTotal > 0
      ? Math.round((data.gachaCollected / data.gachaTotal) * 100)
      : 0;
  const gamesText =
    data.favoriteGames.length > 0
      ? data.favoriteGames.join(" ・ ")
      : "未登録 (/card set で設定できます)";
  const trackText = data.topTrackTitle || "まだ再生履歴がありません";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WRAPPED_WIDTH}" height="${WRAPPED_HEIGHT}" viewBox="0 0 ${WRAPPED_WIDTH} ${WRAPPED_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#090d1f"/>
      <stop offset="50%" stop-color="#17143a"/>
      <stop offset="100%" stop-color="#0b1f33"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="50%" stop-color="#a78bfa"/>
      <stop offset="100%" stop-color="#f472b6"/>
    </linearGradient>
    <radialGradient id="glow1" cx="0.2" cy="0.15" r="0.55">
      <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#8b5cf6" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="0.85" cy="0.85" r="0.5">
      <stop offset="0%" stop-color="#06b6d4" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#06b6d4" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect width="${WRAPPED_WIDTH}" height="${WRAPPED_HEIGHT}" fill="url(#bg)"/>
  <rect width="${WRAPPED_WIDTH}" height="${WRAPPED_HEIGHT}" fill="url(#glow1)"/>
  <rect width="${WRAPPED_WIDTH}" height="${WRAPPED_HEIGHT}" fill="url(#glow2)"/>

  <!-- Header -->
  <rect x="64" y="64" width="320" height="46" rx="23" fill="rgba(255,255,255,0.09)" stroke="rgba(255,255,255,0.2)"/>
  <text x="224" y="95" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="20" font-weight="700">${escapeXml(String(data.year))} YEAR IN REVIEW</text>

  <text x="64" y="190" fill="url(#accent)" font-family="sans-serif" font-size="72" font-weight="900">WRAPPED</text>
  <text x="64" y="250" fill="#f8fafc" font-family="sans-serif" font-size="44" font-weight="800">${escapeXml(data.displayName)}</text>
  <text x="64" y="294" fill="#94a3b8" font-family="sans-serif" font-size="24" font-weight="600">${escapeXml(data.guildName)} ・ ${escapeXml(data.rankBadge)}</text>

  <!-- Main 4 KPI Cards -->
  <g transform="translate(64, 344)">
    <rect width="456" height="210" rx="28" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.16)"/>
    <text x="36" y="56" fill="#94a3b8" font-family="sans-serif" font-size="24" font-weight="700">🏆 サーバーレベル / XP</text>
    <text x="36" y="132" fill="#38bdf8" font-family="sans-serif" font-size="66" font-weight="900">Lv.${data.level}</text>
    <text x="36" y="178" fill="#cbd5e1" font-family="sans-serif" font-size="22">累計 ${data.xp.toLocaleString()} XP</text>
  </g>

  <g transform="translate(560, 344)">
    <rect width="456" height="210" rx="28" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.16)"/>
    <text x="36" y="56" fill="#94a3b8" font-family="sans-serif" font-size="24" font-weight="700">💬 累計発言メッセージ</text>
    <text x="36" y="132" fill="#a78bfa" font-family="sans-serif" font-size="66" font-weight="900">${data.messageCount.toLocaleString()}</text>
    <text x="36" y="178" fill="#cbd5e1" font-family="sans-serif" font-size="22">件のメッセージを記録</text>
  </g>

  <g transform="translate(64, 590)">
    <rect width="456" height="210" rx="28" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.16)"/>
    <text x="36" y="56" fill="#94a3b8" font-family="sans-serif" font-size="24" font-weight="700">🪙 保有コイン残高</text>
    <text x="36" y="132" fill="#fbbf24" font-family="sans-serif" font-size="58" font-weight="900">${data.coinBalance.toLocaleString()} C</text>
    <text x="36" y="178" fill="#cbd5e1" font-family="sans-serif" font-size="22">ショップ購入 ${data.shopPurchases} 回</text>
  </g>

  <g transform="translate(560, 590)">
    <rect width="456" height="210" rx="28" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.16)"/>
    <text x="36" y="56" fill="#94a3b8" font-family="sans-serif" font-size="24" font-weight="700">🎰 ガチャ図鑑達成率</text>
    <text x="36" y="132" fill="#f472b6" font-family="sans-serif" font-size="66" font-weight="900">${gachaPct}%</text>
    <text x="36" y="178" fill="#cbd5e1" font-family="sans-serif" font-size="22">${data.gachaCollected} / ${data.gachaTotal} 種類コンプリート</text>
  </g>

  <!-- Highlights -->
  <g transform="translate(64, 840)">
    <rect width="952" height="170" rx="28" fill="rgba(255,255,255,0.06)" stroke="rgba(56,189,248,0.35)"/>
    <text x="36" y="54" fill="#38bdf8" font-family="sans-serif" font-size="24" font-weight="700">🎵 サーバーで一番聴かれた曲 (Web DJ Top 1)</text>
    <text x="36" y="118" fill="#f8fafc" font-family="sans-serif" font-size="34" font-weight="800">${escapeXml(trackText)}</text>
  </g>

  <g transform="translate(64, 1044)">
    <rect width="952" height="170" rx="28" fill="rgba(255,255,255,0.06)" stroke="rgba(167,139,250,0.35)"/>
    <text x="36" y="54" fill="#a78bfa" font-family="sans-serif" font-size="24" font-weight="700">🎮 よく遊ぶゲーム (/card)</text>
    <text x="36" y="118" fill="#f8fafc" font-family="sans-serif" font-size="32" font-weight="700">${escapeXml(gamesText)}</text>
  </g>

  <!-- Footer -->
  <text x="64" y="1290" fill="#64748b" font-family="sans-serif" font-size="20">Generated by Discord Gemini Bot • /wrapped</text>
  <text x="1016" y="1290" text-anchor="end" fill="#64748b" font-family="sans-serif" font-size="20">${new Date().toISOString().slice(0, 10)}</text>
</svg>`;
}

export async function generateMemberWrappedAsset(
  data: MemberWrappedData,
  opts?: { browserPath?: string | null },
): Promise<{ buffer: Buffer; fileName: string; isPng: boolean }> {
  const svg = buildMemberWrappedSvg(data);
  const browserPath =
    opts?.browserPath !== undefined
      ? opts.browserPath
      : findHeadlessBrowserExecutable();

  if (browserPath) {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "aiassistant-wrap-"));
    const htmlPath = path.join(tmpDir, "wrapped.html");
    const pngPath = path.join(tmpDir, "wrapped.png");
    const profileDir = path.join(tmpDir, "profile");
    const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8" /><style>html,body{margin:0;padding:0;width:${WRAPPED_WIDTH}px;height:${WRAPPED_HEIGHT}px;overflow:hidden;background:#090d1f;}svg{display:block;width:${WRAPPED_WIDTH}px;height:${WRAPPED_HEIGHT}px;}</style></head><body>${svg}</body></html>`;
    try {
      await fsp.writeFile(htmlPath, html, "utf8");
      await execFileAsync(
        browserPath,
        [
          "--headless",
          "--disable-gpu",
          "--no-sandbox",
          "--disable-dev-shm-usage",
          "--hide-scrollbars",
          "--force-device-scale-factor=1",
          `--user-data-dir=${profileDir}`,
          `--window-size=${WRAPPED_WIDTH},${WRAPPED_HEIGHT}`,
          `--screenshot=${pngPath}`,
          pathToFileURL(htmlPath).href,
        ],
        { timeout: 25_000, windowsHide: true },
      );
      const pngBuf = await fsp.readFile(pngPath);
      if (pngBuf.length > 500) {
        return {
          buffer: pngBuf,
          fileName: `wrapped-${data.year}-${data.userId}.png`,
          isPng: true,
        };
      }
    } catch {
      // fallback to SVG
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return {
    buffer: Buffer.from(svg, "utf8"),
    fileName: `wrapped-${data.year}-${data.userId}.svg`,
    isPng: false,
  };
}
