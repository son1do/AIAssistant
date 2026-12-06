import {
  MessageFlags,
  ChannelType,
  EmbedBuilder,
  SlashCommandBuilder,
  ThreadAutoArchiveDuration,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  endAkinatorSession,
  getAkinatorSession,
  startAkinatorSession,
} from "../discord/akinatorGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateAkinatorSecret } from "../gemini.js";
import type { SlashCommand } from "./index.js";

const MAX_QUESTIONS = 20;

export const akinatorCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("akinator")
    .setDescription("AIが思い浮かべたお題を20の質問で当てる推理ゲーム")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("新しい20の質問ゲームを開始します")
        .addStringOption((option) =>
          option
            .setName("category")
            .setDescription(
              "お題のジャンルを自由入力（例: FF14, ポケモン, 食べ物 / 省略時は「なんでも」）",
            )
            .setMaxLength(60)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("hint")
        .setDescription("進行中のゲームのヒントを1つ表示します（最大3回）"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("giveup")
        .setDescription("ギブアップして正解を発表し、ゲームを終了します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      const channel = interaction.channel;
      const canCreateThread =
        channel !== null &&
        (channel.type === ChannelType.GuildText ||
          channel.type === ChannelType.GuildAnnouncement);

      if (!canCreateThread && getAkinatorSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにゲームが進行中です！終了したい場合は `/akinator giveup` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const category =
        interaction.options.getString("category")?.trim() || "なんでも";
      await interaction.deferReply();

      try {
        const secret = await generateAkinatorSecret(category);

        let targetChannelId = interaction.channelId;
        let createdThreadId: string | null = null;

        if (canCreateThread) {
          try {
            const thread = await channel.threads.create({
              name: `🕵️ 20の質問（${category}）`.slice(0, 100),
              autoArchiveDuration: ThreadAutoArchiveDuration.OneHour,
              reason: `/akinator start by ${interaction.user.tag}`,
            });
            await thread.members.add(interaction.user.id).catch(() => {});
            targetChannelId = thread.id;
            createdThreadId = thread.id;

            startAkinatorSession({
              channelId: targetChannelId,
              hostId: interaction.user.id,
              category,
              secretAnswer: secret.answer,
              hints: secret.hints,
              hintUsedCount: 0,
              questionCount: 0,
              maxQuestions: MAX_QUESTIONS,
              busy: false,
            });

            const embed = new EmbedBuilder()
              .setColor(0x9b59b6)
              .setTitle(`🕵️ AI 20の質問ゲーム スタート！（ジャンル: ${category}）`)
              .setDescription(
                [
                  "頭の中で **あるお題** を1つ思い浮かべました！",
                  `みんなで **${MAX_QUESTIONS}回以内** に当ててみてください。`,
                  "",
                  "• **遊び方**: このスレッドにそのまま「生き物ですか？」「ピカチュウ？」のように書き込んでください（メンション不要）",
                  "• **ヒント**: `/akinator hint`（最大3回）",
                  "• **終了**: `/akinator giveup`",
                  "• **雑談したいとき**: メッセージの先頭に `//` を付けると判定をスキップします",
                ].join("\n"),
              );

            await thread.send({ embeds: [embed] });
            await interaction.editReply(
              `🕵️ 20の質問ゲームのスレッドを作成しました！ <#${createdThreadId}> で推理を始めましょう！`,
            );
            return;
          } catch (threadError) {
            console.warn(
              "[/akinator] スレッド作成失敗のため現在チャンネルで開始します:",
              threadError,
            );
          }
        }

        // スレッド内で実行された場合や権限不足時は現在チャンネルでそのまま開始
        startAkinatorSession({
          channelId: targetChannelId,
          hostId: interaction.user.id,
          category,
          secretAnswer: secret.answer,
          hints: secret.hints,
          hintUsedCount: 0,
          questionCount: 0,
          maxQuestions: MAX_QUESTIONS,
          busy: false,
        });

        const embed = new EmbedBuilder()
          .setColor(0x9b59b6)
          .setTitle(`🕵️ AI 20の質問ゲーム スタート！（ジャンル: ${category}）`)
          .setDescription(
            [
              "頭の中で **あるお題** を1つ思い浮かべました！",
              `みんなで **${MAX_QUESTIONS}回以内** に当ててみてください。`,
              "",
              "• **遊び方**: このチャンネルにそのまま「生き物ですか？」「ピカチュウ？」のように書き込んでください（メンション不要）",
              "• **ヒント**: `/akinator hint`（最大3回）",
              "• **終了**: `/akinator giveup`",
              "• **雑談したいとき**: メッセージの先頭に `//` を付けると判定をスキップします",
            ].join("\n"),
          );

        await interaction.editReply({ embeds: [embed] });
      } catch (error) {
        console.error("Gemini API error (/akinator start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "hint") {
      const session = getAkinatorSession(interaction.channelId);
      if (!session) {
        await interaction.reply({
          content:
            "このチャンネルで進行中のゲームはありません（`/akinator start` で始められます）。",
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
      const ended = endAkinatorSession(interaction.channelId);
      if (!ended) {
        await interaction.reply({
          content: "このチャンネルで進行中のゲームはありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(0x99aab5)
        .setTitle("🏳️ ギブアップ！ゲーム終了")
        .setDescription(
          `🔑 **正解は「${ended.secretAnswer}」でした！**（質問数: ${ended.questionCount}回）`,
        );

      await interaction.reply({ embeds: [embed] });
    }
  },
};
