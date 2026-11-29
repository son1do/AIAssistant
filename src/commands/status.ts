import {
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { config } from "../config.js";
import {
  THINKING_LEVEL_LABELS,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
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
            `• **モデル**: \`${model}\`（予備: ${fallbacks}）`,
            `• **キャラ**: ${persona.label}`,
            `• **思考レベル**: ${THINKING_LEVEL_LABELS[thinkingKey]}`,
          ].join("\n"),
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

    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
