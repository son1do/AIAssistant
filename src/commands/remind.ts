import crypto from "node:crypto";
import {
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import { parseRemindTime } from "../discord/reminders.js";
import {
  addReminder,
  getUserReminders,
  removeReminder,
  type ReminderEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const MAX_REMINDERS_PER_USER = 20;

export function buildReminderChoices(
  focusedValue: string,
  reminders: ReminderEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const query = focusedValue.trim().toLowerCase();
  return [...reminders]
    .sort((a, b) => a.remindAt - b.remindAt)
    .filter(
      (r) =>
        !query ||
        r.id.toLowerCase().includes(query) ||
        r.message.toLowerCase().includes(query),
    )
    .slice(0, 25)
    .map((r) => {
      const d = new Date(r.remindAt);
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      const hh = String(d.getHours()).padStart(2, "0");
      const mi = String(d.getMinutes()).padStart(2, "0");
      const cleanMsg = r.message.replace(/\s+/g, " ");
      const label = `[${mm}/${dd} ${hh}:${mi}] ${cleanMsg} (${r.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: r.id,
      };
    });
}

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
            .setDescription("/remind list で確認できるリマインダーID（候補から選択可）")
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
    const choices = buildReminderChoices(
      focused.value,
      getUserReminders(interaction.user.id),
    );
    await interaction.respond(choices);
  },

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
