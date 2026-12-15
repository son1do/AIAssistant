import { MessageFlags, MessageType, type Message } from "discord.js";
import { handleAkinatorMessage } from "../discord/akinatorGame.js";
import { handleInsiderMessage } from "../discord/insiderGame.js";
import { handleNazoMessage } from "../discord/nazoGame.js";
import { buildQuickLauncherPayload } from "../discord/quickLauncher.js";
import {
  buildReplyActionComponents,
  registerReplyActionContext,
} from "../discord/replyActions.js";
import { handleRpgMessage } from "../discord/rpgGame.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { handleTurtleMessage } from "../discord/turtleGame.js";
import {
  askGeminiStream,
  transcribeAndSummarizeAudioStream,
} from "../gemini.js";
import { isChannelMuted, isRegisteredChatThread } from "../state.js";
import {
  extractAttachments,
  isAudioAttachment,
  splitMessage,
} from "../utils.js";
import { handleTranslateBridgeMessage } from "./translateBridge.js";

export async function handleMessage(
  message: Message,
  botUserId: string,
): Promise<void> {
  if (
    message.author.bot ||
    message.system ||
    message.type === MessageType.ThreadStarterMessage
  ) {
    return;
  }
  if (isChannelMuted(message.channelId)) return;

  // ゲームが進行中のチャンネル/スレッドならゲーム処理を優先
  if (await handleAkinatorMessage(message)) return;
  if (await handleInsiderMessage(message)) return;
  if (await handleRpgMessage(message)) return;
  if (await handleTurtleMessage(message)) return;
  if (await handleNazoMessage(message)) return;

  const isBotChatThread =
    message.channel.isThread() && isRegisteredChatThread(message.channelId);

  const isMentioned = message.mentions.users.has(botUserId);
  let isReplyToBot = false;

  if (!isBotChatThread && message.reference?.messageId) {
    try {
      const referenced = await message.fetchReference();
      isReplyToBot = referenced.author.id === botUserId;
    } catch {
      // 参照メッセージ取得失敗時は無視
    }
  }

  const isVoiceMessage = message.flags.has(MessageFlags.IsVoiceMessage);
  const audioRawAttachments = [...message.attachments.values()].filter(
    isAudioAttachment,
  );
  const hasAudioAttachment = audioRawAttachments.length > 0;

  if (!isBotChatThread && !isMentioned && !isReplyToBot && !(isVoiceMessage && hasAudioAttachment)) {
    await handleTranslateBridgeMessage(message);
    return;
  }

  // Bot宛てのメンション文字列を除去
  const cleanedPrompt = message.content
    .replace(new RegExp(`<@!?${botUserId}>`, "g"), "")
    .trim();

  // テキスト・添付なしの空メンション時はクイックランチャーを表示
  if (
    isMentioned &&
    !isReplyToBot &&
    cleanedPrompt.length === 0 &&
    message.attachments.size === 0
  ) {
    await message.reply(buildQuickLauncherPayload(message.channelId));
    return;
  }

  const shouldAutoTranscribeAudio =
    hasAudioAttachment && (isVoiceMessage || cleanedPrompt.length === 0);

  const replyMessage = await message.reply(
    shouldAutoTranscribeAudio ? "🎙️ 音声を文字起こし＆要約中… ▍" : "考え中… ▍",
  );
  const updater = createStreamUpdater((content) => replyMessage.edit(content));

  try {
    const attachments = await extractAttachments(
      shouldAutoTranscribeAudio
        ? audioRawAttachments
        : message.attachments.values(),
    );
    const answer = shouldAutoTranscribeAudio
      ? await transcribeAndSummarizeAudioStream(
          message.channelId,
          attachments,
          cleanedPrompt || undefined,
          (text) => updater.push(text),
        )
      : await askGeminiStream(
          message.channelId,
          cleanedPrompt,
          attachments,
          (text) => updater.push(text),
        );
    await updater.stop();

    const chunks = splitMessage(answer);
    const components = buildReplyActionComponents(message.author.id);
    await replyMessage.edit({
      content: chunks[0],
      components: chunks.length === 1 ? components : [],
    });
    let actionTargetId = replyMessage.id;
    for (let i = 1; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      if ("send" in message.channel) {
        const sent = await message.channel.send({
          content: chunks[i],
          components: isLast ? components : [],
        });
        if (isLast) actionTargetId = sent.id;
      }
    }
    if (cleanedPrompt.length > 0) {
      registerReplyActionContext(actionTargetId, {
        userId: message.author.id,
        channelId: message.channelId,
        prompt: cleanedPrompt,
      });
    }
  } catch (error) {
    await updater.stop();
    console.error("Gemini API error (message):", error);
    await replyMessage.edit(formatErrorMessage(error));
  }
}
