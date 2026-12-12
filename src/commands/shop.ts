import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { getOrCreateCoinProfile } from "../discord/coinManager.js";
import {
  addGuildShopItem,
  type GuildShopItemKind,
  listGuildShopItems,
  listUserShopPurchases,
  purchaseGuildShopItem,
  refundFailedShopPurchase,
  removeGuildShopItem,
} from "../discord/guildShop.js";
import type { SlashCommand } from "./index.js";

const KIND_LABELS: Record<GuildShopItemKind, string> = {
  role: "🎭 限定ロール",
  nickname_ticket: "✏️ ニックネーム変更権",
  dj_priority: "🎵 Web DJ 優先リクエスト券",
  custom: "🎁 カスタム景品",
};

export const shopCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("shop")
    .setDescription(
      "貯めたコインで限定ロール・ニックネーム変更権・カスタム景品を購入できるサーバーショップ",
    )
    .addSubcommand((sub) =>
      sub.setName("list").setDescription("ショップの商品一覧と自分の残高を表示"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("buy")
        .setDescription("コインで商品を購入します")
        .addStringOption((opt) =>
          opt.setName("item").setDescription("商品名または ID").setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("nickname")
            .setDescription("ニックネーム変更権を購入する場合の新しいニックネーム"),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName("inventory").setDescription("自分の購入履歴・所持チケットを表示"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("ショップへ景品を出品します（管理者限定）")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("商品名").setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("price")
            .setDescription("価格 (コイン)")
            .setMinValue(1)
            .setMaxValue(1_000_000)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("kind")
            .setDescription("景品タイプ")
            .addChoices(
              { name: "🎭 限定ロール付与", value: "role" },
              { name: "✏️ ニックネーム変更権", value: "nickname_ticket" },
              { name: "🎵 Web DJ 優先リクエスト券", value: "dj_priority" },
              { name: "🎁 カスタム景品", value: "custom" },
            )
            .setRequired(true),
        )
        .addRoleOption((opt) =>
          opt.setName("role").setDescription("付与するロール（限定ロール時必須）"),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("stock")
            .setDescription("在庫数（省略時は無制限）")
            .setMinValue(1)
            .setMaxValue(9999),
        )
        .addStringOption((opt) =>
          opt.setName("description").setDescription("商品の説明"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("ショップから商品を削除します（管理者限定）")
        .addStringOption((opt) =>
          opt.setName("item").setDescription("商品名または ID").setRequired(true),
        ),
    ),

  async execute(interaction) {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ利用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const userName =
      (interaction.member &&
        "displayName" in interaction.member &&
        interaction.member.displayName) ||
      interaction.user.displayName ||
      interaction.user.username;

    if (sub === "list") {
      const items = listGuildShopItems(interaction.guildId);
      const profile = getOrCreateCoinProfile(
        interaction.guildId,
        interaction.user.id,
        userName,
      );
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(`🛍️ ${interaction.guild.name} ショップ`)
        .setDescription(
          `現在の残高: **${profile.balance.toLocaleString()} C**\n購入は \`/shop buy item:商品名\` で実行できます。`,
        )
        .setTimestamp();

      if (items.length === 0) {
        embed.addFields({
          name: "商品がまだありません",
          value: "管理者が `/shop add` で限定ロールやカスタム景品を出品できます。",
        });
      } else {
        for (const item of items.slice(0, 15)) {
          const stockText =
            item.stock === null
              ? "在庫: 無制限"
              : item.stock > 0
                ? `残り ${item.stock} 個`
                : "🔴 売り切れ";
          embed.addFields({
            name: `${KIND_LABELS[item.kind]} ${item.name} — **${item.price.toLocaleString()} C** (\`${item.id}\`)`,
            value: `${item.description}\n${stockText} ・ 累計購入 ${item.soldCount} 回`,
          });
        }
      }
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "inventory") {
      const history = listUserShopPurchases(
        interaction.guildId,
        interaction.user.id,
      );
      if (history.length === 0) {
        await interaction.reply({
          content: "まだショップで購入したアイテムはありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x38bdf8)
        .setTitle(`🎒 ${userName} のショップ購入履歴`)
        .setDescription(
          history
            .slice(0, 15)
            .map(
              (p) =>
                `• **${p.itemName}** (${KIND_LABELS[p.kind]} / ${p.price.toLocaleString()} C) — <t:${Math.floor(p.purchasedAt / 1000)}:R>`,
            )
            .join("\n"),
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "buy") {
      const itemQuery = interaction.options.getString("item", true);
      const newNick = interaction.options.getString("nickname")?.trim();
      const res = purchaseGuildShopItem({
        guildId: interaction.guildId,
        userId: interaction.user.id,
        userName,
        itemIdOrName: itemQuery,
        note: newNick ? `ニックネーム変更: ${newNick}` : undefined,
      });
      if (!res.ok || !res.item) {
        await interaction.reply({
          content: `❌ ${res.reason || "購入に失敗しました"}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      let effectText = "購入が完了しました！";
      try {
        const member = await interaction.guild.members.fetch(interaction.user.id);
        if (res.item.kind === "role" && res.item.roleId) {
          await member.roles.add(res.item.roleId, "Guild Shop Purchase");
          effectText = `🎭 ロール <@&${res.item.roleId}> を付与しました！`;
        } else if (res.item.kind === "nickname_ticket" && newNick) {
          await member.setNickname(newNick.slice(0, 32), "Guild Shop Purchase");
          effectText = `✏️ ニックネームを **${newNick.slice(0, 32)}** に変更しました！`;
        } else if (res.item.kind === "dj_priority") {
          effectText = "🎵 Web DJ 優先リクエスト券を獲得しました！";
        }
      } catch (err) {
        refundFailedShopPurchase(
          interaction.guildId,
          interaction.user.id,
          userName,
          res.item.id,
          res.item.price,
        );
        await interaction.reply({
          content: `❌ 景品の適用に失敗したため **${res.item.price.toLocaleString()} C** を全額返金しました: ${err instanceof Error ? err.message : String(err)}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.reply({
        content: `🛍️ **${res.item.name}** を **${res.item.price.toLocaleString()} C** で購入しました！\n${effectText}\n残高: **${(res.remainingBalance ?? 0).toLocaleString()} C**`,
      });
      return;
    }

    // 管理者専用: add / remove
    const isAdmin = Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
    );
    if (!isAdmin) {
      await interaction.reply({
        content: "商品の追加・削除にはサーバー管理権限が必要です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "add") {
      try {
        const kind = interaction.options.getString("kind", true) as GuildShopItemKind;
        const role = interaction.options.getRole("role");
        const created = addGuildShopItem({
          guildId: interaction.guildId,
          name: interaction.options.getString("name", true),
          price: interaction.options.getInteger("price", true),
          kind,
          roleId: role?.id,
          stock: interaction.options.getInteger("stock"),
          description: interaction.options.getString("description") ?? undefined,
        });
        await interaction.reply({
          content: `✅ ショップに **${created.name}**（${created.price.toLocaleString()} C / ID: \`${created.id}\`）を出品しました！`,
          flags: MessageFlags.Ephemeral,
        });
      } catch (err) {
        await interaction.reply({
          content: `❌ 出品エラー: ${err instanceof Error ? err.message : String(err)}`,
          flags: MessageFlags.Ephemeral,
        });
      }
      return;
    }

    if (sub === "remove") {
      const q = interaction.options.getString("item", true);
      const ok = removeGuildShopItem(interaction.guildId, q);
      await interaction.reply({
        content: ok
          ? `🗑️ 商品「${q}」をショップから削除しました。`
          : `該当する商品が見つかりませんでした: \`${q}\``,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
