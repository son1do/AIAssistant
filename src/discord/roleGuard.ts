import {
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Role,
} from "discord.js";
import {
  hasDangerousRolePermissions,
  validateRoleForPanel,
} from "./rolePanel.js";

export { hasDangerousRolePermissions, validateRoleForPanel };

export async function resolveManageableRoleForCommand(
  interaction: ChatInputCommandInteraction,
  rawRole: { id: string; name: string },
): Promise<{ ok: true; role: Role } | { ok: false; reason: string }> {
  if (!interaction.guild) {
    return { ok: false, reason: "このコマンドはサーバー内でのみ使用できます。" };
  }

  const me =
    interaction.guild.members.me ??
    (await interaction.guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return {
      ok: false,
      reason:
        "Bot に **「ロールの管理（Manage Roles）」** 権限がありません。サーバー設定から付与してください。",
    };
  }

  const fullRole: Role | null =
    interaction.guild.roles.cache.get(rawRole.id) ??
    (await interaction.guild.roles.fetch(rawRole.id).catch(() => null));
  if (!fullRole) {
    return {
      ok: false,
      reason: `ロール \`${rawRole.name}\` を取得できませんでした。`,
    };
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
    return check;
  }

  return { ok: true, role: fullRole };
}
