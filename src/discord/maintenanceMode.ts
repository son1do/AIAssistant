import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { STATE_FILE_PATH } from "../state/persistence.js";

export interface MaintenanceModeState {
  enabled: boolean;
  message: string;
  allowAdmins: boolean;
  updatedAt: number | null;
}

const DEFAULT_STATE: MaintenanceModeState = {
  enabled: false,
  message:
    "🚧 現在 Bot のメンテナンスを実施しています。完了までしばらくお待ちください。",
  allowAdmins: true,
  updatedAt: null,
};

let cachedState: MaintenanceModeState | null = null;
let cachedPath = "";

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "maintenance-mode.json");
}

export function getMaintenanceModeState(): MaintenanceModeState {
  const fp = getStorePath();
  if (cachedState && cachedPath === fp) return { ...cachedState };
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(
        fs.readFileSync(fp, "utf8"),
      ) as Partial<MaintenanceModeState>;
      cachedState = {
        ...DEFAULT_STATE,
        ...parsed,
        enabled: Boolean(parsed.enabled),
        allowAdmins:
          typeof parsed.allowAdmins === "boolean" ? parsed.allowAdmins : true,
        message: parsed.message?.trim() || DEFAULT_STATE.message,
      };
      return { ...cachedState };
    }
  } catch {
    // ignore corrupt file
  }
  cachedState = { ...DEFAULT_STATE };
  return { ...cachedState };
}

export function setMaintenanceModeState(
  patch: Partial<Omit<MaintenanceModeState, "updatedAt">>,
): MaintenanceModeState {
  const cur = getMaintenanceModeState();
  const next: MaintenanceModeState = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    message:
      typeof patch.message === "string" && patch.message.trim()
        ? patch.message.trim().slice(0, 400)
        : cur.message,
    allowAdmins:
      typeof patch.allowAdmins === "boolean"
        ? patch.allowAdmins
        : cur.allowAdmins,
    updatedAt: Date.now(),
  };
  const fp = getStorePath();
  cachedPath = fp;
  cachedState = next;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore disk errors
  }
  return { ...next };
}

export function checkMaintenanceModeBlock(input: {
  userId: string;
  isAdmin: boolean;
  commandName: string;
}): { blocked: boolean; message: string } {
  const st = getMaintenanceModeState();
  if (!st.enabled) return { blocked: false, message: "" };
  if (input.commandName === "admin") return { blocked: false, message: "" };
  if (config.botOwnerId && input.userId === config.botOwnerId) {
    return { blocked: false, message: "" };
  }
  if (st.allowAdmins && input.isAdmin) {
    return { blocked: false, message: "" };
  }
  return { blocked: true, message: st.message };
}

export function resetMaintenanceModeForTests(): void {
  cachedState = null;
  cachedPath = "";
}
