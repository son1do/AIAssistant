import {
  AttachmentBuilder,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "../config.js";
import { generateQrPngBuffer } from "../discord/qrCodeGenerator.js";
import {
  createShortLink,
  getAllShortLinks,
} from "../state.js";
import {
  createGuildDjShareToken,
  getActiveGuildDjShareTokenMeta,
} from "../web/dashboard/accessControl.js";
import { detectTailscaleHttpsInfo } from "../web/dashboard/http.js";
import type { SlashCommand } from "./index.js";

function resolvePublicBaseUrl(): string | null {
  const envPublic = (
    process.env.DASHBOARD_PUBLIC_URL?.trim() ||
    config.dashboardPublicUrl ||
    ""
  ).replace(/\/+$/, "");
  if (envPublic) return envPublic;
  const tsUrl = (detectTailscaleHttpsInfo().httpsUrl || "").replace(/\/+$/, "");
  if (tsUrl) return tsUrl;
  return null;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export const qrCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("qr")
    .setDescription("スマホで読み取りやすい QR コード画像＆短縮リンクを即生成します")
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("任意の URL から QR コード＆短縮リンクを生成")
        .addStringOption((opt) =>
          opt
            .setName("url")
            .setDescription("QR コードにする URL（https://...）")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("label")
            .setDescription("タイトル・説明（例: イベント案内ページ）")
            .setRequired(false),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("shorten")
            .setDescription("短縮リンク（/s/xxxx）を作成して QR 化するか（既定: ON）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("webdj")
        .setDescription("このサーバーの Web DJ 共有リンクを短縮 URL＋QR コードで即共有"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーで作成した短縮リンク一覧とクリック数を表示"),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId ?? undefined;
    const publicBase = resolvePublicBaseUrl();

    if (sub === "list") {
      const list = getAllShortLinks(guildId).slice(0, 15);
      const embed = new EmbedBuilder()
        .setColor(0x38bdf8)
        .setTitle(`🔗 短縮リンク一覧（最新 ${list.length} 件）`)
        .setDescription(
          list.length === 0
            ? "まだ短縮リンクはありません。`/qr create` または `/qr webdj` で作成できます。"
            : list
                .map((e) => {
                  const shortUrl = publicBase
                    ? `${publicBase}/s/${e.code}`
                    : `/s/${e.code}`;
                  const title = e.label ? `**${e.label}** — ` : "";
                  return `• ${title}\`${shortUrl}\`（👆 ${e.clicks}回）\n  ↳ ${e.targetUrl.slice(0, 80)}${e.targetUrl.length > 80 ? "…" : ""}`;
                })
                .join("\n")
                .slice(0, 3900),
        );
      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "webdj") {
      if (!guildId) {
        await interaction.reply({
          content: "❌ このコマンドはサーバー内でのみ実行できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (!publicBase) {
        await interaction.reply({
          content:
            "❌ 公開 URL（`DASHBOARD_PUBLIC_URL` または Tailscale Funnel）が設定されていないため、スマホ向け共有 QR を生成できません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      let meta = getActiveGuildDjShareTokenMeta(guildId);
      let rawToken = meta?.rawToken;
      if (!meta || !rawToken) {
        const created = createGuildDjShareToken(guildId, {
          label: "サーバー共有 DJ リンク",
        });
        rawToken = created.rawToken;
        meta = getActiveGuildDjShareTokenMeta(guildId);
      }
      const shareUrl = `${publicBase}/dj/${encodeURIComponent(guildId)}?token=${encodeURIComponent(rawToken)}`;
      const short = createShortLink({
        targetUrl: shareUrl,
        label: `${interaction.guild?.name || "サーバー"} Web DJ ブース`,
        guildId,
        creatorId: interaction.user.id,
      });
      const shortUrl = `${publicBase}/s/${short.code}`;
      const png = generateQrPngBuffer(shortUrl);
      const attachment = new AttachmentBuilder(png, { name: "webdj-qr.png" });
      const embed = new EmbedBuilder()
        .setColor(0x1db954)
        .setTitle("🎵 Web DJ ブース 共有 QR コード")
        .setDescription(
          `スマホのカメラで読み取ると、このサーバー専用の Web DJ ブースをすぐ開けます。\n\n🔗 **短縮リンク**: ${shortUrl}`,
        )
        .setImage("attachment://webdj-qr.png")
        .setFooter({ text: "スマホの「📲 アプリ化」でホーム画面にも追加できます" });

      await interaction.reply({
        embeds: [embed],
        files: [attachment],
      });
      return;
    }

    // sub === "create"
    const rawUrl = interaction.options.getString("url", true).trim();
    const label = interaction.options.getString("label")?.trim() || undefined;
    const useShorten = interaction.options.getBoolean("shorten") ?? true;

    if (!isSafeHttpUrl(rawUrl)) {
      await interaction.reply({
        content: "❌ `http://` または `https://` で始まる有効な URL を指定してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    let qrTarget = rawUrl;
    let shortUrl: string | null = null;
    if (useShorten && publicBase) {
      const entry = createShortLink({
        targetUrl: rawUrl,
        label,
        guildId,
        creatorId: interaction.user.id,
      });
      shortUrl = `${publicBase}/s/${entry.code}`;
      qrTarget = shortUrl;
    }

    try {
      const png = generateQrPngBuffer(qrTarget);
      const attachment = new AttachmentBuilder(png, { name: "qr-code.png" });
      const embed = new EmbedBuilder()
        .setColor(0x38bdf8)
        .setTitle(label ? `📱 QR コード: ${label}` : "📱 QR コード＆リンク")
        .setDescription(
          shortUrl
            ? `🔗 **短縮リンク**: ${shortUrl}\n🌐 **元 URL**: ${rawUrl.slice(0, 200)}`
            : `🌐 **URL**: ${rawUrl.slice(0, 200)}`,
        )
        .setImage("attachment://qr-code.png")
        .setFooter({ text: "スマホのカメラで読み取ってアクセスできます (/qr)" });

      await interaction.reply({
        embeds: [embed],
        files: [attachment],
      });
    } catch (err) {
      await interaction.reply({
        content: `❌ QR コード生成に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
