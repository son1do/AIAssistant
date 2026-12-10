import {
  EmbedBuilder,
  GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildCoinBalanceEmbed,
  buildCoinGuideEmbed,
  buildCoinLeaderboardEmbed,
  buyCustomTitle,
  buyShopTitle,
  chargeCustomRolePurchase,
  claimDailyCoinBonus,
  CUSTOM_ROLE_EDIT_PRICE,
  CUSTOM_ROLE_PRICE,
  CUSTOM_TITLE_PRICE,
  equipOwnedTitle,
  getOrCreateCoinProfile,
  parseCustomRoleColor,
  performCoinWork,
  playCoinFlip,
  playCoinSlot,
  refundCoinAmount,
  saveUserCustomRoleId,
  SHOP_TITLES,
  transferGuildCoins,
  type CoinFlipSide,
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
    )
    .addSubcommand((sub) =>
      sub
        .setName("work")
        .setDescription("30分おきにお仕事して +50〜150 コイン稼ぎます（大成功で2倍！）"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("flip")
        .setDescription("コインを賭けて表・裏当て勝負！（的中で 2 倍）")
        .addIntegerOption((opt) =>
          opt
            .setName("bet")
            .setDescription("掛け金（10〜5,000 コイン）")
            .setMinValue(10)
            .setMaxValue(5000)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("side")
            .setDescription("予想する面")
            .addChoices(
              { name: "🪙 表 (Heads)", value: "heads" },
              { name: "🦅 裏 (Tails)", value: "tails" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("slot")
        .setDescription("3リールミニスロット！（2揃い1.5倍 / 3揃い5倍 / 777で15倍！）")
        .addIntegerOption((opt) =>
          opt
            .setName("bet")
            .setDescription("掛け金（10〜2,000 コイン）")
            .setMinValue(10)
            .setMaxValue(2000)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("custom-title")
        .setDescription(
          `好きな文字列で専用カスタム称号を購入＆装備します（${CUSTOM_TITLE_PRICE.toLocaleString()} コイン）`,
        )
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("作成する称号（2〜20文字）")
            .setMinLength(2)
            .setMaxLength(20)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("custom-role")
        .setDescription(
          `好きな色の専用カスタムロールを作成／変更します（初回 ${CUSTOM_ROLE_PRICE.toLocaleString()}C / 変更 ${CUSTOM_ROLE_EDIT_PRICE.toLocaleString()}C）`,
        )
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("ロール名（1〜32文字）")
            .setMinLength(1)
            .setMaxLength(32)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("color")
            .setDescription("ロールの色（例: #ff66aa / 赤 / 青 / 金 / 紫 / ピンク / 水色）")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("guide")
        .setDescription("コインを稼ぐ手段と使う手段の一覧を表示します")
        .addBooleanOption((opt) =>
          opt
            .setName("public")
            .setDescription("チャンネル全員に公開表示する（省略時は自分のみ表示）")
            .setRequired(false),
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
      lines.push(
        "",
        "**✨ プレミアム・カスタム特典**",
        `• **専用カスタム称号**（\`/coin custom-title\`） — **${CUSTOM_TITLE_PRICE.toLocaleString()} コイン**\n  └ 好きな文字（2〜20文字）で世界に1つのオリジナル称号を作成＆装備`,
        `• **専用カスタムロール**（\`/coin custom-role\`） — 初回 **${CUSTOM_ROLE_PRICE.toLocaleString()} コイン** / 変更 **${CUSTOM_ROLE_EDIT_PRICE.toLocaleString()} コイン**${profile.customRoleId ? ` ✅所持中 (<@&${profile.customRoleId}>)` : ""}\n  └ 好きな名前＆好きな色（HEX / プリセット）の自分専用ロールを作成＆付与`,
      );
      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle("🛍️ コインショップ（称号＆カスタム特典）")
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({
          text: `現在の残高: ${(profile.balance ?? 0).toLocaleString()} コイン ／ 購入は /coin buy ・ /coin custom-title ・ /coin custom-role`,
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
      return;
    }

    if (sub === "custom-title") {
      const rawTitle = interaction.options.getString("title", true);
      const res = buyCustomTitle(
        interaction.guildId,
        interaction.user.id,
        myName,
        rawTitle,
      );
      if (!res.ok) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: `✨ 専用カスタム称号「**${res.title}**」を購入して装備しました！（-${res.cost.toLocaleString()} C / 残高: **${res.profile!.balance.toLocaleString()} C**）`,
      });
      return;
    }

    if (sub === "custom-role") {
      if (!interaction.guild) return;
      const roleName = interaction.options.getString("name", true).trim();
      const colorInput = interaction.options.getString("color", true).trim();
      const colorNum = parseCustomRoleColor(colorInput);
      if (colorNum === null) {
        await interaction.reply({
          content:
            "⚠️ 色の指定が正しくありません。`#ff66aa` のような 6 桁 HEX コード、または `赤 / 青 / 緑 / 金 / 紫 / ピンク / 水色 / オレンジ / 白 / 黒` を指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const me = interaction.guild.members.me;
      if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
        await interaction.reply({
          content: "⚠️ Bot に「ロールの管理 (Manage Roles)」権限がないためカスタムロールを作成できません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const member =
        interaction.member instanceof GuildMember
          ? interaction.member
          : await interaction.guild.members
              .fetch(interaction.user.id)
              .catch(() => null);
      if (!member) {
        await interaction.reply({
          content: "⚠️ メンバー情報を取得できませんでした。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const profile = getOrCreateCoinProfile(
        interaction.guildId,
        interaction.user.id,
        myName,
      );
      const existingRole = profile.customRoleId
        ? interaction.guild.roles.cache.get(profile.customRoleId) ??
          (await interaction.guild.roles.fetch(profile.customRoleId).catch(() => null))
        : null;
      const canEditExisting = Boolean(
        existingRole && existingRole.position < me.roles.highest.position,
      );

      const charge = chargeCustomRolePurchase(
        interaction.guildId,
        interaction.user.id,
        myName,
        canEditExisting,
      );
      if (!charge.ok) {
        await interaction.reply({
          content: `⚠️ ${charge.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();
      try {
        let role = canEditExisting ? existingRole : null;
        if (role) {
          role = await role.edit({
            name: roleName,
            color: colorNum,
            reason: `カスタムロール更新 (${myName})`,
          });
        } else {
          role = await interaction.guild.roles.create({
            name: roleName,
            color: colorNum,
            permissions: [],
            reason: `コインショップ カスタムロール購入 (${myName})`,
          });
          saveUserCustomRoleId(
            interaction.guildId,
            interaction.user.id,
            myName,
            role.id,
          );
        }
        if (!member.roles.cache.has(role.id)) {
          await member.roles.add(role, "カスタムロール付与");
        }
        const hexStr = `#${colorNum.toString(16).padStart(6, "0").toUpperCase()}`;
        await interaction.editReply({
          content:
            `🎨 ${charge.isEdit ? "カスタムロールを更新しました" : "専用カスタムロールを作成して付与しました"}！\n` +
            `• ロール: <@&${role.id}>（色: \`${hexStr}\`）\n` +
            `• 消費: **-${charge.cost.toLocaleString()} C** / 残高: **${charge.profile.balance.toLocaleString()} C**`,
        });
      } catch (err) {
        refundCoinAmount(
          interaction.guildId,
          interaction.user.id,
          myName,
          charge.cost,
        );
        await interaction.editReply({
          content: `❌ ロール作成・付与に失敗したためコインを全額返金しました: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      return;
    }

    if (sub === "work") {
      const res = performCoinWork(
        interaction.guildId,
        interaction.user.id,
        myName,
      );
      if (!res.ok || !res.profile) {
        await interaction.reply({
          content: `⏳ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const header = res.greatSuccess
        ? `✨ **大成功！！（報酬 2 倍！）** ${res.jobEmoji} **${res.jobTitle}** で大活躍しました！`
        : `${res.jobEmoji} **${res.jobTitle}** のお仕事を完了しました！`;
      await interaction.reply({
        content: [
          header,
          `• **報酬**: **+${(res.reward ?? 0).toLocaleString()} コイン**`,
          `• **現在の残高**: **${res.profile.balance.toLocaleString()} コイン**`,
        ].join("\n"),
      });
      return;
    }

    if (sub === "flip") {
      const bet = interaction.options.getInteger("bet", true);
      const side = interaction.options.getString("side", true) as CoinFlipSide;
      const res = playCoinFlip(
        interaction.guildId,
        interaction.user.id,
        myName,
        bet,
        side,
      );
      if (!res.ok || !res.profile) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const sideLabel = (s: CoinFlipSide) => (s === "heads" ? "🪙 表" : "🦅 裏");
      await interaction.reply({
        content: [
          `🪙 **コイントス勝負！**（予想: ${sideLabel(side)} / 結果: **${sideLabel(res.rolled!)}**）`,
          res.won
            ? `🎉 **的中！！ +${res.bet!.toLocaleString()} コイン獲得！**（払戻 ${res.payout!.toLocaleString()} C）`
            : `💸 **ハズレ… -${res.bet!.toLocaleString()} コイン**`,
          `• **現在の残高**: **${res.profile.balance.toLocaleString()} コイン**`,
        ].join("\n"),
      });
      return;
    }

    if (sub === "slot") {
      const bet = interaction.options.getInteger("bet", true);
      const res = playCoinSlot(
        interaction.guildId,
        interaction.user.id,
        myName,
        bet,
      );
      if (!res.ok || !res.profile || !res.reels) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const reelDisplay = `[ ${res.reels[0]} | ${res.reels[1]} | ${res.reels[2]} ]`;
      const verdict =
        res.tier === "jackpot"
          ? `🌈 **777 超大当たり！！（15倍）** +${res.netChange!.toLocaleString()} C`
          : res.tier === "triple"
            ? `🎉 **3つ揃い大当たり！！（5倍）** +${res.netChange!.toLocaleString()} C`
            : res.tier === "pair"
              ? `✨ **2つ揃い！（1.5倍）** +${res.netChange!.toLocaleString()} C`
              : `💸 **ハズレ…** -${res.bet!.toLocaleString()} C`;
      await interaction.reply({
        content: [
          `🎰 **ミニスロット結果**: ${reelDisplay}`,
          `${verdict}（払戻: **${res.payout!.toLocaleString()} C**）`,
          `• **現在の残高**: **${res.profile.balance.toLocaleString()} コイン**`,
        ].join("\n"),
      });
      return;
    }

    if (sub === "guide") {
      const isPublic = interaction.options.getBoolean("public") ?? false;
      const profile = getOrCreateCoinProfile(
        interaction.guildId,
        interaction.user.id,
        myName,
      );
      await interaction.reply({
        embeds: [buildCoinGuideEmbed(profile.balance)],
        flags: isPublic ? undefined : MessageFlags.Ephemeral,
      });
    }
  },
};
