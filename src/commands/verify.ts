import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Role,
} from "discord.js";
import {
  hasDangerousRolePermissions,
  validateRoleForPanel,
} from "../discord/rolePanel.js";
import {
  buildVerifyPanelComponents,
  buildVerifyPanelEmbed,
} from "../discord/verifyPanel.js";
import type { SlashCommand } from "./index.js";

export const verifyCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("verify")
    .setDescription(
      "#ルール 等に「✅ ルールに同意して参加」ボタンを設置し、押したメンバーだけに認証ロールを付与します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("panel")
        .setDescription("このチャンネルにルール同意・認証パネルを設置します")
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("同意後に付与する認証ロール")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("パネルの見出し（既定: ルール同意・メンバー認証）")
            .setMaxLength(100),
        )
        .addStringOption((opt) =>
          opt
            .setName("description")
            .setDescription("案内文（改行は \\n で入力可・任意）")
            .setMaxLength(1200),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("challenge")
            .setDescription("スパム Bot 対策のかんたん足し算クイズ認証を挟むか（既定: OFF）"),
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

    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "認証パネルの設置は **ロールの管理（Manage Roles）** または管理者権限を持つメンバーのみ実行できます。",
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
          "⚠️ Bot に **「ロールの管理（Manage Roles）」** 権限がありません。サーバー設定から付与してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const rawRole = interaction.options.getRole("role", true);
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
      interaction.member &&
      "roles" in interaction.member &&
      "highest" in interaction.member.roles
        ? interaction.member
        : await interaction.guild.members
            .fetch(interaction.user.id)
            .catch(() => null)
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

    const title = interaction.options.getString("title")?.trim() || undefined;
    const description =
      interaction.options.getString("description")?.replace(/\\n/g, "\n").trim() ||
      undefined;
    const challenge = interaction.options.getBoolean("challenge") ?? false;

    await interaction.reply({
      embeds: [
        buildVerifyPanelEmbed({
          title,
          description,
          roleId: fullRole.id,
          challenge,
        }),
      ],
      components: buildVerifyPanelComponents(fullRole.id, challenge),
    });
  },
};
