import { type ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { STATE_FILE_PATH } from "../state/persistence.js";

export type GameServerKind = "minecraft" | "generic";

export interface GameServerEntry {
  id: string;
  name: string;
  kind: GameServerKind;
  workDir: string;
  startCommand: string;
  stopCommand?: string;
  host: string;
  port: number;
  rconPort?: number;
  rconPassword?: string;
  createdAt: number;
}

export interface GameServerLiveStatus {
  online: boolean;
  latencyMs: number | null;
  playersOnline: number | null;
  playersMax: number | null;
  version: string | null;
  motd: string | null;
  checkedAt: number;
  error?: string;
}

export interface GameServerPublicView {
  id: string;
  name: string;
  kind: GameServerKind;
  workDir: string;
  startCommand: string;
  stopCommand?: string;
  host: string;
  port: number;
  rconPort?: number;
  rconPasswordConfigured: boolean;
  createdAt: number;
  managedRunning: boolean;
  pid: number | null;
  liveStatus: GameServerLiveStatus | null;
  recentLogs: string[];
}

const MAX_LOG_LINES = 60;
let cachedServers: GameServerEntry[] | null = null;
let cachedPath = "";
const managedProcs = new Map<string, ChildProcess>();
const serverLogs = new Map<string, string[]>();
const lastLiveStatus = new Map<string, GameServerLiveStatus>();

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "game-servers.json");
}

function loadServers(): GameServerEntry[] {
  const fp = getStorePath();
  if (cachedServers && cachedPath === fp) return cachedServers;
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as unknown;
      if (Array.isArray(parsed)) {
        cachedServers = parsed as GameServerEntry[];
        return cachedServers;
      }
    }
  } catch {
    // ignore
  }
  cachedServers = [];
  return cachedServers;
}

function saveServers(list: GameServerEntry[]): void {
  const fp = getStorePath();
  cachedPath = fp;
  cachedServers = list;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(list, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
}

function pushLog(id: string, line: string): void {
  const clean = line.trim();
  if (!clean) return;
  const arr = serverLogs.get(id) ?? [];
  arr.push(`[${new Date().toLocaleTimeString()}] ${clean.slice(0, 240)}`);
  if (arr.length > MAX_LOG_LINES) {
    arr.splice(0, arr.length - MAX_LOG_LINES);
  }
  serverLogs.set(id, arr);
}

export function listGameServers(): GameServerEntry[] {
  return loadServers().map((s) => ({ ...s }));
}

export function getGameServerById(id: string): GameServerEntry | null {
  const found = loadServers().find((s) => s.id === id);
  return found ? { ...found } : null;
}

export function addGameServer(input: {
  name: string;
  kind?: GameServerKind;
  workDir: string;
  startCommand: string;
  stopCommand?: string;
  host?: string;
  port?: number;
  rconPort?: number;
  rconPassword?: string;
}): GameServerEntry {
  const name = input.name.trim();
  const workDir = input.workDir.trim();
  const startCommand = input.startCommand.trim();
  if (!name || !workDir || !startCommand) {
    throw new Error("サーバー名・作業フォルダ・起動コマンドは必須です");
  }
  const kind: GameServerKind =
    input.kind === "generic" ? "generic" : "minecraft";
  const port = Math.max(1, Math.min(65535, Math.round(input.port ?? 25565)));
  const rconPort =
    typeof input.rconPort === "number" &&
    Number.isFinite(input.rconPort) &&
    input.rconPort > 0
      ? Math.max(1, Math.min(65535, Math.round(input.rconPort)))
      : undefined;

  const entry: GameServerEntry = {
    id: `gs-${crypto.randomBytes(4).toString("hex")}`,
    name: name.slice(0, 60),
    kind,
    workDir,
    startCommand,
    ...(input.stopCommand?.trim() ? { stopCommand: input.stopCommand.trim() } : {}),
    host: input.host?.trim() || "127.0.0.1",
    port,
    ...(rconPort ? { rconPort } : {}),
    ...(input.rconPassword?.trim() ? { rconPassword: input.rconPassword.trim() } : {}),
    createdAt: Date.now(),
  };
  saveServers([...loadServers(), entry]);
  return { ...entry };
}

export function removeGameServer(id: string): boolean {
  const list = loadServers();
  const next = list.filter((s) => s.id !== id);
  if (next.length === list.length) return false;
  saveServers(next);
  serverLogs.delete(id);
  lastLiveStatus.delete(id);
  return true;
}

// --- VarInt helpers for Minecraft Server List Ping (SLP) ---
function encodeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function decodeVarInt(
  buf: Buffer,
  offset: number,
): { value: number; bytesRead: number } | null {
  let numRead = 0;
  let result = 0;
  while (offset + numRead < buf.length && numRead < 5) {
    const read = buf[offset + numRead];
    result |= (read & 0x7f) << (7 * numRead);
    numRead += 1;
    if ((read & 0x80) === 0) {
      return { value: result, bytesRead: numRead };
    }
  }
  return null;
}

export function queryMinecraftStatus(
  host: string,
  port: number,
  timeoutMs = 4000,
): Promise<GameServerLiveStatus> {
  const startedAt = Date.now();
  return new Promise<GameServerLiveStatus>((resolve) => {
    let settled = false;
    let recv = Buffer.alloc(0);
    const sock = net.createConnection({ host, port });

    const done = (status: GameServerLiveStatus) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve(status);
    };

    sock.setTimeout(timeoutMs);
    sock.once("timeout", () =>
      done({
        online: false,
        latencyMs: null,
        playersOnline: null,
        playersMax: null,
        version: null,
        motd: null,
        checkedAt: Date.now(),
        error: "接続タイムアウト",
      }),
    );
    sock.once("error", (err) =>
      done({
        online: false,
        latencyMs: null,
        playersOnline: null,
        playersMax: null,
        version: null,
        motd: null,
        checkedAt: Date.now(),
        error: err.message,
      }),
    );

    sock.once("connect", () => {
      const hostBuf = Buffer.from(host, "utf8");
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(port, 0);
      const handshakeBody = Buffer.concat([
        encodeVarInt(0x00), // Packet ID: Handshake
        encodeVarInt(765), // Protocol version
        encodeVarInt(hostBuf.length),
        hostBuf,
        portBuf,
        encodeVarInt(1), // Next state: Status
      ]);
      const handshakePacket = Buffer.concat([
        encodeVarInt(handshakeBody.length),
        handshakeBody,
      ]);
      const statusRequest = Buffer.from([0x01, 0x00]);
      sock.write(Buffer.concat([handshakePacket, statusRequest]));
    });

    sock.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      recv = Buffer.concat([recv, buf]);
      const pktLen = decodeVarInt(recv, 0);
      if (!pktLen) return;
      const totalNeeded = pktLen.bytesRead + pktLen.value;
      if (recv.length < totalNeeded) return;

      const pktId = decodeVarInt(recv, pktLen.bytesRead);
      if (!pktId || pktId.value !== 0x00) return;
      const jsonLen = decodeVarInt(recv, pktLen.bytesRead + pktId.bytesRead);
      if (!jsonLen) return;
      const jsonStart = pktLen.bytesRead + pktId.bytesRead + jsonLen.bytesRead;
      const jsonStr = recv
        .subarray(jsonStart, jsonStart + jsonLen.value)
        .toString("utf8");
      try {
        const parsed = JSON.parse(jsonStr) as {
          version?: { name?: string };
          players?: { online?: number; max?: number };
          description?: string | { text?: string };
        };
        const motd =
          typeof parsed.description === "string"
            ? parsed.description
            : parsed.description?.text || null;
        done({
          online: true,
          latencyMs: Date.now() - startedAt,
          playersOnline:
            typeof parsed.players?.online === "number"
              ? parsed.players.online
              : null,
          playersMax:
            typeof parsed.players?.max === "number" ? parsed.players.max : null,
          version: parsed.version?.name || null,
          motd,
          checkedAt: Date.now(),
        });
      } catch {
        done({
          online: true,
          latencyMs: Date.now() - startedAt,
          playersOnline: null,
          playersMax: null,
          version: null,
          motd: null,
          checkedAt: Date.now(),
        });
      }
    });
  });
}

function queryTcpAlive(
  host: string,
  port: number,
  timeoutMs = 4000,
): Promise<GameServerLiveStatus> {
  const startedAt = Date.now();
  return new Promise<GameServerLiveStatus>((resolve) => {
    let settled = false;
    const sock = net.createConnection({ host, port });
    const done = (online: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve({
        online,
        latencyMs: online ? Date.now() - startedAt : null,
        playersOnline: null,
        playersMax: null,
        version: null,
        motd: null,
        checkedAt: Date.now(),
        ...(error ? { error } : {}),
      });
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => done(true));
    sock.once("timeout", () => done(false, "接続タイムアウト"));
    sock.once("error", (err) => done(false, err.message));
  });
}

// --- Zero-dependency Source RCON protocol ---
function buildRconPacket(id: number, type: number, body: string): Buffer {
  const bodyBuf = Buffer.from(body, "utf8");
  const packetLen = 4 + 4 + bodyBuf.length + 2;
  const buf = Buffer.alloc(4 + packetLen);
  buf.writeInt32LE(packetLen, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  bodyBuf.copy(buf, 12);
  buf[12 + bodyBuf.length] = 0;
  buf[13 + bodyBuf.length] = 0;
  return buf;
}

export function sendRconCommand(
  host: string,
  port: number,
  password: string,
  command: string,
  timeoutMs = 5000,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let recv = Buffer.alloc(0);
    let authed = false;
    const authId = 1001;
    const cmdId = 1002;
    const sock = net.createConnection({ host, port });

    const finish = (err: Error | null, res?: string) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      if (err) reject(err);
      else resolve(res ?? "");
    };

    sock.setTimeout(timeoutMs);
    sock.once("timeout", () => finish(new Error("RCON 接続タイムアウト")));
    sock.once("error", (err) => finish(err));

    sock.once("connect", () => {
      sock.write(buildRconPacket(authId, 3, password));
    });

    sock.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      recv = Buffer.concat([recv, buf]);
      while (recv.length >= 4) {
        const len = recv.readInt32LE(0);
        if (len < 10 || len > 1024 * 1024) {
          finish(new Error("不正な RCON パケットを受信しました"));
          return;
        }
        if (recv.length < 4 + len) return;
        const reqId = recv.readInt32LE(4);
        const type = recv.readInt32LE(8);
        const body = recv
          .subarray(12, 4 + len - 2)
          .toString("utf8")
          .replace(/\0+$/, "");
        recv = recv.subarray(4 + len);

        if (!authed) {
          if (type === 2 && reqId === -1) {
            finish(new Error("RCON 認証に失敗しました（パスワード不一致）"));
            return;
          }
          if (type === 2 && reqId === authId) {
            authed = true;
            sock.write(buildRconPacket(cmdId, 2, command));
          }
        } else if (reqId === cmdId) {
          finish(null, body.trim());
          return;
        }
      }
    });
  });
}

export async function refreshGameServerStatus(
  id: string,
): Promise<GameServerLiveStatus | null> {
  const srv = getGameServerById(id);
  if (!srv) return null;
  const status =
    srv.kind === "minecraft"
      ? await queryMinecraftStatus(srv.host, srv.port)
      : await queryTcpAlive(srv.host, srv.port);
  lastLiveStatus.set(id, status);
  return status;
}

export function startGameServer(id: string): { pid: number | null; message: string } {
  const srv = getGameServerById(id);
  if (!srv) throw new Error("ゲームサーバーが見つかりません");
  const existing = managedProcs.get(id);
  if (existing && existing.exitCode === null && !existing.killed) {
    return {
      pid: existing.pid ?? null,
      message: `「${srv.name}」はすでに起動中です (PID: ${existing.pid ?? "-"})`,
    };
  }
  if (!fs.existsSync(srv.workDir)) {
    throw new Error(`作業フォルダが存在しません: ${srv.workDir}`);
  }
  const child = spawn(srv.startCommand, {
    cwd: srv.workDir,
    shell: true,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  managedProcs.set(id, child);
  pushLog(id, `起動開始: ${srv.startCommand} (PID: ${child.pid ?? "-"})`);

  child.stdout?.on("data", (d) => {
    for (const line of String(d).split(/\r?\n/)) pushLog(id, line);
  });
  child.stderr?.on("data", (d) => {
    for (const line of String(d).split(/\r?\n/)) pushLog(id, `[ERR] ${line}`);
  });
  child.once("exit", (code) => {
    pushLog(id, `プロセス終了 (exit code: ${code ?? "null"})`);
    if (managedProcs.get(id) === child) {
      managedProcs.delete(id);
    }
  });

  return {
    pid: child.pid ?? null,
    message: `「${srv.name}」の起動を開始しました (PID: ${child.pid ?? "-"})`,
  };
}

export async function stopGameServer(id: string): Promise<{ message: string }> {
  const srv = getGameServerById(id);
  if (!srv) throw new Error("ゲームサーバーが見つかりません");

  if (srv.rconPort && srv.rconPassword) {
    try {
      const stopCmd = srv.stopCommand || "stop";
      const res = await sendRconCommand(
        srv.host,
        srv.rconPort,
        srv.rconPassword,
        stopCmd,
      );
      pushLog(id, `RCON 停止送信 (${stopCmd}): ${res || "OK"}`);
      return {
        message: `RCON 経由で停止コマンド「${stopCmd}」を送信しました${res ? `: ${res}` : ""}`,
      };
    } catch {
      // fallback to managed stdin/kill
    }
  }

  const proc = managedProcs.get(id);
  if (!proc || proc.exitCode !== null) {
    return { message: `「${srv.name}」の管理中プロセスは稼働していません` };
  }
  try {
    proc.stdin?.write(`${srv.stopCommand || "stop"}\n`);
    pushLog(id, `stdin へ停止コマンド送信 (${srv.stopCommand || "stop"})`);
  } catch {
    // ignore
  }
  setTimeout(() => {
    if (proc.exitCode === null && !proc.killed) {
      proc.kill("SIGTERM");
    }
  }, 5000);
  return { message: `「${srv.name}」へ停止シグナルを送信しました` };
}

export async function sendGameServerCommand(
  id: string,
  command: string,
): Promise<{ output: string }> {
  const srv = getGameServerById(id);
  if (!srv) throw new Error("ゲームサーバーが見つかりません");
  const cmd = command.trim();
  if (!cmd) throw new Error("コマンドを入力してください");

  if (srv.rconPort && srv.rconPassword) {
    const out = await sendRconCommand(
      srv.host,
      srv.rconPort,
      srv.rconPassword,
      cmd,
    );
    pushLog(id, `RCON > ${cmd} => ${out || "(応答なし)"}`);
    return { output: out || "(応答なし)" };
  }

  const proc = managedProcs.get(id);
  if (proc && proc.exitCode === null && proc.stdin) {
    proc.stdin.write(`${cmd}\n`);
    pushLog(id, `STDIN > ${cmd}`);
    return { output: "コンソール stdin へ送信しました" };
  }

  throw new Error(
    "RCON が未設定かつ Bot 管理下の起動中プロセスが見つかりません",
  );
}

export function getGameServerSnapshot(): { servers: GameServerPublicView[] } {
  const servers = loadServers().map((s) => {
    const proc = managedProcs.get(s.id);
    const managedRunning = Boolean(
      proc && proc.exitCode === null && !proc.killed,
    );
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      workDir: s.workDir,
      startCommand: s.startCommand,
      ...(s.stopCommand ? { stopCommand: s.stopCommand } : {}),
      host: s.host,
      port: s.port,
      ...(s.rconPort ? { rconPort: s.rconPort } : {}),
      rconPasswordConfigured: Boolean(s.rconPassword),
      createdAt: s.createdAt,
      managedRunning,
      pid: managedRunning ? (proc?.pid ?? null) : null,
      liveStatus: lastLiveStatus.get(s.id) ?? null,
      recentLogs: (serverLogs.get(s.id) ?? []).slice(-20),
    };
  });
  return { servers };
}

export function resetGameServersForTests(): void {
  cachedServers = null;
  cachedPath = "";
  managedProcs.clear();
  serverLogs.clear();
  lastLiveStatus.clear();
}
