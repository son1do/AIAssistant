import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  daysUntilBirthday,
  isValidBirthdayDate,
} from "../discord/birthdayManager.js";
import {
  getGuildBirthdayConfig,
  getGuildBirthdays,
  removeGuildBirthday,
  removeGuildBirthdayConfig,
  setGuildBirthday,
  setGuildBirthdayConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const birthdayCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("birthday")
    .setDescription(
      "メンバーの誕生日を登録し、当日の朝に AI お祝いメッセージを自動投稿します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("自分の誕生日をこのサーバーに登録・更新します")
        .addIntegerOption((opt) =>
          opt
            .setName("month")
            .setDescription("誕生月（1〜12）")
            .setMinValue(1)
            .setMaxValue(12)
            .setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("day")
            .setDescription("誕生日（1〜31）")
            .setMinValue(1)
            .setMaxValue(31)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("note")
            .setDescription("好きなもの・ひとこと（AI お祝いメッセージに反映・任意）")
            .setMaxLength(100),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("このサーバーに登録した自分の誕生日を削除します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーの誕生日一覧を近い順に表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("config")
        .setDescription("お祝いメッセージの自動投稿チャンネルと時刻を設定します（管理者向け）")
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
            .setDescription("お祝い投稿する時刻（0〜23時、既定: 8時）")
            .setMinValue(0)
            .setMaxValue(23),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("お祝い時にメンションするロール（任意）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("このサーバーの誕生日自動お祝い投稿を停止します（管理者向け）"),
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

    if (sub === "set") {
      const month = interaction.options.getInteger("month", true);
      const day = interaction.options.getInteger("day", true);
      const note = interaction.options.getString("note")?.trim() || undefined;

      if (!isValidBirthdayDate(month, day)) {
        await interaction.reply({
          content: `⚠️ ${month}月${day}日は存在しない日付です。正しい月日を指定してください。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const displayName =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;

      setGuildBirthday(interaction.guildId, {
        userId: interaction.user.id,
        userName: displayName,
        month,
        day,
        note,
        updatedAt: Date.now(),
      });

      const cfg = getGuildBirthdayConfig(interaction.guildId);
      const cfgHint = cfg
        ? `当日の ${cfg.hour} 時頃に <#${cfg.channelId}> で AI がお祝いします！`
        : "※ まだ自動お祝いチャンネルが未設定です（管理者が `/birthday config` を実行すると当日自動でお祝いされます）。";

      await interaction.reply({
        content: `🎂 誕生日を **${month}月${day}日** で登録しました！${note ? `\n• メモ: ${note}` : ""}\n${cfgHint}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "remove") {
      const removed = removeGuildBirthday(
        interaction.guildId,
        interaction.user.id,
      );
      await interaction.reply({
        content: removed
          ? "🗑️ このサーバーに登録していた誕生日を削除しました。"
          : "あなたの誕生日はこのサーバーに登録されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "list") {
      const entries = getGuildBirthdays(interaction.guildId);
      const cfg = getGuildBirthdayConfig(interaction.guildId);
      if (entries.length === 0) {
        await interaction.reply({
          content:
            "このサーバーにはまだ誕生日が登録されていません（`/birthday set` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const now = new Date();
      const sorted = [...entries]
        .map((e) => ({ entry: e, days: daysUntilBirthday(e, now) }))
        .sort((a, b) => a.days - b.days);

      const lines = sorted.map(({ entry, days }) => {
        const badge = days === 0 ? "🎉 **今日！**" : `あと ${days} 日`;
        return `• **${entry.month}月${entry.day}日** — <@${entry.userId}>（${entry.userName}）｜ ${badge}`;
      });

      const footerText = cfg
        ? `自動お祝い: ON（毎日 ${cfg.hour}:00 頃）`
        : "自動お祝い: OFF（/birthday config で設定可能）";

      const embed = new EmbedBuilder()
        .setColor(0xff6f91)
        .setTitle(`🎂 サーバー誕生日一覧（${entries.length}人）`)
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({ text: footerText });

      await interaction.reply({ embeds: [embed] });
      return;
    }

    // config / off は管理権限が必要
    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "自動お祝いチャンネルの設定・停止は **チャンネルの管理（Manage Channels）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const removed = removeGuildBirthdayConfig(interaction.guildId);
      await interaction.reply({
        content: removed
          ? "🎂 このサーバーの誕生日自動お祝い投稿を停止しました。"
          : "このサーバーの誕生日自動お祝い投稿はすでに OFF です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "config"
    const channel =
      interaction.options.getChannel("channel") ?? interaction.channel;
    if (!channel) {
      await interaction.reply({
        content: "投稿先チャンネルを特定できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const hour = interaction.options.getInteger("hour") ?? 8;
    const role = interaction.options.getRole("role");

    setGuildBirthdayConfig({
      guildId: interaction.guildId,
      channelId: channel.id,
      hour,
      mentionRoleId: role?.id,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "🎂 **誕生日自動お祝い設定を保存しました！**",
        `• **投稿先チャンネル**: <#${channel.id}>`,
        `• **お祝い時刻**: 毎日 **${hour}:00 頃**`,
        `• **通知ロール**: ${role ? `<@&${role.id}>` : "なし"}`,
        "• メンバーは `/birthday set` で自分の誕生日を登録できます。",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
