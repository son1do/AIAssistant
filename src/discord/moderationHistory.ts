export type ModerationEventKind =
  | "automod_invite"
  | "automod_spam"
  | "audit_delete"
  | "audit_edit";

export interface ModerationHistoryEntry {
  ts: number;
  kind: ModerationEventKind;
  guildId: string;
  guildName: string;
  channelId: string;
  userId?: string;
  userName: string;
  action: string;
  detail: string;
}

const MAX_MODERATION_EVENTS = 100;
const historyBuffer: ModerationHistoryEntry[] = [];
const listeners = new Set<() => void>();

export function recordModerationEvent(
  event: Omit<ModerationHistoryEntry, "ts"> & { ts?: number },
): void {
  historyBuffer.unshift({
    ...event,
    detail: event.detail.slice(0, 200),
    ts: event.ts ?? Date.now(),
  });
  if (historyBuffer.length > MAX_MODERATION_EVENTS) {
    historyBuffer.length = MAX_MODERATION_EVENTS;
  }
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function getModerationHistory(limit = 50): ModerationHistoryEntry[] {
  return historyBuffer.slice(0, Math.max(1, limit)).map((e) => ({ ...e }));
}

export function getModerationSummaryByGuild(
  guildNames: Record<string, string> = {},
): Array<{
  guildId: string;
  guildName: string;
  inviteBlocks: number;
  spamBlocks: number;
  auditDeletes: number;
  auditEdits: number;
  total: number;
}> {
  const map = new Map<
    string,
    {
      guildId: string;
      guildName: string;
      inviteBlocks: number;
      spamBlocks: number;
      auditDeletes: number;
      auditEdits: number;
      total: number;
    }
  >();

  for (const ev of historyBuffer) {
    let row = map.get(ev.guildId);
    if (!row) {
      row = {
        guildId: ev.guildId,
        guildName: guildNames[ev.guildId] ?? ev.guildName ?? ev.guildId,
        inviteBlocks: 0,
        spamBlocks: 0,
        auditDeletes: 0,
        auditEdits: 0,
        total: 0,
      };
      map.set(ev.guildId, row);
    }
    if (ev.kind === "automod_invite") row.inviteBlocks += 1;
    else if (ev.kind === "automod_spam") row.spamBlocks += 1;
    else if (ev.kind === "audit_delete") row.auditDeletes += 1;
    else if (ev.kind === "audit_edit") row.auditEdits += 1;
    row.total += 1;
  }

  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function subscribeModerationHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearModerationHistoryForTest(): void {
  historyBuffer.length = 0;
}
