import { EmbedBuilder, type Message } from "discord.js";
import { formatErrorMessage } from "./stream.js";
import { judgeAkinatorQuestion } from "../gemini.js";

export interface AkinatorSession {
  channelId: string;
  hostId: string;
  category: string;
  secretAnswer: string;
  hints: [string, string, string];
  hintUsedCount: number;
  questionCount: number;
  maxQuestions: number;
  busy: boolean;
}

const sessions = new Map<string, AkinatorSession>();

export function getAkinatorSession(
  channelId: string,
): AkinatorSession | undefined {
  return sessions.get(channelId);
}

export function startAkinatorSession(session: AkinatorSession): void {
  sessions.set(session.channelId, session);
}

export function endAkinatorSession(
  channelId: string,
): AkinatorSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

const VERDICT_EMOJI: Record<string, string> = {
  "はい": "⭕",
  "いいえ": "❌",
  "部分的にそう": "🔺",
  "どちらとも言えない": "🤔",
  "正解！": "🎉",
};

/**
 * 進行中のアキネーターセッションがあればメッセージを処理し true を返す
 */
export async function handleAkinatorMessage(
  message: Message,
): Promise<boolean> {
  const session = sessions.get(message.channelId);
  if (!session) return false;

  const text = message.content.trim();
  // 空メッセージや雑談スキップ（//で始まる発言）は無視
  if (!text || text.startsWith("//")) return true;

  if (session.busy) {
    await message.react("⏳").catch(() => {});
    return true;
  }

  session.busy = true;
  if ("sendTyping" in message.channel) {
    await message.channel.sendTyping().catch(() => {});
  }

  try {
    const result = await judgeAkinatorQuestion(
      session.secretAnswer,
      session.category,
      text,
    );
    session.questionCount += 1;
    const responder =
      message.member?.displayName ||
      message.author.displayName ||
      message.author.username;

    if (result.solved) {
      sessions.delete(message.channelId);
      const winEmbed = new EmbedBuilder()
        .setColor(0x57f287)
        .setTitle(`🎉 正解！！（${session.questionCount}問目でクリア）`)
        .setDescription(
          `**${responder}** さんが見事当てました！\n\n🔑 **正解**: **${session.secretAnswer}**\n${result.comment ? `💬 ${result.comment}` : ""}`,
        );

      await message.reply({ embeds: [winEmbed] });
      return true;
    }

    const remaining = session.maxQuestions - session.questionCount;
    const emoji = VERDICT_EMOJI[result.verdict] ?? "💬";

    if (remaining <= 0) {
      sessions.delete(message.channelId);
      const loseEmbed = new EmbedBuilder()
        .setColor(0xed4245)
        .setTitle("💀 20回終了！ゲームオーバー")
        .setDescription(
          `${emoji} **${result.verdict}**${result.comment ? `（${result.comment}）` : ""}\n\n🔑 **正解は「${session.secretAnswer}」でした！**`,
        );

      await message.reply({ embeds: [loseEmbed] });
      return true;
    }

    await message.reply({
      content: `${emoji} **${result.verdict}**${result.comment ? ` — ${result.comment}` : ""}\n_（${session.questionCount}/${session.maxQuestions}問目・残り **${remaining}回** / ヒントは \`/akinator hint\`）_`,
      allowedMentions: { repliedUser: false },
    });
  } catch (error) {
    console.error("Gemini API error (akinator):", error);
    await message.reply({
      content: formatErrorMessage(error),
      allowedMentions: { repliedUser: false },
    });
  } finally {
    session.busy = false;
  }

  return true;
}
