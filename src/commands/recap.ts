import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  formatMonthKey,
  generateRecapPayloadForGuild,
} from "../discord/recapGenerator.js";
import {
  getGuildRecapConfig,
  removeGuildRecapConfig,
  setGuildRecapConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const recapCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("recap")
    .setDescription(
      "今月盛り上がったゲーム・人気コマンド・名言トップを新聞風にまとめて発行します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("now")
        .setDescription("指定月（省略時は今月）のサーバー月間ハイライト新聞を今すぐ発行します")
        .addStringOption((opt) =>
          opt
            .setName("month")
            .setDescription("対象月（YYYY-MM 形式、省略時は今月）")
            .setMaxLength(7),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("image")
            .setDescription("新聞レイアウトの 1 枚画像（PNG）を添付するか（既定: ON）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("auto-set")
        .setDescription("毎月1日に先月分の月間新聞を自動投稿するチャンネルと時刻を設定します")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("投稿先チャンネル（省略時はこのチャンネル）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            ),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("hour")
            .setDescription("毎月1日の投稿時刻（0〜23時、既定: 9時）")
            .setMinValue(0)
            .setMaxValue(23),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("auto-status")
        .setDescription("このサーバーの月間新聞自動発行設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("auto-off")
        .setDescription("このサーバーの月間新聞自動発行を停止します"),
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

    if (sub === "now") {
      const rawMonth = interaction.options.getString("month")?.trim();
      const monthKey = rawMonth || formatMonthKey(new Date());
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
        await interaction.reply({
          content: "⚠️ 対象月は `YYYY-MM` 形式（例: `2026-12`）で指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();
      const includeImage = interaction.options.getBoolean("image") ?? true;
      const payload = await generateRecapPayloadForGuild(
        interaction.guildId,
        interaction.guild.name,
        monthKey,
        { includeImage },
      );
      await interaction.editReply({
        embeds: [payload.embed],
        files: payload.files,
      });
      return;
    }

    if (sub === "auto-status") {
      const cfg = getGuildRecapConfig(interaction.guildId);
      await interaction.reply({
        content: cfg
          ? [
              "📰 **月間ハイライト新聞 自動発行**: **ON**",
              `• **投稿先チャンネル**: <#${cfg.channelId}>`,
              `• **発行タイミング**: 毎月 1 日 **${cfg.hour}:00 頃**（先月分を自動発行）`,
            ].join("\n")
          : "📰 **月間ハイライト新聞 自動発行**: **OFF**（`/recap auto-set` で設定できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "自動発行の設定・停止は **チャンネルの管理（Manage Channels）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "auto-off") {
      const removed = removeGuildRecapConfig(interaction.guildId);
      await interaction.reply({
        content: removed
          ? "📰 このサーバーの月間ハイライト新聞 自動発行を停止しました。"
          : "このサーバーの自動発行はすでに OFF です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "auto-set"
    const channel =
      interaction.options.getChannel("channel") ?? interaction.channel;
    if (!channel) {
      await interaction.reply({
        content: "投稿先チャンネルを特定できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const hour = interaction.options.getInteger("hour") ?? 9;

    setGuildRecapConfig({
      guildId: interaction.guildId,
      channelId: channel.id,
      hour,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "📰 **月間ハイライト新聞の自動発行を設定しました！**",
        `• **投稿先チャンネル**: <#${channel.id}>`,
        `• **発行タイミング**: 毎月 1 日 **${hour}:00 頃**（先月分を自動発行）`,
        "• 今すぐ試したい場合は `/recap now` を実行してください。",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
