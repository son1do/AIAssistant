import crypto from "node:crypto";
import { persistState, registerStateSlice } from "./persistence.js";
import type { ShortLinkEntry } from "./types.js";

const MAX_SHORT_LINKS = 500;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const shortLinkStore = new Map<string, ShortLinkEntry>();

function generateShortCode(len = 6): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = crypto.randomBytes(len);
    let code = "";
    for (let i = 0; i < len; i += 1) {
      code += BASE62[bytes[i] % BASE62.length];
    }
    if (!shortLinkStore.has(code)) return code;
  }
  return crypto.randomBytes(4).toString("hex");
}

export function createShortLink(input: {
  targetUrl: string;
  label?: string;
  guildId?: string;
  creatorId?: string;
}): ShortLinkEntry {
  // 同一ギルド・同一 URL が既にあれば再利用して無駄な増殖を防ぐ
  const cleanUrl = input.targetUrl.trim();
  const existing = [...shortLinkStore.values()].find(
    (e) =>
      e.targetUrl === cleanUrl &&
      (e.guildId ?? "") === (input.guildId ?? ""),
  );
  if (existing) {
    if (input.label?.trim() && existing.label !== input.label.trim()) {
      existing.label = input.label.trim().slice(0, 80);
      persistState();
    }
    return { ...existing };
  }

  const entry: ShortLinkEntry = {
    code: generateShortCode(6),
    targetUrl: cleanUrl,
    label: input.label?.trim().slice(0, 80) || undefined,
    guildId: input.guildId?.trim() || undefined,
    creatorId: input.creatorId?.trim() || undefined,
    clicks: 0,
    createdAt: Date.now(),
  };
  shortLinkStore.set(entry.code, entry);
  if (shortLinkStore.size > MAX_SHORT_LINKS) {
    const oldest = [...shortLinkStore.values()].sort(
      (a, b) => a.createdAt - b.createdAt,
    )[0];
    if (oldest) shortLinkStore.delete(oldest.code);
  }
  persistState();
  return { ...entry };
}

export function getShortLink(code: string): ShortLinkEntry | undefined {
  const e = shortLinkStore.get(code.trim());
  return e ? { ...e } : undefined;
}

export function recordShortLinkClick(code: string): ShortLinkEntry | undefined {
  const e = shortLinkStore.get(code.trim());
  if (!e) return undefined;
  e.clicks += 1;
  persistState();
  return { ...e };
}

export function getAllShortLinks(guildId?: string): ShortLinkEntry[] {
  return [...shortLinkStore.values()]
    .filter((e) => !guildId || e.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((e) => ({ ...e }));
}

export function removeShortLink(code: string): boolean {
  const ok = shortLinkStore.delete(code.trim());
  if (ok) persistState();
  return ok;
}

registerStateSlice({
  serialize: () => ({
    shortLinks: [...shortLinkStore.values()],
  }),
  hydrate: (parsed) => {
    shortLinkStore.clear();
    if (Array.isArray(parsed.shortLinks)) {
      for (const raw of parsed.shortLinks) {
        if (
          raw &&
          typeof raw.code === "string" &&
          typeof raw.targetUrl === "string"
        ) {
          shortLinkStore.set(raw.code, {
            code: raw.code,
            targetUrl: raw.targetUrl,
            label: typeof raw.label === "string" ? raw.label : undefined,
            guildId: typeof raw.guildId === "string" ? raw.guildId : undefined,
            creatorId:
              typeof raw.creatorId === "string" ? raw.creatorId : undefined,
            clicks:
              typeof raw.clicks === "number" && raw.clicks >= 0
                ? Math.floor(raw.clicks)
                : 0,
            createdAt:
              typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
          });
        }
      }
    }
  },
});
