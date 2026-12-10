import { registerInterval } from "./schedulerRegistry.js";
import { AttachmentBuilder, EmbedBuilder, type Client } from "discord.js";
import { generateMonthlyRecapEditorial } from "../gemini.js";
import { generateRecapNewspaperAsset } from "./recapNewspaper.js";
import {
  getAllGuildRecapConfigs,
  getGuildQuotes,
  getGuildThanksMonthly,
  getGuildThanksTop,
  getMonthlyUsage,
  setGuildRecapConfig,
  type GuildQuoteEntry,
  type GuildRecapConfig,
  type GuildThanksUserEntry,
} from "../state.js";
import {
  buildGuildVcStatsSummary,
  formatVcDurationJp,
  type VcStatsSummary,
} from "./vcStatsManager.js";

const CHECK_INTERVAL_MS = 15 * 60 * 1000; // 15分おき

export function formatMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function getPreviousMonthKey(date: Date): string {
  const prev = new Date(date.getFullYear(), date.getMonth() - 1, 1);
  return formatMonthKey(prev);
}

export function formatMonthLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  return `${m[1]}年${Number(m[2])}月号`;
}

export function shouldSendMonthlyRecap(
  cfg: Pick<GuildRecapConfig, "hour" | "lastSentMonth">,
  now = new Date(),
): { due: boolean; targetMonthKey: string } {
  const targetMonthKey = getPreviousMonthKey(now);
  // 毎月1日の指定時刻以降のみ自動発行
  if (now.getDate() !== 1) return { due: false, targetMonthKey };
  const targetHour =
    typeof cfg.hour === "number" && cfg.hour >= 0 && cfg.hour <= 23
      ? cfg.hour
      : 9;
  if (now.getHours() < targetHour) return { due: false, targetMonthKey };
  if (cfg.lastSentMonth === targetMonthKey) {
    return { due: false, targetMonthKey };
  }
  return { due: true, targetMonthKey };
}

export interface MonthlyRecapData {
  monthKey: string;
  totalRequests: number;
  topFeatures: Array<{ name: string; requests: number }>;
  topUsers: Array<{ userId: string; name: string; requests: number }>;
  monthlyQuoteCount: number;
  topQuotes: GuildQuoteEntry[];
  quotesAreAllTimeFallback: boolean;
  vcStats?: VcStatsSummary;
  thanksTop?: GuildThanksUserEntry[];
  totalThanks?: number;
}

export function collectMonthlyRecapData(
  guildId: string,
  monthKey: string,
): MonthlyRecapData {
  const usage = getMonthlyUsage(monthKey);

  const topFeatures = Object.entries(usage.byFeature ?? {})
    .map(([name, stat]) => ({ name, requests: stat.requests }))
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 5);

  const topUsers = Object.entries(usage.byUser ?? {})
    .map(([userId, stat]) => ({
      userId,
      name: stat.name || userId,
      requests: stat.requests,
    }))
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 5);

  const allQuotes = getGuildQuotes(guildId);
  const monthlyQuotes = allQuotes.filter(
    (q) => formatMonthKey(new Date(q.savedAt)) === monthKey,
  );

  const sortedMonthly = [...monthlyQuotes].sort(
    (a, b) => b.stars - a.stars || b.savedAt - a.savedAt,
  );
  const quotesAreAllTimeFallback =
    sortedMonthly.length === 0 && allQuotes.length > 0;
  const topQuotes = (
    sortedMonthly.length > 0
      ? sortedMonthly
      : [...allQuotes].sort((a, b) => b.stars - a.stars || b.savedAt - a.savedAt)
  ).slice(0, 3);

  return {
    monthKey,
    totalRequests: usage.requests,
    topFeatures,
    topUsers,
    monthlyQuoteCount: monthlyQuotes.length,
    topQuotes,
    quotesAreAllTimeFallback,
    vcStats: buildGuildVcStatsSummary(guildId, monthKey),
    thanksTop: getGuildThanksTop(guildId, monthKey, 5),
    totalThanks: getGuildThanksMonthly(guildId, monthKey)?.totalThanks ?? 0,
  };
}

export function buildRecapStatsSummaryForAI(data: MonthlyRecapData): string {
  const featureText =
    data.topFeatures.length > 0
      ? data.topFeatures.map((f, i) => `${i + 1}. ${f.name} (${f.requests}回)`).join(", ")
      : "記録なし";
  const userText =
    data.topUsers.length > 0
      ? data.topUsers.map((u, i) => `${i + 1}. ${u.name} (${u.requests}回)`).join(", ")
      : "記録なし";
  const quoteText =
    data.topQuotes.length > 0
      ? data.topQuotes
          .map((q) => `「${q.content.slice(0, 60)}」(${q.authorName} / ⭐${q.stars})`)
          .join(" / ")
      : "名言クリップなし";

  return [
    `総AI・Bot利用回数: ${data.totalRequests}回`,
    `人気コマンド・ゲーム: ${featureText}`,
    `アクティブメンバー: ${userText}`,
    `今月の名言登録数: ${data.monthlyQuoteCount}件`,
    `ピックアップ名言: ${quoteText}`,
  ].join("\n");
}

export function buildMonthlyRecapEmbed(
  guildName: string,
  data: MonthlyRecapData,
  editorial: string,
): EmbedBuilder {
  const monthLabel = formatMonthLabel(data.monthKey);
  const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];

  const featuresValue =
    data.topFeatures.length > 0
      ? data.topFeatures
          .map((f, i) => `${medals[i] ?? "•"} **${f.name}** — ${f.requests} 回`)
          .join("\n")
      : "_今月の利用記録はまだありません_";

  const usersValue =
    data.topUsers.length > 0
      ? data.topUsers
          .map((u, i) => `${medals[i] ?? "•"} **${u.name}** — ${u.requests} 回`)
          .join("\n")
      : "_今月の記録はまだありません_";

  const quotesValue =
    data.topQuotes.length > 0
      ? data.topQuotes
          .map(
            (q) =>
              `⭐ **${q.stars}** 「${q.content.replace(/\n/g, " ").slice(0, 80)}」 — _${q.authorName}_`,
          )
          .join("\n")
      : "_名言はまだ登録されていません（⭐リアクションでクリップできます）_";

  const vcSection =
    data.vcStats && data.vcStats.totalSeconds > 0
      ? [
          {
            name: `🎙️ 今月の通話（VC）MVP＆仲良しペア（計 ${formatVcDurationJp(data.vcStats.totalSeconds)}）`,
            value: [
              data.vcStats.topUsers
                .slice(0, 3)
                .map(
                  (u, i) =>
                    `${medals[i] ?? "•"} **${u.name}** (${formatVcDurationJp(u.seconds)})`,
                )
                .join(" / "),
              data.vcStats.topPairs.length > 0
                ? `🤝 仲良しペア: ${data.vcStats.topPairs
                    .slice(0, 2)
                    .map(
                      (p) =>
                        `**${p.nameA}×${p.nameB}** (${formatVcDurationJp(p.seconds)})`,
                    )
                    .join(" / ")}`
                : "",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        ]
      : [];

  const thanksSection =
    data.thanksTop && data.thanksTop.length > 0
      ? [
          {
            name: `🙏 今月のサンクス（ありがとう）MVP（計 ${data.totalThanks ?? 0} 回）`,
            value: data.thanksTop
              .slice(0, 3)
              .map(
                (u, i) =>
                  `${medals[i] ?? "•"} **${u.userName}** — **${u.count} 回**（+${u.coinsReceived.toLocaleString()} C）`,
              )
              .join("\n"),
          },
        ]
      : [];

  return new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle(`📰 ${guildName} 月間ハイライト新聞（${monthLabel}）`)
    .setDescription(editorial)
    .addFields(
      {
        name: "🎮 人気コマンド・ゲーム Top 5",
        value: featuresValue,
        inline: true,
      },
      {
        name: "🌟 アクティブメンバー Top 5",
        value: usersValue,
        inline: true,
      },
      ...vcSection,
      ...thanksSection,
      {
        name: data.quotesAreAllTimeFallback
          ? "⭐ 殿堂入り名言ピックアップ（通算）"
          : `⭐ 今月のベスト名言 Top ${data.topQuotes.length}`,
        value: quotesValue,
      },
      {
        name: "📊 今月のサマリー",
        value: `総利用回数: **${data.totalRequests} 回** ｜ 今月の名言クリップ: **${data.monthlyQuoteCount} 件**`,
      },
    )
    .setFooter({ text: `発行: サーバー月間ハイライト新聞 (/recap)` })
    .setTimestamp();
}

export interface RecapPublishPayload {
  embed: EmbedBuilder;
  files: AttachmentBuilder[];
  data: MonthlyRecapData;
  editorial: string;
  monthLabel: string;
  hasImage: boolean;
}

export async function generateRecapPayloadForGuild(
  guildId: string,
  guildName: string,
  monthKey: string,
  opts?: {
    useAi?: boolean;
    customEditorial?: string;
    includeImage?: boolean;
  },
): Promise<RecapPublishPayload> {
  const data = collectMonthlyRecapData(guildId, monthKey);
  const monthLabel = formatMonthLabel(monthKey);
  let editorial =
    opts?.customEditorial?.trim() ||
    `**【見出し】${monthLabel}の振り返りをお届け！**\n今月もたくさんの会話やゲームで盛り上がりました。来月もみんなで楽しい思い出を作っていきましょう！`;

  if (opts?.useAi !== false && !opts?.customEditorial?.trim()) {
    try {
      const summaryText = buildRecapStatsSummaryForAI(data);
      editorial = await generateMonthlyRecapEditorial(
        guildName,
        monthLabel,
        summaryText,
      );
    } catch (error) {
      console.error("[Recap] AI コラム生成エラー:", error);
    }
  }

  const embed = buildMonthlyRecapEmbed(guildName, data, editorial);
  const files: AttachmentBuilder[] = [];
  let hasImage = false;

  if (opts?.includeImage !== false) {
    const asset = await generateRecapNewspaperAsset({
      guildName,
      monthLabel,
      data,
      editorial,
    });
    if (asset.png) {
      files.push(new AttachmentBuilder(asset.png, { name: asset.filename }));
      embed.setImage(`attachment://${asset.filename}`);
      hasImage = true;
    }
  }

  return { embed, files, data, editorial, monthLabel, hasImage };
}

export async function generateRecapEmbedForGuild(
  guildId: string,
  guildName: string,
  monthKey: string,
): Promise<EmbedBuilder> {
  const payload = await generateRecapPayloadForGuild(
    guildId,
    guildName,
    monthKey,
    { includeImage: false },
  );
  return payload.embed;
}

let isCheckingRecaps = false;

async function checkMonthlyRecaps(client: Client): Promise<void> {
  if (isCheckingRecaps) return;
  const configs = getAllGuildRecapConfigs();
  if (configs.length === 0) return;

  isCheckingRecaps = true;
  try {
    const now = new Date();
    for (const cfg of configs) {
      const check = shouldSendMonthlyRecap(cfg, now);
      if (!check.due) continue;

      setGuildRecapConfig({
        ...cfg,
        lastSentMonth: check.targetMonthKey,
        updatedAt: Date.now(),
      });

      try {
        const guild =
          client.guilds.cache.get(cfg.guildId) ??
          (await client.guilds.fetch(cfg.guildId).catch(() => null));
        const channel = await client.channels.fetch(cfg.channelId);
        if (!channel || !channel.isTextBased() || !("send" in channel)) {
          continue;
        }
        const guildName = guild?.name ?? "サーバー";
        const payload = await generateRecapPayloadForGuild(
          cfg.guildId,
          guildName,
          check.targetMonthKey,
          { includeImage: true },
        );
        await channel.send({
          content: `📰 **${formatMonthLabel(check.targetMonthKey)}のサーバー月間ハイライト新聞**をお届けします！`,
          embeds: [payload.embed],
          files: payload.files,
        });
      } catch (error) {
        console.error(`[Recap] 自動発行エラー (guild=${cfg.guildId}):`, error);
      }
    }
  } finally {
    isCheckingRecaps = false;
  }
}

export function startRecapScheduler(client: Client): void {
  registerInterval("monthly-recap", CHECK_INTERVAL_MS, () => {
    void checkMonthlyRecaps(client);
  });
}
