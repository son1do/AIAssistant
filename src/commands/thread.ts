import {
  MessageFlags,
  ChannelType,
  SlashCommandBuilder,
  ThreadAutoArchiveDuration,
  type ChatInputCommandInteraction,
} from "discord.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { askGeminiStream } from "../gemini.js";
import { registerChatThread } from "../state.js";
import { splitMessage } from "../utils.js";
import type { SlashCommand } from "./index.js";

export const threadCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("thread")
    .setDescription("メンション不要で連続会話できる専用スレッドを作成します")
    .addStringOption((option) =>
      option
        .setName("title")
        .setDescription("スレッドのタイトル（任意）")
        .setMaxLength(90)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("prompt")
        .setDescription(
          "最初の質問内容（任意・入力するとスレッド作成後すぐ回答します）",
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const channel = interaction.channel;
    if (
      !channel ||
      (channel.type !== ChannelType.GuildText &&
        channel.type !== ChannelType.GuildAnnouncement)
    ) {
      await interaction.reply({
        content:
          "`/thread` はサーバーのテキストチャンネル内で実行してください（スレッド内やDMでは作成できません）。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const customTitle = interaction.options.getString("title")?.trim();
    const initialPrompt = interaction.options.getString("prompt")?.trim();
    const threadName = (
      customTitle ||
      (initialPrompt
        ? initialPrompt.slice(0, 40)
        : `AIチャット - ${interaction.user.displayName}`)
    ).slice(0, 100);

    await interaction.deferReply();

    try {
      const thread = await channel.threads.create({
        name: threadName,
        autoArchiveDuration: ThreadAutoArchiveDuration.OneDay,
        reason: `/thread by ${interaction.user.tag}`,
      });

      registerChatThread(thread.id);
      await thread.members.add(interaction.user.id).catch(() => {});

      await interaction.editReply(
        `🧵 専用チャットスレッドを作成しました: <#${thread.id}>\nこのスレッド内では **メンション不要** でそのまま話しかけられます！`,
      );

      if (initialPrompt) {
        await thread.send(`**${interaction.user.displayName}:** ${initialPrompt}`);
        const replyMessage = await thread.send("考え中… ▍");
        const updater = createStreamUpdater((content) =>
          replyMessage.edit(content),
        );

        try {
          const answer = await askGeminiStream(
            thread.id,
            initialPrompt,
            [],
            (text) => updater.push(text),
          );
          await updater.stop();

          const chunks = splitMessage(answer);
          await replyMessage.edit(chunks[0]);
          for (const chunk of chunks.slice(1)) {
            await thread.send(chunk);
          }
        } catch (error) {
          await updater.stop();
          console.error("Gemini API error (/thread initial prompt):", error);
          await replyMessage.edit(formatErrorMessage(error));
        }
      } else {
        await thread.send(
          "🧵 ここは専用チャットスレッドです！`@メンション` なしでそのまま質問やファイル添付を送ってください（`/persona`・`/thinking`・`/reset` もこのスレッド専用で使えます）。",
        );
      }
    } catch (error) {
      console.error("Thread creation error (/thread):", error);
      await interaction.editReply(
        "スレッドを作成できませんでした。Bot に「公開スレッドを作成（Create Public Threads）」権限があるか確認してください。",
      );
    }
  },
};
