import { persistState, registerStateSlice } from "./persistence.js";
import type { SmartHomeActionEntry, WolDeviceEntry } from "./types.js";

const MAX_WOL_DEVICES = 100;
const MAX_SMARTHOME_ACTIONS = 150;

const wolDeviceStore = new Map<string, WolDeviceEntry>();
const smartHomeActionStore = new Map<string, SmartHomeActionEntry>();

export function upsertWolDevice(entry: WolDeviceEntry): WolDeviceEntry {
  wolDeviceStore.set(entry.id, { ...entry });
  if (wolDeviceStore.size > MAX_WOL_DEVICES) {
    const oldest = [...wolDeviceStore.values()].sort(
      (a, b) => a.createdAt - b.createdAt,
    )[0];
    if (oldest) wolDeviceStore.delete(oldest.id);
  }
  persistState();
  return entry;
}

export function getWolDevice(id: string): WolDeviceEntry | undefined {
  const e = wolDeviceStore.get(id);
  return e ? { ...e } : undefined;
}

export function getAllWolDevices(guildId?: string): WolDeviceEntry[] {
  return [...wolDeviceStore.values()]
    .filter((d) => !guildId || d.guildId === guildId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => ({ ...d }));
}

export function removeWolDevice(id: string): boolean {
  const ok = wolDeviceStore.delete(id);
  if (ok) persistState();
  return ok;
}

export function upsertSmartHomeAction(
  entry: SmartHomeActionEntry,
): SmartHomeActionEntry {
  smartHomeActionStore.set(entry.id, {
    ...entry,
    headers: entry.headers ? { ...entry.headers } : undefined,
  });
  if (smartHomeActionStore.size > MAX_SMARTHOME_ACTIONS) {
    const oldest = [...smartHomeActionStore.values()].sort(
      (a, b) => a.createdAt - b.createdAt,
    )[0];
    if (oldest) smartHomeActionStore.delete(oldest.id);
  }
  persistState();
  return entry;
}

export function getSmartHomeAction(
  id: string,
): SmartHomeActionEntry | undefined {
  const e = smartHomeActionStore.get(id);
  return e
    ? { ...e, headers: e.headers ? { ...e.headers } : undefined }
    : undefined;
}

export function getAllSmartHomeActions(
  guildId?: string,
): SmartHomeActionEntry[] {
  return [...smartHomeActionStore.values()]
    .filter((a) => !guildId || a.guildId === guildId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((a) => ({
      ...a,
      headers: a.headers ? { ...a.headers } : undefined,
    }));
}

export function removeSmartHomeAction(id: string): boolean {
  const ok = smartHomeActionStore.delete(id);
  if (ok) persistState();
  return ok;
}

registerStateSlice({
  serialize: () => ({
    wolDevices: [...wolDeviceStore.values()],
    smartHomeActions: [...smartHomeActionStore.values()],
  }),
  hydrate: (parsed) => {
    wolDeviceStore.clear();
    smartHomeActionStore.clear();

    if (Array.isArray(parsed.wolDevices)) {
      for (const raw of parsed.wolDevices) {
        if (
          raw &&
          typeof raw.id === "string" &&
          typeof raw.name === "string" &&
          typeof raw.macAddress === "string"
        ) {
          wolDeviceStore.set(raw.id, {
            id: raw.id,
            guildId: typeof raw.guildId === "string" ? raw.guildId : "",
            name: raw.name,
            macAddress: raw.macAddress,
            broadcastIp:
              typeof raw.broadcastIp === "string" && raw.broadcastIp.trim()
                ? raw.broadcastIp.trim()
                : "255.255.255.255",
            port:
              typeof raw.port === "number" && raw.port >= 1 && raw.port <= 65535
                ? Math.floor(raw.port)
                : 9,
            lastTriggeredAt:
              typeof raw.lastTriggeredAt === "number"
                ? raw.lastTriggeredAt
                : undefined,
            createdAt:
              typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
          });
        }
      }
    }

    if (Array.isArray(parsed.smartHomeActions)) {
      for (const raw of parsed.smartHomeActions) {
        if (
          raw &&
          typeof raw.id === "string" &&
          typeof raw.name === "string" &&
          typeof raw.url === "string"
        ) {
          smartHomeActionStore.set(raw.id, {
            id: raw.id,
            guildId: typeof raw.guildId === "string" ? raw.guildId : "",
            name: raw.name,
            emoji:
              typeof raw.emoji === "string" && raw.emoji.trim()
                ? raw.emoji.trim().slice(0, 8)
                : "🏠",
            url: raw.url,
            method: raw.method === "GET" ? "GET" : "POST",
            headers:
              raw.headers && typeof raw.headers === "object"
                ? Object.fromEntries(
                    Object.entries(raw.headers)
                      .filter(([k]) => typeof k === "string" && k.trim())
                      .map(([k, v]) => [k.trim(), String(v)]),
                  )
                : undefined,
            bodyJson:
              typeof raw.bodyJson === "string" ? raw.bodyJson : undefined,
            lastTriggeredAt:
              typeof raw.lastTriggeredAt === "number"
                ? raw.lastTriggeredAt
                : undefined,
            lastStatus:
              typeof raw.lastStatus === "string" ? raw.lastStatus : undefined,
            createdAt:
              typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
          });
        }
      }
    }
  },
});
