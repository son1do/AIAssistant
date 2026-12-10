import { persistState, registerStateSlice } from "./persistence.js";
import type { GuildFaqEntry, PersonaScheduleRule } from "./types.js";

// --- サーバー専用 FAQ / ナレッジベース ---
const guildFaqStore = new Map<string, GuildFaqEntry>();

export function getGuildFaqs(guildId: string): GuildFaqEntry[] {
  return [...guildFaqStore.values()]
    .filter((f) => f.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function upsertGuildFaq(entry: GuildFaqEntry): void {
  guildFaqStore.set(entry.id, {
    ...entry,
    tags: [...entry.tags],
  });
  persistState();
}

export function removeGuildFaq(guildId: string, id: string): boolean {
  const existing = guildFaqStore.get(id);
  if (!existing || existing.guildId !== guildId) return false;
  guildFaqStore.delete(id);
  persistState();
  return true;
}

// --- AI モデル自動ルーティング ---
const autoModelRoutingChannels = new Set<string>();

export function isAutoModelRoutingEnabled(channelId: string): boolean {
  return autoModelRoutingChannels.has(channelId);
}

export function setAutoModelRouting(
  channelId: string,
  enabled: boolean,
): boolean {
  if (enabled) autoModelRoutingChannels.add(channelId);
  else autoModelRoutingChannels.delete(channelId);
  persistState();
  return enabled;
}

// --- 時間帯・曜日別ペルソナスケジュール ---
const personaScheduleStore = new Map<string, PersonaScheduleRule[]>();

export function getChannelPersonaSchedules(
  channelId: string,
): PersonaScheduleRule[] {
  return (personaScheduleStore.get(channelId) ?? []).map((r) => ({
    ...r,
    daysOfWeek: r.daysOfWeek ? [...r.daysOfWeek] : undefined,
  }));
}

export function setChannelPersonaSchedules(
  channelId: string,
  rules: PersonaScheduleRule[],
): void {
  if (rules.length === 0) {
    personaScheduleStore.delete(channelId);
  } else {
    personaScheduleStore.set(
      channelId,
      rules.map((r) => ({
        ...r,
        daysOfWeek: r.daysOfWeek ? [...r.daysOfWeek] : undefined,
      })),
    );
  }
  persistState();
}

export function clearChannelPersonaSchedules(channelId: string): boolean {
  const had = personaScheduleStore.delete(channelId);
  if (had) persistState();
  return had;
}

export function resetAiExtrasForTests(): void {
  guildFaqStore.clear();
  autoModelRoutingChannels.clear();
  personaScheduleStore.clear();
}

registerStateSlice({
  serialize: () => ({
    guildFaqs: [...guildFaqStore.values()],
    autoModelRoutingChannels: [...autoModelRoutingChannels],
    personaSchedules: Object.fromEntries(personaScheduleStore),
  }),
  hydrate: (parsed) => {
    if (Array.isArray(parsed.guildFaqs)) {
      for (const f of parsed.guildFaqs) {
        if (f && typeof f.id === "string" && typeof f.guildId === "string") {
          guildFaqStore.set(f.id, {
            ...f,
            tags: Array.isArray(f.tags) ? [...f.tags] : [],
          });
        }
      }
    }
    if (Array.isArray(parsed.autoModelRoutingChannels)) {
      for (const chId of parsed.autoModelRoutingChannels) {
        if (typeof chId === "string") autoModelRoutingChannels.add(chId);
      }
    }
    if (parsed.personaSchedules && typeof parsed.personaSchedules === "object") {
      for (const [chId, rules] of Object.entries(parsed.personaSchedules)) {
        if (Array.isArray(rules)) {
          personaScheduleStore.set(
            chId,
            rules.filter(
              (r): r is PersonaScheduleRule =>
                Boolean(r && typeof r.id === "string" && typeof r.instruction === "string"),
            ),
          );
        }
      }
    }
  },
});
