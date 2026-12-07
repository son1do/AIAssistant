import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { getFortuneCoinReward } from "../discord/coinManager.js";
import { formatLocalDateKey } from "../discord/digestTime.js";
import { buildFortuneEmbed, rollFortuneRank } from "../discord/fortune.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateDailyFortuneContent } from "../gemini.js";
import {
  addGuildCoins,
  getUserDailyFortune,
  setUserDailyFortune,
  type DailyFortuneEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const fortuneCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("fortune")
    .setDescription(
      "1日1回引ける AI おみくじ（超大吉〜大凶・ラッキーアイテム・助言を毎回生成）",
    )
    .addStringOption((option) =>
      option
        .setName("focus")
        .setDescription("今日気になっているテーマ（例: 仕事 / 恋愛 / ゲーム運 / 勉強、任意）")
        .setMaxLength(40)
        .setRequired(false),
    )
    .addBooleanOption((option) =>
      option
        .setName("public")
        .setDescription("チャンネル全員に公開表示する（省略時は公開）")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const focus = interaction.options.getString("focus")?.trim() || undefined;
    const isPublic = interaction.options.getBoolean("public") ?? true;
    const dateKey = formatLocalDateKey(new Date());
    const userName = interaction.user.displayName || interaction.user.username;

    const existing = getUserDailyFortune(interaction.user.id, dateKey);
    if (existing) {
      const embed = buildFortuneEmbed(userName, existing, true);
      await interaction.reply({ embeds: [embed], flags: isPublic ? undefined : MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: isPublic ? undefined : MessageFlags.Ephemeral });
    try {
      const rank = rollFortuneRank();
      const generated = await generateDailyFortuneContent(
        rank,
        dateKey,
        userName,
        focus,
      );
      const entry: DailyFortuneEntry = {
        dateKey,
        rank,
        ...generated,
      };
      setUserDailyFortune(interaction.user.id, entry);

      const embed = buildFortuneEmbed(userName, entry, false);
      if (interaction.guildId) {
        const coinReward = getFortuneCoinReward(rank);
        addGuildCoins(interaction.guildId, interaction.user.id, userName, coinReward);
        embed.addFields({
          name: "🪙 おみくじご利益ボーナス",
          value: `**+${coinReward.toLocaleString()} コイン** を獲得しました！`,
        });
      }
      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Gemini API error (/fortune):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
