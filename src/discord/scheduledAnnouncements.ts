import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
  ContainerBuilder,
  EmbedBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import {
  getAllScheduledAnnouncements,
  removeScheduledAnnouncement,
  savePostedAnnouncement,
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
}): {
  content?: string;
  embeds?: EmbedBuilder[];
  components?: Array<ContainerBuilder | ActionRowBuilder<ButtonBuilder>>;
  flags?: number;
} {
  const content = input.content?.trim() || undefined;
  const e = input.embed;
  const validButtons = (e?.buttons ?? [])
    .filter(
      (b) =>
        Boolean(b?.label?.trim()) &&
        Boolean(b?.url?.trim()) &&
        /^https?:\/\//i.test(b.url.trim()),
    )
    .slice(0, 5);
  const hasEmbed = Boolean(
    e &&
      (e.title?.trim() ||
        e.description?.trim() ||
        e.footer?.trim() ||
        e.imageUrl?.trim() ||
        e.thumbnailUrl?.trim() ||
        validButtons.length > 0),
  );

  if (e?.mode === "v2" && (hasEmbed || content)) {
    const container = new ContainerBuilder().setAccentColor(
      parseEmbedHexColor(e.color),
    );
    const headerLines: string[] = [];
    if (content) headerLines.push(content.slice(0, 1500));
    if (e.title?.trim()) headerLines.push(`### ${e.title.trim().slice(0, 200)}`);
    if (headerLines.length > 0) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(headerLines.join("\n")),
      );
    }
    if (e.description?.trim()) {
      if (headerLines.length > 0) {
        container.addSeparatorComponents(
          new SeparatorBuilder()
            .setDivider(true)
            .setSpacing(SeparatorSpacingSize.Small),
        );
      }
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          e.description.trim().slice(0, 3500),
        ),
      );
    }
    const mediaUrls = [e.imageUrl?.trim(), e.thumbnailUrl?.trim()].filter(
      (u): u is string => Boolean(u && /^https?:\/\//i.test(u)),
    );
    if (mediaUrls.length > 0) {
      const gallery = new MediaGalleryBuilder();
      for (const url of mediaUrls.slice(0, 2)) {
        gallery.addItems(new MediaGalleryItemBuilder().setURL(url));
      }
      container.addMediaGalleryComponents(gallery);
    }
    if (validButtons.length > 0) {
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...validButtons.map((b) =>
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setLabel(b.label.trim().slice(0, 80))
            .setURL(b.url.trim()),
        ),
      );
      container.addActionRowComponents(row);
    }
    if (e.footer?.trim()) {
      container.addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(false)
          .setSpacing(SeparatorSpacingSize.Small),
      );
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `-# ${e.footer.trim().slice(0, 200)}`,
        ),
      );
    }
    return {
      flags: MessageFlags.IsComponentsV2,
      components: [container],
    };
  }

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
  if (e.thumbnailUrl?.trim() && /^https?:\/\//i.test(e.thumbnailUrl.trim())) {
    builder.setThumbnail(e.thumbnailUrl.trim());
  }
  builder.setTimestamp();

  const components =
    validButtons.length > 0
      ? [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            ...validButtons.map((b) =>
              new ButtonBuilder()
                .setStyle(ButtonStyle.Link)
                .setLabel(b.label.trim().slice(0, 80))
                .setURL(b.url.trim()),
            ),
          ),
        ]
      : undefined;

  return {
    ...(content ? { content } : {}),
    embeds: [builder],
    ...(components ? { components } : {}),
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
        if (
          !payload.content &&
          !payload.embeds?.length &&
          !payload.components?.length
        ) {
          continue;
        }
        const sent = await ch.send(payload);
        sentCount += 1;
        if (sent && typeof sent.id === "string") {
          savePostedAnnouncement({
            id: `post-${item.id}`,
            channelId: item.channelId,
            messageId: sent.id,
            content: item.content,
            embed: item.embed,
            postedAt: Date.now(),
          });
        }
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
