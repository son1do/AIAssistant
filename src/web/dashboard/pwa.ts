import zlib from "node:zlib";

export const DASHBOARD_MANIFEST_JSON = JSON.stringify(
  {
    id: "/",
    name: "Discord Gemini Bot 管理ダッシュボード",
    short_name: "Bot管理",
    description: "Discord Gemini Bot のローカル／Tailscale 管理ダッシュボード",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#0b1120",
    theme_color: "#0b1120",
    categories: ["utilities", "productivity"],
    shortcuts: [
      {
        name: "概要・リソース監視",
        short_name: "監視",
        url: "/?tab=overview",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Web DJ ブース",
        short_name: "Web DJ",
        url: "/?tab=webdj",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "運用・メンテ・バックアップ",
        short_name: "運用",
        url: "/?tab=ops",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "スマートホーム・WOL",
        short_name: "WOL",
        url: "/?tab=smarthome",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  },
  null,
  2,
);

export const DASHBOARD_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1120"/>
      <stop offset="100%" stop-color="#172554"/>
    </linearGradient>
    <linearGradient id="star" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#60a5fa"/>
      <stop offset="50%" stop-color="#a78bfa"/>
      <stop offset="100%" stop-color="#f472b6"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <path d="M256 72 C264 168 296 200 392 208 C296 216 264 248 256 344 C248 248 216 216 120 208 C216 200 248 168 256 72 Z" fill="url(#star)"/>
  <rect x="112" y="384" width="48" height="56" rx="16" fill="#38bdf8" opacity="0.72"/>
  <rect x="184" y="352" width="48" height="88" rx="16" fill="#60a5fa"/>
  <rect x="256" y="368" width="48" height="72" rx="16" fill="#818cf8"/>
  <rect x="328" y="328" width="48" height="112" rx="16" fill="#34d399"/>
</svg>`;

export const DASHBOARD_SERVICE_WORKER_JS = `const SW_CACHE = "dashboard-pwa-v6";
const PRECACHE_URLS = ["/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SW_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SW_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.pathname.startsWith("/api/") ||
    url.searchParams.has("token") ||
    event.request.mode === "navigate"
  ) {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(SW_CACHE).then((c) => c.put(event.request, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(event.request)),
  );
});

self.addEventListener("push", (event) => {
  let data = { title: "Discord Gemini Bot", body: "新しい通知があります", url: "/", tag: "dashboard-push" };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        data = { ...data, ...parsed };
      }
    }
  } catch {
    try {
      if (event.data) data.body = event.data.text();
    } catch {}
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag,
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
`;

// Minimal zero-dependency RGBA PNG encoder for PWA 192x192 / 512x512 icons
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function inRoundedRect(
  px: number,
  py: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): boolean {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const cx = Math.max(x + r, Math.min(px, x + w - r));
  const cy = Math.max(y + r, Math.min(py, y + h - r));
  return Math.hypot(px - cx, py - cy) <= r;
}

function buildDashboardIconPng(size: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const bars: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    rgb: [number, number, number];
    alpha: number;
  }> = [
    {
      x: 0.21875,
      y: 0.75,
      w: 0.09375,
      h: 0.109375,
      rgb: [56, 189, 248],
      alpha: 0.72,
    },
    {
      x: 0.359375,
      y: 0.6875,
      w: 0.09375,
      h: 0.171875,
      rgb: [96, 165, 250],
      alpha: 1,
    },
    {
      x: 0.5,
      y: 0.71875,
      w: 0.09375,
      h: 0.140625,
      rgb: [129, 140, 248],
      alpha: 1,
    },
    {
      x: 0.640625,
      y: 0.640625,
      w: 0.09375,
      h: 0.21875,
      rgb: [52, 211, 153],
      alpha: 1,
    },
  ];

  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter type 0 (None)
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;

      // Diagonal dark gradient background (#0b1120 -> #172554)
      const bgT = (nx + ny) * 0.5;
      let r = lerp(11, 23, bgT);
      let g = lerp(17, 37, bgT);
      let b = lerp(32, 84, bgT);

      // 4-point Gemini sparkle centered at (0.5, 0.40625), radius 0.265625
      // Astroid-like superellipse: |dx/R|^0.55 + |dy/R|^0.55 <= 1
      const sdx = Math.abs(nx - 0.5) / 0.265625;
      const sdy = Math.abs(ny - 0.40625) / 0.265625;
      const starVal = sdx ** 0.52 + sdy ** 0.52;
      if (starVal <= 1.0) {
        const starT = Math.max(
          0,
          Math.min(1, (nx - 0.234 + (ny - 0.14)) / 1.06),
        );
        if (starT <= 0.5) {
          const u = starT * 2;
          r = lerp(96, 167, u);
          g = lerp(165, 139, u);
          b = lerp(250, 250, u);
        } else {
          const u = (starT - 0.5) * 2;
          r = lerp(167, 244, u);
          g = lerp(139, 114, u);
          b = lerp(250, 182, u);
        }
      }

      // Dashboard bar graph at bottom
      for (const bar of bars) {
        if (inRoundedRect(nx, ny, bar.x, bar.y, bar.w, bar.h, 0.03125)) {
          r = lerp(r, bar.rgb[0], bar.alpha);
          g = lerp(g, bar.rgb[1], bar.alpha);
          b = lerp(b, bar.rgb[2], bar.alpha);
          break;
        }
      }

      const idx = y * (size * 4 + 1) + 1 + x * 4;
      raw[idx] = Math.round(r);
      raw[idx + 1] = Math.round(g);
      raw[idx + 2] = Math.round(b);
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const iconPngCache = new Map<number, Buffer>();

export function getDashboardIconPng(size: 192 | 512): Buffer {
  let buf = iconPngCache.get(size);
  if (!buf) {
    buf = buildDashboardIconPng(size);
    iconPngCache.set(size, buf);
  }
  return buf;
}
