import { EmbedBuilder, type Message } from "discord.js";
import { judgeTurtleQuestion } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

export interface TurtleSession {
  channelId: string;
  hostId: string;
  genre: string;
  title: string;
  question: string;
  truth: string;
  hints: [string, string, string];
  hintUsedCount: number;
  questionCount: number;
  busy: boolean;
}

const sessions = new Map<string, TurtleSession>();

export function getTurtleSession(channelId: string): TurtleSession | undefined {
  return sessions.get(channelId);
}

export function startTurtleSession(session: TurtleSession): void {
  sessions.set(session.channelId, session);
}

export function endTurtleSession(channelId: string): TurtleSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

const VERDICT_EMOJI: Record<string, string> = {
  "はい": "⭕",
  "いいえ": "❌",
  "関係ありません": "🤷",
  "部分的にそう": "🔺",
  "いい質問！": "💡",
  "正解！": "🎉",
};

export async function handleTurtleMessage(message: Message): Promise<boolean> {
  const session = sessions.get(message.channelId);
  if (!session) return false;

  const text = message.content.trim();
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
    const result = await judgeTurtleQuestion(
      session.question,
      session.truth,
      text,
    );
    session.questionCount += 1;

    const responder =
      message.member?.displayName ||
      message.author.displayName ||
      message.author.username;

    if (result.solved) {
      sessions.delete(message.channelId);
      const embed = new EmbedBuilder()
        .setColor(0x57f287)
        .setTitle(`🎉 真相解明！！（${session.questionCount}問目でクリア）`)
        .setDescription(
          `**${responder}** さんが見事真相を解き明かしました！\n\n📖 **真相（${session.title}）**\n${session.truth}`,
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    const emoji = VERDICT_EMOJI[result.verdict] ?? "💬";
    await message.reply({
      content: `${emoji} **${result.verdict}**${result.comment ? ` — ${result.comment}` : ""}\n_（${session.questionCount}問目 / ヒントは \`/turtle hint\`・答えを見るには \`/turtle giveup\`）_`,
      allowedMentions: { repliedUser: false },
    });
  } catch (error) {
    console.error("Gemini API error (turtle):", error);
    await message.reply({
      content: formatErrorMessage(error),
      allowedMentions: { repliedUser: false },
    });
  } finally {
    session.busy = false;
  }

  return true;
}
