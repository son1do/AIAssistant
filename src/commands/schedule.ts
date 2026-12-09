import {
  type ChatInputCommandInteraction,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import {
  buildSchedulePollV2Payload,
  createSchedulePoll,
  parseScheduleCandidates,
  registerSchedulePollMessageId,
} from "../discord/schedulePoll.js";
import type { SlashCommand } from "./index.js";

export const scheduleCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("schedule")
    .setDescription(
      "調整さん風の日程調整を作成します（候補日ごとに ○△× をボタン集計・最適日自動ハイライト）",
    )
    .addStringOption((option) =>
      option
        .setName("title")
        .setDescription("イベント名（例: ゲーム会 / 忘年会 / 打ち合わせ）")
        .setMaxLength(80)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("candidates")
        .setDescription(
          "候補日をカンマ区切りで 2〜10 件（例: 12/10(木) 21:00, 12/11(金) 21:00, 12/12(土) 20:00）",
        )
        .setMaxLength(400)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("note")
        .setDescription("補足メモ・集合場所など（任意）")
        .setMaxLength(200)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const title = interaction.options.getString("title", true).trim();
    const rawCandidates = interaction.options.getString("candidates", true);
    const note = interaction.options.getString("note")?.trim() || undefined;

    const candidates = parseScheduleCandidates(rawCandidates);
    if (candidates.length < 2) {
      await interaction.reply({
        content:
          "候補日はカンマ（`,` または `、`）区切りで **2 件以上** 指定してください。\n例: `12/10(木) 21:00, 12/11(金) 21:00, 12/12(土) 20:00`",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const poll = createSchedulePoll({
      guildId: interaction.guildId ?? undefined,
      channelId: interaction.channelId,
      creatorId: interaction.user.id,
      title,
      note,
      candidates,
    });

    const payload = buildSchedulePollV2Payload(poll, interaction.guild);
    const response = await interaction.reply({
      flags: payload.flags,
      components: payload.components,
      withResponse: true,
    });
    const sentId = response.resource?.message?.id;
    if (sentId) {
      registerSchedulePollMessageId(poll.id, sentId);
    }
  },
};
