export type ActivityEventKind =
  | "command"
  | "context"
  | "button"
  | "modal"
  | "select"
  | "monitor"
  | "vc"
  | "ifttt"
  | "error"
  | "system";

export interface ActivityFeedEntry {
  id: number;
  ts: number;
  kind: ActivityEventKind;
  guildName: string;
  channelName?: string;
  userName?: string;
  summary: string;
}

const MAX_FEED_ENTRIES = 200;
let nextId = 1;
const feedEntries: ActivityFeedEntry[] = [];
const listeners = new Set<(entry: ActivityFeedEntry) => void>();

export function recordActivityEvent(
  input: Omit<ActivityFeedEntry, "id" | "ts"> & { ts?: number },
): ActivityFeedEntry {
  const entry: ActivityFeedEntry = {
    id: nextId++,
    ts: input.ts ?? Date.now(),
    kind: input.kind,
    guildName: input.guildName,
    channelName: input.channelName,
    userName: input.userName,
    summary: input.summary,
  };
  feedEntries.unshift(entry);
  if (feedEntries.length > MAX_FEED_ENTRIES) {
    feedEntries.length = MAX_FEED_ENTRIES;
  }
  for (const listener of listeners) {
    try {
      listener(entry);
    } catch {
      // ignore
    }
  }
  return entry;
}

export function getRecentActivityEvents(limit = MAX_FEED_ENTRIES): ActivityFeedEntry[] {
  return feedEntries.slice(0, limit).map((e) => ({ ...e }));
}

export function subscribeActivityFeed(
  listener: (entry: ActivityFeedEntry) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearActivityFeedForTest(): void {
  feedEntries.length = 0;
}
