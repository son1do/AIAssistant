import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import { STATE_FILE_PATH } from "../../state/persistence.js";
import { DASHBOARD_AUTH_COOKIE, parseCookieHeader } from "./http.js";

export type DashboardAuthRole = "admin" | "readonly";

export const DASHBOARD_SESSION_COOKIE = "dashboard_sid";

export interface ReadOnlyTokenRecord {
  id: string;
  label: string;
  tokenHash: string;
  tokenPrefix: string;
  createdAt: number;
  expiresAt?: number;
  lastUsedAt?: number;
  revokedAt?: number;
}

export interface DjShareTokenRecord {
  id: string;
  guildId: string;
  label: string;
  tokenHash: string;
  tokenPrefix: string;
  rawToken?: string;
  createdAt: number;
  expiresAt?: number;
  lastUsedAt?: number;
  revokedAt?: number;
}

export interface DashboardSessionRecord {
  id: string;
  role: DashboardAuthRole;
  label: string;
  tokenId?: string;
  ip: string;
  userAgent: string;
  createdAt: number;
  lastSeenAt: number;
  revokedAt?: number;
}

export interface DashboardAuthResult {
  ok: boolean;
  role: DashboardAuthRole;
  label: string;
  tokenId?: string;
  sessionId?: string;
}

export interface CalendarIcsTokenRecord {
  id: string;
  guildId: string;
  label: string;
  tokenHash: string;
  tokenPrefix: string;
  rawToken?: string;
  createdAt: number;
  revokedAt?: number;
}

interface PersistedAccessFile {
  readOnlyTokens: ReadOnlyTokenRecord[];
  djShareTokens?: DjShareTokenRecord[];
  calendarIcsTokens?: CalendarIcsTokenRecord[];
}

const sessions = new Map<string, DashboardSessionRecord>();
const revokedSessionIds = new Set<string>();
let cachedTokens: ReadOnlyTokenRecord[] | null = null;
let cachedDjTokens: DjShareTokenRecord[] | null = null;
let cachedCalendarIcsTokens: CalendarIcsTokenRecord[] | null = null;
let cachedAccessFilePath = "";

function getAccessFilePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "dashboard-access.json");
}

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function loadAccessCaches(): void {
  const filePath = getAccessFilePath();
  if (
    cachedTokens !== null &&
    cachedDjTokens !== null &&
    cachedCalendarIcsTokens !== null &&
    cachedAccessFilePath === filePath
  ) {
    return;
  }
  cachedAccessFilePath = filePath;
  let ro: ReadOnlyTokenRecord[] = [];
  let dj: DjShareTokenRecord[] = [];
  let ics: CalendarIcsTokenRecord[] = [];
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, "utf8"),
      ) as Partial<PersistedAccessFile>;
      if (Array.isArray(parsed.readOnlyTokens)) {
        ro = parsed.readOnlyTokens.filter(
          (t): t is ReadOnlyTokenRecord =>
            Boolean(t && typeof t.id === "string" && typeof t.tokenHash === "string"),
        );
      }
      if (Array.isArray(parsed.djShareTokens)) {
        dj = parsed.djShareTokens.filter(
          (t): t is DjShareTokenRecord =>
            Boolean(
              t &&
                typeof t.id === "string" &&
                typeof t.guildId === "string" &&
                typeof t.tokenHash === "string",
            ),
        );
      }
      if (Array.isArray(parsed.calendarIcsTokens)) {
        ics = parsed.calendarIcsTokens.filter(
          (t): t is CalendarIcsTokenRecord =>
            Boolean(
              t &&
                typeof t.id === "string" &&
                typeof t.guildId === "string" &&
                typeof t.tokenHash === "string",
            ),
        );
      }
    }
  } catch {
    // ignore corrupt access file
  }
  cachedTokens = ro;
  cachedDjTokens = dj;
  cachedCalendarIcsTokens = ics;
}

function loadTokens(): ReadOnlyTokenRecord[] {
  loadAccessCaches();
  return cachedTokens!;
}

function loadDjTokens(): DjShareTokenRecord[] {
  loadAccessCaches();
  return cachedDjTokens!;
}

function loadCalendarIcsTokens(): CalendarIcsTokenRecord[] {
  loadAccessCaches();
  return cachedCalendarIcsTokens!;
}

function saveAccessCaches(
  tokens: ReadOnlyTokenRecord[],
  djTokens: DjShareTokenRecord[],
  calendarIcsTokens: CalendarIcsTokenRecord[],
): void {
  const filePath = getAccessFilePath();
  cachedAccessFilePath = filePath;
  cachedTokens = tokens;
  cachedDjTokens = djTokens;
  cachedCalendarIcsTokens = calendarIcsTokens;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      filePath,
      JSON.stringify(
        {
          readOnlyTokens: tokens,
          djShareTokens: djTokens,
          calendarIcsTokens,
        },
        null,
        2,
      ),
      { encoding: "utf8", mode: 0o600 },
    );
  } catch {
    // ignore disk errors in read-only environments
  }
}

function saveTokens(tokens: ReadOnlyTokenRecord[]): void {
  saveAccessCaches(tokens, loadDjTokens(), loadCalendarIcsTokens());
}

function saveDjTokens(djTokens: DjShareTokenRecord[]): void {
  saveAccessCaches(loadTokens(), djTokens, loadCalendarIcsTokens());
}

function saveCalendarIcsTokens(icsTokens: CalendarIcsTokenRecord[]): void {
  saveAccessCaches(loadTokens(), loadDjTokens(), icsTokens);
}

export function extractPresentedToken(
  req: IncomingMessage,
  url: URL,
): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const t = authHeader.slice("Bearer ".length).trim();
    if (t) return t;
  }
  const queryToken = url.searchParams.get("token")?.trim();
  if (queryToken) return queryToken;
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies.get(DASHBOARD_AUTH_COOKIE)?.trim();
  if (cookieToken) return cookieToken;
  return null;
}

export function findValidReadOnlyToken(
  rawToken: string,
): ReadOnlyTokenRecord | null {
  const tokens = loadTokens();
  const h = hashToken(rawToken);
  const now = Date.now();
  for (const t of tokens) {
    if (t.revokedAt) continue;
    if (t.expiresAt && t.expiresAt <= now) continue;
    if (safeEquals(t.tokenHash, h)) {
      return t;
    }
  }
  return null;
}

function extractClientIp(req: IncomingMessage): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || "unknown").slice(0, 64);
}

function extractShortUa(req: IncomingMessage): string {
  const ua = String(req.headers["user-agent"] || "").trim();
  if (!ua) return "Unknown";
  if (/Android/i.test(ua)) return "Android / Chrome";
  if (/iPhone|iPad/i.test(ua)) return "iOS / Safari";
  if (/Edg\//i.test(ua)) return "Desktop / Edge";
  if (/Chrome\//i.test(ua)) return "Desktop / Chrome";
  if (/Firefox\//i.test(ua)) return "Desktop / Firefox";
  if (/Safari\//i.test(ua)) return "Desktop / Safari";
  return ua.slice(0, 48);
}

export function touchDashboardSession(
  req: IncomingMessage,
  role: DashboardAuthRole,
  label: string,
  tokenId?: string,
  forceNewSid = false,
): DashboardSessionRecord {
  const cookies = parseCookieHeader(req.headers.cookie);
  const existingSid = cookies.get(DASHBOARD_SESSION_COOKIE)?.trim();
  const ip = extractClientIp(req);
  const ua = extractShortUa(req);
  const expectedPrefix = role === "readonly" ? "sess_ro_" : "sess_ad_";
  const sid =
    !forceNewSid &&
    existingSid &&
    existingSid.startsWith(expectedPrefix) &&
    !revokedSessionIds.has(existingSid)
      ? existingSid
      : `${expectedPrefix}${crypto
          .createHash("sha256")
          .update(`${role}:${tokenId || "admin"}:${ip}:${ua}`)
          .digest("hex")
          .slice(0, 12)}`;
  const now = Date.now();
  const prev = sessions.get(sid);
  if (prev && !prev.revokedAt) {
    prev.lastSeenAt = now;
    prev.role = role;
    prev.label = label;
    prev.tokenId = tokenId;
    prev.ip = ip;
    prev.userAgent = ua;
    return prev;
  }
  const rec: DashboardSessionRecord = {
    id: sid,
    role,
    label,
    tokenId,
    ip,
    userAgent: ua,
    createdAt: now,
    lastSeenAt: now,
  };
  sessions.set(sid, rec);
  if (sessions.size > 100) {
    const oldest = [...sessions.values()]
      .sort((a, b) => a.lastSeenAt - b.lastSeenAt)
      .slice(0, sessions.size - 100);
    for (const o of oldest) sessions.delete(o.id);
  }
  return rec;
}

export function buildSessionCookieHeader(sessionId: string): string {
  return `${DASHBOARD_SESSION_COOKIE}=${encodeURIComponent(sessionId)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`;
}

export function buildClearAuthCookies(): string[] {
  return [
    `${DASHBOARD_AUTH_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
    `${DASHBOARD_SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
  ];
}

export function authenticateDashboardRequest(
  req: IncomingMessage,
  url: URL,
  adminToken?: string,
): DashboardAuthResult {
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieSid = cookies.get(DASHBOARD_SESSION_COOKIE)?.trim();
  if (cookieSid && revokedSessionIds.has(cookieSid)) {
    // Allow re-auth if a fresh query or Bearer token is explicitly provided
    const freshToken =
      url.searchParams.get("token")?.trim() ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.slice("Bearer ".length).trim()
        : "");
    if (!freshToken) {
      return { ok: false, role: "readonly", label: "revoked" };
    }
  }

  const presented = extractPresentedToken(req, url);

  if (presented) {
    if (adminToken && safeEquals(presented, adminToken)) {
      const sess = touchDashboardSession(req, "admin", "管理者");
      return { ok: true, role: "admin", label: "管理者", sessionId: sess.id };
    }
    const ro = findValidReadOnlyToken(presented);
    if (ro) {
      ro.lastUsedAt = Date.now();
      saveTokens(loadTokens());
      const sess = touchDashboardSession(req, "readonly", ro.label, ro.id);
      return {
        ok: true,
        role: "readonly",
        label: ro.label,
        tokenId: ro.id,
        sessionId: sess.id,
      };
    }
    // 閲覧専用トークン形式（ro_）が無効・失効済みの場合は絶対に管理者へフォールバックしない
    if (presented.startsWith("ro_")) {
      return { ok: false, role: "readonly", label: "invalid-readonly-token" };
    }
  }

  if (!adminToken) {
    const sess = touchDashboardSession(req, "admin", "ローカル管理者");
    return {
      ok: true,
      role: "admin",
      label: "ローカル管理者",
      sessionId: sess.id,
    };
  }

  return { ok: false, role: "readonly", label: "unauthorized" };
}

export function createReadOnlyToken(input: {
  label: string;
  expiresInDays?: number;
}): { record: ReadOnlyTokenRecord; rawToken: string } {
  const rawToken = `ro_${crypto.randomBytes(24).toString("base64url")}`;
  const now = Date.now();
  const days =
    typeof input.expiresInDays === "number" &&
    Number.isFinite(input.expiresInDays) &&
    input.expiresInDays > 0
      ? Math.min(365, Math.round(input.expiresInDays))
      : 0;
  const record: ReadOnlyTokenRecord = {
    id: `rt_${crypto.randomBytes(6).toString("hex")}`,
    label: input.label.trim().slice(0, 60) || "閲覧用リンク",
    tokenHash: hashToken(rawToken),
    tokenPrefix: rawToken.slice(0, 10),
    createdAt: now,
    expiresAt: days > 0 ? now + days * 86_400_000 : undefined,
  };
  const list = [...loadTokens(), record];
  saveTokens(list);
  return { record, rawToken };
}

export function listReadOnlyTokens(): Array<
  Omit<ReadOnlyTokenRecord, "tokenHash"> & { active: boolean }
> {
  const now = Date.now();
  return loadTokens()
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(({ tokenHash: _hash, ...rest }) => ({
      ...rest,
      active: !rest.revokedAt && (!rest.expiresAt || rest.expiresAt > now),
    }));
}

export function revokeReadOnlyToken(id: string): boolean {
  const list = loadTokens();
  const target = list.find((t) => t.id === id);
  if (!target || target.revokedAt) return false;
  target.revokedAt = Date.now();
  saveTokens(list);
  for (const s of sessions.values()) {
    if (s.tokenId === id) {
      s.revokedAt = Date.now();
      revokedSessionIds.add(s.id);
    }
  }
  return true;
}

export function listActiveSessions(): DashboardSessionRecord[] {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return [...sessions.values()]
    .filter((s) => !s.revokedAt && s.lastSeenAt >= cutoff)
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

export function revokeSession(id: string): boolean {
  const target = sessions.get(id);
  revokedSessionIds.add(id);
  if (!target) return false;
  target.revokedAt = Date.now();
  return true;
}

export function createGuildDjShareToken(
  guildId: string,
  input?: { label?: string; expiresInDays?: number },
): { record: DjShareTokenRecord; rawToken: string } {
  const gid = guildId.trim();
  const rawToken = `dj_${crypto.randomBytes(24).toString("base64url")}`;
  const now = Date.now();
  const days =
    typeof input?.expiresInDays === "number" &&
    Number.isFinite(input.expiresInDays) &&
    input.expiresInDays > 0
      ? Math.min(365, Math.round(input.expiresInDays))
      : 0;
  const existing = loadDjTokens().map((t) =>
    t.guildId === gid && !t.revokedAt ? { ...t, revokedAt: now } : t,
  );
  const record: DjShareTokenRecord = {
    id: `dj_${crypto.randomBytes(6).toString("hex")}`,
    guildId: gid,
    label: (input?.label || "サーバー共有 DJ リンク").trim().slice(0, 60),
    tokenHash: hashToken(rawToken),
    tokenPrefix: rawToken.slice(0, 10),
    rawToken,
    createdAt: now,
    expiresAt: days > 0 ? now + days * 86_400_000 : undefined,
  };
  saveDjTokens([...existing, record]);
  return { record, rawToken };
}

export function findValidGuildDjShareToken(
  guildId: string,
  rawToken: string,
): DjShareTokenRecord | null {
  const gid = guildId.trim();
  const token = rawToken.trim();
  if (!gid || !token) return null;
  const list = loadDjTokens();
  const h = hashToken(token);
  const now = Date.now();
  for (const t of list) {
    if (t.guildId !== gid) continue;
    if (t.revokedAt) continue;
    if (t.expiresAt && t.expiresAt <= now) continue;
    if (safeEquals(t.tokenHash, h)) {
      t.lastUsedAt = now;
      saveDjTokens(list);
      return t;
    }
  }
  return null;
}

export function getActiveGuildDjShareTokenMeta(
  guildId: string,
): (Omit<DjShareTokenRecord, "tokenHash"> & { active: true }) | null {
  const gid = guildId.trim();
  const now = Date.now();
  const found = loadDjTokens()
    .filter(
      (t) =>
        t.guildId === gid &&
        !t.revokedAt &&
        (!t.expiresAt || t.expiresAt > now),
    )
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!found) return null;
  const { tokenHash: _omit, ...rest } = found;
  return { ...rest, active: true };
}

export function revokeGuildDjShareTokens(guildId: string): number {
  const gid = guildId.trim();
  const now = Date.now();
  let count = 0;
  const next = loadDjTokens().map((t) => {
    if (t.guildId === gid && !t.revokedAt) {
      count += 1;
      return { ...t, revokedAt: now };
    }
    return t;
  });
  if (count > 0) saveDjTokens(next);
  return count;
}

export function createGuildCalendarIcsToken(
  guildId: string,
  input?: { label?: string },
): { record: CalendarIcsTokenRecord; rawToken: string } {
  const gid = guildId.trim();
  const rawToken = `ics_${crypto.randomBytes(24).toString("base64url")}`;
  const now = Date.now();
  const existing = loadCalendarIcsTokens().map((t) =>
    t.guildId === gid && !t.revokedAt ? { ...t, revokedAt: now } : t,
  );
  const record: CalendarIcsTokenRecord = {
    id: `ics_${crypto.randomBytes(6).toString("hex")}`,
    guildId: gid,
    label: (input?.label || "統合カレンダー .ics 購読リンク").trim().slice(0, 60),
    tokenHash: hashToken(rawToken),
    tokenPrefix: rawToken.slice(0, 10),
    rawToken,
    createdAt: now,
  };
  saveCalendarIcsTokens([record, ...existing].slice(0, 100));
  return { record, rawToken };
}

export function findValidGuildCalendarIcsToken(
  guildId: string,
  rawToken: string,
): CalendarIcsTokenRecord | null {
  const gid = guildId.trim();
  const token = rawToken.trim();
  if (!gid || !token) return null;
  const h = hashToken(token);
  for (const t of loadCalendarIcsTokens()) {
    if (t.guildId !== gid || t.revokedAt) continue;
    if (t.tokenHash === h) return t;
  }
  return null;
}

export function getActiveGuildCalendarIcsTokenMeta(
  guildId: string,
): (Omit<CalendarIcsTokenRecord, "tokenHash"> & { active: true }) | null {
  const gid = guildId.trim();
  const found = loadCalendarIcsTokens()
    .filter((t) => t.guildId === gid && !t.revokedAt)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!found) return null;
  const { tokenHash: _omit, ...rest } = found;
  return { ...rest, active: true };
}

export function revokeGuildCalendarIcsTokens(guildId: string): number {
  const gid = guildId.trim();
  const now = Date.now();
  let count = 0;
  const next = loadCalendarIcsTokens().map((t) => {
    if (t.guildId === gid && !t.revokedAt) {
      count += 1;
      return { ...t, revokedAt: now };
    }
    return t;
  });
  if (count > 0) saveCalendarIcsTokens(next);
  return count;
}

export function resetAccessControlForTests(): void {
  sessions.clear();
  revokedSessionIds.clear();
  cachedTokens = null;
  cachedDjTokens = null;
  cachedCalendarIcsTokens = null;
  cachedAccessFilePath = "";
}
