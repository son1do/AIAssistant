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
  buildEventV2Payload,
  createGuildEvent,
  getEventRsvpGroups,
} from "../discord/eventManager.js";
import { parseRemindTime } from "../discord/time.js";
import {
  getAllGuildEvents,
  getGuildEvent,
  removeGuildEvent,
  type GuildEventEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export function buildEventChoices(
  focusedValue: string,
  events: GuildEventEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return events
    .filter(
      (e) =>
        !q ||
        e.id.toLowerCase().includes(q) ||
        e.title.toLowerCase().includes(q),
    )
    .slice(0, 25)
    .map((e) => {
      const d = new Date(e.eventAt);
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      const hh = String(d.getHours()).padStart(2, "0");
      const mi = String(d.getMinutes()).padStart(2, "0");
      const label = `[${mm}/${dd} ${hh}:${mi}] ${e.title} (${e.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: e.id,
      };
    });
}

export const eventCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("event")
    .setDescription(
      "「参加 / 未定 / 欠席」ボタン付きのイベント募集カードを作成し、前日＆直前に自動リマインドします",
    )
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("新しいイベント募集カードを作成します")
        .addStringOption((option) =>
          option
            .setName("title")
            .setDescription("イベント名（例: 週末ゲーム大会 / 雑談会）")
            .setMaxLength(80)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription(
              "開催日時（例: 12/20 21:00 / 2026-12-25 20:00 / 21:00 / 3d）",
            )
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("description")
            .setDescription("詳細・持ち物・集合場所など（任意）")
            .setMaxLength(400)
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("capacity")
            .setDescription("参加定員（2〜100・任意）")
            .setMinValue(2)
            .setMaxValue(100)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーで予定されているイベント一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("イベントをキャンセル（削除）します")
        .addStringOption((option) =>
          option
            .setName("id")
            .setDescription("キャンセルするイベント ID（候補から選択可）")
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
    const scoped = getAllGuildEvents().filter((e) =>
      interaction.guildId
        ? e.guildId === interaction.guildId
        : e.channelId === interaction.channelId,
    );
    await interaction.respond(buildEventChoices(focused.value, scoped));
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const title = interaction.options.getString("title", true).trim();
      const timeInput = interaction.options.getString("time", true);
      const description =
        interaction.options.getString("description")?.trim() || undefined;
      const capacity = interaction.options.getInteger("capacity") ?? undefined;

      const eventAt = parseRemindTime(timeInput);
      if (!eventAt) {
        await interaction.reply({
          content:
            "開催日時の形式を認識できませんでした。\n例: `12/20 21:00` / `2026-12-25 20:00` / `21:00` / `3d`（未来の日時を指定してください）",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const event = createGuildEvent({
        guildId: interaction.guildId ?? undefined,
        channelId: interaction.channelId,
        creatorId: interaction.user.id,
        title,
        eventAt,
        description,
        capacity,
      });

      const payload = buildEventV2Payload(event, interaction.guild);
      await interaction.reply({
        flags: payload.flags,
        components: payload.components,
      });
      return;
    }

    if (sub === "list") {
      const now = Date.now();
      const events = getAllGuildEvents().filter(
        (e) =>
          e.eventAt >= now - 60 * 60 * 1000 &&
          (interaction.guildId
            ? e.guildId === interaction.guildId
            : e.channelId === interaction.channelId),
      );

      if (events.length === 0) {
        await interaction.reply({
          content:
            "現在予定されているイベントはありません（`/event create` で作成できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = events.slice(0, 15).map((e) => {
        const unix = Math.floor(e.eventAt / 1000);
        const { joined } = getEventRsvpGroups(e);
        const cap = e.capacity ? `/${e.capacity}` : "";
        return `• \`${e.id}\` **${e.title}** — <t:${unix}:f>（<t:${unix}:R>）｜参加 ${joined.length}${cap}人`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x34a853)
        .setTitle(`📅 予定イベント一覧（${events.length}件）`)
        .setDescription(lines.join("\n").slice(0, 3900))
        .setFooter({ text: "中止する場合は /event cancel" });

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "cancel"
    const id = interaction.options.getString("id", true).trim();
    const target = getGuildEvent(id);
    if (!target) {
      await interaction.reply({
        content: `ID \`${id}\` のイベントが見つかりませんでした。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const canCancel =
      interaction.user.id === target.creatorId ||
      Boolean(
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages),
      );
    if (!canCancel) {
      await interaction.reply({
        content: "イベントのキャンセルは作成者または管理者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    removeGuildEvent(target.id);
    await interaction.reply({
      content: `🗑️ イベント **${target.title}**（ID: \`${target.id}\`）をキャンセルしました。`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
