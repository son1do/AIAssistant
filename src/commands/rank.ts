import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Role,
} from "discord.js";
import {
  buildRankCardEmbed,
  getRankTitleForLevel,
  RANK_TITLES,
} from "../discord/rankSystem.js";
import {
  hasDangerousRolePermissions,
  validateRoleForPanel,
} from "../discord/rolePanel.js";
import {
  getAllGuildUserXp,
  getGuildRankConfig,
  getGuildUserXp,
  setGuildRankConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const rankCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("rank")
    .setDescription(
      "サーバー内のレベル・XP・称号ランキングを確認し、レベルアップ報酬ロールを管理します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("me")
        .setDescription("自分（または指定メンバー）のレベル・XP・称号カードを表示します")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("確認したいメンバー（省略時は自分）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("top")
        .setDescription("このサーバーのレベル＆XPランキング Top 10 を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("rewards")
        .setDescription("レベルごとの解放称号と設定中の報酬ロール一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("config")
        .setDescription("レベルアップ通知の ON/OFF と通知先チャンネルを設定します（管理者向け）")
        .addBooleanOption((opt) =>
          opt
            .setName("notify")
            .setDescription("レベルアップ時にお祝い通知を送るか（既定: OFF）")
            .setRequired(true),
        )
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("通知先チャンネル（省略時は発言チャンネルに通知）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("reward-set")
        .setDescription("指定レベル到達時に自動付与する報酬ロールを設定します（管理者向け）")
        .addIntegerOption((opt) =>
          opt
            .setName("level")
            .setDescription("解放レベル（2〜100）")
            .setMinValue(2)
            .setMaxValue(100)
            .setRequired(true),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("自動付与するロール")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("reward-remove")
        .setDescription("指定レベルの報酬ロール設定を解除します（管理者向け）")
        .addIntegerOption((opt) =>
          opt
            .setName("level")
            .setDescription("解除するレベル")
            .setMinValue(2)
            .setMaxValue(100)
            .setRequired(true),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "me") {
      const targetUser = interaction.options.getUser("user") ?? interaction.user;
      const all = getAllGuildUserXp(interaction.guildId);
      const existing = getGuildUserXp(interaction.guildId, targetUser.id);
      const entry = existing ?? {
        userId: targetUser.id,
        userName: targetUser.displayName || targetUser.username,
        xp: 0,
        level: 1,
        messages: 0,
        commands: 0,
        updatedAt: Date.now(),
      };
      const rankIdx = all.findIndex((u) => u.userId === targetUser.id);
      const rankPos = rankIdx >= 0 ? rankIdx + 1 : all.length + 1;
      const total = Math.max(all.length, rankPos);

      await interaction.reply({
        embeds: [
          buildRankCardEmbed(
            entry,
            rankPos,
            total,
            targetUser.displayAvatarURL(),
          ),
        ],
      });
      return;
    }

    if (sub === "top") {
      const all = getAllGuildUserXp(interaction.guildId);
      if (all.length === 0) {
        await interaction.reply({
          content:
            "まだ XP 記録がありません。チャットやゲームで遊ぶと自動で XP が貯まります！",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const medals = ["🥇", "🥈", "🥉"];
      const lines = all.slice(0, 10).map((u, idx) => {
        const badge = medals[idx] ?? `**#${idx + 1}**`;
        const title = getRankTitleForLevel(u.level);
        return `${badge} **${u.userName}** — **Lv.${u.level}**（${u.xp.toLocaleString()} XP）｜ ${title}`;
      });

      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(`🏆 ${interaction.guild.name} レベルランキング Top ${Math.min(10, all.length)}`)
        .setDescription(lines.join("\n"))
        .setFooter({ text: `参加メンバー: ${all.length}人｜/rank me で自分の詳細を確認` })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "rewards") {
      const cfg = getGuildRankConfig(interaction.guildId);
      const titleLines = [...RANK_TITLES]
        .reverse()
        .map((t) => `• **Lv.${t.minLevel}〜**: ${t.title}`);

      const rewardEntries = Object.entries(cfg.roleRewards)
        .map(([lvl, roleId]) => ({ level: Number(lvl), roleId }))
        .sort((a, b) => a.level - b.level);

      const rewardLines =
        rewardEntries.length > 0
          ? rewardEntries.map((r) => `• **Lv.${r.level}** → <@&${r.roleId}>`)
          : ["_まだ設定されていません（管理者が `/rank reward-set` で追加できます）_"];

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("🏅 称号＆レベルアップ報酬ロール一覧")
        .addFields(
          { name: "🎖️ 解放称号", value: titleLines.join("\n") },
          { name: "🎭 自動付与ロール", value: rewardLines.join("\n") },
          {
            name: "🔔 レベルアップ通知設定",
            value: cfg.notifyLevelUp
              ? `**ON**（通知先: ${cfg.notifyChannelId ? `<#${cfg.notifyChannelId}>` : "発言チャンネル"}）`
              : "**OFF**（サイレント・`/rank config` で ON に変更可）",
          },
        );

      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "config") {
      const hasManageGuild =
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
      if (!hasManageGuild) {
        await interaction.reply({
          content:
            "通知設定の変更は **サーバー管理（Manage Server）** または管理者権限を持つメンバーのみ実行できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const notify = interaction.options.getBoolean("notify", true);
      const ch = interaction.options.getChannel("channel");
      const prev = getGuildRankConfig(interaction.guildId);

      setGuildRankConfig({
        ...prev,
        guildId: interaction.guildId,
        notifyLevelUp: notify,
        notifyChannelId: ch ? ch.id : undefined,
        updatedAt: Date.now(),
      });

      await interaction.reply({
        content: notify
          ? `🔔 レベルアップ通知を **ON** にしました（通知先: ${ch ? `<#${ch.id}>` : "発言チャンネル"}）。`
          : "🔕 レベルアップ通知を **OFF（サイレント）** にしました。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // reward-set / reward-remove は ManageRoles 権限必須
    const hasManageRoles =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasManageRoles) {
      await interaction.reply({
        content:
          "報酬ロールの設定・解除は **ロールの管理（Manage Roles）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "reward-remove") {
      const level = interaction.options.getInteger("level", true);
      const prev = getGuildRankConfig(interaction.guildId);
      if (!prev.roleRewards[level]) {
        await interaction.reply({
          content: `Lv.${level} に報酬ロールは設定されていません。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const nextRewards = { ...prev.roleRewards };
      delete nextRewards[level];
      setGuildRankConfig({
        ...prev,
        guildId: interaction.guildId,
        roleRewards: nextRewards,
        updatedAt: Date.now(),
      });
      await interaction.reply({
        content: `🗑️ **Lv.${level}** の報酬ロール設定を解除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "reward-set"
    const level = interaction.options.getInteger("level", true);
    const rawRole = interaction.options.getRole("role", true);

    const me =
      interaction.guild.members.me ??
      (await interaction.guild.members.fetchMe().catch(() => null));
    if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({
        content:
          "⚠️ Bot に **「ロールの管理（Manage Roles）」** 権限が必要です。サーバー設定から権限を付与してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const fullRole: Role | null =
      interaction.guild.roles.cache.get(rawRole.id) ??
      (await interaction.guild.roles.fetch(rawRole.id).catch(() => null));
    if (!fullRole) {
      await interaction.reply({
        content: "指定されたロールを取得できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const actor = (
      interaction.member && "roles" in interaction.member && "highest" in interaction.member.roles
        ? interaction.member
        : await interaction.guild.members.fetch(interaction.user.id).catch(() => null)
    ) as GuildMember | null;

    const check = validateRoleForPanel(
      {
        id: fullRole.id,
        name: fullRole.name,
        guildId: interaction.guild.id,
        managed: fullRole.managed,
        position: fullRole.position,
        hasDangerousPermissions: hasDangerousRolePermissions(fullRole),
      },
      me.roles.highest.position,
      actor?.roles.highest.position ?? 0,
      interaction.guild.ownerId === interaction.user.id,
    );
    if (!check.ok) {
      await interaction.reply({
        content: `⚠️ ${check.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const prev = getGuildRankConfig(interaction.guildId);
    setGuildRankConfig({
      ...prev,
      guildId: interaction.guildId,
      roleRewards: {
        ...prev.roleRewards,
        [level]: fullRole.id,
      },
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: `🎭 **Lv.${level}** 到達時の自動付与ロールに <@&${fullRole.id}> を設定しました！`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
