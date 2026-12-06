import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  ADMIN_GUARDED_COMMAND_LIST,
  hasAdminOrOwnerPermission,
} from "../discord/adminGuard.js";
import {
  isGuildAdminGuardEnabled,
  setGuildAdminGuard,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const guardCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("guard")
    .setDescription(
      "設定系コマンド（/usage・/model・/persona・/digest 等）を管理者・オーナー限定に切り替えます",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("on")
        .setDescription(
          "このサーバーで設定系コマンドの権限ガードを ON にします",
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription(
          "このサーバーで設定系コマンドの権限ガードを OFF にします",
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("このサーバーの権限ガード状態と対象コマンドを確認します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!hasAdminOrOwnerPermission(interaction)) {
      await interaction.reply({
        content:
          "🔐 `/guard` はサーバー管理者（サーバー管理権限）または Bot オーナーのみ操作できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "on") {
      const changed = setGuildAdminGuard(interaction.guildId, true);
      await interaction.reply({
        content: [
          changed
            ? "🔐 このサーバーの設定系コマンド権限ガードを **ON** にしました。"
            : "🔐 このサーバーの権限ガードはすでに **ON** です。",
          "",
          "**管理者 / Bot オーナー限定となるコマンド:**",
          ...ADMIN_GUARDED_COMMAND_LIST.map((line) => `• ${line}`),
        ].join("\n"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const changed = setGuildAdminGuard(interaction.guildId, false);
      await interaction.reply({
        content: changed
          ? "🔓 このサーバーの設定系コマンド権限ガードを **OFF** にしました（全メンバーが実行できます）。"
          : "🔓 このサーバーの権限ガードはすでに **OFF** です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const enabled = isGuildAdminGuardEnabled(interaction.guildId);
    await interaction.reply({
      content: [
        `🛡️ **設定系コマンドの権限ガード**: ${enabled ? "**🔐 ON（管理者 / Bot オーナー限定）**" : "**🔓 OFF（全メンバー利用可）**"}`,
        "",
        "**ガード対象コマンド:**",
        ...ADMIN_GUARDED_COMMAND_LIST.map((line) => `• ${line}`),
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
