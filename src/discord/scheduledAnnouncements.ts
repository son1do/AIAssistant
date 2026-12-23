import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ActionRowBuilder,
  AttachmentBuilder,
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
import type {
  ScheduledAnnouncementAttachment,
  ScheduledAnnouncementEmbed,
} from "../state/types.js";
import { recordActivityEvent } from "./activityFeed.js";
import { registerInterval } from "./schedulerRegistry.js";

const CHECK_INTERVAL_MS = 30_000; // 30秒おきに予約投稿チェック
export const MAX_ANNOUNCEMENT_IMAGES = 4;
export const MAX_ANNOUNCEMENT_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

const EXT_TO_IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export function getAnnouncementUploadDir(): string {
  return path.resolve(process.cwd(), "data", "announcement-uploads");
}

function sanitizeDiscordAttachmentName(rawName: string, ext: string): string {
  const base = path
    .basename(rawName || "image")
    .replace(/\.[^.]+$/, "")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return `${base || "image"}${ext}`;
}

function detectImageMimeFromBuffer(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // GIF: GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38
  ) {
    return "image/gif";
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function resolveAnnouncementAttachmentPath(
  storedName: string,
): string | null {
  const trimmed = String(storedName || "").trim();
  if (!/^[a-f0-9]{8,32}\.(png|jpg|jpeg|gif|webp)$/i.test(trimmed)) {
    return null;
  }
  const dir = getAnnouncementUploadDir();
  const abs = path.resolve(dir, trimmed);
  if (!abs.startsWith(dir + path.sep)) return null;
  return abs;
}

export function getAnnouncementImageMimeType(storedName: string): string {
  const ext = path.extname(storedName).toLowerCase();
  return EXT_TO_IMAGE_MIME[ext] ?? "application/octet-stream";
}

export function saveAnnouncementUploadedImage(input: {
  fileName?: string;
  mimeType?: string;
  dataBase64: string;
}): ScheduledAnnouncementAttachment {
  const rawBase64 = String(input.dataBase64 || "")
    .trim()
    .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
  if (!rawBase64) {
    throw new Error("画像データが空です");
  }
  const buf = Buffer.from(rawBase64, "base64");
  if (buf.length === 0) {
    throw new Error("画像データのデコードに失敗しました");
  }
  if (buf.length > MAX_ANNOUNCEMENT_IMAGE_BYTES) {
    throw new Error("画像サイズは 1 枚あたり 8MB 以下にしてください");
  }
  const detectedMime = detectImageMimeFromBuffer(buf);
  const requestedMime = String(input.mimeType || "")
    .trim()
    .toLowerCase();
  const mimeType =
    detectedMime ??
    (ALLOWED_IMAGE_MIME_TO_EXT[requestedMime] ? requestedMime : null);
  if (!mimeType || !ALLOWED_IMAGE_MIME_TO_EXT[mimeType]) {
    throw new Error("対応している画像形式は PNG / JPEG / GIF / WebP のみです");
  }
  const ext = ALLOWED_IMAGE_MIME_TO_EXT[mimeType];
  const id = crypto.randomBytes(8).toString("hex");
  const storedName = `${id}${ext}`;
  const fileName = sanitizeDiscordAttachmentName(input.fileName || storedName, ext);
  const dir = getAnnouncementUploadDir();
  fs.mkdirSync(dir, { recursive: true });
  const absPath = path.join(dir, storedName);
  fs.writeFileSync(absPath, buf);
  return {
    id,
    fileName,
    storedName,
    mimeType,
    sizeBytes: buf.length,
  };
}

export function cleanupAnnouncementAttachments(
  attachments?: ScheduledAnnouncementAttachment[],
): void {
  if (!Array.isArray(attachments) || attachments.length === 0) return;
  for (const att of attachments) {
    const abs = resolveAnnouncementAttachmentPath(att?.storedName);
    if (!abs) continue;
    try {
      if (fs.existsSync(abs)) {
        fs.unlinkSync(abs);
      }
    } catch {
      // ignore cleanup error
    }
  }
}

export function sanitizeAnnouncementAttachments(
  raw: unknown,
): ScheduledAnnouncementAttachment[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ScheduledAnnouncementAttachment[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_ANNOUNCEMENT_IMAGES) break;
    if (!item || typeof item !== "object") continue;
    const obj = item as Partial<ScheduledAnnouncementAttachment>;
    const storedName = String(obj.storedName || "").trim();
    if (!storedName || seen.has(storedName)) continue;
    const abs = resolveAnnouncementAttachmentPath(storedName);
    if (!abs || !fs.existsSync(abs)) continue;
    const stat = fs.statSync(abs);
    const mimeType = getAnnouncementImageMimeType(storedName);
    const ext = path.extname(storedName).toLowerCase() || ".png";
    seen.add(storedName);
    out.push({
      id:
        typeof obj.id === "string" && /^[a-f0-9]{8,32}$/i.test(obj.id)
          ? obj.id
          : path.basename(storedName, ext),
      fileName: sanitizeDiscordAttachmentName(
        typeof obj.fileName === "string" ? obj.fileName : storedName,
        ext,
      ),
      storedName,
      mimeType,
      sizeBytes: stat.size,
    });
  }
  return out.length > 0 ? out : undefined;
}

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
  attachments?: ScheduledAnnouncementAttachment[];
}): {
  content?: string;
  embeds?: EmbedBuilder[];
  components?: Array<ContainerBuilder | ActionRowBuilder<ButtonBuilder>>;
  files?: AttachmentBuilder[];
  flags?: number;
} {
  const content = input.content?.trim() || undefined;
  const e = input.embed;
  const files: AttachmentBuilder[] = [];
  const attachedNames: string[] = [];
  const usedNames = new Set<string>();
  for (const att of (input.attachments ?? []).slice(0, MAX_ANNOUNCEMENT_IMAGES)) {
    const abs = resolveAnnouncementAttachmentPath(att.storedName);
    if (!abs || !fs.existsSync(abs)) continue;
    const ext = path.extname(att.storedName).toLowerCase() || ".png";
    let safeName = sanitizeDiscordAttachmentName(att.fileName || att.storedName, ext);
    let suffix = 2;
    while (usedNames.has(safeName.toLowerCase())) {
      const stem = path.basename(safeName, ext);
      safeName = `${stem}_${suffix}${ext}`;
      suffix += 1;
    }
    usedNames.add(safeName.toLowerCase());
    files.push(new AttachmentBuilder(abs, { name: safeName }));
    attachedNames.push(safeName);
  }
  const hasFiles = files.length > 0;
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
        validButtons.length > 0 ||
        (e.mode === "v2" && hasFiles)),
  );

  if (e?.mode === "v2" && (hasEmbed || content || hasFiles)) {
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
    const mediaUrls = [
      ...[e.imageUrl?.trim(), e.thumbnailUrl?.trim()].filter(
        (u): u is string => Boolean(u && /^https?:\/\//i.test(u)),
      ),
      ...attachedNames.map((n) => `attachment://${n}`),
    ];
    if (mediaUrls.length > 0) {
      const gallery = new MediaGalleryBuilder();
      for (const url of mediaUrls.slice(0, 6)) {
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
      ...(hasFiles ? { files } : {}),
    };
  }

  if (!hasEmbed || !e) {
    return {
      ...(content ? { content } : {}),
      ...(hasFiles ? { files } : {}),
    };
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
  } else if (attachedNames.length > 0) {
    builder.setImage(`attachment://${attachedNames[0]}`);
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
    ...(hasFiles ? { files } : {}),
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
          attachments: item.attachments,
        });
        if (
          !payload.content &&
          !payload.embeds?.length &&
          !payload.components?.length &&
          !payload.files?.length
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
      } finally {
        cleanupAnnouncementAttachments(item.attachments);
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
