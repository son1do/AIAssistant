import {
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildCoinBalanceEmbed,
  buildCoinLeaderboardEmbed,
  buyShopTitle,
  claimDailyCoinBonus,
  equipOwnedTitle,
  getOrCreateCoinProfile,
  SHOP_TITLES,
  transferGuildCoins,
} from "../discord/coinManager.js";
import { getGuildCoinUser, getGuildCoinUsers } from "../state.js";
import type { SlashCommand } from "./index.js";

export const coinCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("coin")
    .setDescription(
      "サーバー内通貨（デイリーボーナス・残高・ランキング・送金・称号ショップ）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("daily")
        .setDescription("1日1回のログインボーナスを受け取ります（連続ボーナス付き）"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("balance")
        .setDescription("所持コイン・装備称号・図鑑達成率を確認します")
        .addUserOption((opt) =>
          opt
            .setName("user")
            .setDescription("確認するメンバー（省略時は自分）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("top")
        .setDescription("サーバーの富豪ランキング Top 10 を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("pay")
        .setDescription("他のメンバーにコインを送金します")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("送金先のメンバー").setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("amount")
            .setDescription("送金するコイン枚数")
            .setMinValue(1)
            .setMaxValue(1_000_000)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("shop")
        .setDescription("コインで購入できる称号ショップ一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("buy")
        .setDescription("ショップから称号を購入して装備します")
        .addStringOption((opt) =>
          opt
            .setName("item")
            .setDescription("購入する称号")
            .addChoices(
              ...SHOP_TITLES.map((t) => ({
                name: `${t.title} (${t.price.toLocaleString()}C)`,
                value: t.id,
              })),
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("equip")
        .setDescription("所持している称号を装備します")
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("装備する称号")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.respond([]);
      return;
    }
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "title") {
      await interaction.respond([]);
      return;
    }
    const profile = getGuildCoinUser(interaction.guildId, interaction.user.id);
    const q = focused.value.trim().toLowerCase();
    const choices = (profile?.ownedTitles ?? [])
      .filter((t) => !q || t.toLowerCase().includes(q))
      .slice(0, 25)
      .map((t) => ({ name: t, value: t }));
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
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

    if (sub === "daily") {
      const res = claimDailyCoinBonus(
        interaction.guildId,
        interaction.user.id,
        myName,
      );
      if (!res.ok) {
        await interaction.reply({
          content: `⏳ 本日のデイリーボーナスは受け取り済みです！（現在の連続ログイン: **${res.streak} 日** / 所持: **${res.profile.balance.toLocaleString()} コイン**）`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: [
          `🪙 **デイリーログインボーナス受取！**`,
          `• **獲得**: **+${res.reward.toLocaleString()} コイン**（連続 **${res.streak} 日目** 🔥）`,
          `• **現在の残高**: **${res.profile.balance.toLocaleString()} コイン**`,
          "• `/gacha single` や `/coin shop` で使ってみよう！",
        ].join("\n"),
      });
      return;
    }

    if (sub === "balance") {
      const target = interaction.options.getUser("user") ?? interaction.user;
      const targetMember = interaction.guild?.members.cache.get(target.id);
      const targetName =
        targetMember?.displayName || target.displayName || target.username;
      const profile = getOrCreateCoinProfile(
        interaction.guildId,
        target.id,
        targetName,
      );
      const sorted = getGuildCoinUsers(interaction.guildId).sort(
        (a, b) => b.balance - a.balance,
      );
      const idx = sorted.findIndex((u) => u.userId === target.id);
      await interaction.reply({
        embeds: [buildCoinBalanceEmbed(profile, idx >= 0 ? idx + 1 : undefined)],
      });
      return;
    }

    if (sub === "top") {
      await interaction.reply({
        embeds: [
          buildCoinLeaderboardEmbed(
            interaction.guild?.name ?? "サーバー",
            interaction.guildId,
          ),
        ],
      });
      return;
    }

    if (sub === "pay") {
      const target = interaction.options.getUser("user", true);
      if (target.bot) {
        await interaction.reply({
          content: "⚠️ Bot には送金できません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const amount = interaction.options.getInteger("amount", true);
      const targetName = target.displayName || target.username;
      const res = transferGuildCoins(
        interaction.guildId,
        interaction.user.id,
        myName,
        target.id,
        targetName,
        amount,
      );
      if (!res.ok) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: `💸 **${myName}** さんから <@${target.id}> さんへ **${amount.toLocaleString()} コイン** 送金しました！（残高: **${res.fromProfile!.balance.toLocaleString()} コイン**）`,
      });
      return;
    }

    if (sub === "shop") {
      const profile = getOrCreateCoinProfile(
        interaction.guildId,
        interaction.user.id,
        myName,
      );
      const ownedSet = new Set(profile.ownedTitles ?? []);
      const lines = SHOP_TITLES.map((t) => {
        const owned = ownedSet.has(t.title) ? " ✅所持済" : "";
        return `• **${t.title}** — **${t.price.toLocaleString()} コイン**${owned}\n  └ ${t.description}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle("🛍️ 称号ショップ")
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({
          text: `現在の残高: ${(profile.balance ?? 0).toLocaleString()} コイン ／ 購入は /coin buy`,
        });
      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "buy") {
      const itemId = interaction.options.getString("item", true);
      const res = buyShopTitle(
        interaction.guildId,
        interaction.user.id,
        myName,
        itemId,
      );
      if (!res.ok) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: `🎉 称号「**${res.item!.title}**」を購入して装備しました！（残高: **${res.profile!.balance.toLocaleString()} コイン**）`,
      });
      return;
    }

    if (sub === "equip") {
      const title = interaction.options.getString("title", true);
      const res = equipOwnedTitle(
        interaction.guildId,
        interaction.user.id,
        myName,
        title,
      );
      if (!res.ok) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: `✨ 称号「**${title}**」を装備しました！`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
