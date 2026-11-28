import crypto from "node:crypto";
import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { parseRemindTime } from "../discord/reminders.js";
import { addReminder, getUserReminders, removeReminder } from "../state.js";
import type { SlashCommand } from "./index.js";

const MAX_REMINDERS_PER_USER = 20;

export const remindCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("remind")
    .setDescription("指定した時間にメンションでリマインダー通知します")
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("新しいリマインダーを登録します")
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription("いつ通知するか（例: 30m / 1h30m / 10分 / 21:00 / 12/01 09:00）")
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("message")
            .setDescription("通知する内容")
            .setMaxLength(300)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("自分が登録中のリマインダー一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("登録中のリマインダーをキャンセルします")
        .addStringOption((option) =>
          option
            .setName("id")
            .setDescription("/remind list で確認できるリマインダーID")
            .setRequired(true),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const existing = getUserReminders(interaction.user.id);
      if (existing.length >= MAX_REMINDERS_PER_USER) {
        await interaction.reply({
          content: `登録できるリマインダーは1人あたり最大 ${MAX_REMINDERS_PER_USER} 件までです。不要なものを \`/remind cancel\` で削除してください。`,
          ephemeral: true,
        });
        return;
      }

      const timeInput = interaction.options.getString("time", true);
      const message = interaction.options.getString("message", true).trim();
      const remindAt = parseRemindTime(timeInput);

      if (!remindAt) {
        await interaction.reply({
          content:
            "時間の形式を認識できませんでした。\n例: `30m` / `1h30m` / `10分` / `21:00` / `12/01 09:00`（未来の日時を指定してください）",
          ephemeral: true,
        });
        return;
      }

      const id = crypto.randomBytes(3).toString("hex");
      addReminder({
        id,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        message,
        remindAt,
      });

      const unix = Math.floor(remindAt / 1000);
      await interaction.reply(
        `⏰ リマインダーを登録しました！（ID: \`${id}\`）\n• **通知日時**: <t:${unix}:F>（<t:${unix}:R>）\n• **内容**: ${message}`,
      );
      return;
    }

    if (sub === "list") {
      const list = getUserReminders(interaction.user.id);
      if (list.length === 0) {
        await interaction.reply({
          content: "現在登録中のリマインダーはありません。",
          ephemeral: true,
        });
        return;
      }

      const lines = list.map((r) => {
        const unix = Math.floor(r.remindAt / 1000);
        return `• \`${r.id}\` — <t:${unix}:f>（<t:${unix}:R>）: ${r.message}`;
      });

      await interaction.reply({
        content: `⏰ **登録中のリマインダー（${list.length}件）**\n${lines.join("\n")}`,
        ephemeral: true,
      });
      return;
    }

    if (sub === "cancel") {
      const id = interaction.options.getString("id", true).trim();
      const target = getUserReminders(interaction.user.id).find(
        (r) => r.id === id,
      );

      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` のリマインダーが見つかりませんでした（\`/remind list\` で確認できます）。`,
          ephemeral: true,
        });
        return;
      }

      removeReminder(target.id);
      await interaction.reply({
        content: `🗑️ リマインダー \`${target.id}\`（「${target.message}」）をキャンセルしました。`,
        ephemeral: true,
      });
    }
  },
};
