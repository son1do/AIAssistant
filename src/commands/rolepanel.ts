import {
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { resolveManageableRoleForCommand } from "../discord/roleGuard.js";
import {
  buildRolePanelV2Payload,
  deduplicateRoleItems,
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

    const rawRoles = [
      interaction.options.getRole("role1", true),
      interaction.options.getRole("role2"),
      interaction.options.getRole("role3"),
      interaction.options.getRole("role4"),
      interaction.options.getRole("role5"),
    ].filter((r): r is NonNullable<typeof r> => r !== null);

    const validatedRoles: Array<{ id: string; name: string }> = [];
    for (const r of rawRoles) {
      const check = await resolveManageableRoleForCommand(interaction, r);
      if (!check.ok) {
        await interaction.reply({
          content: `⚠️ ${check.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      validatedRoles.push({ id: check.role.id, name: check.role.name });
    }

    const uniqueRoles = deduplicateRoleItems(validatedRoles);
    const title = interaction.options.getString("title", true).trim();
    const description = interaction.options.getString("description")?.trim();

    const payload = buildRolePanelV2Payload(
      title,
      uniqueRoles,
      description,
      interaction.guild,
    );
    await interaction.reply({
      flags: payload.flags,
      components: payload.components,
    });
  },
};
