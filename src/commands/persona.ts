import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  applyDefaultDailyPersonaSchedule,
  resolveScheduledPersona,
} from "../discord/personaScheduler.js";
import {
  clearChannelPersonaSchedules,
  getChannelPersona,
  getChannelPersonaSchedules,
  setChannelCustomPersona,
  setChannelPersonaPreset,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const personaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("persona")
    .setDescription(
      "このチャンネルでのBotのキャラ・役割、および時間帯・曜日ごとの自動キャラ切替を設定します",
    )
    .addStringOption((option) =>
      option
        .setName("preset")
        .setDescription("プリセットから選ぶ")
        .addChoices(
          { name: "標準アシスタント", value: "default" },
          { name: "コードレビュアー", value: "reviewer" },
          { name: "英語の先生", value: "english" },
          { name: "関西弁の友達", value: "kansai" },
          { name: "やさしい先生", value: "teacher" },
          { name: "厳しめフィードバック", value: "strict" },
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("custom")
        .setDescription("自由入力でキャラや口調を設定（指定するとpresetより優先）")
        .setMaxLength(1000)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("schedule")
        .setDescription("時間帯・曜日ごとの自動キャラ切替スケジュール")
        .addChoices(
          { name: "⏰ 朝=爽やか / 深夜=ゆるめ / 週末=テンション高め を ON", value: "auto_daily" },
          { name: "🛑 スケジュール自動切替を OFF", value: "clear" },
          { name: "📋 現在のスケジュールを確認", value: "status" },
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const preset = interaction.options.getString("preset");
    const custom = interaction.options.getString("custom")?.trim();
    const schedule = interaction.options.getString("schedule");

    if (schedule === "auto_daily") {
      const rules = applyDefaultDailyPersonaSchedule(interaction.channelId);
      const lines = rules.map(
        (r) =>
          `• **${r.label}**（${r.startHour}:00〜${r.endHour}:00${r.daysOfWeek?.length ? "・土日" : "・毎日"}）`,
      );
      await interaction.reply(
        `⏰ **時間帯・曜日ごとの自動キャラ切替**を **ON** にしました！\n${lines.join("\n")}\n\n-# 該当時間帯以外は通常の \`/persona\` 設定が使われます。`,
      );
      return;
    }

    if (schedule === "clear") {
      const cleared = clearChannelPersonaSchedules(interaction.channelId);
      await interaction.reply({
        content: cleared
          ? "🛑 時間帯・曜日ごとの自動キャラ切替を **OFF** にしました。"
          : "ℹ️ 自動キャラ切替は設定されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (schedule === "status") {
      const rules = getChannelPersonaSchedules(interaction.channelId);
      const active = resolveScheduledPersona(interaction.channelId);
      await interaction.reply({
        content:
          rules.length > 0
            ? [
                `⏰ **自動キャラ切替スケジュール (${rules.length}件)**`,
                ...rules.map(
                  (r) =>
                    `• **${r.label}**（${r.startHour}:00〜${r.endHour}:00${r.daysOfWeek?.length ? "・土日" : ""}）`,
                ),
                `現在の適用中: ${active ? `**${active.label}**` : "通常キャラ（スケジュール外）"}`,
              ].join("\n")
            : "ℹ️ 自動キャラ切替は設定されていません（`/persona schedule:auto_daily` で ON にできます）。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (custom) {
      const updated = setChannelCustomPersona(interaction.channelId, custom);
      await interaction.reply(
        `🎭 このチャンネルのキャラを **${updated.label}** に変更しました。\n> ${updated.instruction}\n\n（※前の会話の口調が残る場合は \`/reset\` で履歴をリセットしてください）`,
      );
      return;
    }

    if (preset) {
      const updated = setChannelPersonaPreset(interaction.channelId, preset);
      await interaction.reply(
        `🎭 このチャンネルのキャラを **${updated.label}** に変更しました。\n（※前の会話の口調が残る場合は \`/reset\` で履歴をリセットしてください）`,
      );
      return;
    }

    const current = getChannelPersona(interaction.channelId);
    const activeSched = resolveScheduledPersona(interaction.channelId);
    await interaction.reply({
      content:
        `🎭 現在のこのチャンネルのキャラ: **${current.label}**\n> ${current.instruction}` +
        (activeSched
          ? `\n\n⏰ **現在スケジュール適用中**: **${activeSched.label}**`
          : ""),
      flags: MessageFlags.Ephemeral,
    });
  },
};
