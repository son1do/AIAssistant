import {
  MessageFlags,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { getMutedChannels, muteChannel, unmuteChannel } from "../state.js";
import type { SlashCommand } from "./index.js";

export const muteCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("mute")
    .setDescription("指定チャンネルでの Bot の反応（会話・翻訳・コマンド）をミュート／解除します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub
        .setName("on")
        .setDescription("このチャンネル（または指定チャンネル）で Bot をミュートにします")
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("ミュートするチャンネル（省略時はこのチャンネル）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.PublicThread,
              ChannelType.PrivateThread,
              ChannelType.GuildForum,
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このチャンネル（または指定チャンネル）の Bot ミュートを解除します")
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("ミュート解除するチャンネル（省略時はこのチャンネル）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.PublicThread,
              ChannelType.PrivateThread,
              ChannelType.GuildForum,
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("ミュート設定されているチャンネル一覧を表示します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "on") {
      const target = interaction.options.getChannel("channel");
      const channelId = target?.id ?? interaction.channelId;
      const added = muteChannel(channelId);
      await interaction.reply({
        content: added
          ? `🔕 <#${channelId}> を Bot ミュートにしました（メンション・リアクション翻訳・スラッシュコマンドを停止）。解除は \`/mute off\` で行えます。`
          : `🔕 <#${channelId}> はすでに Bot ミュート中です。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const target = interaction.options.getChannel("channel");
      const channelId = target?.id ?? interaction.channelId;
      const removed = unmuteChannel(channelId);
      await interaction.reply({
        content: removed
          ? `🔔 <#${channelId}> の Bot ミュートを解除しました。再び反応するようになります。`
          : `<#${channelId}> はミュートされていません。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "list") {
      const allMuted = getMutedChannels();
      const visibleMuted = interaction.guild
        ? allMuted.filter((id) => interaction.guild?.channels.cache.has(id))
        : allMuted;

      if (visibleMuted.length === 0) {
        await interaction.reply({
          content: "🔔 現在ミュート中のチャンネルはありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = visibleMuted.map((id) => `• <#${id}> (\`${id}\`)`);
      await interaction.reply({
        content: `🔕 **ミュート中のチャンネル（${visibleMuted.length}件）**\n${lines.join("\n")}\n\n解除するには \`/mute off\` を実行してください。`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
