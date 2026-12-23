import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";

export const USD_TO_JPY = 150;
const MAX_BODY_BYTES = 64 * 1024;
export const DASHBOARD_AUTH_COOKIE = "dashboard_token";

export function isTailscaleIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  // Tailscale CGNAT range: 100.64.0.0/10 (100.64.0.0 - 100.127.255.255)
  return nums[0] === 100 && nums[1] >= 64 && nums[1] <= 127;
}

export function detectTailscaleIpv4s(): string[] {
  const found = new Set<string>();
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (
        info.family === "IPv4" &&
        !info.internal &&
        isTailscaleIpv4(info.address)
      ) {
        found.add(info.address);
      }
    }
  }
  return [...found];
}

export interface TailscaleHttpsInfo {
  dnsName: string | null;
  httpsUrl: string | null;
  funnelActive: boolean;
  serveActive: boolean;
}

export function parseTailscaleDnsName(rawJson: string): string | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      Self?: { DNSName?: string };
    };
    const dns = parsed.Self?.DNSName?.trim().replace(/\.$/, "");
    return dns && dns.includes(".") ? dns : null;
  } catch {
    return null;
  }
}

export function parseTailscaleServeStatus(rawJson: string): {
  funnelActive: boolean;
  serveActive: boolean;
} {
  try {
    const parsed = JSON.parse(rawJson) as {
      AllowFunnel?: Record<string, boolean>;
      Web?: Record<string, unknown>;
      TCP?: Record<string, unknown>;
    };
    const funnelActive = Object.values(parsed.AllowFunnel ?? {}).some(Boolean);
    const serveActive =
      funnelActive ||
      Object.keys(parsed.Web ?? {}).length > 0 ||
      Object.keys(parsed.TCP ?? {}).length > 0;
    return { funnelActive, serveActive };
  } catch {
    return { funnelActive: false, serveActive: false };
  }
}

let cachedTsHttps: { ts: number; info: TailscaleHttpsInfo } | null = null;

export function detectTailscaleHttpsInfo(
  forceRefresh = false,
): TailscaleHttpsInfo {
  if (
    !forceRefresh &&
    cachedTsHttps &&
    Date.now() - cachedTsHttps.ts < 60_000
  ) {
    return cachedTsHttps.info;
  }
  let dnsName: string | null = null;
  let funnelActive = false;
  let serveActive = false;
  try {
    const statusOut = execFileSync("tailscale", ["status", "--json"], {
      encoding: "utf8",
      timeout: 2000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    dnsName = parseTailscaleDnsName(statusOut);
  } catch {
    // tailscale CLI 未導入・未起動環境では静かにフォールバック
  }
  if (dnsName) {
    try {
      const serveOut = execFileSync(
        "tailscale",
        ["serve", "status", "--json"],
        {
          encoding: "utf8",
          timeout: 2000,
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      const st = parseTailscaleServeStatus(serveOut);
      funnelActive = st.funnelActive;
      serveActive = st.serveActive;
    } catch {
      // ignore
    }
  }
  const info: TailscaleHttpsInfo = {
    dnsName,
    httpsUrl: dnsName ? `https://${dnsName}` : null,
    funnelActive,
    serveActive,
  };
  cachedTsHttps = { ts: Date.now(), info };
  return info;
}

export function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseCookieHeader(
  header: string | undefined,
): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (
      !key ||
      key === "__proto__" ||
      key === "constructor" ||
      key === "prototype"
    ) {
      continue;
    }
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildAuthCookieHeader(token: string): string {
  return `${DASHBOARD_AUTH_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`;
}

export function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

export async function readJsonBody(
  req: IncomingMessage,
  maxBytes = MAX_BODY_BYTES,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export function checkAuth(
  req: IncomingMessage,
  url: URL,
  token?: string,
): boolean {
  if (!token) return true;
  const authHeader = req.headers.authorization;
  if (
    authHeader?.startsWith("Bearer ") &&
    safeTokenEquals(authHeader.slice("Bearer ".length), token)
  ) {
    return true;
  }
  const queryToken = url.searchParams.get("token");
  if (queryToken && safeTokenEquals(queryToken, token)) return true;
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[DASHBOARD_AUTH_COOKIE];
  if (cookieToken && safeTokenEquals(cookieToken, token)) return true;
  return false;
}

export function calcP95(samples: number[] | undefined): number {
  if (!samples || samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx]);
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function describeDashboardAuditAction(
  method: string,
  pathname: string,
): { category: string; label: string } {
  if (pathname === "/api/ops/backup/restore") {
    return { category: "復元", label: "バックアップから復元" };
  }
  if (pathname === "/api/ops/backup/config") {
    return { category: "バックアップ", label: "バックアップ保存世代数設定" };
  }
  if (pathname === "/api/ops/backup") {
    return { category: "バックアップ", label: "手動バックアップ作成" };
  }
  if (pathname === "/api/ops/announce") {
    return { category: "アナウンス", label: "アナウンス送信 / 予約投稿" };
  }
  if (pathname === "/api/ops/role-panel") {
    return { category: "Discord投稿", label: "ロールパネル投稿" };
  }
  if (pathname === "/api/ops/resync-commands") {
    return { category: "運用", label: "スラッシュコマンド再同期" };
  }
  if (pathname.startsWith("/api/ops/schedulers/")) {
    return { category: "運用", label: "スケジューラー手動即時実行" };
  }
  if (pathname === "/api/logs/error-summary/reset") {
    return { category: "ログ", label: "エラー履歴サマリーをリセット" };
  }
  if (pathname === "/api/ops/presence") {
    return { category: "運用", label: "Bot プレゼンス変更" };
  }
  if (pathname === "/api/ops/poll") {
    return { category: "監視", label: "監視手動チェック実行" };
  }
  if (pathname === "/api/ops/poll-batch") {
    return { category: "監視", label: "選択監視の一括テスト実行" };
  }
  if (pathname === "/api/ops/cleanup") {
    return { category: "運用", label: "インメモリ掃除実行" };
  }
  if (pathname === "/api/circuit-breaker/reset") {
    return { category: "障害対応", label: "サーキットブレーカーリセット" };
  }
  if (pathname === "/api/usage/budget") {
    return { category: "コスト", label: "月間予算設定変更" };
  }
  if (pathname.startsWith("/api/usage/notifies")) {
    return { category: "コスト", label: "使用量定期通知 (/usage notify) 操作" };
  }
  if (pathname.startsWith("/api/usage/token-alerts")) {
    return {
      category: "コスト",
      label: "サーバー／ユーザー別トークン上限アラート操作",
    };
  }
  if (pathname.startsWith("/api/gemini/billing")) {
    return {
      category: "コスト",
      label: "Gemini API 課金機能切替・自動停止設定",
    };
  }
  if (pathname.startsWith("/api/ops/external-webhooks")) {
    return {
      category: "運用",
      label: pathname.endsWith("/test")
        ? "外部 Webhook テスト送信"
        : method === "DELETE"
          ? "外部 Webhook 削除"
          : "外部 Webhook 追加・設定変更",
    };
  }
  if (pathname === "/api/ops/verify-panel") {
    return { category: "サーバー管理", label: "認証パネル (/verify) 投稿" };
  }
  if (pathname === "/api/guild-admin/import") {
    return {
      category: "サーバー管理",
      label: "サーバー設定 JSON インポート／複製",
    };
  }
  if (pathname === "/api/games/ogiri/preview") {
    return { category: "ゲーム", label: "大喜利 (/ogiri) ネタプレビュー生成" };
  }
  if (pathname === "/api/games/ogiri/publish") {
    return { category: "ゲーム", label: "大喜利 (/ogiri) バトル投稿" };
  }
  if (pathname.startsWith("/api/games/ogiri-hof/")) {
    return { category: "ゲーム", label: "大喜利 殿堂入り削除" };
  }
  if (pathname === "/api/guild-admin/quote-config") {
    return { category: "サーバー管理", label: "名言クリップしきい値設定" };
  }
  if (pathname.startsWith("/api/guild-admin/recap")) {
    return {
      category: "サーバー管理",
      label: "月間ハイライト新聞 (/recap) 設定・発行",
    };
  }
  if (pathname.startsWith("/api/guild-admin/train-alerts")) {
    return {
      category: "サーバー管理",
      label: "電車遅延アラート (/train) 操作",
    };
  }
  if (pathname.startsWith("/api/guild-admin/tempvcs")) {
    return {
      category: "サーバー管理",
      label: "稼働中 TempVC 削除／クリーンアップ",
    };
  }
  if (pathname === "/api/guild-admin/welcome/test") {
    return {
      category: "サーバー管理",
      label: "ウェルカムメッセージ テスト送信",
    };
  }
  if (
    pathname.startsWith("/api/guild-admin/events/") &&
    pathname.endsWith("/remind")
  ) {
    return { category: "サーバー管理", label: "イベント告知・リマインド送信" };
  }
  if (pathname.startsWith("/api/ai/playground")) {
    return {
      category: "AI試運転",
      label: pathname.endsWith("/compare")
        ? "AI プレイグラウンド A/B 比較"
        : "AI プレイグラウンド実行",
    };
  }
  if (pathname.startsWith("/api/ai-settings/")) {
    return {
      category: "AI設定",
      label: `AI・チャンネル設定変更 (${pathname.slice("/api/ai-settings/".length)})`,
    };
  }
  if (pathname.startsWith("/api/guild-admin/")) {
    return {
      category: "サーバー設定",
      label: `サーバー管理変更 (${pathname.slice("/api/guild-admin/".length)})`,
    };
  }
  if (pathname.startsWith("/api/community/")) {
    return {
      category: "コミュニティ",
      label: pathname.includes("adjust")
        ? "コイン・XP・レベル手動調整"
        : "ロール報酬設定変更",
    };
  }
  if (pathname.startsWith("/api/monitors")) {
    return {
      category: "監視",
      label:
        method === "DELETE"
          ? "監視登録を削除"
          : pathname.includes("options")
            ? "監視詳細設定を更新"
            : "監視を新規登録",
    };
  }
  if (pathname.startsWith("/api/tasks")) {
    return {
      category: "タスク",
      label:
        method === "DELETE"
          ? "タスク / 予約 / ミュート削除"
          : pathname.endsWith("/send-now")
            ? "予約投稿を即時送信"
            : "タスク / 予約投稿を登録・編集",
    };
  }
  if (pathname.startsWith("/api/ai/memory-suggestions")) {
    return {
      category: "記憶メモ",
      label: pathname.endsWith("/scan")
        ? "記憶メモ候補を会話から AI 抽出"
        : "記憶メモ提案を承認・却下",
    };
  }
  if (pathname.startsWith("/api/memories")) {
    return {
      category: "記憶メモ",
      label:
        method === "DELETE"
          ? "記憶メモを削除"
          : "記憶メモを追加・更新・インポート",
    };
  }
  if (pathname.startsWith("/api/suggestions/")) {
    return { category: "意見箱", label: "意見箱ステータス・コメント更新" };
  }
  if (pathname.startsWith("/api/quotes/")) {
    return { category: "削除", label: "名言を削除" };
  }
  if (pathname.startsWith("/api/history/")) {
    return { category: "削除", label: "チャンネル会話履歴リセット" };
  }
  return {
    category: method === "DELETE" ? "削除" : "設定変更",
    label: `${method} ${pathname}`,
  };
}
