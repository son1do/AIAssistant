import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  type Guild,
  type GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  type Role,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

export const ROLE_PANEL_BUTTON_PREFIX = "rolepanel_toggle_";

export interface RolePanelItem {
  id: string;
  name: string;
}

export interface RoleValidationInput {
  id: string;
  name: string;
  guildId: string;
  managed: boolean;
  position: number;
  hasDangerousPermissions: boolean;
}

export function validateRoleForPanel(
  role: RoleValidationInput,
  botHighestPosition: number,
  actorHighestPosition: number,
  isGuildOwner: boolean,
): { ok: true } | { ok: false; reason: string } {
  if (role.id === role.guildId) {
    return {
      ok: false,
      reason: "`@everyone` ロールはパネルに設定できません。",
    };
  }
  if (role.managed) {
    return {
      ok: false,
      reason: `\`${role.name}\` は外部連携・Bot 専用ロールのため設定できません。`,
    };
  }
  if (role.hasDangerousPermissions) {
    return {
      ok: false,
      reason: `\`${role.name}\` は管理者系権限（管理者 / サーバー管理 / ロール管理）を持つため、安全上セルフ付与パネルに設定できません。`,
    };
  }
  if (role.position >= botHighestPosition) {
    return {
      ok: false,
      reason: `\`${role.name}\` は Bot のロールより上位（または同じ位置）にあるため付与できません。サーバー設定で Bot のロールを上に移動してください。`,
    };
  }
  if (!isGuildOwner && role.position >= actorHighestPosition) {
    return {
      ok: false,
      reason: `\`${role.name}\` はあなたの最高位ロール以上のため設定できません。`,
    };
  }
  return { ok: true };
}

export function hasDangerousRolePermissions(role: Role): boolean {
  return (
    role.permissions.has(PermissionFlagsBits.Administrator) ||
    role.permissions.has(PermissionFlagsBits.ManageGuild) ||
    role.permissions.has(PermissionFlagsBits.ManageRoles)
  );
}

export function deduplicateRoleItems(items: RolePanelItem[]): RolePanelItem[] {
  const seen = new Set<string>();
  const unique: RolePanelItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  return unique;
}

export function buildRolePanelEmbed(
  title: string,
  roles: RolePanelItem[],
  description?: string,
): EmbedBuilder {
  const roleLines = roles.map((r) => `• <@&${r.id}>`).join("\n");
  const descParts = [
    description?.trim() ||
      "下のボタンを押すとロールを付け外しできます（もう一度押すと解除）。",
    "",
    "**対象ロール**",
    roleLines,
  ];

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🎭 ${title}`)
    .setDescription(descParts.join("\n"))
    .setFooter({ text: "ボタン式ロール付与パネル (/rolepanel)" });
}

export function buildRolePanelComponents(
  roles: RolePanelItem[],
): ActionRowBuilder<ButtonBuilder>[] {
  const buttons = roles
    .slice(0, 5)
    .map((r) =>
      new ButtonBuilder()
        .setCustomId(`${ROLE_PANEL_BUTTON_PREFIX}${r.id}`)
        .setLabel(r.name.slice(0, 80))
        .setStyle(ButtonStyle.Secondary),
    );
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons)];
}

/**
 * Components V2 によるロールパネル（各ロール行の右横に付け外しボタンを 1 つずつ配置・重複ゼロ）
 */
export function buildRolePanelV2Payload(
  title: string,
  roles: RolePanelItem[],
  description?: string,
  guild?: Pick<Guild, "emojis"> | null,
) {
  const emojis = resolveGuildUiEmojis(guild);
  const desc =
    description?.trim() ||
    "各ロールの右にあるボタンを押すとロールを付け外しできます（もう一度押すと解除）。";

  const container = new ContainerBuilder()
    .setAccentColor(0x5865f2)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`### 🎭 ${title}\n${desc}`),
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    );

  for (const r of roles.slice(0, 5)) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(`• <@&${r.id}>`),
        )
        .setButtonAccessory(
          new ButtonBuilder()
            .setCustomId(`${ROLE_PANEL_BUTTON_PREFIX}${r.id}`)
            .setLabel(r.name.slice(0, 80))
            .setEmoji(emojis.ok)
            .setStyle(ButtonStyle.Secondary),
        ),
    );
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      "-# ボタン式ロール付与パネル (/rolepanel)",
    ),
  );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export async function handleRolePanelButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(ROLE_PANEL_BUTTON_PREFIX)) {
    return false;
  }

  if (!interaction.guild || !interaction.inGuild()) {
    await interaction.reply({
      content: "このボタンはサーバー内でのみ使用できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const roleId = interaction.customId.slice(ROLE_PANEL_BUTTON_PREFIX.length);
  if (!/^\d{15,22}$/.test(roleId)) {
    await interaction.reply({
      content: "無効なロールボタンです。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const me =
    interaction.guild.members.me ??
    (await interaction.guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.reply({
      content:
        "⚠️ Bot に **「ロールの管理（Manage Roles）」** 権限がないため操作できません。サーバー管理者にお知らせください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const role =
    interaction.guild.roles.cache.get(roleId) ??
    (await interaction.guild.roles.fetch(roleId).catch(() => null));
  if (!role) {
    await interaction.reply({
      content: "対象のロールはすでに削除されているようです。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (
    role.id === interaction.guild.id ||
    role.managed ||
    hasDangerousRolePermissions(role) ||
    role.position >= me.roles.highest.position
  ) {
    await interaction.reply({
      content: `⚠️ ロール <@&${role.id}> は現在 Bot から付与・解除できません（ロールの順位または権限設定を確認してください）。`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const member = (
    interaction.member &&
    "roles" in interaction.member &&
    "add" in interaction.member.roles
      ? interaction.member
      : await interaction.guild.members
          .fetch(interaction.user.id)
          .catch(() => null)
  ) as GuildMember | null;

  if (!member) {
    await interaction.reply({
      content: "メンバー情報の取得に失敗しました。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  try {
    const hasRole = member.roles.cache.has(role.id);
    if (hasRole) {
      await member.roles.remove(role, "Role panel button toggle");
      await interaction.reply({
        content: `🗑️ ロール <@&${role.id}> を**解除**しました。`,
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await member.roles.add(role, "Role panel button toggle");
      await interaction.reply({
        content: `✅ ロール <@&${role.id}> を**付与**しました！`,
        flags: MessageFlags.Ephemeral,
      });
    }
  } catch (error) {
    console.error("[RolePanel] ロール操作エラー:", error);
    await interaction.reply({
      content:
        "⚠️ ロールの変更に失敗しました。Bot のロール順位や権限設定を確認してください。",
      flags: MessageFlags.Ephemeral,
    });
  }

  return true;
}
