import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  cancelPendingStickyTimer,
  normalizeStickyContent,
  refreshStickyMessage,
} from "../discord/stickyManager.js";
import {
  getChannelSticky,
  removeChannelSticky,
  setChannelSticky,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const stickyCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("sticky")
    .setDescription(
      "会話が流れても常にチャンネル最下部へ案内メッセージを自動再掲して固定表示します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("このチャンネルにスティッキーメッセージを設定＆即時投稿します")
        .addStringOption((opt) =>
          opt
            .setName("content")
            .setDescription("固定表示する本文（改行は \\n で入力可）")
            .setMaxLength(1800)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("見出し（既定: このチャンネルの案内）")
            .setMaxLength(100),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("cooldown")
            .setDescription("発言後に再掲するまでの待ち秒数（3〜120秒、既定: 10秒）")
            .setMinValue(3)
            .setMaxValue(120),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("このチャンネルのスティッキーメッセージ設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このチャンネルのスティッキーメッセージを解除します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.channel) {
      await interaction.reply({
        content: "このコマンドはサーバー内のチャンネルでのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const cfg = getChannelSticky(interaction.channelId);
      await interaction.reply({
        content: cfg
          ? [
              "📌 **スティッキーメッセージ**: **ON**",
              `• **見出し**: ${cfg.title || "このチャンネルの案内"}`,
              `• **再掲待ち時間**: ${cfg.cooldownSec} 秒`,
              `• **本文プレビュー**:\n${cfg.content.slice(0, 300)}`,
            ].join("\n")
          : "📌 **スティッキーメッセージ**: **OFF**（`/sticky set` で設定できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "スティッキーメッセージの設定・解除は **メッセージの管理** または **チャンネルの管理** 権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      cancelPendingStickyTimer(interaction.channelId);
      const removed = removeChannelSticky(interaction.channelId);
      if (!removed) {
        await interaction.reply({
          content: "このチャンネルにはスティッキーメッセージが設定されていません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (removed.lastMessageId && "messages" in interaction.channel) {
        await interaction.channel.messages
          .delete(removed.lastMessageId)
          .catch(() => {});
      }
      await interaction.reply({
        content: "📌 このチャンネルのスティッキーメッセージを解除しました。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "set"
    const content = normalizeStickyContent(
      interaction.options.getString("content", true),
    );
    if (!content) {
      await interaction.reply({
        content: "固定表示する本文を入力してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const title = interaction.options.getString("title")?.trim() || undefined;
    const cooldownSec = interaction.options.getInteger("cooldown") ?? 10;

    const prev = getChannelSticky(interaction.channelId);
    cancelPendingStickyTimer(interaction.channelId);

    setChannelSticky({
      channelId: interaction.channelId,
      title,
      content,
      lastMessageId: prev?.lastMessageId,
      cooldownSec,
      updatedAt: Date.now(),
    });

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await refreshStickyMessage(interaction.channel);
    await interaction.editReply(
      `📌 スティッキーメッセージを設定しました！（会話が流れたら ${cooldownSec} 秒後に最下部へ自動再掲します）`,
    );
  },
};
