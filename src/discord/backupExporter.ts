import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { AttachmentBuilder, type Client } from "discord.js";
import { STATE_BACKUP_DIR, STATE_FILE_PATH } from "../state/persistence.js";
import { dispatchAdminAnomalyAlert } from "./anomalyNotifier.js";
import { registerInterval } from "./schedulerRegistry.js";

export type RemoteBackupFrequency =
  | "off"
  | "daily"
  | "weekly"
  | "monthly"
  | "semiannual"
  | "yearly";

export interface RemoteBackupConfig {
  frequency: RemoteBackupFrequency;
  channelId: string | null;
  hourJst: number; // 0..23
  dayOfWeek: number; // 0(日)..6(土) weekly時
  dayOfMonth?: number; // 1..28 monthly/semiannual/yearly時
  monthOfYear?: number; // 1..12 semiannual(基準月)/yearly時
  lastSentKey?: string;
  lastSentAt?: number;
}

const DEFAULT_REMOTE_BACKUP: RemoteBackupConfig = {
  frequency: "off",
  channelId: null,
  hourJst: 4,
  dayOfWeek: 1, // 月曜
  dayOfMonth: 1, // 毎月1日
  monthOfYear: 1, // 1月 (半年時は1月・7月)
};

const VALID_REMOTE_BACKUP_FREQUENCIES: ReadonlySet<string> = new Set([
  "off",
  "daily",
  "weekly",
  "monthly",
  "semiannual",
  "yearly",
]);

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
        frequency: VALID_REMOTE_BACKUP_FREQUENCIES.has(parsed.frequency ?? "")
          ? (parsed.frequency as RemoteBackupFrequency)
          : DEFAULT_REMOTE_BACKUP.frequency,
        hourJst: Math.max(0, Math.min(23, Number(parsed.hourJst ?? 4))),
        dayOfWeek: Math.max(0, Math.min(6, Number(parsed.dayOfWeek ?? 1))),
        dayOfMonth: Math.max(1, Math.min(28, Number(parsed.dayOfMonth ?? 1))),
        monthOfYear: Math.max(
          1,
          Math.min(12, Number(parsed.monthOfYear ?? 1)),
        ),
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
  const freq: RemoteBackupFrequency = VALID_REMOTE_BACKUP_FREQUENCIES.has(
    patch.frequency ?? "",
  )
    ? (patch.frequency as RemoteBackupFrequency)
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
    dayOfMonth:
      typeof patch.dayOfMonth === "number" && Number.isFinite(patch.dayOfMonth)
        ? Math.max(1, Math.min(28, Math.round(patch.dayOfMonth)))
        : (cur.dayOfMonth ?? 1),
    monthOfYear:
      typeof patch.monthOfYear === "number" &&
      Number.isFinite(patch.monthOfYear)
        ? Math.max(1, Math.min(12, Math.round(patch.monthOfYear)))
        : (cur.monthOfYear ?? 1),
    lastSentKey: patch.lastSentKey ?? cur.lastSentKey,
    lastSentAt: patch.lastSentAt ?? cur.lastSentAt,
  };
  const fp = getRemoteBackupConfigPath();
  cachedCfgPath = fp;
  cachedCfg = next;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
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

export interface BackupVerificationResult {
  ok: boolean;
  checkedAt: number;
  sizeKb: number;
  entryCount: number;
  entries: string[];
  stateSectionCount: number;
  stateSizeKb: number;
  hasSqlite: boolean;
  sqliteValid: boolean | null;
  latestLocalBackup: {
    fileName: string;
    ok: boolean;
    error?: string;
  } | null;
  errors: string[];
  warnings: string[];
}

let lastHealthCheck: BackupVerificationResult | null = null;

export function extractZipBuffer(
  buf: Buffer,
): Array<{ name: string; data: Buffer; crcOk: boolean }> {
  const entries: Array<{ name: string; data: Buffer; crcOk: boolean }> = [];
  let offset = 0;
  while (offset + 30 <= buf.length) {
    const sig = buf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = buf.readUInt16LE(offset + 8);
    const expectedCrc = buf.readUInt32LE(offset + 14);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) {
      throw new Error("ZIP エントリが途中で切れています");
    }
    const name = buf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const raw = buf.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === 0) {
      data = Buffer.from(raw);
    } else if (method === 8) {
      data = zlib.inflateRawSync(raw);
    } else {
      throw new Error(`未対応の ZIP 圧縮方式です (method=${method})`);
    }
    const actualCrc = crc32(data);
    entries.push({ name, data, crcOk: actualCrc === expectedCrc });
    offset = dataEnd;
  }
  const hasEocd = buf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (!hasEocd) {
    throw new Error("ZIP End of Central Directory (EOCD) が見つかりません");
  }
  return entries;
}

export function verifyBackupZipBuffer(
  buf: Buffer,
  options?: { checkLocalBackups?: boolean },
): BackupVerificationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let entries: Array<{ name: string; data: Buffer; crcOk: boolean }> = [];
  try {
    entries = extractZipBuffer(buf);
  } catch (err) {
    errors.push(
      `ZIP 解凍失敗: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  for (const e of entries) {
    if (!e.crcOk) {
      errors.push(`CRC32 不一致: ${e.name}`);
    }
  }

  const stateEntry = entries.find((e) => e.name === "state.json");
  let stateSectionCount = 0;
  let stateSizeKb = 0;
  if (!stateEntry) {
    errors.push("state.json がアーカイブ内に存在しません");
  } else {
    stateSizeKb = Math.round((stateEntry.data.length / 1024) * 10) / 10;
    try {
      const parsed = JSON.parse(stateEntry.data.toString("utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        errors.push("state.json のルートが JSON オブジェクトではありません");
      } else {
        stateSectionCount = Object.keys(parsed as Record<string, unknown>).length;
      }
    } catch (err) {
      errors.push(
        `state.json JSON パースエラー: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const metaEntry = entries.find((e) => e.name === "backup-meta.json");
  if (!metaEntry) {
    warnings.push("backup-meta.json が含まれていません");
  } else {
    try {
      JSON.parse(metaEntry.data.toString("utf8"));
    } catch {
      errors.push("backup-meta.json の JSON が破損しています");
    }
  }

  const sqliteEntry = entries.find((e) => e.name === "state.db");
  let sqliteValid: boolean | null = null;
  if (sqliteEntry) {
    const header = sqliteEntry.data.subarray(0, 16).toString("utf8");
    sqliteValid = header === "SQLite format 3\0";
    if (!sqliteValid) {
      errors.push("state.db の SQLite ヘッダが不正です");
    }
  }

  let latestLocalBackup: BackupVerificationResult["latestLocalBackup"] = null;
  if (options?.checkLocalBackups && fs.existsSync(STATE_BACKUP_DIR)) {
    try {
      const files = fs
        .readdirSync(STATE_BACKUP_DIR)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .reverse();
      if (files.length > 0) {
        const latest = files[0];
        try {
          const parsed = JSON.parse(
            fs.readFileSync(path.join(STATE_BACKUP_DIR, latest), "utf8"),
          ) as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            latestLocalBackup = {
              fileName: latest,
              ok: false,
              error: "ルートが JSON オブジェクトではありません",
            };
            errors.push(`ローカルバックアップ異常 (${latest})`);
          } else {
            latestLocalBackup = { fileName: latest, ok: true };
          }
        } catch (err) {
          latestLocalBackup = {
            fileName: latest,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          };
          errors.push(`ローカルバックアップ JSON 破損 (${latest})`);
        }
      }
    } catch {
      // ignore directory errors
    }
  }

  return {
    ok: errors.length === 0,
    checkedAt: Date.now(),
    sizeKb: Math.max(1, Math.round((buf.length / 1024) * 10) / 10),
    entryCount: entries.length,
    entries: entries.map((e) => e.name),
    stateSectionCount,
    stateSizeKb,
    hasSqlite: Boolean(sqliteEntry),
    sqliteValid,
    latestLocalBackup,
    errors,
    warnings,
  };
}

export function runBackupHealthCheck(): BackupVerificationResult {
  const archive = createBackupZipArchive();
  const result = verifyBackupZipBuffer(archive.buffer, {
    checkLocalBackups: true,
  });
  lastHealthCheck = result;
  return result;
}

export function getLastBackupHealthCheck(): BackupVerificationResult | null {
  return lastHealthCheck ? { ...lastHealthCheck } : null;
}

export async function sendBackupZipToChannel(
  client: Client,
  channelId: string,
  reason = "定期バックアップ",
): Promise<{ fileName: string; sizeKb: number; verified: boolean }> {
  const ch = await client.channels.fetch(channelId);
  if (!ch?.isTextBased() || !("send" in ch)) {
    throw new Error("送信可能なテキストチャンネルが見つかりません");
  }
  const archive = createBackupZipArchive();
  const check = verifyBackupZipBuffer(archive.buffer);
  lastHealthCheck = check;
  if (!check.ok) {
    throw new Error(
      `バックアップ ZIP 整合性検証に失敗しました: ${check.errors.join(" / ")}`,
    );
  }
  const attachment = new AttachmentBuilder(archive.buffer, {
    name: archive.fileName,
  });
  await ch.send({
    content: `📦 **${reason}** を保管しました（\`${archive.fileName}\` / ${archive.sizeKb} KB / ✅ リストア検証OK・${check.stateSectionCount}セクション）`,
    files: [attachment],
  });
  return { fileName: archive.fileName, sizeKb: archive.sizeKb, verified: true };
}

export function isRemoteBackupDue(
  cfg: RemoteBackupConfig,
  now = new Date(),
): { due: boolean; key: string } {
  if (cfg.frequency === "off" || !cfg.channelId) {
    return { due: false, key: "" };
  }
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();
  const hour = jst.getUTCHours();
  const dow = jst.getUTCDay();
  const dateKey = `${jst.getUTCFullYear()}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  if (hour < cfg.hourJst) return { due: false, key: dateKey };
  if (cfg.frequency === "weekly" && dow !== cfg.dayOfWeek) {
    return { due: false, key: dateKey };
  }
  const targetDay = Math.max(1, Math.min(28, Math.round(cfg.dayOfMonth ?? 1)));
  const targetMonth = Math.max(
    1,
    Math.min(12, Math.round(cfg.monthOfYear ?? 1)),
  );
  if (cfg.frequency === "monthly" && day !== targetDay) {
    return { due: false, key: dateKey };
  }
  if (cfg.frequency === "semiannual") {
    const secondMonth = ((targetMonth - 1 + 6) % 12) + 1;
    if ((month !== targetMonth && month !== secondMonth) || day !== targetDay) {
      return { due: false, key: dateKey };
    }
  }
  if (cfg.frequency === "yearly" && (month !== targetMonth || day !== targetDay)) {
    return { due: false, key: dateKey };
  }
  if (cfg.lastSentKey === dateKey) return { due: false, key: dateKey };
  return { due: true, key: dateKey };
}

const REMOTE_BACKUP_REASON_LABELS: Record<
  Exclude<RemoteBackupFrequency, "off">,
  string
> = {
  daily: "日次自動バックアップ",
  weekly: "週次自動バックアップ",
  monthly: "月次自動バックアップ",
  semiannual: "半年定期自動バックアップ",
  yearly: "年次自動バックアップ",
};

export function startRemoteBackupScheduler(client: Client): void {
  registerInterval("remote-backup", 30 * 60 * 1000, async () => {
    const cfg = getRemoteBackupConfig();
    const check = isRemoteBackupDue(cfg);
    if (!check.due || !cfg.channelId || cfg.frequency === "off") return;
    try {
      await sendBackupZipToChannel(
        client,
        cfg.channelId,
        REMOTE_BACKUP_REASON_LABELS[cfg.frequency],
      );
      updateRemoteBackupConfig({
        lastSentKey: check.key,
        lastSentAt: Date.now(),
      });
    } catch (error) {
      console.error("[RemoteBackup] 外部バックアップ送信エラー:", error);
    }
  });

  // 24時間ごとにバックアップ自動リストア検証（ヘルスチェック）を実行
  registerInterval("backup-health-check", 24 * 60 * 60 * 1000, async () => {
    const result = runBackupHealthCheck();
    if (!result.ok) {
      console.error(
        "[BackupHealth] バックアップ整合性異常を検知:",
        result.errors.join(" / "),
      );
      await dispatchAdminAnomalyAlert(client, {
        kind: "error_spike",
        title: "🧪 バックアップ自動リストア検証エラー",
        description:
          "定期ヘルスチェックでバックアップの破損・整合性異常を検知しました。\n" +
          result.errors.map((e) => `• ${e}`).join("\n"),
        color: 0xef4444,
        includeLogs: false,
      });
    }
  });
}

export function resetRemoteBackupForTests(): void {
  cachedCfg = null;
  cachedCfgPath = "";
  lastHealthCheck = null;
}
