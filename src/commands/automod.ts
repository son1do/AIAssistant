import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  getGuildAutoModConfig,
  removeGuildAutoModConfig,
  setGuildAutoModConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const automodCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("automod")
    .setDescription(
      "短時間の連投スパム・外部 Discord 招待リンクを自動検知＆警告する簡易 AutoMod を設定します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("on")
        .setDescription("簡易 AutoMod を有効化・設定します")
        .addBooleanOption((opt) =>
          opt
            .setName("invites")
            .setDescription("外部 Discord 招待リンクをブロックするか（既定: ON）"),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("spam")
            .setDescription("短時間の連続投稿スパムを検知するか（既定: ON）"),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("delete")
            .setDescription("検知時にメッセージを自動削除するか（既定: ON）"),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("threshold")
            .setDescription("スパム判定の連投回数（既定: 5件 / 3〜15）")
            .setMinValue(3)
            .setMaxValue(15),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("window")
            .setDescription("スパム判定の秒数ウィンドウ（既定: 7秒 / 3〜30）")
            .setMinValue(3)
            .setMaxValue(30),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在のサーバーの簡易 AutoMod 設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このサーバーの簡易 AutoMod を無効化します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const cfg = getGuildAutoModConfig(interaction.guildId);
      await interaction.reply({
        content: cfg
          ? [
              "🚫 **簡易 AutoMod**: **ON**",
              `• **外部招待リンク検知**: ${cfg.blockInvites ? "ON" : "OFF"}`,
              `• **連投スパム検知**: ${cfg.blockSpam ? `ON（${cfg.spamWindowSec} 秒以内に ${cfg.spamMaxMessages} 件）` : "OFF"}`,
              `• **違反メッセージ自動削除**: ${cfg.deleteOffending ? "ON（要 Manage Messages 権限）" : "OFF（警告のみ）"}`,
              "• **除外対象**: Bot・管理者・メッセージ管理権限を持つモデレーター",
            ].join("\n")
          : "🚫 **簡易 AutoMod**: **OFF**（`/automod on` で有効化できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasManageGuild =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasManageGuild) {
      await interaction.reply({
        content:
          "AutoMod の設定変更は **サーバー管理（Manage Server）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const removed = removeGuildAutoModConfig(interaction.guildId);
      await interaction.reply({
        content: removed
          ? "🚫 このサーバーの簡易 AutoMod を無効化しました。"
          : "このサーバーの簡易 AutoMod はすでに OFF です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "on"
    const prev = getGuildAutoModConfig(interaction.guildId);
    const blockInvites =
      interaction.options.getBoolean("invites") ?? prev?.blockInvites ?? true;
    const blockSpam =
      interaction.options.getBoolean("spam") ?? prev?.blockSpam ?? true;
    const deleteOffending =
      interaction.options.getBoolean("delete") ?? prev?.deleteOffending ?? true;
    const spamMaxMessages =
      interaction.options.getInteger("threshold") ?? prev?.spamMaxMessages ?? 5;
    const spamWindowSec =
      interaction.options.getInteger("window") ?? prev?.spamWindowSec ?? 7;

    setGuildAutoModConfig({
      guildId: interaction.guildId,
      blockInvites,
      blockSpam,
      spamMaxMessages,
      spamWindowSec,
      deleteOffending,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "🚫 **簡易 AutoMod を有効にしました！**",
        `• **外部招待リンク検知**: ${blockInvites ? "ON" : "OFF"}`,
        `• **連投スパム検知**: ${blockSpam ? `ON（${spamWindowSec} 秒以内に ${spamMaxMessages} 件）` : "OFF"}`,
        `• **違反メッセージ自動削除**: ${deleteOffending ? "ON" : "OFF（警告のみ）"}`,
        "• `/audit` を設定している場合は、管理チャンネルへも自動で記録されます。",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
