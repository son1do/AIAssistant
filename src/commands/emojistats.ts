import {
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  buildEmojiRankingEmbed,
  buildUnusedEmojiEmbed,
  type EmojiStatsFilterType,
  type ServerAssetSummary,
} from "../discord/emojiStats.js";
import { clearGuildEmojiUsage, getGuildEmojiUsage } from "../state.js";
import type { SlashCommand } from "./index.js";

const FILTER_CHOICES = [
  { name: "すべて（絵文字＋スタンプ）", value: "all" },
  { name: "カスタム絵文字のみ", value: "emoji" },
  { name: "スタンプのみ", value: "sticker" },
] as const;

export const emojistatsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("emojistats")
    .setDescription(
      "サーバー内のカスタム絵文字・スタンプ利用ランキング＆未使用一覧を表示",
    )
    .addSubcommand((sub) =>
      sub
        .setName("ranking")
        .setDescription(
          "よく使われているカスタム絵文字・スタンプ Top 15 を表示します",
        )
        .addStringOption((opt) =>
          opt
            .setName("type")
            .setDescription("表示対象（省略時はすべて）")
            .addChoices(...FILTER_CHOICES)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("unused")
        .setDescription(
          "サーバー登録済みのうち 1 回も使われていない絵文字・スタンプ一覧を表示します",
        )
        .addStringOption((opt) =>
          opt
            .setName("type")
            .setDescription("表示対象（省略時はすべて）")
            .addChoices(...FILTER_CHOICES)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("reset")
        .setDescription(
          "このサーバーの絵文字・スタンプ利用集計をリセットします（要管理権限）",
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "⚠️ `/emojistats` はサーバー内で使用してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;

    if (sub === "reset") {
      const hasAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (!hasAdmin) {
        await interaction.reply({
          content: "🔐 集計データのリセットにはサーバー管理権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      clearGuildEmojiUsage(interaction.guildId);
      await interaction.reply({
        content:
          "🧹 このサーバーのカスタム絵文字・スタンプ利用集計をリセットしました。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const filterType = (interaction.options.getString("type") ??
      "all") as EmojiStatsFilterType;
    const entries = getGuildEmojiUsage(interaction.guildId);

    const emojis = await guild.emojis.fetch().catch(() => guild.emojis.cache);
    const stickers = await guild.stickers
      .fetch()
      .catch(() => guild.stickers.cache);

    if (sub === "unused") {
      const serverAssets: ServerAssetSummary[] = [
        ...[...emojis.values()].map((e) => ({
          id: e.id,
          name: e.name ?? e.id,
          kind: "emoji" as const,
          animated: Boolean(e.animated),
        })),
        ...[...stickers.values()].map((s) => ({
          id: s.id,
          name: s.name,
          kind: "sticker" as const,
        })),
      ];
      await interaction.reply({
        embeds: [
          buildUnusedEmojiEmbed({
            guildName: guild.name,
            entries,
            serverAssets,
            filterType,
          }),
        ],
      });
      return;
    }

    // ranking
    const serverEmojiIds = new Set(emojis.keys());
    const serverStickerIds = new Set(stickers.keys());
    await interaction.reply({
      embeds: [
        buildEmojiRankingEmbed({
          guildName: guild.name,
          entries,
          filterType,
          serverEmojiIds,
          serverStickerIds,
        }),
      ],
    });
  },
};
