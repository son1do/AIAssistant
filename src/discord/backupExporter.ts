import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { AttachmentBuilder, type Client } from "discord.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { registerInterval } from "./schedulerRegistry.js";

export type RemoteBackupFrequency = "off" | "daily" | "weekly";

export interface RemoteBackupConfig {
  frequency: RemoteBackupFrequency;
  channelId: string | null;
  hourJst: number; // 0..23
  dayOfWeek: number; // 0(日)..6(土) weekly時
  lastSentKey?: string;
  lastSentAt?: number;
}

const DEFAULT_REMOTE_BACKUP: RemoteBackupConfig = {
  frequency: "off",
  channelId: null,
  hourJst: 4,
  dayOfWeek: 1, // 月曜
};

let cachedCfg: RemoteBackupConfig | null = null;
let cachedCfgPath = "";

function getRemoteBackupConfigPath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "remote-backup.json");
}

export function getRemoteBackupConfig(): RemoteBackupConfig {
  const fp = getRemoteBackupConfigPath();
  if (cachedCfg && cachedCfgPath === fp) return { ...cachedCfg };
  cachedCfgPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(
        fs.readFileSync(fp, "utf8"),
      ) as Partial<RemoteBackupConfig>;
      cachedCfg = {
        ...DEFAULT_REMOTE_BACKUP,
        ...parsed,
        hourJst: Math.max(0, Math.min(23, Number(parsed.hourJst ?? 4))),
        dayOfWeek: Math.max(0, Math.min(6, Number(parsed.dayOfWeek ?? 1))),
      };
      return { ...cachedCfg };
    }
  } catch {
    // ignore
  }
  cachedCfg = { ...DEFAULT_REMOTE_BACKUP };
  return { ...cachedCfg };
}

export function updateRemoteBackupConfig(
  patch: Partial<RemoteBackupConfig>,
): RemoteBackupConfig {
  const cur = getRemoteBackupConfig();
  const freq =
    patch.frequency === "daily" ||
    patch.frequency === "weekly" ||
    patch.frequency === "off"
      ? patch.frequency
      : cur.frequency;
  const next: RemoteBackupConfig = {
    frequency: freq,
    channelId:
      patch.channelId === undefined
        ? cur.channelId
        : patch.channelId?.trim() || null,
    hourJst:
      typeof patch.hourJst === "number" && Number.isFinite(patch.hourJst)
        ? Math.max(0, Math.min(23, Math.round(patch.hourJst)))
        : cur.hourJst,
    dayOfWeek:
      typeof patch.dayOfWeek === "number" && Number.isFinite(patch.dayOfWeek)
        ? Math.max(0, Math.min(6, Math.round(patch.dayOfWeek)))
        : cur.dayOfWeek,
    lastSentKey: patch.lastSentKey ?? cur.lastSentKey,
    lastSentAt: patch.lastSentAt ?? cur.lastSentAt,
  };
  const fp = getRemoteBackupConfigPath();
  cachedCfgPath = fp;
  cachedCfg = next;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), "utf8");
  } catch {
    // ignore
  }
  return { ...next };
}

// --- Zero-dependency standard ZIP (Deflate) builder ---
const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(
  files: Array<{ name: string; data: Buffer }>,
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, "utf8");
    const uncompressed = f.data;
    const compressed = zlib.deflateRawSync(uncompressed, { level: 6 });
    const crc = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // Deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length
    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // Deflate
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

export function createBackupZipArchive(): {
  fileName: string;
  buffer: Buffer;
  sizeKb: number;
} {
  const files: Array<{ name: string; data: Buffer }> = [];
  if (fs.existsSync(STATE_FILE_PATH)) {
    files.push({
      name: "state.json",
      data: fs.readFileSync(STATE_FILE_PATH),
    });
  } else {
    files.push({
      name: "state.json",
      data: Buffer.from("{}", "utf8"),
    });
  }
  const sqlitePath = path.join(path.dirname(STATE_FILE_PATH), "state.db");
  if (fs.existsSync(sqlitePath)) {
    files.push({
      name: "state.db",
      data: fs.readFileSync(sqlitePath),
    });
  }
  files.push({
    name: "backup-meta.json",
    data: Buffer.from(
      JSON.stringify(
        {
          createdAt: new Date().toISOString(),
          nodeVersion: process.version,
          includedFiles: files.map((f) => f.name),
        },
        null,
        2,
      ),
      "utf8",
    ),
  });

  const now = new Date();
  const stamp = now.toISOString().replace(/[:T]/g, "-").slice(0, 16);
  const buffer = buildZipBuffer(files);
  return {
    fileName: `aiassistant-backup-${stamp}.zip`,
    buffer,
    sizeKb: Math.max(1, Math.round((buffer.length / 1024) * 10) / 10),
  };
}

export async function sendBackupZipToChannel(
  client: Client,
  channelId: string,
  reason = "定期バックアップ",
): Promise<{ fileName: string; sizeKb: number }> {
  const ch = await client.channels.fetch(channelId);
  if (!ch || !ch.isTextBased() || !("send" in ch)) {
    throw new Error("送信可能なテキストチャンネルが見つかりません");
  }
  const archive = createBackupZipArchive();
  const attachment = new AttachmentBuilder(archive.buffer, {
    name: archive.fileName,
  });
  await ch.send({
    content: `📦 **${reason}** を保管しました（\`${archive.fileName}\` / ${archive.sizeKb} KB）`,
    files: [attachment],
  });
  return { fileName: archive.fileName, sizeKb: archive.sizeKb };
}

export function isRemoteBackupDue(
  cfg: RemoteBackupConfig,
  now = new Date(),
): { due: boolean; key: string } {
  if (cfg.frequency === "off" || !cfg.channelId) {
    return { due: false, key: "" };
  }
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const hour = jst.getUTCHours();
  const dow = jst.getUTCDay();
  const dateKey = `${jst.getUTCFullYear()}-${String(jst.getUTCMonth() + 1).padStart(2, "0")}-${String(jst.getUTCDate()).padStart(2, "0")}`;

  if (hour < cfg.hourJst) return { due: false, key: dateKey };
  if (cfg.frequency === "weekly" && dow !== cfg.dayOfWeek) {
    return { due: false, key: dateKey };
  }
  if (cfg.lastSentKey === dateKey) return { due: false, key: dateKey };
  return { due: true, key: dateKey };
}

export function startRemoteBackupScheduler(client: Client): void {
  registerInterval("remote-backup", 30 * 60 * 1000, async () => {
    const cfg = getRemoteBackupConfig();
    const check = isRemoteBackupDue(cfg);
    if (!check.due || !cfg.channelId) return;
    try {
      await sendBackupZipToChannel(
        client,
        cfg.channelId,
        cfg.frequency === "weekly" ? "週次自動バックアップ" : "日次自動バックアップ",
      );
      updateRemoteBackupConfig({
        lastSentKey: check.key,
        lastSentAt: Date.now(),
      });
    } catch (error) {
      console.error("[RemoteBackup] 外部バックアップ送信エラー:", error);
    }
  });
}

export function resetRemoteBackupForTests(): void {
  cachedCfg = null;
  cachedCfgPath = "";
}
