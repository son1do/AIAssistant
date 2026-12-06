import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildLeaderboardEmbed,
  buildLeaderboardEntries,
  buildPlayerLeaderboardDetailEmbed,
} from "../discord/leaderboard.js";
import {
  getOgiriCareerStats,
  getRankingCareerStats,
  getSynchroServerStats,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const leaderboardCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription(
      "大喜利・ランキング・シンクロの通算戦績を横断した総合ゲームランキングを表示します",
    )
    .addUserOption((option) =>
      option
        .setName("user")
        .setDescription("特定プレイヤーの総合戦績詳細を確認（任意）")
        .setRequired(false),
    )
    .addBooleanOption((option) =>
      option
        .setName("public")
        .setDescription("チャンネル全員に公開表示する（省略時は公開）")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const targetUser = interaction.options.getUser("user");
    const isPublic = interaction.options.getBoolean("public") ?? true;
    const scopeId = interaction.guildId ?? interaction.channelId;
    const scopeName = interaction.guild?.name ?? "このチャンネル";

    const entries = buildLeaderboardEntries({
      ogiri: getOgiriCareerStats(scopeId),
      ranking: getRankingCareerStats(scopeId),
      synchro: getSynchroServerStats(scopeId),
    });

    const embed = targetUser
      ? buildPlayerLeaderboardDetailEmbed(
          scopeName,
          entries,
          targetUser.id,
          targetUser.displayName || targetUser.username,
        )
      : buildLeaderboardEmbed(scopeName, entries, 10);

    await interaction.reply({ embeds: [embed], flags: isPublic ? undefined : MessageFlags.Ephemeral });
  },
};
