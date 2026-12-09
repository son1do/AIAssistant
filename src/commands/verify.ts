import {
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { resolveManageableRoleForCommand } from "../discord/roleGuard.js";
import { buildVerifyPanelV2Payload } from "../discord/verifyPanel.js";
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
            .setDescription(
              "スパム Bot 対策のかんたん足し算クイズ認証を挟むか（既定: OFF）",
            ),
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

    const rawRole = interaction.options.getRole("role", true);
    const check = await resolveManageableRoleForCommand(interaction, rawRole);
    if (!check.ok) {
      await interaction.reply({
        content: `⚠️ ${check.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const fullRole = check.role;

    const title = interaction.options.getString("title")?.trim() || undefined;
    const description =
      interaction.options
        .getString("description")
        ?.replace(/\\n/g, "\n")
        .trim() || undefined;
    const challenge = interaction.options.getBoolean("challenge") ?? false;

    const payload = buildVerifyPanelV2Payload(
      {
        title,
        description,
        roleId: fullRole.id,
        challenge,
      },
      interaction.guild,
    );
    await interaction.reply({
      flags: payload.flags,
      components: payload.components,
    });
  },
};
