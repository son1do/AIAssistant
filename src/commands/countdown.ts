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
  calculateDaysRemaining,
  createCountdownId,
  formatCountdownDateKey,
  parseTargetDateInput,
} from "../discord/countdownManager.js";
import {
  getChannelCountdowns,
  removeCountdown,
  saveCountdown,
  type CountdownEntry,
  type CountdownNotifyMode,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export function buildCountdownChoices(
  focusedValue: string,
  entries: CountdownEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return entries
    .filter(
      (c) =>
        !q ||
        c.id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.targetDate.includes(q),
    )
    .slice(0, 25)
    .map((c) => {
      const label = `[${c.targetDate}] ${c.title} (${c.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: c.id,
      };
    });
}

export const countdownCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("countdown")
    .setDescription(
      "発売日・旅行・試験・荷物到着日などのカウントダウンを登録し、毎朝や節目に自動通知します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("カウントダウンをこのチャンネルに登録します")
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("イベント名・荷物名（例: 新作ゲーム発売日 / 北海道旅行 / 荷物到着予定）")
            .setMaxLength(100)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("date")
            .setDescription("目標日（例: 2026-12-25 / 2026/12/25 / 12/25）")
            .setMaxLength(20)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("mode")
            .setDescription("通知頻度（既定: 節目のみ）")
            .addChoices(
              {
                name: "📌 節目のみ（30 / 14 / 7 / 3 / 前日 / 当日）",
                value: "milestones",
              },
              { name: "📅 毎日カウントダウン", value: "daily" },
            ),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("hour")
            .setDescription("通知する時刻（0〜23時、既定: 朝 8時）")
            .setMinValue(0)
            .setMaxValue(23),
        )
        .addStringOption((opt) =>
          opt
            .setName("note")
            .setDescription("メモ・追跡番号や持ち物など（任意）")
            .setMaxLength(300),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("通知時にメンションするロール（任意・省略時は登録者へメンション）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルに登録中のカウントダウン一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("登録したカウントダウンを削除します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("削除するカウントダウン ID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "id") {
      await interaction.respond([]);
      return;
    }
    const choices = buildCountdownChoices(
      focused.value,
      getChannelCountdowns(interaction.channelId),
    );
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "list") {
      const list = getChannelCountdowns(interaction.channelId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "このチャンネルに登録中のカウントダウンはありません（`/countdown add` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const now = new Date();
      const lines = list.map((c) => {
        const left = calculateDaysRemaining(c.targetDate, now);
        const leftText =
          left < 0
            ? "終了"
            : left === 0
              ? "🎉 **今日！**"
              : left === 1
                ? "🔥 **明日**"
                : `あと **${left}日**`;
        const modeLabel =
          c.mode === "daily" ? `毎日 ${c.hour}:00` : `節目 ${c.hour}:00`;
        return `• **${c.title}**（\`${c.targetDate}\` / ${leftText} / ${modeLabel} / ID: \`${c.id}\`）${c.note ? `\n  📝 ${c.note}` : ""}`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x4285f4)
        .setTitle(`📦 カウントダウン一覧（${list.length}件）`)
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({ text: "節目通知: 30 / 14 / 7 / 3日前・前日・当日" });

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const target = getChannelCountdowns(interaction.channelId).find(
        (c) => c.id === id,
      );
      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` のカウントダウンがこのチャンネルに見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const isAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
      if (target.userId !== interaction.user.id && !isAdmin) {
        await interaction.reply({
          content: "削除できるのは登録者本人またはチャンネル管理者のみです。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      removeCountdown(target.id);
      await interaction.reply({
        content: `🗑️ カウントダウン **${target.title}**（\`${target.targetDate}\`）を削除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "add"
    const title = interaction.options.getString("title", true).trim();
    const rawDate = interaction.options.getString("date", true);
    const targetDate = parseTargetDateInput(rawDate);
    if (!targetDate) {
      await interaction.reply({
        content:
          "⚠️ 日付の形式が正しくありません。`2026-12-25` / `2026/12/25` / `12/25` の形式で指定してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const now = new Date();
    const daysLeft = calculateDaysRemaining(targetDate, now);
    if (daysLeft < 0) {
      await interaction.reply({
        content: `⚠️ \`${targetDate}\` は過去の日付です。今日以降の日付を指定してください。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const mode =
      (interaction.options.getString("mode") as CountdownNotifyMode | null) ??
      "milestones";
    const hour = interaction.options.getInteger("hour") ?? 8;
    const note = interaction.options.getString("note")?.trim() || undefined;
    const role = interaction.options.getRole("role");

    // 登録時点で本日の通知時刻を過ぎていれば翌日から通知
    const lastNotifiedDate =
      now.getHours() >= hour ? formatCountdownDateKey(now) : undefined;

    const id = createCountdownId();
    saveCountdown({
      id,
      channelId: interaction.channelId,
      userId: interaction.user.id,
      title,
      targetDate,
      mode,
      hour,
      note,
      mentionRoleId: role?.id,
      lastNotifiedDate,
      createdAt: Date.now(),
    });

    const modeDesc =
      mode === "daily"
        ? `毎日 **${hour}:00 頃**`
        : `節目（30/14/7/3日前・前日・当日）の **${hour}:00 頃**`;

    await interaction.reply({
      content: [
        `📦 **カウントダウンを登録しました！**`,
        `• **タイトル**: ${title}`,
        `• **目標日**: \`${targetDate}\`（${daysLeft === 0 ? "今日！" : `あと **${daysLeft} 日**`}）`,
        `• **通知タイミング**: ${modeDesc}`,
        note ? `• **メモ**: ${note}` : "",
        `• **ID**: \`${id}\``,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  },
};
