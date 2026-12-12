import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "../config.js";
import {
  cancelPendingPowerAction,
  getPowerManagerSnapshot,
  POWER_ACTION_LABELS,
  type PowerAction,
  scheduleOneShotPowerAction,
} from "../discord/powerManager.js";
import type { SlashCommand } from "./index.js";

function canControlPower(
  interaction: Parameters<SlashCommand["execute"]>[0],
): boolean {
  if (config.botOwnerId && interaction.user.id === config.botOwnerId) {
    return true;
  }
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator),
  );
}

export const powerCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("power")
    .setDescription(
      "サブ PC のスリープ・シャットダウン・再起動のタイマー予約・キャンセルを行います（管理者限定）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("schedule")
        .setDescription("指定分数後にスリープ／シャットダウン／再起動を予約します")
        .addStringOption((opt) =>
          opt
            .setName("action")
            .setDescription("実行する電源操作")
            .addChoices(
              { name: "🌙 スリープ（省電力）", value: "sleep" },
              { name: "⏻ シャットダウン", value: "shutdown" },
              { name: "🔁 再起動", value: "reboot" },
            )
            .setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("minutes")
            .setDescription("何分後に実行するか（1〜720分）")
            .setMinValue(1)
            .setMaxValue(720)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("予約中のスリープ／シャットダウンをキャンセルします"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在の電源予約・定時スケジュールを確認します"),
    ),

  async execute(interaction) {
    if (!canControlPower(interaction)) {
      await interaction.reply({
        content: "このコマンドは Bot オーナーまたはサーバー管理者のみ利用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    if (sub === "schedule") {
      const action = interaction.options.getString("action", true) as PowerAction;
      const minutes = interaction.options.getInteger("minutes", true);
      const task = scheduleOneShotPowerAction({
        action,
        delayMinutes: minutes,
        requestedBy: interaction.user.tag,
      });
      await interaction.reply({
        content: `🔌 **${minutes} 分後**（<t:${Math.floor(task.scheduledAt / 1000)}:T>）に **${POWER_ACTION_LABELS[action]}** を予約しました。\n取り消すには \`/power cancel\` を実行してください。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "cancel") {
      const res = cancelPendingPowerAction();
      await interaction.reply({
        content: res.cancelled && res.task
          ? `✅ 予約していた **${POWER_ACTION_LABELS[res.task.action]}** をキャンセルしました。`
          : "現在予約中の電源操作はありません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const snap = getPowerManagerSnapshot();
    const embed = new EmbedBuilder()
      .setColor(0x38bdf8)
      .setTitle("🔌 サブ PC 電源スケジュール状況")
      .addFields(
        {
          name: "⏳ タイマー予約",
          value: snap.pending
            ? `**${POWER_ACTION_LABELS[snap.pending.action]}** — <t:${Math.floor(snap.pending.scheduledAt / 1000)}:R> (${snap.pending.requestedBy})`
            : "予約なし",
        },
        {
          name: "🕒 毎日定時スケジュール",
          value: snap.daily.enabled
            ? `ON: 毎日 **${String(snap.daily.hourJst).padStart(2, "0")}:${String(snap.daily.minuteJst).padStart(2, "0")} JST** に **${POWER_ACTION_LABELS[snap.daily.action]}**`
            : "OFF",
        },
      )
      .setTimestamp();
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
