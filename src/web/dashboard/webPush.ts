import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { STATE_FILE_PATH } from "../../state/persistence.js";

export type WebPushCategory = "budget" | "error" | "monitor" | "breaker";

export interface WebPushPreferences {
  budget: boolean;
  error: boolean;
  monitor: boolean;
  breaker: boolean;
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: number;
  lastSentAt?: number;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

interface PersistedWebPushState {
  vapidPublicKey: string;
  vapidPrivateKeyPem: string;
  subject: string;
  preferences: WebPushPreferences;
  subscriptions: StoredPushSubscription[];
}

const DEFAULT_PREFS: WebPushPreferences = {
  budget: true,
  error: true,
  monitor: true,
  breaker: true,
};

let cachedState: PersistedWebPushState | null = null;
let cachedPath = "";
const lastCategoryPushAt = new Map<string, number>();

function getPushFilePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "web-push.json");
}

function toBase64Url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf).toString("base64url");
}

function fromBase64Url(str: string): Buffer {
  return Buffer.from(str, "base64url");
}

function generateVapidKeys(): { publicKey: string; privateKeyPem: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const jwk = publicKey.export({ format: "jwk" }) as { x?: string; y?: string };
  const x = fromBase64Url(jwk.x || "");
  const y = fromBase64Url(jwk.y || "");
  const uncompressed = Buffer.concat([Buffer.from([0x04]), x, y]);
  const privateKeyPem = privateKey.export({
    format: "pem",
    type: "pkcs8",
  }) as string;
  return {
    publicKey: toBase64Url(uncompressed),
    privateKeyPem,
  };
}

function loadPushState(): PersistedWebPushState {
  const filePath = getPushFilePath();
  if (cachedState && cachedPath === filePath) return cachedState;
  cachedPath = filePath;
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, "utf8"),
      ) as Partial<PersistedWebPushState>;
      if (parsed.vapidPublicKey && parsed.vapidPrivateKeyPem) {
        cachedState = {
          vapidPublicKey: parsed.vapidPublicKey,
          vapidPrivateKeyPem: parsed.vapidPrivateKeyPem,
          subject: parsed.subject || "mailto:admin@localhost",
          preferences: { ...DEFAULT_PREFS, ...(parsed.preferences || {}) },
          subscriptions: Array.isArray(parsed.subscriptions)
            ? parsed.subscriptions.filter(
                (s): s is StoredPushSubscription =>
                  Boolean(
                    s &&
                      typeof s.endpoint === "string" &&
                      s.keys?.p256dh &&
                      s.keys?.auth,
                  ),
              )
            : [],
        };
        return cachedState;
      }
    }
  } catch {
    // regenerate if corrupted
  }
  const keys = generateVapidKeys();
  cachedState = {
    vapidPublicKey: keys.publicKey,
    vapidPrivateKeyPem: keys.privateKeyPem,
    subject: "mailto:admin@localhost",
    preferences: { ...DEFAULT_PREFS },
    subscriptions: [],
  };
  savePushState(cachedState);
  return cachedState;
}

function savePushState(next: PersistedWebPushState): void {
  const filePath = getPushFilePath();
  cachedPath = filePath;
  cachedState = next;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore disk errors
  }
}

export function getWebPushConfig(): {
  vapidPublicKey: string;
  preferences: WebPushPreferences;
  subscriptionCount: number;
  subscriptions: Array<{
    id: string;
    endpointHost: string;
    userAgent?: string;
    createdAt: number;
    lastSentAt?: number;
  }>;
} {
  const st = loadPushState();
  return {
    vapidPublicKey: st.vapidPublicKey,
    preferences: { ...st.preferences },
    subscriptionCount: st.subscriptions.length,
    subscriptions: st.subscriptions.map((s) => {
      let endpointHost = "push-service";
      try {
        endpointHost = new URL(s.endpoint).host;
      } catch {
        // ignore
      }
      return {
        id: s.id,
        endpointHost,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        lastSentAt: s.lastSentAt,
      };
    }),
  };
}

export function upsertWebPushSubscription(input: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string;
}): StoredPushSubscription {
  const st = loadPushState();
  const endpoint = input.endpoint.trim();
  const existing = st.subscriptions.find((s) => s.endpoint === endpoint);
  if (existing) {
    existing.keys = {
      p256dh: input.keys.p256dh.trim(),
      auth: input.keys.auth.trim(),
    };
    if (input.userAgent) existing.userAgent = input.userAgent.slice(0, 80);
    savePushState(st);
    return existing;
  }
  const entry: StoredPushSubscription = {
    id: `ps_${crypto.randomBytes(6).toString("hex")}`,
    endpoint,
    keys: {
      p256dh: input.keys.p256dh.trim(),
      auth: input.keys.auth.trim(),
    },
    userAgent: input.userAgent?.slice(0, 80),
    createdAt: Date.now(),
  };
  st.subscriptions.push(entry);
  if (st.subscriptions.length > 50) {
    st.subscriptions.splice(0, st.subscriptions.length - 50);
  }
  savePushState(st);
  return entry;
}

export function removeWebPushSubscription(endpointOrId: string): boolean {
  const st = loadPushState();
  const before = st.subscriptions.length;
  st.subscriptions = st.subscriptions.filter(
    (s) => s.endpoint !== endpointOrId && s.id !== endpointOrId,
  );
  if (st.subscriptions.length === before) return false;
  savePushState(st);
  return true;
}

export function updateWebPushPreferences(
  patch: Partial<WebPushPreferences>,
): WebPushPreferences {
  const st = loadPushState();
  st.preferences = {
    budget:
      typeof patch.budget === "boolean" ? patch.budget : st.preferences.budget,
    error:
      typeof patch.error === "boolean" ? patch.error : st.preferences.error,
    monitor:
      typeof patch.monitor === "boolean"
        ? patch.monitor
        : st.preferences.monitor,
    breaker:
      typeof patch.breaker === "boolean"
        ? patch.breaker
        : st.preferences.breaker,
  };
  savePushState(st);
  return { ...st.preferences };
}

export function buildVapidAuthHeader(
  endpoint: string,
  publicKey: string,
  privateKeyPem: string,
  subject: string,
): string {
  const origin = new URL(endpoint).origin;
  const header = toBase64Url(
    Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = toBase64Url(
    Buffer.from(JSON.stringify({ aud: origin, exp, sub: subject })),
  );
  const signingInput = Buffer.from(`${header}.${payload}`, "utf8");
  const sig = crypto.sign("sha256", signingInput, {
    key: privateKeyPem,
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${header}.${payload}.${toBase64Url(sig)}, k=${publicKey}`;
}

export function encryptWebPushPayload(
  plaintext: Buffer,
  p256dhBase64Url: string,
  authBase64Url: string,
): Buffer {
  const uaPublic = fromBase64Url(p256dhBase64Url);
  const authSecret = fromBase64Url(authBase64Url);
  const salt = crypto.randomBytes(16);

  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);
  const ikm = Buffer.from(
    crypto.hkdfSync("sha256", ecdhSecret, authSecret, keyInfo, 32),
  );
  const cek = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: aes128gcm\0", "utf8"),
      16,
    ),
  );
  const nonce = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: nonce\0", "utf8"),
      12,
    ),
  );

  const padded = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(padded), cipher.final()]);
  const tag = cipher.getAuthTag();

  const rsBuf = Buffer.alloc(4);
  rsBuf.writeUInt32BE(4096, 0);
  const idLenBuf = Buffer.from([asPublic.length]);
  return Buffer.concat([salt, rsBuf, idLenBuf, asPublic, encrypted, tag]);
}

export async function sendWebPushNotification(
  category: WebPushCategory | "test",
  payload: WebPushPayload,
  fetchFn: typeof fetch = fetch,
): Promise<{ sent: number; failed: number; removed: number }> {
  const st = loadPushState();
  if (category !== "test" && !st.preferences[category]) {
    return { sent: 0, failed: 0, removed: 0 };
  }
  if (st.subscriptions.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }
  if (category !== "test") {
    const cooldownMs = category === "error" ? 60_000 : 15_000;
    const prev = lastCategoryPushAt.get(category) ?? 0;
    if (Date.now() - prev < cooldownMs) {
      return { sent: 0, failed: 0, removed: 0 };
    }
    lastCategoryPushAt.set(category, Date.now());
  }

  const rawBody = Buffer.from(
    JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url || "/",
      tag: payload.tag || `dashboard-${category}`,
    }),
    "utf8",
  );

  let sent = 0;
  let failed = 0;
  const staleEndpoints = new Set<string>();

  await Promise.all(
    st.subscriptions.map(async (sub) => {
      try {
        const encrypted = encryptWebPushPayload(
          rawBody,
          sub.keys.p256dh,
          sub.keys.auth,
        );
        const authHeader = buildVapidAuthHeader(
          sub.endpoint,
          st.vapidPublicKey,
          st.vapidPrivateKeyPem,
          st.subject,
        );
        const res = await fetchFn(sub.endpoint, {
          method: "POST",
          headers: {
            Authorization: authHeader,
            TTL: "86400",
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "Content-Length": String(encrypted.length),
          },
          body: new Uint8Array(encrypted),
        });
        if (res.status >= 200 && res.status < 300) {
          sent++;
          sub.lastSentAt = Date.now();
        } else if (res.status === 404 || res.status === 410) {
          staleEndpoints.add(sub.endpoint);
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }),
  );

  let removed = 0;
  if (staleEndpoints.size > 0) {
    const before = st.subscriptions.length;
    st.subscriptions = st.subscriptions.filter(
      (s) => !staleEndpoints.has(s.endpoint),
    );
    removed = before - st.subscriptions.length;
  }
  if (sent > 0 || removed > 0) {
    savePushState(st);
  }
  return { sent, failed, removed };
}

export function resetWebPushForTests(): void {
  cachedState = null;
  cachedPath = "";
  lastCategoryPushAt.clear();
}
