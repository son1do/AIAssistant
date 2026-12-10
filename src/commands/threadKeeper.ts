import {
  ChannelType,
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  addKeptThread,
  getGuildThreadKeeperConfig,
  removeKeptThread,
  removeThreadAutoCloseRule,
  setThreadAutoCloseRule,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const threadKeeperCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("thread-keep")
    .setDescription(
      "スレッドのアーカイブ防止（アクティブ維持）＆非アクティブスレッド自動整理を管理します",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageThreads)
    .addSubcommand((sub) =>
      sub
        .setName("keep")
        .setDescription("このスレッドをアーカイブ防止（重要スレッド）に登録します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("unkeep")
        .setDescription("このスレッドのアーカイブ防止を解除します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("autoclean")
        .setDescription(
          "指定チャンネル配下の非アクティブスレッドを自動でアーカイブ整理するルールを設定します",
        )
        .addIntegerOption((opt) =>
          opt
            .setName("hours")
            .setDescription("非アクティブ経過時間（時間・0を指定すると自動整理をOFF）")
            .setMinValue(0)
            .setMaxValue(720)
            .setRequired(true),
        )
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("対象の親チャンネル（省略時は現在のチャンネル）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildForum,
              ChannelType.GuildAnnouncement,
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("このサーバーのスレッド保護＆自動整理ルール一覧を表示します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "⚠️ `/thread-keep` はサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "keep" || sub === "unkeep") {
      if (!interaction.channel?.isThread()) {
        await interaction.reply({
          content: "⚠️ このサブコマンドは対象のスレッド内で実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (sub === "keep") {
        const added = addKeptThread(interaction.guildId, interaction.channelId);
        await interaction.reply({
          content: added
            ? `📌 スレッド <#${interaction.channelId}> を**アーカイブ防止対象**に登録しました（自動アーカイブされても即座に再オープンします）。`
            : `ℹ️ スレッド <#${interaction.channelId}> はすでにアーカイブ防止対象です。`,
        });
        return;
      }
      const removed = removeKeptThread(
        interaction.guildId,
        interaction.channelId,
      );
      await interaction.reply({
        content: removed
          ? `🔓 スレッド <#${interaction.channelId}> のアーカイブ防止を解除しました。`
          : "ℹ️ このスレッドはアーカイブ防止対象に登録されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "autoclean") {
      const hours = interaction.options.getInteger("hours", true);
      const targetCh =
        interaction.options.getChannel("channel") ?? interaction.channel;
      if (!targetCh) {
        await interaction.reply({
          content: "⚠️ 対象チャンネルを特定できませんでした。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (hours === 0) {
        const removed = removeThreadAutoCloseRule(
          interaction.guildId,
          targetCh.id,
        );
        await interaction.reply({
          content: removed
            ? `🛑 <#${targetCh.id}> のスレッド自動整理を **OFF** にしました。`
            : `ℹ️ <#${targetCh.id}> には自動整理ルールが設定されていません。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      setThreadAutoCloseRule(interaction.guildId, targetCh.id, hours);
      await interaction.reply({
        content: `🧹 <#${targetCh.id}> 配下のスレッドについて、**${hours}時間**以上動きがないものを自動アーカイブ整理するよう設定しました（※\`/thread-keep keep\` 対象は除外されます）。`,
      });
      return;
    }

    const cfg = getGuildThreadKeeperConfig(interaction.guildId);
    const keptText =
      cfg.keptThreadIds.length > 0
        ? cfg.keptThreadIds.map((id) => `• <#${id}>`).join("\n")
        : "なし";
    const rules = Object.entries(cfg.autoCloseChannelHours);
    const rulesText =
      rules.length > 0
        ? rules
            .map(([chId, h]) => `• <#${chId}> — **${h}時間**非アクティブで自動整理`)
            .join("\n")
        : "なし";
    await interaction.reply({
      content: [
        "🧵 **スレッド自動整理・アーカイブ防止ステータス**",
        "",
        `**📌 アーカイブ防止スレッド (${cfg.keptThreadIds.length}件)**`,
        keptText,
        "",
        `**🧹 非アクティブ自動整理ルール (${rules.length}件)**`,
        rulesText,
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
