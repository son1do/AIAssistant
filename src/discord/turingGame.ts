import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Message,
  type ModalSubmitInteraction,
} from "discord.js";
import { generateTuringFakeAnswer } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

const MAX_HUMAN_ANSWERS = 9; // + AI 1枠 = 最大10択

export interface TuringAnswerItem {
  id: string; // userId or "AI"
  author: string;
  answer: string;
  isAi: boolean;
}

export interface TuringSession {
  channelId: string;
  hostId: string;
  topic: string;
  phase: "collecting" | "voting";
  endUnix: number;
  humanEntries: Map<string, { userId: string; author: string; answer: string }>;
  shuffledItems: TuringAnswerItem[];
  votes: Map<string, number>; // voterId -> shuffledItems index
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, TuringSession>();

export function getTuringSession(channelId: string): TuringSession | undefined {
  return sessions.get(channelId);
}

export function startTuringSession(session: TuringSession): void {
  sessions.set(session.channelId, session);
}

export function cancelTuringSession(
  channelId: string,
): TuringSession | undefined {
  const session = sessions.get(channelId);
  if (session?.timer) {
    clearTimeout(session.timer);
  }
  sessions.delete(channelId);
  return session;
}

export function buildTuringCollectEmbed(session: TuringSession): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x6c5ce7)
    .setTitle("🤖 AI なりすまし当てゲーム！回答募集中")
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        `⏳ 受付締切: <t:${session.endUnix}:F>（<t:${session.endUnix}:R>）`,
        `👥 現在 **${session.humanEntries.size} 人** が回答済み`,
      ].join("\n"),
    )
    .setFooter({
      text: "下のボタンから匿名で回答を投稿！締切後に AI のダミー回答を1つ混ぜて公開します",
    });
}

export function buildTuringCollectButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("turing_submit")
      .setLabel("✏️ 回答を投稿する（匿名）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("turing_start_vote")
      .setLabel("📢 締切ってシャッフル公開！（主催者）")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );
}

function buildVotingEmbed(session: TuringSession): EmbedBuilder {
  const answerLines = session.shuffledItems.map(
    (item, idx) => `**${idx + 1}番**: 「${item.answer}」`,
  );

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle("🕵️ どれが AI の回答だ！？投票タイム")
    .setDescription(
      [
        `**【お題】** ${session.topic}`,
        "",
        ...answerLines,
        "",
        `🗳️ 投票済み: **${session.votes.size} 人**`,
      ].join("\n"),
    )
    .setFooter({
      text: "AI が書いたと思う番号のボタンを押してください！（投票は秘密・変更OK）",
    });
}

function buildVotingComponents(
  session: TuringSession,
): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const total = session.shuffledItems.length;

  for (let i = 0; i < total; i += 5) {
    const slice = session.shuffledItems.slice(i, i + 5);
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        slice.map((_, offset) => {
          const num = i + offset + 1;
          return new ButtonBuilder()
            .setCustomId(`turing_vote_${i + offset}`)
            .setLabel(`${num}番`)
            .setStyle(ButtonStyle.Primary);
        }),
      ),
    );
  }

  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("turing_reveal")
        .setLabel("📢 正体を発表！（主催者）")
        .setStyle(ButtonStyle.Success),
    ),
  );

  return rows;
}

export async function moveToTuringVote(session: TuringSession): Promise<void> {
  if (session.phase !== "collecting" || session.busy) return;
  session.busy = true;

  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }

  const humans = [...session.humanEntries.values()];
  if (humans.length === 0) {
    sessions.delete(session.channelId);
    if (session.boardMessage) {
      const emptyEmbed = new EmbedBuilder()
        .setColor(0x99aab5)
        .setTitle("🤖 AI なりすまし当て 終了（回答なし）")
        .setDescription(
          `**【お題】** ${session.topic}\n\n今回は回答がありませんでした！`,
        );
      await session.boardMessage
        .edit({ embeds: [emptyEmbed], components: [] })
        .catch(() => {});
    }
    session.busy = false;
    return;
  }

  if (session.boardMessage) {
    await session.boardMessage
      .edit({ components: [buildTuringCollectButtons(true)] })
      .catch(() => {});
  }

  try {
    const fakeAnswer = await generateTuringFakeAnswer(
      session.topic,
      humans.map((h) => h.answer),
    );

    const allItems: TuringAnswerItem[] = [
      ...humans.map((h) => ({
        id: h.userId,
        author: h.author,
        answer: h.answer,
        isAi: false,
      })),
      {
        id: "AI",
        author: "🤖 AI（Gemini）",
        answer: fakeAnswer,
        isAi: true,
      },
    ];

    // Fisher-Yates シャッフル
    for (let i = allItems.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [allItems[i], allItems[j]] = [allItems[j], allItems[i]];
    }

    session.shuffledItems = allItems;
    session.phase = "voting";

    if (session.boardMessage && "send" in session.boardMessage.channel) {
      const voteMsg = await session.boardMessage.channel.send({
        embeds: [buildVotingEmbed(session)],
        components: buildVotingComponents(session),
      });
      session.boardMessage = voteMsg;
    } else if (session.boardMessage) {
      await session.boardMessage
        .edit({
          embeds: [buildVotingEmbed(session)],
          components: buildVotingComponents(session),
        })
        .catch(() => {});
    }
  } catch (error) {
    sessions.delete(session.channelId);
    console.error("Gemini API error (/turing fake answer):", error);
    if (session.boardMessage && "send" in session.boardMessage.channel) {
      await session.boardMessage.channel
        .send(formatErrorMessage(error))
        .catch(() => {});
    }
  } finally {
    session.busy = false;
  }
}

async function revealTuringResults(session: TuringSession): Promise<void> {
  if (session.busy) return;
  session.busy = true;
  sessions.delete(session.channelId);

  const aiIndex = session.shuffledItems.findIndex((item) => item.isAi);
  const voteCounts = new Array<number>(session.shuffledItems.length).fill(0);
  const winners: string[] = [];

  for (const [voterId, idx] of session.votes.entries()) {
    if (idx >= 0 && idx < voteCounts.length) {
      voteCounts[idx]++;
    }
    if (idx === aiIndex) {
      const voterEntry = session.humanEntries.get(voterId);
      winners.push(voterEntry ? voterEntry.author : `<@${voterId}>`);
    }
  }

  const revealLines = session.shuffledItems.map((item, idx) => {
    const votes = voteCounts[idx];
    const mark = item.isAi ? "🤖 **【正体はAI！】**" : `👤 ${item.author}`;
    const suspectNote =
      !item.isAi && votes > 0 ? ` ← AI疑惑 ${votes}票ｗ` : `（${votes}票）`;
    return `**${idx + 1}番** ${mark}${suspectNote}\n> 「${item.answer}」`;
  });

  const resultEmbed = new EmbedBuilder()
    .setColor(winners.length > 0 ? 0x57f287 : 0xed4245)
    .setTitle(
      `🎭 正体発表！AI の回答は「${aiIndex + 1}番」でした！`,
    )
    .setDescription(
      [`**【お題】** ${session.topic}`, "", ...revealLines].join("\n"),
    )
    .addFields({
      name: `🏆 AIを見抜いた正解者（${winners.length}人）`,
      value:
        winners.length > 0
          ? winners.join("、")
          : "なし！（AIの完全勝利！見事に騙されました🤖）",
    })
    .setFooter({ text: "また遊ぶには /turing start" });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({ embeds: [resultEmbed], components: [] })
      .catch(() => {});
  }
}

export async function handleTuringButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("turing_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このゲームはすでに終了しています（`/turing start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;

  if (interaction.customId === "turing_submit") {
    if (session.phase !== "collecting") {
      await interaction.reply({
        content: "すでに回答受付は終了しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const existing = session.humanEntries.get(userId);
    if (!existing && session.humanEntries.size >= MAX_HUMAN_ANSWERS) {
      await interaction.reply({
        content: `定員（${MAX_HUMAN_ANSWERS}人）に達しています。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const modal = new ModalBuilder()
      .setCustomId("turing_modal")
      .setTitle("✏️ 回答を匿名で投稿");

    const input = new TextInputBuilder()
      .setCustomId("turing_answer")
      .setLabel("お題への回答（1〜2文くらいで気軽に！）")
      .setStyle(TextInputStyle.Paragraph)
      .setMaxLength(150)
      .setRequired(true);

    if (existing) {
      input.setValue(existing.answer);
    }

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (interaction.customId === "turing_start_vote") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "締切ボタンは主催者のみ押せます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await moveToTuringVote(session);
    return true;
  }

  if (interaction.customId.startsWith("turing_vote_")) {
    if (session.phase !== "voting") {
      await interaction.reply({
        content: "現在は投票受付中ではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const idx = Number(interaction.customId.replace("turing_vote_", ""));
    if (Number.isNaN(idx) || idx < 0 || idx >= session.shuffledItems.length) {
      return true;
    }

    session.votes.set(userId, idx);
    await interaction.reply({
      content: `🗳️ **${idx + 1}番** を AI だと予想して投票しました！（結果発表まで変更できます）`,
      flags: MessageFlags.Ephemeral,
    });

    // 回答者全員が投票し終わったら自動開示
    const allHumansVoted = [...session.humanEntries.keys()].every((id) =>
      session.votes.has(id),
    );
    if (allHumansVoted && session.humanEntries.size >= 2) {
      await revealTuringResults(session);
    } else if (session.boardMessage) {
      await session.boardMessage
        .edit({
          embeds: [buildVotingEmbed(session)],
          components: buildVotingComponents(session),
        })
        .catch(() => {});
    }
    return true;
  }

  if (interaction.customId === "turing_reveal") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "結果発表できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await revealTuringResults(session);
    return true;
  }

  return true;
}

export async function handleTuringModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== "turing_modal") return false;
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session || session.phase !== "collecting") {
    await interaction.reply({
      content: "すでに回答受付は終了しています！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const answer = interaction.fields.getTextInputValue("turing_answer").trim();
  if (!answer) {
    await interaction.reply({
      content: "回答を入力してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const author = interaction.user.displayName || interaction.user.username;
  const isUpdate = session.humanEntries.has(interaction.user.id);
  session.humanEntries.set(interaction.user.id, {
    userId: interaction.user.id,
    author,
    answer,
  });

  await interaction.reply({
    content: isUpdate
      ? `✏️ 回答を更新しました！\n> 「${answer}」`
      : `✏️ 匿名回答を受け付けました！（シャッフル公開まで他の人には見えません）\n> 「${answer}」`,
    flags: MessageFlags.Ephemeral,
  });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [buildTuringCollectEmbed(session)],
        components: [buildTuringCollectButtons(false)],
      })
      .catch(() => {});
  }

  return true;
}
