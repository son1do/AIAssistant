import crypto from "node:crypto";
import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { hasAdminOrOwnerPermission } from "../discord/adminGuard.js";
import {
  cleanupAnnouncementAttachments,
  MAX_ANNOUNCEMENT_FILE_BYTES,
  saveAnnouncementUploadedFile,
} from "../discord/scheduledAnnouncements.js";
import {
  getAllScheduledAnnouncements,
  removeScheduledAnnouncement,
  saveScheduledAnnouncement,
} from "../state.js";
import type { ScheduledAnnouncementAttachment } from "../state/types.js";
import type { SlashCommand } from "./index.js";

/**
 * 相対指定 (+30m / +2h / +1d) または JST 日時文字列 (YYYY-MM-DD HH:MM) を Epoch ms へ変換する
 */
export function parseAnnounceTimeInput(
  raw: string,
  nowMs = Date.now(),
): number | null {
  const s = raw.trim();
  const rel = s.match(/^\+(\d+)\s*([mhd])$/i);
  if (rel) {
    const val = Number(rel[1]);
    const unit = rel[2].toLowerCase();
    if (!Number.isFinite(val) || val <= 0) return null;
    const mult =
      unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000;
    return nowMs + val * mult;
  }
  // YYYY-MM-DD HH:MM or YYYY/MM/DD HH:MM (JST として解釈)
  const abs = s.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})$/,
  );
  if (abs) {
    const [, y, mo, d, h, mi] = abs;
    const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}T${h.padStart(2, "0")}:${mi.padStart(2, "0")}:00+09:00`;
    const ts = Date.parse(iso);
    return Number.isFinite(ts) ? ts : null;
  }
  const direct = Date.parse(s);
  return Number.isFinite(direct) ? direct : null;
}

export const announceCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("announce")
    .setDescription("予約投稿の登録・一覧確認・取り消しを行います（管理者向け）")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("schedule")
        .setDescription("指定日時に予約投稿を登録します")
        .addStringOption((opt) =>
          opt
            .setName("at")
            .setDescription("送信日時（例: 2026-12-25 21:00 または +30m / +2h / +1d）")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("message")
            .setDescription("投稿する本文（Markdown 対応）")
            .setRequired(true)
            .setMaxLength(1900),
        )
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("送信先チャンネル（省略時はこのチャンネル）")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("カード見出し（指定すると Components V2 カードで送信）")
            .setMaxLength(200),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("remind_min")
            .setDescription("送信前のオーナーDM確認（分前・例: 10 / 30 / 60）")
            .setMinValue(0)
            .setMaxValue(1440),
        )
        .addAttachmentOption((opt) =>
          opt
            .setName("attachment")
            .setDescription("添付する画像・動画・音声・PDF等（最大25MB）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("現在登録されている予約投稿の一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("指定した ID の予約投稿を取り消します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("取り消す予約 ID（/announce list で確認）")
            .setRequired(true),
        ),
    ),

  async execute(interaction) {
    if (!hasAdminOrOwnerPermission(interaction)) {
      await interaction.reply({
        content: "🔐 このコマンドはサーバー管理者または Bot オーナーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "list") {
      const list = getAllScheduledAnnouncements();
      if (list.length === 0) {
        await interaction.reply({
          content: "📭 現在登録されている予約投稿はありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const lines = list.slice(0, 15).map((item) => {
        const unix = Math.floor(item.sendAt / 1000);
        const title = item.embed?.title ? `**${item.embed.title}** ` : "";
        const preview = (item.content || item.embed?.description || "(添付のみ)")
          .replace(/\s+/g, " ")
          .slice(0, 45);
        const extra =
          (item.extraChannelIds?.length ?? 0) > 0
            ? ` (+${item.extraChannelIds?.length}ch)`
            : "";
        const att =
          (item.attachments?.length ?? 0) > 0
            ? ` 📎×${item.attachments?.length}`
            : "";
        const rem = item.remindBeforeMinutes
          ? ` 🔔${item.remindBeforeMinutes}分前`
          : "";
        return `• \`${item.id}\` | <t:${unix}:f> (<t:${unix}:R>) | <#${item.channelId}>${extra}${att}${rem}\n  ${title}${preview}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`⏰ 予約投稿一覧（${list.length} 件）`)
        .setDescription(lines.join("\n"));
      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "cancel") {
      const id = interaction.options.getString("id", true).trim();
      const removed = removeScheduledAnnouncement(id);
      if (!removed) {
        await interaction.reply({
          content: `❌ 予約 ID \`${id}\` が見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      cleanupAnnouncementAttachments(removed.attachments);
      await interaction.reply({
        content: `🛑 予約投稿 \`${id}\` を取り消しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "schedule"
    const atRaw = interaction.options.getString("at", true);
    const message = interaction.options.getString("message", true).trim();
    const targetChannel = interaction.options.getChannel("channel");
    const channelId = targetChannel?.id ?? interaction.channelId;
    const title = interaction.options.getString("title")?.trim() || undefined;
    const remindMin = interaction.options.getInteger("remind_min") ?? 0;
    const attachmentOpt = interaction.options.getAttachment("attachment");

    const sendAt = parseAnnounceTimeInput(atRaw);
    if (!sendAt || sendAt <= Date.now()) {
      await interaction.reply({
        content:
          "❌ 日時の形式が不正か過去の時刻です。例: `2026-12-25 21:00` または `+30m` / `+2h` / `+1d`",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let attachments: ScheduledAnnouncementAttachment[] | undefined;
    if (attachmentOpt) {
      if (attachmentOpt.size > MAX_ANNOUNCEMENT_FILE_BYTES) {
        await interaction.editReply("❌ 添付ファイルは 25MB 以下にしてください。");
        return;
      }
      try {
        const res = await fetch(attachmentOpt.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        const saved = saveAnnouncementUploadedFile({
          fileName: attachmentOpt.name || "attachment",
          mimeType: attachmentOpt.contentType || undefined,
          dataBase64: buf.toString("base64"),
        });
        attachments = [saved];
      } catch (err) {
        await interaction.editReply(
          `❌ 添付ファイルの保存に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }
    }

    const id = crypto.randomBytes(4).toString("hex");
    saveScheduledAnnouncement({
      id,
      channelId,
      sendAt,
      content: title ? undefined : message.slice(0, 1900),
      embed: title
        ? { mode: "v2", title, description: message.slice(0, 3500) }
        : undefined,
      attachments,
      remindBeforeMinutes: remindMin > 0 ? remindMin : undefined,
      createdAt: Date.now(),
    });

    const unix = Math.floor(sendAt / 1000);
    await interaction.editReply(
      [
        `⏰ 予約投稿を登録しました（ID: \`${id}\`）`,
        `- **送信予定**: <t:${unix}:F> (<t:${unix}:R>)`,
        `- **送信先**: <#${channelId}>`,
        attachments ? `- **添付**: \`${attachments[0].fileName}\`` : "",
        remindMin > 0 ? `- **直前DM確認**: ${remindMin} 分前` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  },
};
