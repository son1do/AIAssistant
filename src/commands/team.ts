import {
  MessageFlags,
  ChannelType,
  EmbedBuilder,
  GuildMember,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type VoiceBasedChannel,
} from "discord.js";
import {
  parseMemberList,
  shuffleItems,
  splitIntoTeams,
} from "../discord/partyTools.js";
import type { SlashCommand } from "./index.js";

const TEAM_LABELS = [
  "🔴 チーム A",
  "🔵 チーム B",
  "🟢 チーム C",
  "🟡 チーム D",
  "🟣 チーム E",
  "🟠 チーム F",
  "⚪ チーム G",
  "🟤 チーム H",
  "🩵 チーム I",
  "🩷 チーム J",
];

function collectMembers(interaction: ChatInputCommandInteraction): {
  members: string[];
  sourceLabel: string;
} {
  const voiceOption = interaction.options.getChannel("voice");
  const manualRaw = interaction.options.getString("members")?.trim() ?? "";

  const collected: string[] = [];
  const sources: string[] = [];

  let voiceChannel: VoiceBasedChannel | null = null;
  if (
    voiceOption &&
    "isVoiceBased" in voiceOption &&
    typeof voiceOption.isVoiceBased === "function" &&
    voiceOption.isVoiceBased()
  ) {
    voiceChannel = voiceOption as VoiceBasedChannel;
  } else if (!manualRaw && interaction.member instanceof GuildMember) {
    voiceChannel = interaction.member.voice.channel;
  }

  if (voiceChannel) {
    const vcMembers = [...voiceChannel.members.values()]
      .filter((m) => !m.user.bot)
      .map((m) => m.displayName || m.user.username);
    collected.push(...vcMembers);
    sources.push(`🔊 ${voiceChannel.name} (${vcMembers.length}人)`);
  }

  if (manualRaw) {
    const manualMembers = parseMemberList(manualRaw);
    collected.push(...manualMembers);
    sources.push(`✏️ 手動指定 (${manualMembers.length}人)`);
  }

  return {
    members: [...new Set(collected)],
    sourceLabel: sources.join(" + ") || "指定なし",
  };
}

export const teamCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("team")
    .setDescription(
      "ボイスチャンネル参加者や指定メンバーのランダムチーム分け・順番決め・抽選を行います",
    )
    .addSubcommand((sub) =>
      sub
        .setName("split")
        .setDescription("メンバーをランダムに均等チーム分けします")
        .addIntegerOption((option) =>
          option
            .setName("teams")
            .setDescription("チーム数（2〜10・省略時は 2）")
            .setMinValue(2)
            .setMaxValue(10)
            .setRequired(false),
        )
        .addChannelOption((option) =>
          option
            .setName("voice")
            .setDescription("対象のボイスチャンネル（省略時は自分が参加中のVCを自動取得）")
            .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("members")
            .setDescription("手動でメンバー指定（スペース・カンマ区切り、VCと併用可）")
            .setMaxLength(500)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("order")
        .setDescription("メンバーの順番をランダムに決めます")
        .addChannelOption((option) =>
          option
            .setName("voice")
            .setDescription("対象のボイスチャンネル（省略時は自分が参加中のVCを自動取得）")
            .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("members")
            .setDescription("手動でメンバー指定（スペース・カンマ区切り）")
            .setMaxLength(500)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("pick")
        .setDescription("メンバーの中からランダムに指定人数を抽選します")
        .addIntegerOption((option) =>
          option
            .setName("count")
            .setDescription("抽選する人数（1〜10・省略時は 1）")
            .setMinValue(1)
            .setMaxValue(10)
            .setRequired(false),
        )
        .addChannelOption((option) =>
          option
            .setName("voice")
            .setDescription("対象のボイスチャンネル（省略時は自分が参加中のVCを自動取得）")
            .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("members")
            .setDescription("手動でメンバー指定（スペース・カンマ区切り）")
            .setMaxLength(500)
            .setRequired(false),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();
    const { members, sourceLabel } = collectMembers(interaction);

    if (members.length === 0) {
      await interaction.reply({
        content:
          "対象メンバーが見つかりませんでした。ボイスチャンネルに参加した状態で実行するか、`voice` または `members` オプションでメンバーを指定してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "split") {
      const teamCount = interaction.options.getInteger("teams") ?? 2;
      if (members.length < teamCount) {
        await interaction.reply({
          content: `メンバー数（${members.length}人）がチーム数（${teamCount}）より少ないため分けられません。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const teams = splitIntoTeams(members, teamCount);
      const embed = new EmbedBuilder()
        .setColor(0x34a853)
        .setTitle(`🎲 ランダムチーム分け（${members.length}人 → ${teamCount}チーム）`)
        .setDescription(`対象: ${sourceLabel}`)
        .addFields(
          teams.map((t, idx) => ({
            name: `${TEAM_LABELS[idx] ?? `チーム ${idx + 1}`}（${t.length}人）`,
            value: t.map((m) => `• ${m}`).join("\n"),
            inline: true,
          })),
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "order") {
      const ordered = shuffleItems(members);
      const lines = ordered.map((m, idx) => `**${idx + 1}番**: ${m}`);
      const embed = new EmbedBuilder()
        .setColor(0x4285f4)
        .setTitle(`🔢 ランダム順番決め（${members.length}人）`)
        .setDescription(`対象: ${sourceLabel}\n\n${lines.join("\n")}`)
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    // sub === "pick"
    const count = Math.min(
      interaction.options.getInteger("count") ?? 1,
      members.length,
    );
    const picked = shuffleItems(members).slice(0, count);
    const embed = new EmbedBuilder()
      .setColor(0xfbbc04)
      .setTitle(`🎯 ランダム抽選結果（${count}人 / 全${members.length}人）`)
      .setDescription(
        `対象: ${sourceLabel}\n\n${picked.map((m) => `✨ **${m}**`).join("\n")}`,
      )
      .setTimestamp();

    await interaction.reply({ embeds: [embed] });
  },
};
