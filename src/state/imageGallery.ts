import { persistState, registerStateSlice } from "./persistence.js";
import type {
  GuildImageGalleryConfig,
  GuildImageGalleryEntry,
  ImageGalleryCategory,
} from "./types.js";

const MAX_GALLERY_PER_GUILD = 300;
const VALID_CATEGORIES = new Set<ImageGalleryCategory>([
  "food",
  "screenshot",
  "illustration",
  "photo",
  "meme",
  "other",
]);

const galleryStore = new Map<string, GuildImageGalleryEntry[]>();
const galleryConfigStore = new Map<string, GuildImageGalleryConfig>();

export function addGuildImageGalleryEntry(
  entry: GuildImageGalleryEntry,
): GuildImageGalleryEntry {
  const list = galleryStore.get(entry.guildId) ?? [];
  const filtered = list.filter((e) => e.id !== entry.id);
  const next = [entry, ...filtered].slice(0, MAX_GALLERY_PER_GUILD);
  galleryStore.set(entry.guildId, next);
  persistState();
  return entry;
}

export function getGuildImageGallery(guildId: string): GuildImageGalleryEntry[] {
  return (galleryStore.get(guildId) ?? []).map((e) => ({
    ...e,
    tags: [...e.tags],
  }));
}

export function getGuildImageGalleryEntry(
  guildId: string,
  entryId: string,
): GuildImageGalleryEntry | null {
  const found = (galleryStore.get(guildId) ?? []).find((e) => e.id === entryId);
  if (!found) return null;
  return { ...found, tags: [...found.tags] };
}

export function updateGuildImageGalleryEntryUrl(
  guildId: string,
  entryId: string,
  imageUrl: string,
): boolean {
  const list = galleryStore.get(guildId);
  if (!list) return false;
  const target = list.find((e) => e.id === entryId);
  if (!target) return false;
  if (target.imageUrl === imageUrl) return true;
  target.imageUrl = imageUrl;
  persistState();
  return true;
}

export function getAllGuildImageGallery(): Record<
  string,
  GuildImageGalleryEntry[]
> {
  return Object.fromEntries(
    [...galleryStore.entries()].map(([gid, list]) => [
      gid,
      list.map((e) => ({ ...e, tags: [...e.tags] })),
    ]),
  );
}

export function removeGuildImageGalleryEntry(
  guildId: string,
  entryId: string,
): boolean {
  const list = galleryStore.get(guildId);
  if (!list) return false;
  const next = list.filter((e) => e.id !== entryId);
  if (next.length === list.length) return false;
  if (next.length === 0) galleryStore.delete(guildId);
  else galleryStore.set(guildId, next);
  persistState();
  return true;
}

export function getGuildImageGalleryConfig(
  guildId: string,
): GuildImageGalleryConfig {
  const cfg = galleryConfigStore.get(guildId);
  return { enabled: cfg ? cfg.enabled : true };
}

export function setGuildImageGalleryConfig(
  guildId: string,
  config: GuildImageGalleryConfig,
): GuildImageGalleryConfig {
  const next: GuildImageGalleryConfig = { enabled: Boolean(config.enabled) };
  galleryConfigStore.set(guildId, next);
  persistState();
  return next;
}

export function getAllGuildImageGalleryConfigs(): Record<
  string,
  GuildImageGalleryConfig
> {
  return Object.fromEntries(
    [...galleryConfigStore.entries()].map(([gid, cfg]) => [gid, { ...cfg }]),
  );
}

registerStateSlice({
  serialize: () => ({
    guildImageGallery: Object.fromEntries(galleryStore),
    guildImageGalleryConfigs: Object.fromEntries(galleryConfigStore),
  }),
  hydrate: (parsed) => {
    galleryStore.clear();
    galleryConfigStore.clear();

    if (
      parsed.guildImageGallery &&
      typeof parsed.guildImageGallery === "object"
    ) {
      for (const [gid, list] of Object.entries(parsed.guildImageGallery)) {
        if (!Array.isArray(list)) continue;
        const cleaned: GuildImageGalleryEntry[] = [];
        for (const raw of list) {
          if (
            raw &&
            typeof raw.id === "string" &&
            typeof raw.imageUrl === "string" &&
            typeof raw.messageId === "string"
          ) {
            cleaned.push({
              id: raw.id,
              guildId: gid,
              channelId: typeof raw.channelId === "string" ? raw.channelId : "",
              channelName:
                typeof raw.channelName === "string" ? raw.channelName : "",
              messageId: raw.messageId,
              messageUrl:
                typeof raw.messageUrl === "string" ? raw.messageUrl : "",
              authorId: typeof raw.authorId === "string" ? raw.authorId : "",
              authorName:
                typeof raw.authorName === "string" ? raw.authorName : "Unknown",
              imageUrl: raw.imageUrl,
              fileName:
                typeof raw.fileName === "string" ? raw.fileName : "image",
              caption: typeof raw.caption === "string" ? raw.caption : "",
              category:
                typeof raw.category === "string" &&
                VALID_CATEGORIES.has(raw.category as ImageGalleryCategory)
                  ? (raw.category as ImageGalleryCategory)
                  : "other",
              summary: typeof raw.summary === "string" ? raw.summary : "",
              tags: Array.isArray(raw.tags)
                ? raw.tags
                    .map((t) => String(t).trim())
                    .filter(Boolean)
                    .slice(0, 10)
                : [],
              aiTagged: Boolean(raw.aiTagged),
              createdAt:
                typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
            });
          }
        }
        if (cleaned.length > 0) {
          galleryStore.set(gid, cleaned.slice(0, MAX_GALLERY_PER_GUILD));
        }
      }
    }

    if (
      parsed.guildImageGalleryConfigs &&
      typeof parsed.guildImageGalleryConfigs === "object"
    ) {
      for (const [gid, cfg] of Object.entries(parsed.guildImageGalleryConfigs)) {
        if (cfg && typeof cfg.enabled === "boolean") {
          galleryConfigStore.set(gid, { enabled: cfg.enabled });
        }
      }
    }
  },
});
