import {
  MessageFlags,
  ChannelType,
  EmbedBuilder,
  SlashCommandBuilder,
  ThreadAutoArchiveDuration,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  endTurtleSession,
  getTurtleSession,
  startTurtleSession,
  type TurtleSession,
} from "../discord/turtleGame.js";
import { generateTurtlePuzzle } from "../gemini.js";
import type { SlashCommand } from "./index.js";

export const turtleCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("turtle")
    .setDescription("AIが出題するウミガメのスープ（水平思考クイズ）")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("新しいウミガメのスープを開始します（専用スレッド自動作成）")
        .addStringOption((option) =>
          option
            .setName("genre")
            .setDescription(
              "ジャンルを自由入力（例: 日常, ミステリー, ホラー, FF14風 / 省略時はミステリー）",
            )
            .setMaxLength(60)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("hint")
        .setDescription("進行中の問題のヒントを1つ表示します（最大3回）"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("giveup")
        .setDescription("ギブアップして真相を発表し、ゲームを終了します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      const channel = interaction.channel;
      const canCreateThread =
        channel !== null &&
        (channel.type === ChannelType.GuildText ||
          channel.type === ChannelType.GuildAnnouncement);

      if (!canCreateThread && getTurtleSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにウミガメのスープが進行中です！終了するには `/turtle giveup` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const genre =
        interaction.options.getString("genre")?.trim() || "ミステリー・日常";
      await interaction.deferReply();

      try {
        const puzzle = await generateTurtlePuzzle(genre);

        let targetChannelId = interaction.channelId;
        let createdThread = null;

        if (canCreateThread) {
          try {
            createdThread = await channel.threads.create({
              name: `🐢 ウミガメ: ${puzzle.title}`.slice(0, 100),
              autoArchiveDuration: ThreadAutoArchiveDuration.OneHour,
              reason: `/turtle start by ${interaction.user.tag}`,
            });
            await createdThread.members
              .add(interaction.user.id)
              .catch(() => {});
            targetChannelId = createdThread.id;
          } catch (threadError) {
            console.warn(
              "[/turtle] スレッド作成失敗のため現在チャンネルで開始します:",
              threadError,
            );
          }
        }

        const session: TurtleSession = {
          channelId: targetChannelId,
          hostId: interaction.user.id,
          genre,
          title: puzzle.title,
          question: puzzle.question,
          truth: puzzle.truth,
          hints: puzzle.hints,
          hintUsedCount: 0,
          questionCount: 0,
          busy: false,
        };
        startTurtleSession(session);

        const embed = new EmbedBuilder()
          .setColor(0x1abc9c)
          .setTitle(`🐢 ウミガメのスープ：${puzzle.title}（${genre}）`)
          .setDescription(
            [
              `**【問題】**\n${puzzle.question}`,
              "",
              "• **遊び方**: 「はい / いいえ」で答えられる質問や、真相の推理をそのまま書き込んでください（メンション不要）",
              "• **ヒント**: `/turtle hint`（最大3回）",
              "• **答えを見る**: `/turtle giveup`",
              "• **雑談スキップ**: 先頭に `//` を付けると判定をスキップします",
            ].join("\n"),
          );

        if (createdThread) {
          await createdThread.send({ embeds: [embed] });
          await interaction.editReply(
            `🐢 ウミガメのスープ **「${puzzle.title}」** の推理スレッドを作成しました！ <#${createdThread.id}> で真相を解き明かしましょう！`,
          );
        } else {
          await interaction.editReply({ embeds: [embed] });
        }
      } catch (error) {
        console.error("Gemini API error (/turtle start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "hint") {
      const session = getTurtleSession(interaction.channelId);
      if (!session) {
        await interaction.reply({
          content:
            "このチャンネルで進行中のウミガメのスープはありません（`/turtle start` で始められます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (session.hintUsedCount >= session.hints.length) {
        await interaction.reply({
          content: "ヒントは3つすべて出し切りました！",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const hintText = session.hints[session.hintUsedCount];
      session.hintUsedCount += 1;

      await interaction.reply(
        `💡 **ヒント ${session.hintUsedCount}/${session.hints.length}**: ${hintText}`,
      );
      return;
    }

    if (sub === "giveup") {
      const ended = endTurtleSession(interaction.channelId);
      if (!ended) {
        await interaction.reply({
          content: "このチャンネルで進行中のウミガメのスープはありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(0x99aab5)
        .setTitle(`🏳️ ギブアップ！真相発表（${ended.title}）`)
        .setDescription(
          `📖 **真相**\n${ended.truth}\n\n_（質問数: ${ended.questionCount}回）_`,
        );

      await interaction.reply({ embeds: [embed] });
    }
  },
};
