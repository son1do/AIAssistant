import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildBluffCollectButtons,
  buildBluffCollectEmbed,
  cancelBluffSession,
  getBluffSession,
  moveToBluffVote,
  startBluffSession,
  type BluffSession,
} from "../discord/bluffGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { parseRemindTime } from "../discord/time.js";
import { generateBluffWord } from "../gemini.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_TIME_INPUT = "10m";
const MIN_DURATION_MS = 20_000;
const MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export const bluffCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("bluff")
    .setDescription("たほいや（嘘の辞書当てゲーム）！本物の意味を見抜け")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("たほいやを開始します")
        .addStringOption((option) =>
          option
            .setName("genre")
            .setDescription("単語のジャンル（任意・例: 古語, 方言, 外来語, 専門用語）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription(
              "嘘の意味の受付時間（例: 60s / 10m / 3h / 21:00 / 省略時は10分）",
            )
            .setMaxLength(40)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のたほいやを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getBluffSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにたほいやが進行中です！中止するには `/bluff cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const genre = interaction.options.getString("genre")?.trim() || undefined;
      const timeInput =
        interaction.options.getString("time")?.trim() || DEFAULT_TIME_INPUT;

      const now = Date.now();
      const endAt = parseRemindTime(timeInput, new Date(now));
      if (!endAt) {
        await interaction.reply({
          content:
            "時間の形式を認識できませんでした。\n例: `60s` / `10m` / `3h` / `21:00`",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const durationMs = endAt - now;
      if (durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
        await interaction.reply({
          content: "受付時間は **20秒〜7日以内** で指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();

      try {
        const word = await generateBluffWord(genre);
        const endUnix = Math.floor(endAt / 1000);

        const session: BluffSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          genre,
          durationMs,
          round: 1,
          previousWords: [word.word],
          totalScores: new Map(),
          word,
          phase: "collecting",
          endUnix,
          entries: new Map(),
          shuffledItems: [],
          votes: new Map(),
          busy: false,
        };

        startBluffSession(session);
        const msg = await interaction.editReply({
          embeds: [buildBluffCollectEmbed(session)],
          components: [buildBluffCollectButtons(false)],
        });
        session.boardMessage = msg;

        session.timer = setTimeout(() => {
          void moveToBluffVote(session);
        }, durationMs);
      } catch (error) {
        console.error("Gemini API error (/bluff start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelBluffSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? `🛑 たほいやを中止しました（**${ended.word.word}** の本物の意味: ${ended.word.realMeaning}）。`
          : "このチャンネルで進行中のたほいやはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
