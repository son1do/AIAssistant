import type { Message } from "discord.js";
import { handleAkinatorMessage } from "../discord/akinatorGame.js";
import { handleInsiderMessage } from "../discord/insiderGame.js";
import { handleNazoMessage } from "../discord/nazoGame.js";
import { buildQuickLauncherPayload } from "../discord/quickLauncher.js";
import { handleRpgMessage } from "../discord/rpgGame.js";
import { createStreamUpdater, formatErrorMessage } from "../discord/stream.js";
import { handleTurtleMessage } from "../discord/turtleGame.js";
import { askGeminiStream } from "../gemini.js";
import { isRegisteredChatThread } from "../state.js";
import { extractAttachments, splitMessage } from "../utils.js";

export async function handleMessage(
  message: Message,
  botUserId: string,
): Promise<void> {
  if (message.author.bot) return;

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

  if (!isBotChatThread && !isMentioned && !isReplyToBot) return;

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

  const replyMessage = await message.reply("考え中… ▍");
  const updater = createStreamUpdater((content) => replyMessage.edit(content));

  try {
    const attachments = await extractAttachments(message.attachments.values());
    const answer = await askGeminiStream(
      message.channelId,
      cleanedPrompt,
      attachments,
      (text) => updater.push(text),
    );
    await updater.stop();

    const chunks = splitMessage(answer);
    await replyMessage.edit(chunks[0]);
    for (const chunk of chunks.slice(1)) {
      if ("send" in message.channel) {
        await message.channel.send(chunk);
      }
    }
  } catch (error) {
    await updater.stop();
    console.error("Gemini API error (message):", error);
    await replyMessage.edit(formatErrorMessage(error));
  }
}
