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
  type BirthdayRepeatMode,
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
        .setDescription("自分や誰かの誕生日をこのサーバーに登録・更新します")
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
        .addUserOption((opt) =>
          opt
            .setName("user")
            .setDescription("誕生日を登録するメンバー（省略時は自分）")
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("Discord外の誰か・推し等の名前（user未指定時に利用可・任意）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("note")
            .setDescription("好きなもの・ひとこと（AI お祝いメッセージに反映・任意）")
            .setMaxLength(100),
        )
        .addStringOption((opt) =>
          opt
            .setName("repeat")
            .setDescription("お祝いの繰り返し設定（省略時は毎年）")
            .addChoices(
              { name: "毎年お祝いする（デフォルト）", value: "yearly" },
              { name: "1回きり（お祝い後に自動削除）", value: "once" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("このサーバーに登録した誕生日を削除します")
        .addUserOption((opt) =>
          opt
            .setName("user")
            .setDescription("削除するメンバー（省略時は自分）")
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("削除するカスタム登録名（nameで登録した場合）")
            .setMaxLength(50)
            .setRequired(false),
        ),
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
            .setDescription("お祝い時にメンションするロール（省略時は既存設定を維持）"),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("clear_role")
            .setDescription("設定済みの通知ロールを解除する"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("channel")
        .setDescription(
          "お祝いメッセージの投稿先チャンネルだけを変更します（時刻・ロールは維持・管理者向け）",
        )
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("新しい投稿先チャンネル")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            )
            .setRequired(true),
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
      const targetUser = interaction.options.getUser("user");
      const customName = interaction.options.getString("name")?.trim() || undefined;
      const note = interaction.options.getString("note")?.trim() || undefined;
      const repeatRaw = interaction.options.getString("repeat");
      const repeat: BirthdayRepeatMode =
        repeatRaw === "once" ? "once" : "yearly";

      if (!isValidBirthdayDate(month, day)) {
        await interaction.reply({
          content: `⚠️ ${month}月${day}日は存在しない日付です。正しい月日を指定してください。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      let targetId: string;
      let displayName: string;
      let targetLabel: string;

      if (targetUser) {
        targetId = targetUser.id;
        const member =
          interaction.guild.members.cache.get(targetUser.id) ??
          (await interaction.guild.members.fetch(targetUser.id).catch(() => null));
        displayName =
          member?.displayName ||
          targetUser.displayName ||
          targetUser.username;
        targetLabel = `<@${targetUser.id}>（${displayName}）`;
      } else if (customName) {
        targetId = `custom:${customName.toLowerCase()}`;
        displayName = customName;
        targetLabel = `**${displayName}**`;
      } else {
        targetId = interaction.user.id;
        displayName =
          interaction.member && "displayName" in interaction.member
            ? interaction.member.displayName
            : interaction.user.displayName || interaction.user.username;
        targetLabel = `<@${interaction.user.id}>`;
      }

      setGuildBirthday(interaction.guildId, {
        userId: targetId,
        userName: displayName,
        month,
        day,
        note,
        repeat,
        updatedAt: Date.now(),
      });

      const cfg = getGuildBirthdayConfig(interaction.guildId);
      const cfgHint = cfg
        ? `当日の ${cfg.hour} 時頃に <#${cfg.channelId}> で AI がお祝いします！`
        : "※ まだ自動お祝いチャンネルが未設定です（管理者が `/birthday config` を実行すると当日自動でお祝いされます）。";
      const repeatLabel =
        repeat === "once"
          ? "1回きり（お祝い後に自動削除）"
          : "毎年";

      await interaction.reply({
        content: `🎂 ${targetLabel} の誕生日を **${month}月${day}日** で登録しました！\n• お祝い頻度: **${repeatLabel}**${note ? `\n• メモ: ${note}` : ""}\n${cfgHint}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "remove") {
      const targetUser = interaction.options.getUser("user");
      const customName = interaction.options.getString("name")?.trim() || undefined;
      const targetId = targetUser
        ? targetUser.id
        : customName
          ? `custom:${customName.toLowerCase()}`
          : interaction.user.id;
      const targetLabel = targetUser
        ? `<@${targetUser.id}> の`
        : customName
          ? `**${customName}** の`
          : "あなたの";
      const removed = removeGuildBirthday(interaction.guildId, targetId);
      await interaction.reply({
        content: removed
          ? `🗑️ ${targetLabel}誕生日をこのサーバーから削除しました。`
          : `${targetLabel}誕生日はこのサーバーに登録されていません。`,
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
        const who = /^\d{15,22}$/.test(entry.userId)
          ? `<@${entry.userId}>（${entry.userName}）`
          : `**${entry.userName}**`;
        const repeatTag = entry.repeat === "once" ? " `1回きり`" : "";
        return `• **${entry.month}月${entry.day}日** — ${who}${repeatTag}｜ ${badge}`;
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

    // config / channel / off は管理権限が必要
    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "自動お祝いチャンネルの設定・変更・停止は **チャンネルの管理（Manage Channels）** または管理者権限を持つメンバーのみ実行できます。",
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

    if (sub === "channel") {
      const channel = interaction.options.getChannel("channel", true);
      const existing = getGuildBirthdayConfig(interaction.guildId);
      const hour = existing?.hour ?? 8;
      const mentionRoleId = existing?.mentionRoleId;

      setGuildBirthdayConfig({
        guildId: interaction.guildId,
        channelId: channel.id,
        hour,
        mentionRoleId,
        updatedAt: Date.now(),
      });

      const changeLine =
        existing && existing.channelId !== channel.id
          ? `• **投稿先チャンネル**: <#${existing.channelId}> → <#${channel.id}>`
          : `• **投稿先チャンネル**: <#${channel.id}>`;

      await interaction.reply({
        content: [
          existing
            ? "🎂 **誕生日お祝いの投稿先チャンネルを変更しました！**"
            : "🎂 **誕生日お祝いの投稿先チャンネルを設定しました！**",
          changeLine,
          `• **お祝い時刻**: 毎日 **${hour}:00 頃**${existing ? "（維持）" : "（既定）"}`,
          `• **通知ロール**: ${mentionRoleId ? `<@&${mentionRoleId}>` : "なし"}${existing ? "（維持）" : ""}`,
        ].join("\n"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "config"
    const existing = getGuildBirthdayConfig(interaction.guildId);
    const channel =
      interaction.options.getChannel("channel") ??
      (existing ? { id: existing.channelId } : interaction.channel);
    if (!channel) {
      await interaction.reply({
        content: "投稿先チャンネルを特定できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const hourOption = interaction.options.getInteger("hour");
    const hour = hourOption ?? existing?.hour ?? 8;
    const clearRole = interaction.options.getBoolean("clear_role") ?? false;
    const role = interaction.options.getRole("role");
    const mentionRoleId = clearRole
      ? undefined
      : (role?.id ?? existing?.mentionRoleId);

    setGuildBirthdayConfig({
      guildId: interaction.guildId,
      channelId: channel.id,
      hour,
      mentionRoleId,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "🎂 **誕生日自動お祝い設定を保存しました！**",
        `• **投稿先チャンネル**: <#${channel.id}>`,
        `• **お祝い時刻**: 毎日 **${hour}:00 頃**`,
        `• **通知ロール**: ${mentionRoleId ? `<@&${mentionRoleId}>` : "なし"}`,
        "• 投稿先チャンネルだけ変えたい場合は `/birthday channel` でも変更できます。",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
