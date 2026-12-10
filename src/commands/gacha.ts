import {
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildGachaCollectionEmbed,
  buildGachaComponents,
  buildGachaResultEmbed,
  executeGachaDraw,
  GACHA_ITEMS,
  GACHA_MULTI_COST,
  GACHA_PITY_MAX,
  GACHA_SINGLE_COST,
  getOrCreateCoinProfile,
  RARITY_META,
  type GachaRarity,
} from "../discord/coinManager.js";
import type { SlashCommand } from "./index.js";

export const gachaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("gacha")
    .setDescription(
      "サーバー内コインで回せるランダムガチャ（単発・10連SR以上確定・図鑑・UR限定称号）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("single")
        .setDescription(`1回ガチャを引きます（${GACHA_SINGLE_COST} コイン）`),
    )
    .addSubcommand((sub) =>
      sub
        .setName("multi")
        .setDescription(
          `10連ガチャを引きます（${GACHA_MULTI_COST} コイン・SR以上1枠確定）`,
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("collection")
        .setDescription("集めたガチャアイテム図鑑とコンプリート率を表示します")
        .addUserOption((opt) =>
          opt
            .setName("user")
            .setDescription("確認するメンバー（省略時は自分）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("rates")
        .setDescription("ガチャの排出確率・ダブり還元・ラインナップを確認します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const myName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;

    if (sub === "single" || sub === "multi") {
      const count: 1 | 10 = sub === "multi" ? 10 : 1;
      const result = executeGachaDraw(
        interaction.guildId,
        interaction.user.id,
        myName,
        count,
      );
      if (!result.ok) {
        await interaction.reply({
          content: `⚠️ ${result.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.reply({
        embeds: [buildGachaResultEmbed(myName, result)],
        components: buildGachaComponents(interaction.user.id),
      });
      return;
    }

    if (sub === "collection") {
      const target = interaction.options.getUser("user") ?? interaction.user;
      const targetMember = interaction.guild.members.cache.get(target.id);
      const targetName =
        targetMember?.displayName || target.displayName || target.username;
      const profile = getOrCreateCoinProfile(
        interaction.guildId,
        target.id,
        targetName,
      );
      await interaction.reply({
        embeds: [buildGachaCollectionEmbed(profile)],
      });
      return;
    }

    // rates
    const rarities: GachaRarity[] = ["UR", "SSR", "SR", "R"];
    const embed = new EmbedBuilder()
      .setColor(0x9b59b6)
      .setTitle("🎰 ガチャ排出確率＆ラインナップ")
      .setDescription(
        [
          `• **単発**: **${GACHA_SINGLE_COST} コイン** / **10連**: **${GACHA_MULTI_COST} コイン**（1回分お得＋10枠目 **SR 以上確定**）`,
          `• **🎯 UR 天井システム**: **${GACHA_PITY_MAX} 連** 以内に必ず **UR 確定**（UR 排出時にカウントリセット）`,
          "• UR を初めて当てると **限定称号** が自動解放されます！",
        ].join("\n"),
      );

    for (const r of rarities) {
      const meta = RARITY_META[r];
      const names = GACHA_ITEMS.filter((i) => i.rarity === r)
        .map((i) => `${i.emoji} ${i.name}`)
        .join(" / ");
      embed.addFields({
        name: `${meta.emoji} ${meta.label} — ${meta.weight}%（ダブり還元 +${meta.dupRefund}C）`,
        value: names,
      });
    }

    await interaction.reply({
      embeds: [embed],
      flags: MessageFlags.Ephemeral,
    });
  },
};
