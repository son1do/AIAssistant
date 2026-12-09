import zlib from "node:zlib";

export const DASHBOARD_MANIFEST_JSON = JSON.stringify(
  {
    name: "Discord Gemini Bot 管理ダッシュボード",
    short_name: "Bot管理",
    description: "Discord Gemini Bot のローカル／Tailscale 管理ダッシュボード",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0f1117",
    theme_color: "#0f1117",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any maskable",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  },
  null,
  2,
);

export const DASHBOARD_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#0f1117"/>
  <rect x="40" y="40" width="432" height="432" rx="88" fill="#181c26" stroke="#58a6ff" stroke-width="14"/>
  <circle cx="256" cy="110" r="22" fill="#58a6ff"/>
  <rect x="248" y="128" width="16" height="42" rx="8" fill="#58a6ff"/>
  <rect x="128" y="170" width="256" height="200" rx="52" fill="#58a6ff"/>
  <circle cx="204" cy="256" r="28" fill="#0f1117"/>
  <circle cx="308" cy="256" r="28" fill="#0f1117"/>
  <circle cx="212" cy="248" r="9" fill="#e6edf3"/>
  <circle cx="316" cy="248" r="9" fill="#e6edf3"/>
  <rect x="196" y="312" width="120" height="22" rx="11" fill="#0f1117"/>
</svg>`;

export const DASHBOARD_SERVICE_WORKER_JS = `const SW_VERSION = "dashboard-pwa-v1";
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) {
    return;
  }
  event.respondWith(fetch(event.request));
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

function buildDashboardIconPng(size: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const setPixel = (x: number, y: number, r: number, g: number, b: number) => {
    const idx = y * (size * 4 + 1) + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = 255;
  };

  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter type 0 (None)
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      // Background (#0f1117)
      let r = 15;
      let g = 17;
      let b = 23;

      // Inner rounded panel (#181c26 with #58a6ff border)
      const inPanel = nx >= 0.08 && nx <= 0.92 && ny >= 0.08 && ny <= 0.92;
      const inBorder =
        inPanel && (nx <= 0.11 || nx >= 0.89 || ny <= 0.11 || ny >= 0.89);
      if (inBorder) {
        r = 88;
        g = 166;
        b = 255;
      } else if (inPanel) {
        r = 24;
        g = 28;
        b = 38;
      }

      // Antenna dot & stem (#58a6ff)
      const antDist = Math.hypot(nx - 0.5, ny - 0.215);
      const inStem = nx >= 0.484 && nx <= 0.516 && ny >= 0.24 && ny <= 0.34;
      if (antDist <= 0.045 || inStem) {
        r = 88;
        g = 166;
        b = 255;
      }

      // Robot head (#58a6ff)
      const inHead = nx >= 0.25 && nx <= 0.75 && ny >= 0.33 && ny <= 0.72;
      if (inHead) {
        r = 88;
        g = 166;
        b = 255;
        // Eyes (#0f1117 with #e6edf3 highlight)
        const leftEye = Math.hypot(nx - 0.4, ny - 0.5);
        const rightEye = Math.hypot(nx - 0.6, ny - 0.5);
        if (leftEye <= 0.055 || rightEye <= 0.055) {
          r = 15;
          g = 17;
          b = 23;
          const lh = Math.hypot(nx - 0.415, ny - 0.485);
          const rh = Math.hypot(nx - 0.615, ny - 0.485);
          if (lh <= 0.018 || rh <= 0.018) {
            r = 230;
            g = 237;
            b = 243;
          }
        }
        // Mouth (#0f1117)
        if (nx >= 0.38 && nx <= 0.62 && ny >= 0.61 && ny <= 0.655) {
          r = 15;
          g = 17;
          b = 23;
        }
      }

      setPixel(x, y, r, g, b);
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
