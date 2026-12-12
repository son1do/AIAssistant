import { SlashCommandBuilder } from "discord.js";
import {
  BRIEFING_CITY_PRESETS,
  buildMorningBriefingEmbed,
  getMorningBriefingConfig,
} from "../discord/morningBriefing.js";
import type { SlashCommand } from "./index.js";

export const briefingCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("briefing")
    .setDescription(
      "今日の天気・傘指数・洗濯指数・花粉目安・服装・本日予定を朝刊カードで表示します",
    )
    .addStringOption((opt) =>
      opt
        .setName("city")
        .setDescription("地域（省略時は設定済みの都市）")
        .addChoices(
          { name: "東京", value: "tokyo" },
          { name: "大阪", value: "osaka" },
          { name: "名古屋", value: "nagoya" },
          { name: "札幌", value: "sapporo" },
          { name: "仙台", value: "sendai" },
          { name: "広島", value: "hiroshima" },
          { name: "福岡", value: "fukuoka" },
          { name: "那覇", value: "naha" },
        ),
    ),

  async execute(interaction) {
    await interaction.deferReply();
    const base = getMorningBriefingConfig();
    const cityKey = interaction.options.getString("city");
    const preset = cityKey ? BRIEFING_CITY_PRESETS[cityKey] : undefined;
    const cfg = {
      ...base,
      guildId: interaction.guildId ?? base.guildId,
      ...(preset
        ? { cityName: preset.name, latitude: preset.lat, longitude: preset.lon }
        : {}),
    };
    try {
      const embed = await buildMorningBriefingEmbed(cfg);
      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      await interaction.editReply(
        `❌ ブリーフィング取得エラー: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  },
};
