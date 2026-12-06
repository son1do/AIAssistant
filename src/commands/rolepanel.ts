import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Role,
} from "discord.js";
import {
  buildRolePanelComponents,
  buildRolePanelEmbed,
  deduplicateRoleItems,
  hasDangerousRolePermissions,
  validateRoleForPanel,
} from "../discord/rolePanel.js";
import type { SlashCommand } from "./index.js";

export const rolepanelCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("rolepanel")
    .setDescription(
      "ボタン 1 つでメンバー自身がロールを付け外しできるパネルを作成します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("ロール付与パネルをこのチャンネルに作成します")
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("パネルのタイトル（例: 通知ロールを選ぼう）")
            .setMaxLength(100)
            .setRequired(true),
        )
        .addRoleOption((opt) =>
          opt.setName("role1").setDescription("対象ロール 1").setRequired(true),
        )
        .addRoleOption((opt) =>
          opt.setName("role2").setDescription("対象ロール 2（任意）"),
        )
        .addRoleOption((opt) =>
          opt.setName("role3").setDescription("対象ロール 3（任意）"),
        )
        .addRoleOption((opt) =>
          opt.setName("role4").setDescription("対象ロール 4（任意）"),
        )
        .addRoleOption((opt) =>
          opt.setName("role5").setDescription("対象ロール 5（任意）"),
        )
        .addStringOption((opt) =>
          opt
            .setName("description")
            .setDescription("パネルの説明文（任意）")
            .setMaxLength(500),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.inGuild()) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({
        content:
          "ロール付与パネルの作成は **「ロールの管理（Manage Roles）」** 権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const me =
      interaction.guild.members.me ??
      (await interaction.guild.members.fetchMe().catch(() => null));
    if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({
        content:
          "⚠️ Bot に **「ロールの管理（Manage Roles）」** 権限が付与されていません。サーバー設定から権限を追加してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const actor = (
      interaction.member && "roles" in interaction.member && "highest" in interaction.member.roles
        ? interaction.member
        : await interaction.guild.members.fetch(interaction.user.id).catch(() => null)
    ) as GuildMember | null;
    const isGuildOwner = interaction.guild.ownerId === interaction.user.id;
    const actorHighestPos = actor?.roles.highest.position ?? 0;
    const botHighestPos = me.roles.highest.position;

    const rawRoles = [
      interaction.options.getRole("role1", true),
      interaction.options.getRole("role2"),
      interaction.options.getRole("role3"),
      interaction.options.getRole("role4"),
      interaction.options.getRole("role5"),
    ].filter((r): r is NonNullable<typeof r> => r !== null);

    const validatedRoles: Array<{ id: string; name: string }> = [];
    for (const r of rawRoles) {
      const fullRole: Role | null =
        interaction.guild.roles.cache.get(r.id) ??
        (await interaction.guild.roles.fetch(r.id).catch(() => null));
      if (!fullRole) {
        await interaction.reply({
          content: `ロール \`${r.name}\` を取得できませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const check = validateRoleForPanel(
        {
          id: fullRole.id,
          name: fullRole.name,
          guildId: interaction.guild.id,
          managed: fullRole.managed,
          position: fullRole.position,
          hasDangerousPermissions: hasDangerousRolePermissions(fullRole),
        },
        botHighestPos,
        actorHighestPos,
        isGuildOwner,
      );
      if (!check.ok) {
        await interaction.reply({
          content: `⚠️ ${check.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      validatedRoles.push({ id: fullRole.id, name: fullRole.name });
    }

    const uniqueRoles = deduplicateRoleItems(validatedRoles);
    const title = interaction.options.getString("title", true).trim();
    const description = interaction.options.getString("description")?.trim();

    await interaction.reply({
      embeds: [buildRolePanelEmbed(title, uniqueRoles, description)],
      components: buildRolePanelComponents(uniqueRoles),
    });
  },
};
