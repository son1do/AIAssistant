import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  aggregateGuildStats,
  buildGuildStatsV2Payload,
  type StatsPeriodDays,
} from "../discord/statsManager.js";
import { getGuildActivityDaily } from "../state.js";
import type { SlashCommand } from "./index.js";

export const statsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("stats")
    .setDescription(
      "過去 7日／30日 のチャンネル別発言数・アクティブ時間帯・盛り上がり推移をグラフ表示します",
    )
    .addIntegerOption((opt) =>
      opt
        .setName("period")
        .setDescription("集計期間（省略時は過去 7 日間）")
        .addChoices(
          { name: "過去 7 日間（デフォルト）", value: 7 },
          { name: "過去 30 日間", value: 30 },
        )
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("public")
        .setDescription("チャンネル全員に見えるように表示する（省略時は ON）")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const rawPeriod = interaction.options.getInteger("period") ?? 7;
    const days: StatsPeriodDays = rawPeriod === 30 ? 30 : 7;
    const isPublic = interaction.options.getBoolean("public") ?? true;

    const daily = getGuildActivityDaily(interaction.guildId);
    const summary = aggregateGuildStats(daily, days);

    const payload = buildGuildStatsV2Payload(
      interaction.guild.name,
      summary,
      "trend",
      interaction.guild,
    );
    await interaction.reply({
      components: payload.components,
      flags: isPublic
        ? payload.flags
        : payload.flags | MessageFlags.Ephemeral,
    });
  },
};
