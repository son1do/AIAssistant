import {
  MessageFlags,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildTextBasedChannel,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  PROFILE_STYLE_LABELS,
  generateMemberProfile,
  type ProfileStyle,
} from "../gemini.js";
import type { SlashCommand } from "./index.js";

const MAX_CHANNELS_TO_SCAN = 15;
const MESSAGES_PER_CHANNEL = 60;
const MAX_SAMPLES = 50;
const MIN_SAMPLES = 3;

function formatStatBar(value: number): string {
  const filled = Math.max(1, Math.min(5, Math.round(value / 20)));
  return `${"█".repeat(filled)}${"░".repeat(5 - filled)} ${value}`;
}

export const profileCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("profile")
    .setDescription(
      "サーバー内の直近発言をAIが分析して「キャラ紹介カード」を自動生成します",
    )
    .addUserOption((option) =>
      option
        .setName("user")
        .setDescription("分析するメンバー（省略時は自分自身）")
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("style")
        .setDescription("紹介のトーン（省略時は標準）")
        .addChoices(
          { name: "標準（愛あるツッコミ＆RPG風）", value: "balanced" },
          { name: "ベタ褒め（全力で持ち上げる）", value: "praise" },
          { name: "ちょっと辛口（ユーモラスにいじる）", value: "roast" },
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内のチャンネルで実行してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    if (targetUser.bot) {
      await interaction.reply({
        content: "Bot 以外のメンバーを指定してください！",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const style =
      (interaction.options.getString("style") as ProfileStyle | null) ??
      "balanced";

    await interaction.deferReply();

    try {
      const guild = interaction.guild;
      const botMember = guild.members.me;
      const invoker = await guild.members
        .fetch(interaction.user.id)
        .catch(() => null);

      // Bot と実行者の両方が閲覧可能なテキストチャンネルを抽出（非公開チャンネルの漏洩防止）
      const accessibleChannels: GuildTextBasedChannel[] = [];
      for (const ch of guild.channels.cache.values()) {
        if (
          ch.type !== ChannelType.GuildText &&
          ch.type !== ChannelType.GuildAnnouncement
        ) {
          continue;
        }
        if (!ch.isTextBased()) continue;

        const botPerms = botMember ? ch.permissionsFor(botMember) : null;
        if (
          !botPerms?.has(PermissionFlagsBits.ViewChannel) ||
          !botPerms.has(PermissionFlagsBits.ReadMessageHistory)
        ) {
          continue;
        }

        const userPerms = invoker ? ch.permissionsFor(invoker) : null;
        if (
          !userPerms?.has(PermissionFlagsBits.ViewChannel) ||
          !userPerms.has(PermissionFlagsBits.ReadMessageHistory)
        ) {
          continue;
        }

        accessibleChannels.push(ch);
      }

      // アクティブなチャンネル優先（lastMessageId 降順）で最大15チャンネルを走査
      accessibleChannels.sort((a, b) => {
        const idA = a.lastMessageId ?? "0";
        const idB = b.lastMessageId ?? "0";
        if (idA.length !== idB.length) return idB.length - idA.length;
        return idB.localeCompare(idA);
      });

      const targetChannels = accessibleChannels.slice(0, MAX_CHANNELS_TO_SCAN);
      const collected: Array<{
        createdTimestamp: number;
        channelName: string;
        content: string;
      }> = [];

      // 5チャンネルずつ並列取得して高速化
      for (let i = 0; i < targetChannels.length; i += 5) {
        const batch = targetChannels.slice(i, i + 5);
        const batchResults = await Promise.all(
          batch.map(async (ch) => {
            try {
              const msgs = await ch.messages.fetch({
                limit: MESSAGES_PER_CHANNEL,
              });
              const hits: typeof collected = [];
              for (const m of msgs.values()) {
                if (m.author.id !== targetUser.id) continue;
                const clean = m.cleanContent.trim();
                if (!clean || clean.startsWith("/")) continue;
                hits.push({
                  createdTimestamp: m.createdTimestamp,
                  channelName: ch.name,
                  content: clean.slice(0, 140),
                });
              }
              return hits;
            } catch {
              return [];
            }
          }),
        );
        for (const hits of batchResults) {
          collected.push(...hits);
        }
      }

      if (collected.length < MIN_SAMPLES) {
        await interaction.editReply(
          `**${targetUser.displayName || targetUser.username}** さんの発言がサーバー内で十分に見つかりませんでした（取得数: ${collected.length} 件 / 最低 ${MIN_SAMPLES} 件必要）。`,
        );
        return;
      }

      collected.sort((a, b) => b.createdTimestamp - a.createdTimestamp);
      const recent = collected.slice(0, MAX_SAMPLES);
      const samples = recent.map((m) => `[#${m.channelName}] ${m.content}`);

      const guildMember = await guild.members
        .fetch(targetUser.id)
        .catch(() => null);
      const displayName =
        guildMember?.displayName ||
        targetUser.displayName ||
        targetUser.username;

      const profile = await generateMemberProfile(displayName, samples, style);

      const statBlock = [
        `🌪️ カオス度: \`${formatStatBar(profile.stats.chaos)}\``,
        `💛 やさしさ: \`${formatStatBar(profile.stats.kindness)}\``,
        `🧠 ワード力: \`${formatStatBar(profile.stats.wit)}\``,
        `🔥 熱量・沼: \`${formatStatBar(profile.stats.passion)}\``,
      ].join("\n");

      const embed = new EmbedBuilder()
        .setColor(
          style === "praise"
            ? 0xf1c40f
            : style === "roast"
              ? 0xe74c3c
              : 0x9b59b6,
        )
        .setThumbnail(targetUser.displayAvatarURL({ size: 256 }))
        .setTitle(`🎭 【${profile.epithet}】 ${displayName}`)
        .setDescription(
          [
            `⚔️ **RPG ジョブ**: **${profile.rpgJob}**`,
            "",
            profile.summary,
          ].join("\n"),
        )
        .addFields(
          {
            name: "📊 ステータス",
            value: statBlock,
            inline: true,
          },
          {
            name: "🗣️ 口癖・特徴",
            value: profile.catchphrases.map((c) => `• ${c}`).join("\n"),
            inline: true,
          },
          {
            name: "💬 この人らしい名言（迷言）",
            value: `> 「${profile.signatureQuote.slice(0, 950)}」`,
          },
          {
            name: "🤖 AI からのひとこと",
            value: profile.advice.slice(0, 1020),
          },
        )
        .setFooter({
          text: `${guild.name} の ${targetChannels.length} チャンネル・直近 ${recent.length} 発言から分析｜スタイル: ${PROFILE_STYLE_LABELS[style]}`,
        });

      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Gemini API error (/profile):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
