import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildTrainStatusEmbed,
  createTrainAlertId,
  fetchDelayedTrains,
  matchDelayedLines,
  POPULAR_TRAIN_LINES,
} from "../discord/trainStatus.js";
import {
  getChannelTrainAlerts,
  removeTrainAlert,
  saveTrainAlert,
  type TrainAlertEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export function buildTrainLineChoices(
  focusedValue: string,
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  const matched = POPULAR_TRAIN_LINES.filter(
    (name) => !q || name.toLowerCase().includes(q),
  ).slice(0, 24);

  const choices = matched.map((name) => ({ name, value: name }));
  if (q && !matched.some((n) => n.toLowerCase() === q)) {
    choices.unshift({
      name: `${focusedValue.trim()}（そのまま検索）`,
      value: focusedValue.trim(),
    });
  }
  return choices.slice(0, 25);
}

export function buildTrainAlertChoices(
  focusedValue: string,
  entries: TrainAlertEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return entries
    .filter(
      (t) =>
        !q ||
        t.id.toLowerCase().includes(q) ||
        t.lineName.toLowerCase().includes(q),
    )
    .slice(0, 25)
    .map((t) => {
      const label = `${t.lineName} (${t.commuteOnly ? "朝のみ" : "終日"} / ${t.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: t.id,
      };
    });
}

export const trainCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("train")
    .setDescription(
      "指定路線の電車遅延・運転見合わせ確認と、朝の通勤時間帯の異常時自動通知を行います",
    )
    .addSubcommand((sub) =>
      sub
        .setName("now")
        .setDescription("指定路線（省略時は全国）の現在の遅延・運行情報を確認します")
        .addStringOption((opt) =>
          opt
            .setName("line")
            .setDescription("路線名（例: 山手線 / 中央線 / 大阪環状線・省略で全国一覧）")
            .setAutocomplete(true)
            .setMaxLength(50),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-add")
        .setDescription("指定路線に遅延・運転見合わせが発生したときの自動通知を登録します")
        .addStringOption((opt) =>
          opt
            .setName("line")
            .setDescription("監視する路線名（例: 山手線 / 東急東横線）")
            .setAutocomplete(true)
            .setMaxLength(50)
            .setRequired(true),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("commute_only")
            .setDescription("朝の通勤時間帯（6:00〜10:00）のみ通知するか（既定: ON）"),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("異常時にメンションするロール（任意・省略時は登録者へメンション）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-list")
        .setDescription("このチャンネルで監視中の路線一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-remove")
        .setDescription("路線監視を解除します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("解除する監視 ID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name === "line") {
      await interaction.respond(buildTrainLineChoices(focused.value));
      return;
    }
    if (focused.name === "id") {
      await interaction.respond(
        buildTrainAlertChoices(
          focused.value,
          getChannelTrainAlerts(interaction.channelId),
        ),
      );
      return;
    }
    await interaction.respond([]);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "now") {
      const line = interaction.options.getString("line")?.trim() || undefined;
      await interaction.deferReply();
      try {
        const allDelayed = await fetchDelayedTrains();
        const matched = line ? matchDelayedLines(allDelayed, line) : allDelayed;
        await interaction.editReply({
          embeds: [
            buildTrainStatusEmbed(line, matched, allDelayed.length, false),
          ],
        });
      } catch (error) {
        console.error("[Train] 運行情報取得エラー:", error);
        await interaction.editReply(
          "運行情報の取得に失敗しました。少し時間をおいて再度お試しください。",
        );
      }
      return;
    }

    if (sub === "alert-list") {
      const list = getChannelTrainAlerts(interaction.channelId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "このチャンネルで監視中の路線はありません（`/train alert-add` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.map(
        (t) =>
          `• **${t.lineName}**（ID: \`${t.id}\` / ${t.commuteOnly ? "朝 6:00〜10:00 のみ" : "終日監視"}${t.mentionRoleId ? ` / 通知:<@&${t.mentionRoleId}>` : ""}）`,
      );
      const embed = new EmbedBuilder()
        .setColor(0x1e88e5)
        .setTitle(`🚃 路線遅延アラート一覧（${list.length}件）`)
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({ text: "10分おきに異常時のみ自動通知します" });

      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "alert-remove") {
      const id = interaction.options.getString("id", true).trim();
      const target = getChannelTrainAlerts(interaction.channelId).find(
        (t) => t.id === id,
      );
      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` の路線監視がこのチャンネルに見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const isAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
      if (target.userId !== interaction.user.id && !isAdmin) {
        await interaction.reply({
          content: "解除できるのは登録者本人またはチャンネル管理者のみです。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      removeTrainAlert(target.id);
      await interaction.reply({
        content: `🗑️ **${target.lineName}**（ID: \`${target.id}\`）の路線監視を解除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "alert-add"
    const lineName = interaction.options.getString("line", true).trim();
    const commuteOnly = interaction.options.getBoolean("commute_only") ?? true;
    const role = interaction.options.getRole("role");

    const existing = getChannelTrainAlerts(interaction.channelId).find(
      (t) => t.lineName === lineName,
    );
    if (existing) {
      await interaction.reply({
        content: `⚠️ **${existing.lineName}** はすでにこのチャンネルで監視中です（ID: \`${existing.id}\`）。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const id = createTrainAlertId();
    saveTrainAlert({
      id,
      channelId: interaction.channelId,
      userId: interaction.user.id,
      lineName,
      commuteOnly,
      mentionRoleId: role?.id,
      createdAt: Date.now(),
    });

    await interaction.reply({
      content: [
        `🚃 **路線遅延アラートを登録しました！**`,
        `• **監視路線**: **${lineName}**`,
        `• **通知時間帯**: ${commuteOnly ? "朝の通勤時間帯（6:00〜10:00）のみ" : "終日"}（異常発生時のみ自動通知）`,
        `• **通知先**: ${role ? `<@&${role.id}>` : `<@${interaction.user.id}>`}`,
        `• **ID**: \`${id}\`（10 分おきチェック・API キー不要）`,
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
