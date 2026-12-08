import {
  MessageFlags,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { config } from "../config.js";
import { formatLocalDateKey } from "../discord/digestTime.js";
import {
  estimateUsageCostUsd,
  formatCostSummary,
  formatModelBreakdown,
  formatMonthKey,
} from "../discord/usage.js";
import {
  THINKING_LEVEL_LABELS,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
  getDailyUsage,
  getGeminiBillingConfig,
  getMonthlyUsage,
  getStateStats,
} from "../state.js";
import type { SlashCommand } from "./index.js";

function formatUptime(totalSeconds: number): string {
  const sec = Math.floor(totalSeconds);
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}日`);
  if (hours > 0 || parts.length > 0) parts.push(`${hours}時間`);
  if (minutes > 0 || parts.length > 0) parts.push(`${minutes}分`);
  parts.push(`${seconds}秒`);
  return parts.join(" ");
}

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const statusCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("status")
    .setDescription("Botの稼働時間・Ping・メモリ使用量・設定状況を表示します"),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const stats = getStateStats();
    const mem = process.memoryUsage();
    const ping = interaction.client.ws.ping;
    const model = getChannelModel(interaction.channelId);
    const persona = getChannelPersona(interaction.channelId);
    const thinkingKey = getChannelThinkingLevelKey(interaction.channelId);
    const fallbacks =
      config.geminiFallbackModels.length > 0
        ? config.geminiFallbackModels.map((m) => `\`${m}\``).join(", ")
        : "なし";

    const now = new Date();
    const todayKey = formatLocalDateKey(now);
    const monthKey = formatMonthKey(now);
    const todayUsage = getDailyUsage(todayKey);
    const monthUsage = getMonthlyUsage(monthKey);
    const monthCostUsd = estimateUsageCostUsd(monthUsage);
    const geminiBilling = getGeminiBillingConfig();
    const geminiBillingLabel = geminiBilling.enabled
      ? "🟢 有効"
      : `⏸️ 停止中${geminiBilling.reason ? `（${geminiBilling.reason}）` : ""}`;

    const embed = new EmbedBuilder()
      .setColor(0x34a853)
      .setTitle("📈 AI Assistant 稼働状況")
      .addFields(
        {
          name: "⏱️ 稼働時間",
          value: formatUptime(process.uptime()),
          inline: true,
        },
        {
          name: "🏓 Discord Ping",
          value: ping >= 0 ? `${ping} ms` : "計測中",
          inline: true,
        },
        {
          name: "💾 メモリ使用量",
          value: `RSS: ${formatMb(mem.rss)}\nHeap: ${formatMb(mem.heapUsed)}`,
          inline: true,
        },
        {
          name: "🤖 このチャンネルの設定",
          value: [
            `• **Gemini API 課金機能**: ${geminiBillingLabel}`,
            `• **モデル**: \`${model}\`（予備: ${fallbacks}）`,
            `• **キャラ**: ${persona.label}`,
            `• **思考レベル**: ${THINKING_LEVEL_LABELS[thinkingKey]}`,
          ].join("\n"),
        },
        {
          name: `🪙 Gemini API 使用量（${monthKey}）`,
          value: [
            `• **今日 (${todayKey})**: **${todayUsage.requests.toLocaleString("ja-JP")}回** / **${todayUsage.totalTokens.toLocaleString("ja-JP")}** tokens`,
            `• **今月 (${monthKey})**: **${monthUsage.requests.toLocaleString("ja-JP")}回** / **${monthUsage.totalTokens.toLocaleString("ja-JP")}** tokens（入力 ${monthUsage.promptTokens.toLocaleString("ja-JP")} / 出力 ${monthUsage.candidatesTokens.toLocaleString("ja-JP")} / 思考 ${monthUsage.thoughtsTokens.toLocaleString("ja-JP")}）`,
            `• **概算コスト目安**: **${formatCostSummary(monthCostUsd)}**（※無料枠は ¥0）`,
            `• **モデル別（今月）**:\n${formatModelBreakdown(monthUsage, 3)}`,
          ]
            .join("\n")
            .slice(0, 1020),
        },
        {
          name: "📊 保存・稼働データ",
          value: [
            `• 会話履歴保持中: **${stats.activeHistories}** チャンネル`,
            `• 登録リマインダー: **${stats.reminders}** 件`,
            `• デイリーダイジェスト: **${stats.digests}** チャンネル`,
            `• 記憶メモ: **${stats.memories}** 件`,
            `• 専用チャットスレッド: **${stats.chatThreads}** 件`,
            `• カスタム設定数: キャラ **${stats.personas}** / 思考 **${stats.thinkingLevels}** / モデル **${stats.models}**`,
          ].join("\n"),
        },
      )
      .setFooter({
        text: `Node.js ${process.version} • 参加サーバー数: ${interaction.client.guilds.cache.size}`,
      })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
