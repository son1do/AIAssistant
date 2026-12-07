import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildTextBasedChannel,
} from "discord.js";
import { getGuildAuditLogConfig } from "../state.js";
import type { SlashCommand } from "./index.js";

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

export interface PurgeCandidate {
  id: string;
  authorId: string;
  authorBot: boolean;
  content: string;
  pinned: boolean;
  createdTimestamp: number;
}

export interface PurgeFilterOptions {
  count: number;
  targetUserId?: string;
  botsOnly?: boolean;
  contains?: string;
}

export function filterMessagesForPurge<T extends PurgeCandidate>(
  messages: T[],
  options: PurgeFilterOptions,
  nowMs = Date.now(),
): {
  deletable: T[];
  skippedPinned: number;
  skippedTooOld: number;
} {
  const keyword = options.contains?.trim().toLowerCase();
  const deletable: T[] = [];
  let skippedPinned = 0;
  let skippedTooOld = 0;

  for (const m of messages) {
    if (deletable.length >= options.count) break;

    if (options.targetUserId && m.authorId !== options.targetUserId) {
      continue;
    }
    if (options.botsOnly && !m.authorBot) {
      continue;
    }
    if (keyword && !m.content.toLowerCase().includes(keyword)) {
      continue;
    }
    if (m.pinned) {
      skippedPinned += 1;
      continue;
    }
    if (nowMs - m.createdTimestamp >= FOURTEEN_DAYS_MS - 60_000) {
      skippedTooOld += 1;
      continue;
    }

    deletable.push(m);
  }

  return { deletable, skippedPinned, skippedTooOld };
}

export const purgeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("purge")
    .setDescription(
      "このチャンネルのメッセージを一括削除します（件数・ユーザー・Botのみ・キーワード指定可）",
    )
    .addIntegerOption((opt) =>
      opt
        .setName("count")
        .setDescription("削除する最大件数（1〜100）")
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true),
    )
    .addUserOption((opt) =>
      opt
        .setName("user")
        .setDescription("特定ユーザーの投稿だけを削除したい場合に指定（任意）"),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("bots_only")
        .setDescription("Bot の投稿だけを削除するか（既定: OFF）"),
    )
    .addStringOption((opt) =>
      opt
        .setName("contains")
        .setDescription("指定文字列を含む投稿だけを削除したい場合に指定（任意）")
        .setMaxLength(100),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.guildId || !interaction.channel) {
      await interaction.reply({
        content: "このコマンドはサーバー内のチャンネルでのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "一括削除は **メッセージの管理（Manage Messages）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const me =
      interaction.guild.members.me ??
      (await interaction.guild.members.fetchMe().catch(() => null));
    if (!me || !me.permissions.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({
        content:
          "⚠️ Bot に **「メッセージの管理（Manage Messages）」** 権限がないため削除できません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!("bulkDelete" in interaction.channel)) {
      await interaction.reply({
        content: "このチャンネルでは一括削除を実行できません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const count = interaction.options.getInteger("count", true);
    const targetUser = interaction.options.getUser("user");
    const botsOnly = interaction.options.getBoolean("bots_only") ?? false;
    const contains = interaction.options.getString("contains")?.trim() || undefined;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const channel = interaction.channel as GuildTextBasedChannel;
      const fetched = await channel.messages.fetch({ limit: 100 });
      const candidates = [...fetched.values()]
        .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
        .map((m) => ({
          id: m.id,
          authorId: m.author.id,
          authorBot: m.author.bot,
          content: m.content ?? "",
          pinned: m.pinned,
          createdTimestamp: m.createdTimestamp,
        }));

      const { deletable, skippedPinned, skippedTooOld } = filterMessagesForPurge(
        candidates,
        {
          count,
          targetUserId: targetUser?.id,
          botsOnly,
          contains,
        },
      );

      if (deletable.length === 0) {
        const notes = [
          skippedPinned > 0 ? `ピン留め保護: ${skippedPinned}件` : "",
          skippedTooOld > 0 ? `14日超のためスキップ: ${skippedTooOld}件` : "",
        ].filter(Boolean);
        await interaction.editReply(
          `🧹 条件に一致する削除可能なメッセージはありませんでした。${notes.length > 0 ? `（${notes.join(" / ")}）` : ""}`,
        );
        return;
      }

      const deletedCollection = await channel.bulkDelete(
        deletable.map((d) => d.id),
        true,
      );
      const deletedCount = deletedCollection.size;

      const filterSummaryParts = [
        targetUser ? `ユーザー: <@${targetUser.id}>` : "",
        botsOnly ? "Bot投稿のみ" : "",
        contains ? `キーワード: \`${contains}\`` : "",
      ].filter(Boolean);

      const skipNotes = [
        skippedPinned > 0 ? `ピン留め保護: ${skippedPinned}件` : "",
        skippedTooOld > 0 ? `14日超スキップ: ${skippedTooOld}件` : "",
      ].filter(Boolean);

      await interaction.editReply(
        [
          `🧹 **${deletedCount} 件**のメッセージを削除しました。`,
          filterSummaryParts.length > 0
            ? `• **絞り込み条件**: ${filterSummaryParts.join(" / ")}`
            : "",
          skipNotes.length > 0 ? `• **除外**: ${skipNotes.join(" / ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );

      // /audit 設定があれば管理チャンネルへ一括削除サマリーを静かに記録
      const auditCfg = getGuildAuditLogConfig(interaction.guildId);
      if (auditCfg && auditCfg.logChannelId !== interaction.channelId) {
        try {
          const logCh = await interaction.client.channels.fetch(
            auditCfg.logChannelId,
          );
          if (logCh && logCh.isTextBased() && "send" in logCh) {
            const embed = new EmbedBuilder()
              .setColor(0xe53935)
              .setTitle("🧹 一括メッセージ削除ログ (/purge)")
              .addFields(
                {
                  name: "実行者",
                  value: `<@${interaction.user.id}> (${interaction.user.tag})`,
                  inline: true,
                },
                {
                  name: "対象チャンネル",
                  value: `<#${interaction.channelId}>`,
                  inline: true,
                },
                {
                  name: "削除件数",
                  value: `**${deletedCount} 件**`,
                  inline: true,
                },
                {
                  name: "条件",
                  value:
                    filterSummaryParts.length > 0
                      ? filterSummaryParts.join(" / ")
                      : "指定なし（直近メッセージ）",
                },
              )
              .setTimestamp();
            await logCh.send({
              embeds: [embed],
              allowedMentions: { parse: [] },
            });
          }
        } catch (auditErr) {
          console.error("[Purge] 監査ログ送信エラー:", auditErr);
        }
      }
    } catch (error) {
      console.error("[Purge] 一括削除エラー:", error);
      await interaction.editReply(
        "⚠️ メッセージの削除中にエラーが発生しました。Bot の権限（メッセージの管理・メッセージ履歴を読む）を確認してください。",
      );
    }
  },
};
