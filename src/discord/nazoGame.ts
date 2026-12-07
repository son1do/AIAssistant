import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import type { NazoDifficulty, NazoPuzzle } from "../gemini.js";
import { addGuildCoins } from "../state.js";

const DEFAULT_TIMEOUT_MS = 180_000; // 3分

const DIFFICULTY_LABELS: Record<NazoDifficulty, string> = {
  easy: "かんたん",
  normal: "ふつう",
  hard: "むずかしい",
};

export interface NazoSession {
  channelId: string;
  hostId: string;
  difficulty: NazoDifficulty;
  puzzle: NazoPuzzle;
  normalizedAnswers: Set<string>;
  hintUsedCount: number;
  startedAt: number;
  endUnix: number;
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
}

const sessions = new Map<string, NazoSession>();

export function normalizeNazoAnswer(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s　「」『』"'.,。、！？!?・\-ー]/g, "");
}

export function getNazoSession(channelId: string): NazoSession | undefined {
  return sessions.get(channelId);
}

export function cancelNazoSession(channelId: string): NazoSession | undefined {
  const session = sessions.get(channelId);
  if (session?.timer) {
    clearTimeout(session.timer);
  }
  sessions.delete(channelId);
  return session;
}

export function buildNazoQuestionEmbed(session: NazoSession): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x00b894)
    .setTitle(
      `🧩 早押し謎解き（${session.puzzle.category} / ${DIFFICULTY_LABELS[session.difficulty]}）`,
    )
    .setDescription(
      [
        `**【問題】**\n${session.puzzle.question}`,
        "",
        `⏳ 制限時間: <t:${session.endUnix}:R>`,
      ].join("\n"),
    )
    .setFooter({
      text: "答えが分かったらそのままチャットに書き込んでください！（一番早い人が勝ち！）",
    });
}

export function buildNazoButtons(
  hintUsedCount: number,
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("nazo_hint")
      .setLabel(`💡 ヒント (${hintUsedCount}/2)`)
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled || hintUsedCount >= 2),
    new ButtonBuilder()
      .setCustomId("nazo_giveup")
      .setLabel("🏳️ 答えを見る")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

export function startNazoSession(
  channelId: string,
  hostId: string,
  difficulty: NazoDifficulty,
  puzzle: NazoPuzzle,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): NazoSession {
  const normalizedAnswers = new Set(
    puzzle.acceptedAnswers.map(normalizeNazoAnswer).filter(Boolean),
  );
  const startedAt = Date.now();
  const session: NazoSession = {
    channelId,
    hostId,
    difficulty,
    puzzle,
    normalizedAnswers,
    hintUsedCount: 0,
    startedAt,
    endUnix: Math.floor((startedAt + timeoutMs) / 1000),
  };

  session.timer = setTimeout(() => {
    void expireNazoSession(session);
  }, timeoutMs);

  sessions.set(channelId, session);
  return session;
}

async function expireNazoSession(session: NazoSession): Promise<void> {
  if (sessions.get(session.channelId) !== session) return;
  sessions.delete(session.channelId);

  if (session.boardMessage) {
    const embed = new EmbedBuilder()
      .setColor(0x99aab5)
      .setTitle("⏰ 時間切れ！答え発表")
      .setDescription(`**【問題】**\n${session.puzzle.question}`)
      .addFields(
        { name: "🔑 正解", value: `**${session.puzzle.answer}**` },
        { name: "💡 解説", value: session.puzzle.explanation },
      );

    await session.boardMessage
      .edit({
        embeds: [embed],
        components: [buildNazoButtons(session.hintUsedCount, true)],
      })
      .catch(() => {});
  }
}

/**
 * 早押し回答をローカルで即座にチェックする（不正解時は通常通りスルー）
 */
export async function handleNazoMessage(message: Message): Promise<boolean> {
  const session = sessions.get(message.channelId);
  if (!session) return false;

  const normalized = normalizeNazoAnswer(message.content);
  if (!normalized || !session.normalizedAnswers.has(normalized)) {
    return false;
  }

  // 正解！
  if (session.timer) clearTimeout(session.timer);
  sessions.delete(message.channelId);

  const elapsedSec = ((Date.now() - session.startedAt) / 1000).toFixed(1);
  const winnerName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        components: [buildNazoButtons(session.hintUsedCount, true)],
      })
      .catch(() => {});
  }

  if (message.guildId) {
    addGuildCoins(message.guildId, message.author.id, winnerName, 50);
  }

  const winEmbed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle(`🎉 正解！！ 最速クリア: ${winnerName} さん（${elapsedSec}秒）`)
    .addFields(
      { name: "🔑 正解", value: `**${session.puzzle.answer}**` },
      { name: "💡 解説", value: session.puzzle.explanation },
      ...(message.guildId
        ? [{ name: "🪙 クリア報酬", value: "**+50 コイン** を獲得しました！" }]
        : []),
    )
    .setFooter({ text: "もう1問遊ぶには /nazo start" });

  await message.reply({ embeds: [winEmbed] });
  return true;
}

export async function handleNazoButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("nazo_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "この謎解きはすでに終了しています（`/nazo start` で新しく出題できます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (interaction.customId === "nazo_hint") {
    if (session.hintUsedCount >= session.puzzle.hints.length) {
      await interaction.reply({
        content: "ヒントはすべて公開済みです！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const hint = session.puzzle.hints[session.hintUsedCount];
    session.hintUsedCount += 1;

    await interaction.update({
      embeds: [buildNazoQuestionEmbed(session)],
      components: [buildNazoButtons(session.hintUsedCount, false)],
    });
    await interaction.followUp(
      `💡 **ヒント ${session.hintUsedCount}/2**: ${hint}`,
    );
    return true;
  }

  if (interaction.customId === "nazo_giveup") {
    if (session.timer) clearTimeout(session.timer);
    sessions.delete(session.channelId);

    const giveupEmbed = new EmbedBuilder()
      .setColor(0x99aab5)
      .setTitle("🏳️ ギブアップ！答え発表")
      .setDescription(`**【問題】**\n${session.puzzle.question}`)
      .addFields(
        { name: "🔑 正解", value: `**${session.puzzle.answer}**` },
        { name: "💡 解説", value: session.puzzle.explanation },
      );

    await interaction.update({
      embeds: [giveupEmbed],
      components: [buildNazoButtons(session.hintUsedCount, true)],
    });
    return true;
  }

  return true;
}
