import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  type Guild,
  type Message,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import {
  getGuildActivityDaily,
  recordGuildMessageActivity,
} from "../state.js";
import type { GuildDailyActivityBucket } from "../state/types.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

export type StatsPeriodDays = 7 | 30;
export type StatsViewTab = "trend" | "ranking";

export const STATS_BUTTON_PREFIX = "stats:";

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"] as const;
const SPARK_CHARS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;

export interface DailySeriesPoint {
  dateKey: string;
  label: string;
  count: number;
}

export interface RankedChannelStat {
  channelId: string;
  count: number;
  ratio: number;
}

export interface RankedUserStat {
  userId: string;
  userName: string;
  count: number;
  ratio: number;
}

export interface HourlyBlockStat {
  label: string;
  startHour: number;
  count: number;
}

export interface GuildStatsSummary {
  days: StatsPeriodDays;
  totalMessages: number;
  prevTotalMessages: number;
  deltaPercent: number | null;
  activeUsers: number;
  activeChannels: number;
  dailyAvg: number;
  peakDay: DailySeriesPoint | null;
  peakHourBlock: HourlyBlockStat | null;
  dailySeries: DailySeriesPoint[];
  topChannels: RankedChannelStat[];
  topUsers: RankedUserStat[];
  hourlyBlocks: HourlyBlockStat[];
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function formatLocalDateKey(date: Date): string {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function recordMessageForStats(message: Message): void {
  if (message.author.bot) return;
  if (!message.guildId) return;

  const userName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;

  recordGuildMessageActivity(
    message.guildId,
    message.channelId,
    message.author.id,
    userName,
    message.createdAt,
  );
}

export function buildBar(value: number, maxValue: number, width = 10): string {
  if (maxValue <= 0 || value <= 0) {
    return "░".repeat(width);
  }
  const filled = Math.max(1, Math.round((value / maxValue) * width));
  return "█".repeat(Math.min(width, filled)) + "░".repeat(Math.max(0, width - filled));
}

export function buildSparkline(values: number[]): string {
  if (values.length === 0) return "";
  const maxVal = Math.max(...values);
  if (maxVal <= 0) return SPARK_CHARS[0].repeat(values.length);
  return values
    .map((v) => {
      if (v <= 0) return SPARK_CHARS[0];
      const idx = Math.min(
        SPARK_CHARS.length - 1,
        Math.max(1, Math.round((v / maxVal) * (SPARK_CHARS.length - 1))),
      );
      return SPARK_CHARS[idx];
    })
    .join("");
}

export function aggregateGuildStats(
  dailyMap: Record<string, GuildDailyActivityBucket>,
  days: StatsPeriodDays,
  now: Date = new Date(),
): GuildStatsSummary {
  const baseMs = now.getTime();

  const dailySeries: DailySeriesPoint[] = [];
  const channelTotals = new Map<string, number>();
  const userTotals = new Map<string, { name: string; count: number }>();
  const hourCounts = new Array<number>(24).fill(0);

  let totalMessages = 0;

  for (let offset = days - 1; offset >= 0; offset--) {
    const d = new Date(baseMs - offset * 86_400_000);
    const jst = new Date(d.getTime() + JST_OFFSET_MS);
    const dateKey = formatLocalDateKey(d);
    const label = `${String(jst.getUTCMonth() + 1).padStart(2, "0")}/${String(jst.getUTCDate()).padStart(2, "0")}(${WEEKDAYS_JA[jst.getUTCDay()]})`;
    const bucket = dailyMap[dateKey];
    const count = bucket?.messages ?? 0;

    dailySeries.push({ dateKey, label, count });
    totalMessages += count;

    if (bucket) {
      for (const [chId, cnt] of Object.entries(bucket.byChannel)) {
        channelTotals.set(chId, (channelTotals.get(chId) ?? 0) + cnt);
      }
      for (const [hKey, cnt] of Object.entries(bucket.byHour)) {
        const h = Number(hKey);
        if (Number.isInteger(h) && h >= 0 && h < 24) {
          hourCounts[h] += cnt;
        }
      }
      for (const [uid, u] of Object.entries(bucket.byUser)) {
        const prev = userTotals.get(uid);
        userTotals.set(uid, {
          name: u.name || prev?.name || uid,
          count: (prev?.count ?? 0) + u.count,
        });
      }
    }
  }

  // 前期間（比較用）
  let prevTotalMessages = 0;
  for (let offset = days * 2 - 1; offset >= days; offset--) {
    const d = new Date(baseMs - offset * 86_400_000);
    const bucket = dailyMap[formatLocalDateKey(d)];
    prevTotalMessages += bucket?.messages ?? 0;
  }

  const deltaPercent =
    prevTotalMessages > 0
      ? ((totalMessages - prevTotalMessages) / prevTotalMessages) * 100
      : null;

  const topChannels: RankedChannelStat[] = [...channelTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([channelId, count]) => ({
      channelId,
      count,
      ratio: totalMessages > 0 ? (count / totalMessages) * 100 : 0,
    }));

  const topUsers: RankedUserStat[] = [...userTotals.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5)
    .map(([userId, u]) => ({
      userId,
      userName: u.name,
      count: u.count,
      ratio: totalMessages > 0 ? (u.count / totalMessages) * 100 : 0,
    }));

  const hourlyBlocks: HourlyBlockStat[] = [];
  for (let start = 0; start < 24; start += 3) {
    const count =
      hourCounts[start] + hourCounts[start + 1] + hourCounts[start + 2];
    const label = `${String(start).padStart(2, "0")}-${String(start + 3).padStart(2, "0")}時`;
    hourlyBlocks.push({ label, startHour: start, count });
  }

  const peakDay =
    dailySeries.reduce<DailySeriesPoint | null>((best, cur) => {
      if (cur.count <= 0) return best;
      if (!best || cur.count > best.count) return cur;
      return best;
    }, null);

  const peakHourBlock =
    hourlyBlocks.reduce<HourlyBlockStat | null>((best, cur) => {
      if (cur.count <= 0) return best;
      if (!best || cur.count > best.count) return cur;
      return best;
    }, null);

  return {
    days,
    totalMessages,
    prevTotalMessages,
    deltaPercent,
    activeUsers: userTotals.size,
    activeChannels: channelTotals.size,
    dailyAvg: totalMessages / days,
    peakDay,
    peakHourBlock,
    dailySeries,
    topChannels,
    topUsers,
    hourlyBlocks,
  };
}

function formatDeltaBadge(deltaPercent: number | null): string {
  if (deltaPercent === null) return "（前期間データなし）";
  const rounded = deltaPercent.toFixed(1);
  if (deltaPercent > 0.05) return `（前期比 🔺+${rounded}%）`;
  if (deltaPercent < -0.05) return `（前期比 🔻${rounded}%）`;
  return "（前期比 ±0.0%）";
}

function formatTrendSection(summary: GuildStatsSummary): string {
  if (summary.totalMessages === 0) {
    return "まだ記録がありません。会話が増えると自動でグラフ化されます！";
  }

  if (summary.days === 7) {
    const maxVal = Math.max(...summary.dailySeries.map((d) => d.count));
    const lines = summary.dailySeries.map(
      (d) => `${d.label} ${buildBar(d.count, maxVal, 10)} ${String(d.count).padStart(4)}件`,
    );
    return `\`\`\`text\n${lines.join("\n")}\n\`\`\``;
  }

  // 30日モード: 30日スパークライン + 5日ごと6区間の棒グラフ
  const spark = buildSparkline(summary.dailySeries.map((d) => d.count));
  const buckets: Array<{ label: string; count: number }> = [];
  for (let i = 0; i < summary.dailySeries.length; i += 5) {
    const slice = summary.dailySeries.slice(i, i + 5);
    const startLabel = slice[0].label.slice(0, 5);
    const endLabel = slice[slice.length - 1].label.slice(0, 5);
    const sum = slice.reduce((acc, cur) => acc + cur.count, 0);
    buckets.push({ label: `${startLabel}-${endLabel}`, count: sum });
  }
  const maxBucket = Math.max(...buckets.map((b) => b.count));
  const lines = buckets.map(
    (b) => `${b.label} ${buildBar(b.count, maxBucket, 10)} ${String(b.count).padStart(4)}件`,
  );
  return `日別トレンド: \`${spark}\`\n\`\`\`text\n${lines.join("\n")}\n\`\`\``;
}

function formatHourlySection(summary: GuildStatsSummary): string {
  if (summary.totalMessages === 0) {
    return "データなし";
  }
  const maxVal = Math.max(...summary.hourlyBlocks.map((b) => b.count));
  const lines = summary.hourlyBlocks.map((b) => {
    const mark =
      summary.peakHourBlock && b.startHour === summary.peakHourBlock.startHour
        ? " ★"
        : "";
    return `${b.label} ${buildBar(b.count, maxVal, 10)} ${String(b.count).padStart(4)}件${mark}`;
  });
  return `\`\`\`text\n${lines.join("\n")}\n\`\`\``;
}

function formatChannelSection(summary: GuildStatsSummary): string {
  if (summary.topChannels.length === 0) {
    return "データなし";
  }
  const maxVal = summary.topChannels[0].count;
  return summary.topChannels
    .map(
      (c, i) =>
        `**${i + 1}.** <#${c.channelId}> \`${buildBar(c.count, maxVal, 8)}\` **${c.count}件** (${c.ratio.toFixed(1)}%)`,
    )
    .join("\n")
    .slice(0, 1020);
}

function formatUserSection(summary: GuildStatsSummary): string {
  if (summary.topUsers.length === 0) {
    return "データなし";
  }
  const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
  return summary.topUsers
    .map(
      (u, i) =>
        `${medals[i] ?? `${i + 1}.`} **${u.userName}** — **${u.count}件** (${u.ratio.toFixed(1)}%)`,
    )
    .join("\n")
    .slice(0, 1020);
}

export function buildGuildStatsEmbed(
  guildName: string,
  summary: GuildStatsSummary,
): EmbedBuilder {
  const peakDayText = summary.peakDay
    ? `${summary.peakDay.label}（${summary.peakDay.count}件）`
    : "なし";
  const peakHourText = summary.peakHourBlock
    ? `${summary.peakHourBlock.label}（${summary.peakHourBlock.count}件）`
    : "なし";

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`📊 ${guildName} サーバー統計（過去 ${summary.days} 日間）`)
    .setDescription(
      [
        `• **総発言数**: **${summary.totalMessages.toLocaleString()}件** ${formatDeltaBadge(summary.deltaPercent)}`,
        `• **1日平均**: **${summary.dailyAvg.toFixed(1)}件/日** / **アクティブ人数**: **${summary.activeUsers}人** / **稼働チャンネル**: **${summary.activeChannels}件**`,
        `• **最も盛り上がった日**: ${peakDayText} / **ピーク時間帯**: ${peakHourText}`,
      ].join("\n"),
    )
    .addFields(
      {
        name: `📈 盛り上がり推移（過去 ${summary.days} 日）`,
        value: formatTrendSection(summary).slice(0, 1020),
      },
      {
        name: "💬 チャンネル別発言数 Top 6",
        value: formatChannelSection(summary),
      },
      {
        name: "⏰ アクティブ時間帯（3時間ごと・★ピーク）",
        value: formatHourlySection(summary).slice(0, 1020),
      },
      {
        name: "🏆 アクティブメンバー Top 5",
        value: formatUserSection(summary),
      },
    )
    .setFooter({
      text: "下のボタンで 7日 / 30日 を切り替えられます（直近60日分を自動保持）",
    })
    .setTimestamp();
}

export function buildGuildStatsComponents(
  selectedDays: StatsPeriodDays,
): ActionRowBuilder<ButtonBuilder>[] {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${STATS_BUTTON_PREFIX}7`)
        .setLabel("📅 過去 7 日")
        .setStyle(
          selectedDays === 7 ? ButtonStyle.Primary : ButtonStyle.Secondary,
        )
        .setDisabled(selectedDays === 7),
      new ButtonBuilder()
        .setCustomId(`${STATS_BUTTON_PREFIX}30`)
        .setLabel("📆 過去 30 日")
        .setStyle(
          selectedDays === 30 ? ButtonStyle.Primary : ButtonStyle.Secondary,
        )
        .setDisabled(selectedDays === 30),
    ),
  ];
}

export function buildGuildStatsV2Payload(
  guildName: string,
  summary: GuildStatsSummary,
  tab: StatsViewTab = "trend",
  guild?: Pick<Guild, "emojis"> | null,
) {
  const emojis = resolveGuildUiEmojis(guild);
  const peakDayText = summary.peakDay
    ? `${summary.peakDay.label}（${summary.peakDay.count.toLocaleString()}件）`
    : "なし";
  const peakHourText = summary.peakHourBlock
    ? `${summary.peakHourBlock.label}（${summary.peakHourBlock.count.toLocaleString()}件）`
    : "なし";
  const nextDays: StatsPeriodDays = summary.days === 7 ? 30 : 7;

  const headerText = [
    `### 📊 ${guildName} サーバー統計（過去 ${summary.days} 日間）`,
    `• 総発言数: **${summary.totalMessages.toLocaleString()}件** ${formatDeltaBadge(summary.deltaPercent)}`,
    `• 1日平均: **${summary.dailyAvg.toFixed(1)}件/日** / アクティブ: **${summary.activeUsers}人** / 稼働Ch: **${summary.activeChannels}件**`,
    `• ピーク日: ${peakDayText} / ピーク時間帯: ${peakHourText}`,
  ].join("\n");

  const tabRow =
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${STATS_BUTTON_PREFIX}${summary.days}:trend`)
        .setLabel("推移＆時間帯")
        .setEmoji("📈")
        .setStyle(
          tab === "trend" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        ),
      new ButtonBuilder()
        .setCustomId(`${STATS_BUTTON_PREFIX}${summary.days}:ranking`)
        .setLabel("チャンネル＆メンバー")
        .setEmoji("🏆")
        .setStyle(
          tab === "ranking" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        ),
    );

  const bodyText =
    tab === "trend"
      ? [
          `**📈 盛り上がり推移（過去 ${summary.days} 日）**\n${formatTrendSection(summary).slice(0, 1200)}`,
          `**⏰ アクティブ時間帯（3時間ごと・★ピーク）**\n${formatHourlySection(summary).slice(0, 1200)}`,
        ].join("\n\n")
      : [
          `**💬 チャンネル別発言数 Top 6**\n${formatChannelSection(summary)}`,
          `**🏆 アクティブメンバー Top 5**\n${formatUserSection(summary)}`,
        ].join("\n\n");

  const container = new ContainerBuilder()
    .setAccentColor(0x5865f2)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(headerText),
        )
        .setButtonAccessory(
          new ButtonBuilder()
            .setCustomId(`${STATS_BUTTON_PREFIX}${nextDays}:${tab}`)
            .setLabel(`過去 ${nextDays} 日へ切替`)
            .setEmoji(emojis.wait)
            .setStyle(ButtonStyle.Secondary),
        ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(tabRow)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyText))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# 直近60日分を自動保持 ・ 右上ボタンで 7日/30日 切替",
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export async function handleStatsButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(STATS_BUTTON_PREFIX)) return false;
  if (!interaction.guildId || !interaction.guild) return true;

  const rest = interaction.customId.slice(STATS_BUTTON_PREFIX.length);
  const [rawDays, rawTab] = rest.split(":");
  const days: StatsPeriodDays = rawDays === "30" ? 30 : 7;
  const tab: StatsViewTab = rawTab === "ranking" ? "ranking" : "trend";
  const daily = getGuildActivityDaily(interaction.guildId);
  const summary = aggregateGuildStats(daily, days);
  const payload = buildGuildStatsV2Payload(
    interaction.guild.name,
    summary,
    tab,
    interaction.guild,
  );

  await interaction.update({
    embeds: [],
    components: payload.components,
  });
  return true;
}
