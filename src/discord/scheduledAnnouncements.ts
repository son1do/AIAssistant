import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllScheduledAnnouncements,
  removeScheduledAnnouncement,
} from "../state.js";
import type { ScheduledAnnouncementEmbed } from "../state/types.js";
import { recordActivityEvent } from "./activityFeed.js";
import { registerInterval } from "./schedulerRegistry.js";

const CHECK_INTERVAL_MS = 30_000; // 30秒おきに予約投稿チェック

export function parseEmbedHexColor(raw?: string): number {
  const trimmed = (raw ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return Number.parseInt(trimmed, 16);
  }
  return 0x58a6ff;
}

export function buildAnnouncementPayload(input: {
  content?: string;
  embed?: ScheduledAnnouncementEmbed;
}): { content?: string; embeds?: EmbedBuilder[] } {
  const content = input.content?.trim() || undefined;
  const e = input.embed;
  const hasEmbed = Boolean(
    e &&
      (e.title?.trim() ||
        e.description?.trim() ||
        e.footer?.trim() ||
        e.imageUrl?.trim()),
  );
  if (!hasEmbed || !e) {
    return { content };
  }

  const builder = new EmbedBuilder().setColor(parseEmbedHexColor(e.color));
  if (e.title?.trim()) builder.setTitle(e.title.trim().slice(0, 256));
  if (e.description?.trim()) {
    builder.setDescription(e.description.trim().slice(0, 4000));
  }
  if (e.footer?.trim()) {
    builder.setFooter({ text: e.footer.trim().slice(0, 2048) });
  }
  if (e.imageUrl?.trim() && /^https?:\/\//i.test(e.imageUrl.trim())) {
    builder.setImage(e.imageUrl.trim());
  }
  builder.setTimestamp();

  return {
    ...(content ? { content } : {}),
    embeds: [builder],
  };
}

let isProcessing = false;

export async function processScheduledAnnouncements(
  client: Client,
  nowMs = Date.now(),
): Promise<number> {
  if (isProcessing) return 0;
  isProcessing = true;
  let sentCount = 0;
  try {
    const due = getAllScheduledAnnouncements().filter(
      (item) => item.sendAt <= nowMs,
    );
    for (const item of due) {
      // 二重送信防止のため先に削除してから送信
      removeScheduledAnnouncement(item.id);
      try {
        const ch = await client.channels.fetch(item.channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch)) continue;
        const payload = buildAnnouncementPayload({
          content: item.content,
          embed: item.embed,
        });
        if (!payload.content && !payload.embeds?.length) continue;
        await ch.send(payload);
        sentCount += 1;
        recordActivityEvent({
          kind: "system",
          guildName: "guild" in ch && ch.guild ? ch.guild.name : "DM",
          channelName: "name" in ch ? (ch.name ?? undefined) : undefined,
          summary: `予約投稿送信: ${item.embed?.title || item.content?.slice(0, 30) || item.id}`,
        });
      } catch (error) {
        console.error(`[ScheduledAnnouncement] 送信エラー (${item.id}):`, error);
      }
    }
  } finally {
    isProcessing = false;
  }
  return sentCount;
}

export function startScheduledAnnouncementScheduler(client: Client): void {
  registerInterval("scheduled-announcements", CHECK_INTERVAL_MS, () => {
    void processScheduledAnnouncements(client);
  });
}
