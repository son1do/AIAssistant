import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import { parseRemindTime } from "../discord/time.js";
import {
  buildTuringCollectButtons,
  buildTuringCollectEmbed,
  cancelTuringSession,
  getTuringSession,
  moveToTuringVote,
  startTuringSession,
  type TuringSession,
} from "../discord/turingGame.js";
import { generateTuringTopic } from "../gemini.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_TIME_INPUT = "10m";
const MIN_DURATION_MS = 20_000;
const MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export const turingCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("turing")
    .setDescription("AIなりすまし当てゲーム！匿名回答に混ざったAIの答えを見抜け")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("AIなりすまし当てゲームを開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, 休日, 食べ物）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("お題を直接指定したい場合に入力（任意）")
            .setMaxLength(150)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("time")
            .setDescription(
              "回答受付時間（例: 60s / 10m / 3h / 21:00 / 省略時は10分）",
            )
            .setMaxLength(40)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のゲームを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getTuringSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにAIなりすまし当てゲームが進行中です！中止するには `/turing cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;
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
        const topic = customTopic ?? (await generateTuringTopic(theme));
        const endUnix = Math.floor(endAt / 1000);

        const session: TuringSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          topic,
          phase: "collecting",
          endUnix,
          humanEntries: new Map(),
          shuffledItems: [],
          votes: new Map(),
          busy: false,
        };

        startTuringSession(session);
        const msg = await interaction.editReply({
          embeds: [buildTuringCollectEmbed(session)],
          components: [buildTuringCollectButtons(false)],
        });
        session.boardMessage = msg;

        session.timer = setTimeout(() => {
          void moveToTuringVote(session);
        }, durationMs);
      } catch (error) {
        console.error("Gemini API error (/turing start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelTuringSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中の AI なりすまし当てゲームを中止しました。"
          : "このチャンネルで進行中のゲームはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
