import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { MonthlyRecapData } from "./recapGenerator.js";
import { formatVcDurationJp } from "./vcStatsManager.js";

const execFileAsync = promisify(execFile);

export const NEWSPAPER_WIDTH = 1200;
export const NEWSPAPER_HEIGHT = 1520;

export interface RecapNewspaperInput {
  guildName: string;
  monthLabel: string;
  data: MonthlyRecapData;
  editorial: string;
  issuedAt?: Date;
}

export function escapeXml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripMarkdown(raw: string): string {
  return String(raw ?? "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#+\s*/gm, "")
    .trim();
}

export function parseEditorialHeadlineAndBody(
  editorial: string,
  fallbackHeadline: string,
): { headline: string; body: string } {
  const lines = String(editorial ?? "")
    .split(/\r?\n/)
    .map((l) => stripMarkdown(l).trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      headline: fallbackHeadline,
      body: "今月もたくさんの会話やゲームで盛り上がりました。来月もみんなで楽しい思い出を作っていきましょう！",
    };
  }

  let headline = lines[0]
    .replace(/^【見出し】\s*/, "")
    .replace(/^見出し[:：]\s*/, "")
    .trim();
  if (!headline) headline = fallbackHeadline;

  const body =
    lines.slice(1).join(" ").trim() ||
    "今月もたくさんの会話やゲームで盛り上がりました。来月もみんなで楽しい思い出を作っていきましょう！";

  return { headline, body };
}

function charDisplayUnits(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp <= 0x007f) return 1;
  return 2;
}

export function wrapTextLines(
  text: string,
  maxUnitsPerLine: number,
  maxLines: number,
): string[] {
  const cleaned = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned || maxLines <= 0) return [];

  const chars = Array.from(cleaned);
  const lines: string[] = [];
  let current = "";
  let units = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const u = charDisplayUnits(ch);
    if (units + u > maxUnitsPerLine && current.length > 0) {
      if (lines.length + 1 >= maxLines) {
        // 最終行は末尾を … で丸める
        while (current.length > 0 && units + 2 > maxUnitsPerLine) {
          const popped = Array.from(current);
          const last = popped.pop() ?? "";
          current = popped.join("");
          units -= charDisplayUnits(last);
        }
        lines.push(`${current}…`);
        return lines;
      }
      lines.push(current);
      current = ch === " " ? "" : ch;
      units = ch === " " ? 0 : u;
    } else {
      current += ch;
      units += u;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function truncateByUnits(text: string, maxUnits: number): string {
  const lines = wrapTextLines(text, maxUnits, 1);
  return lines[0] ?? "";
}

function formatIssueDateJp(date: Date): string {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return `${y}年${m}月${d}日 発行`;
}

/**
 * サーバー月間ハイライト新聞（1200x1520）の本格 1 枚 SVG を生成する。
 * ダッシュボードのプレビュー表示・ブラウザ Canvas PNG 書き出し・ヘッドレス PNG 化の共通ソース。
 */
export function buildMonthlyRecapNewspaperSvg(
  input: RecapNewspaperInput,
): string {
  const { guildName, monthLabel, data, editorial } = input;
  const issuedAt = input.issuedAt ?? new Date();
  const safeGuildTitle = truncateByUnits(guildName || "サーバー", 26);
  const { headline, body } = parseEditorialHeadlineAndBody(
    editorial,
    `${monthLabel}のハイライトをお届け！`,
  );

  const headlineLines = wrapTextLines(headline, 44, 2);
  const bodyLines = wrapTextLines(body, 74, 4);

  const totalVcText =
    data.vcStats && data.vcStats.totalSeconds > 0
      ? formatVcDurationJp(data.vcStats.totalSeconds)
      : "0分";
  const totalThanksText = `${data.totalThanks ?? 0}回`;

  const rankColors = ["#D97706", "#64748B", "#B45309", "#475569", "#64748B"];
  const rankLabels = ["1", "2", "3", "4", "5"];

  // 左カラム: 人気コマンド・ゲーム Top 5 (y=585..855)
  const maxFeatureReq = Math.max(
    1,
    ...data.topFeatures.map((f) => f.requests),
  );
  const featureRowsSvg =
    data.topFeatures.length > 0
      ? data.topFeatures
          .slice(0, 5)
          .map((f, i) => {
            const y = 626 + i * 44;
            const barW = Math.max(
              14,
              Math.round((f.requests / maxFeatureReq) * 240),
            );
            const label = escapeXml(truncateByUnits(f.name, 22));
            return `
              <circle cx="88" cy="${y + 10}" r="12" fill="${rankColors[i] ?? "#64748B"}" />
              <text x="88" y="${y + 15}" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="700">${rankLabels[i]}</text>
              <text x="110" y="${y + 15}" fill="#1F2937" font-size="16" font-weight="700">${label}</text>
              <rect x="300" y="${y + 2}" width="240" height="16" rx="4" fill="#E7E0D0" />
              <rect x="300" y="${y + 2}" width="${barW}" height="16" rx="4" fill="${i === 0 ? "#D97706" : "#3B82F6"}" />
              <text x="582" y="${y + 15}" text-anchor="end" fill="#374151" font-size="14" font-weight="700">${f.requests}回</text>
            `;
          })
          .join("")
      : `<text x="80" y="655" fill="#6B7280" font-size="16">今月の利用記録はまだありません</text>`;

  // 左カラム: アクティブメンバー Top 5 (y=885..1155)
  const maxUserReq = Math.max(1, ...data.topUsers.map((u) => u.requests));
  const userRowsSvg =
    data.topUsers.length > 0
      ? data.topUsers
          .slice(0, 5)
          .map((u, i) => {
            const y = 926 + i * 44;
            const barW = Math.max(
              14,
              Math.round((u.requests / maxUserReq) * 240),
            );
            const name = escapeXml(truncateByUnits(u.name, 20));
            return `
              <circle cx="88" cy="${y + 10}" r="12" fill="${rankColors[i] ?? "#64748B"}" />
              <text x="88" y="${y + 15}" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="700">${rankLabels[i]}</text>
              <text x="110" y="${y + 15}" fill="#1F2937" font-size="16" font-weight="700">${name}</text>
              <rect x="300" y="${y + 2}" width="240" height="16" rx="4" fill="#E7E0D0" />
              <rect x="300" y="${y + 2}" width="${barW}" height="16" rx="4" fill="${i === 0 ? "#10B981" : "#6366F1"}" />
              <text x="582" y="${y + 15}" text-anchor="end" fill="#374151" font-size="14" font-weight="700">${u.requests}回</text>
            `;
          })
          .join("")
      : `<text x="80" y="955" fill="#6B7280" font-size="16">今月の記録はまだありません</text>`;

  // 左カラム: 通話（VC）MVP ＆ 仲良しペア (y=1185..1420)
  const vcTop = data.vcStats?.topUsers.slice(0, 3) ?? [];
  const vcPairs = data.vcStats?.topPairs.slice(0, 2) ?? [];
  const vcRowsSvg =
    vcTop.length > 0
      ? [
          ...vcTop.map((u, i) => {
            const y = 1230 + i * 34;
            const nm = escapeXml(truncateByUnits(u.name, 26));
            const dur = escapeXml(formatVcDurationJp(u.seconds));
            return `
              <text x="80" y="${y}" fill="#1F2937" font-size="16" font-weight="700">${i + 1}. ${nm}</text>
              <text x="582" y="${y}" text-anchor="end" fill="#0F766E" font-size="15" font-weight="700">${dur}</text>
            `;
          }),
          ...(vcPairs.length > 0
            ? [
                `<line x1="76" y1="1338" x2="584" y2="1338" stroke="#D6CFC0" stroke-width="1" stroke-dasharray="4 4" />`,
                `<text x="80" y="1364" fill="#78716C" font-size="13" font-weight="700">仲良し通話ペア</text>`,
                ...vcPairs.map((p, idx) => {
                  const y = 1388 + idx * 24;
                  const pairText = escapeXml(
                    truncateByUnits(`${p.nameA} × ${p.nameB}`, 34),
                  );
                  const dur = escapeXml(formatVcDurationJp(p.seconds));
                  return `
                    <text x="80" y="${y}" fill="#374151" font-size="14">${pairText}</text>
                    <text x="582" y="${y}" text-anchor="end" fill="#4B5563" font-size="14" font-weight="700">${dur}</text>
                  `;
                }),
              ]
            : []),
        ].join("")
      : `<text x="80" y="1245" fill="#6B7280" font-size="16">今月の通話（VC）記録はまだありません</text>`;

  // 右カラム: ベスト名言 Top 3 (y=585..1015)
  const quotesHeading = data.quotesAreAllTimeFallback
    ? "殿堂入り名言ピックアップ（通算）"
    : `今月のベスト名言 Top ${Math.max(1, data.topQuotes.length)}`;
  const quotesSvg =
    data.topQuotes.length > 0
      ? data.topQuotes
          .slice(0, 3)
          .map((q, i) => {
            const boxY = 622 + i * 124;
            const qLines = wrapTextLines(
              `「${q.content.replace(/\n/g, " ")}」`,
              46,
              2,
            );
            const author = escapeXml(truncateByUnits(q.authorName, 24));
            return `
              <rect x="630" y="${boxY}" width="504" height="108" rx="8" fill="#FFFDF8" stroke="#D6CFC0" stroke-width="1.5" />
              <rect x="630" y="${boxY}" width="6" height="108" rx="3" fill="#F59E0B" />
              <text x="652" y="${boxY + 30}" fill="#1F2937" font-size="16" font-weight="700">${escapeXml(qLines[0] ?? "")}</text>
              ${qLines[1] ? `<text x="652" y="${boxY + 54}" fill="#1F2937" font-size="16" font-weight="700">${escapeXml(qLines[1])}</text>` : ""}
              <text x="652" y="${boxY + 88}" fill="#78716C" font-size="14">— ${author}</text>
              <rect x="1044" y="${boxY + 68}" width="74" height="26" rx="13" fill="#FEF3C7" stroke="#F59E0B" stroke-width="1" />
              <text x="1081" y="${boxY + 86}" text-anchor="middle" fill="#B45309" font-size="14" font-weight="700">★ ${q.stars}</text>
            `;
          })
          .join("")
      : `
          <rect x="630" y="622" width="504" height="96" rx="8" fill="#FFFDF8" stroke="#D6CFC0" stroke-width="1.5" />
          <text x="652" y="676" fill="#6B7280" font-size="16">名言はまだ登録されていません（★リアクションで自動保存）</text>
        `;

  // 右カラム: ありがとう（サンクス）MVP (y=1030..1245)
  const thanksTop = data.thanksTop?.slice(0, 3) ?? [];
  const thanksSvg =
    thanksTop.length > 0
      ? thanksTop
          .map((t, i) => {
            const y = 1076 + i * 44;
            const nm = escapeXml(truncateByUnits(t.userName, 24));
            return `
              <circle cx="648" cy="${y - 4}" r="12" fill="${rankColors[i] ?? "#64748B"}" />
              <text x="648" y="${y + 1}" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="700">${rankLabels[i]}</text>
              <text x="670" y="${y + 1}" fill="#1F2937" font-size="16" font-weight="700">${nm}</text>
              <text x="1126" y="${y + 1}" text-anchor="end" fill="#B45309" font-size="15" font-weight="700">${t.count}回 (+${t.coinsReceived.toLocaleString()}C)</text>
            `;
          })
          .join("")
      : `<text x="640" y="1085" fill="#6B7280" font-size="16">今月のありがとう送信はまだありません</text>`;

  // 右カラム下部: 編集後記ボックス (y=1260..1420)
  const footerNoteBox = `
    <rect x="630" y="1264" width="504" height="154" rx="8" fill="#F3ECE0" stroke="#C8BFA8" stroke-width="1.5" />
    <text x="652" y="1296" fill="#92400E" font-size="15" font-weight="800" letter-spacing="1">EDITION NOTE / 編集後記</text>
    <line x1="652" y1="1308" x2="1112" y2="1308" stroke="#D6CFC0" stroke-width="1" />
    <text x="652" y="1338" fill="#374151" font-size="15">本紙は ${escapeXml(safeGuildTitle)} の ${escapeXml(monthLabel)} の活動を</text>
    <text x="652" y="1364" fill="#374151" font-size="15">自動集計して生成された月間ハイライト新聞です。</text>
    <text x="652" y="1396" fill="#78716C" font-size="13" font-weight="700">#月間ハイライト新聞  #MonthlyRecap  /${escapeXml(data.monthKey)}</text>
  `;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${NEWSPAPER_WIDTH}" height="${NEWSPAPER_HEIGHT}" viewBox="0 0 ${NEWSPAPER_WIDTH} ${NEWSPAPER_HEIGHT}">
  <defs>
    <style>
      text { font-family: "Yu Gothic UI", "Yu Gothic", "Meiryo", "Hiragino Sans", "Noto Sans CJK JP", sans-serif; }
      .serif { font-family: "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", Georgia, serif; }
    </style>
  </defs>

  <!-- 新聞紙面ベース -->
  <rect x="0" y="0" width="${NEWSPAPER_WIDTH}" height="${NEWSPAPER_HEIGHT}" fill="#FAF6EC" />
  <!-- 外枠・内枠のクラシック二重線 -->
  <rect x="28" y="28" width="${NEWSPAPER_WIDTH - 56}" height="${NEWSPAPER_HEIGHT - 56}" fill="none" stroke="#1F2937" stroke-width="4" />
  <rect x="38" y="38" width="${NEWSPAPER_WIDTH - 76}" height="${NEWSPAPER_HEIGHT - 76}" fill="none" stroke="#78716C" stroke-width="1.5" />

  <!-- 上部メタバー -->
  <text x="64" y="72" fill="#57534E" font-size="14" font-weight="700">SERVER MONTHLY HIGHLIGHT NEWSPAPER</text>
  <text x="600" y="72" text-anchor="middle" fill="#1F2937" font-size="14" font-weight="700">${escapeXml(monthLabel)}</text>
  <text x="1136" y="72" text-anchor="end" fill="#57534E" font-size="14" font-weight="700">${escapeXml(formatIssueDateJp(issuedAt))}</text>
  <line x1="58" y1="84" x2="1142" y2="84" stroke="#1F2937" stroke-width="2" />

  <!-- マストヘッド（題字） -->
  <text x="64" y="156" class="serif" fill="#111827" font-size="48" font-weight="900">${escapeXml(safeGuildTitle)} 新聞</text>
  <text x="66" y="186" fill="#78716C" font-size="16" font-weight="700">今月盛り上がったコマンド・メンバー・通話・名言を一面でお届け</text>

  <!-- 右上朱印風バッジ -->
  <rect x="976" y="102" width="160" height="86" rx="8" fill="#B91C1C" />
  <rect x="982" y="108" width="148" height="74" rx="5" fill="none" stroke="#FEE2E2" stroke-width="1.5" />
  <text x="1056" y="138" text-anchor="middle" fill="#FEF2F2" font-size="16" font-weight="800" letter-spacing="2">月間ハイライト</text>
  <text x="1056" y="168" text-anchor="middle" fill="#FFFFFF" font-size="22" font-weight="900">${escapeXml(monthLabel)}</text>

  <line x1="58" y1="204" x2="1142" y2="204" stroke="#1F2937" stroke-width="3.5" />
  <line x1="58" y1="211" x2="1142" y2="211" stroke="#1F2937" stroke-width="1" />

  <!-- 一面トップ記事（AI 編集長の見出し＆コラム） -->
  <rect x="64" y="230" width="1072" height="202" rx="8" fill="#FFFDF8" stroke="#D6CFC0" stroke-width="1.5" />
  <rect x="64" y="230" width="10" height="202" rx="4" fill="#1F2937" />
  <rect x="92" y="246" width="118" height="26" rx="4" fill="#1F2937" />
  <text x="151" y="264" text-anchor="middle" fill="#FAF6EC" font-size="13" font-weight="800">一面トップ記事</text>
  <text x="224" y="264" fill="#78716C" font-size="13" font-weight="700">AI 編集長 振り返りコラム</text>

  <text x="92" y="308" class="serif" fill="#111827" font-size="28" font-weight="900">${escapeXml(headlineLines[0] ?? "")}</text>
  ${headlineLines[1] ? `<text x="92" y="340" class="serif" fill="#111827" font-size="26" font-weight="900">${escapeXml(headlineLines[1])}</text>` : ""}

  ${bodyLines
    .map(
      (line, idx) =>
        `<text x="92" y="${(headlineLines[1] ? 370 : 344) + idx * 24}" fill="#374151" font-size="15">${escapeXml(line)}</text>`,
    )
    .join("\n  ")}

  <!-- 4マス KPI ストリップ -->
  <g transform="translate(64, 452)">
    <rect x="0" y="0" width="256" height="92" rx="8" fill="#F3ECE0" stroke="#D6CFC0" stroke-width="1.5" />
    <text x="18" y="28" fill="#78716C" font-size="13" font-weight="700">総 AI・Bot 利用回数</text>
    <text x="18" y="68" fill="#111827" font-size="30" font-weight="900">${data.totalRequests.toLocaleString()}<tspan font-size="16" fill="#57534E"> 回</tspan></text>

    <rect x="272" y="0" width="256" height="92" rx="8" fill="#F3ECE0" stroke="#D6CFC0" stroke-width="1.5" />
    <text x="290" y="28" fill="#78716C" font-size="13" font-weight="700">今月の名言クリップ</text>
    <text x="290" y="68" fill="#B45309" font-size="30" font-weight="900">${data.monthlyQuoteCount.toLocaleString()}<tspan font-size="16" fill="#57534E"> 件</tspan></text>

    <rect x="544" y="0" width="256" height="92" rx="8" fill="#F3ECE0" stroke="#D6CFC0" stroke-width="1.5" />
    <text x="562" y="28" fill="#78716C" font-size="13" font-weight="700">今月の総通話（VC）時間</text>
    <text x="562" y="68" fill="#0F766E" font-size="28" font-weight="900">${escapeXml(totalVcText)}</text>

    <rect x="816" y="0" width="256" height="92" rx="8" fill="#F3ECE0" stroke="#D6CFC0" stroke-width="1.5" />
    <text x="834" y="28" fill="#78716C" font-size="13" font-weight="700">今月のありがとう送信</text>
    <text x="834" y="68" fill="#BE185D" font-size="30" font-weight="900">${escapeXml(totalThanksText)}</text>
  </g>

  <line x1="58" y1="564" x2="1142" y2="564" stroke="#1F2937" stroke-width="2" />
  <!-- 中央カラム区切り縦線 -->
  <line x1="606" y1="576" x2="606" y2="1430" stroke="#C8BFA8" stroke-width="1.5" />

  <!-- 左カラム セクション1: 人気コマンド・ゲーム Top 5 -->
  <rect x="64" y="580" width="522" height="32" rx="4" fill="#1F2937" />
  <text x="80" y="602" fill="#FAF6EC" font-size="16" font-weight="800">人気コマンド・ゲーム Top 5</text>
  ${featureRowsSvg}

  <line x1="64" y1="866" x2="586" y2="866" stroke="#D6CFC0" stroke-width="1.5" />

  <!-- 左カラム セクション2: アクティブメンバー Top 5 -->
  <rect x="64" y="882" width="522" height="32" rx="4" fill="#1F2937" />
  <text x="80" y="904" fill="#FAF6EC" font-size="16" font-weight="800">アクティブメンバー Top 5</text>
  ${userRowsSvg}

  <line x1="64" y1="1166" x2="586" y2="1166" stroke="#D6CFC0" stroke-width="1.5" />

  <!-- 左カラム セクション3: 通話（VC）MVP -->
  <rect x="64" y="1182" width="522" height="32" rx="4" fill="#0F766E" />
  <text x="80" y="1204" fill="#FAF6EC" font-size="16" font-weight="800">今月の通話（VC）MVP ＆ 仲良しペア</text>
  ${vcRowsSvg}

  <!-- 右カラム セクション1: ベスト名言 -->
  <rect x="630" y="580" width="504" height="32" rx="4" fill="#B45309" />
  <text x="646" y="602" fill="#FAF6EC" font-size="16" font-weight="800">${escapeXml(quotesHeading)}</text>
  ${quotesSvg}

  <line x1="630" y1="1014" x2="1134" y2="1014" stroke="#D6CFC0" stroke-width="1.5" />

  <!-- 右カラム セクション2: ありがとう MVP -->
  <rect x="630" y="1028" width="504" height="32" rx="4" fill="#9D174D" />
  <text x="646" y="1050" fill="#FAF6EC" font-size="16" font-weight="800">今月のありがとう（サンクス）MVP</text>
  ${thanksSvg}

  <!-- 右カラム セクション3: 編集後記 -->
  ${footerNoteBox}

  <!-- フッター -->
  <line x1="58" y1="1442" x2="1142" y2="1442" stroke="#1F2937" stroke-width="2" />
  <text x="64" y="1472" fill="#57534E" font-size="14" font-weight="700">発行: ${escapeXml(safeGuildTitle)} 月間ハイライト新聞 (/recap)</text>
  <text x="1136" y="1472" text-anchor="end" fill="#78716C" font-size="14">Discord / SNS シェア用 1 枚画像</text>
</svg>`;
}

const BROWSER_CANDIDATES_WIN = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

const BROWSER_CANDIDATES_POSIX = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

export function findHeadlessBrowserExecutable(
  envPath = process.env.RECAP_BROWSER_PATH,
): string | null {
  if (envPath && fs.existsSync(envPath)) return envPath;
  const candidates =
    process.platform === "win32"
      ? BROWSER_CANDIDATES_WIN
      : BROWSER_CANDIDATES_POSIX;
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * 新聞 SVG をローカルの Chromium 系ブラウザ（Edge / Chrome）の headless モードで
 * 1200x1520 の PNG バッファへラスタライズする。ブラウザ不在時は null を返す。
 */
export async function renderNewspaperSvgToPng(
  svg: string,
  opts?: { browserPath?: string | null; timeoutMs?: number },
): Promise<Buffer | null> {
  const browserPath =
    opts?.browserPath !== undefined
      ? opts.browserPath
      : findHeadlessBrowserExecutable();
  if (!browserPath) return null;

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "recap-news-"));
  const htmlPath = path.join(tmpDir, "newspaper.html");
  const pngPath = path.join(tmpDir, "newspaper.png");
  const profileDir = path.join(tmpDir, "profile");

  const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: ${NEWSPAPER_WIDTH}px; height: ${NEWSPAPER_HEIGHT}px; overflow: hidden; background: #FAF6EC; }
  svg { display: block; width: ${NEWSPAPER_WIDTH}px; height: ${NEWSPAPER_HEIGHT}px; }
</style>
</head>
<body>${svg}</body>
</html>`;

  try {
    await fsp.writeFile(htmlPath, html, "utf-8");
    const fileUrl = pathToFileURL(htmlPath).href;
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
        `--window-size=${NEWSPAPER_WIDTH},${NEWSPAPER_HEIGHT}`,
        `--screenshot=${pngPath}`,
        fileUrl,
      ],
      {
        timeout: opts?.timeoutMs ?? 20_000,
        windowsHide: true,
      },
    );

    if (!fs.existsSync(pngPath)) return null;
    const buf = await fsp.readFile(pngPath);
    // PNG シグネチャ検証 (89 50 4E 47 0D 0A 1A 0A)
    if (
      buf.length < 8 ||
      buf[0] !== 0x89 ||
      buf[1] !== 0x50 ||
      buf[2] !== 0x4e ||
      buf[3] !== 0x47
    ) {
      return null;
    }
    return buf;
  } catch (error) {
    console.warn("[RecapNewspaper] PNG レンダリング失敗（SVG/Embed へフォールバック）:", error);
    return null;
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function generateRecapNewspaperAsset(
  input: RecapNewspaperInput,
  opts?: { browserPath?: string | null; timeoutMs?: number },
): Promise<{ svg: string; png: Buffer | null; filename: string }> {
  const svg = buildMonthlyRecapNewspaperSvg(input);
  const png = await renderNewspaperSvgToPng(svg, opts);
  const filename = `recap-${input.data.monthKey}.png`;
  return { svg, png, filename };
}
