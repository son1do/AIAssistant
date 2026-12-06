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
import { generateBluffWord, type BluffWord } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

const MAX_HUMAN_BLUFFS = 9; // + 本物1枠 = 最大10択

export interface BluffChoiceItem {
  id: string; // userId or "REAL"
  author: string;
  meaning: string;
  isReal: boolean;
}

export interface BluffSession {
  channelId: string;
  hostId: string;
  genre?: string;
  durationMs: number;
  round: number;
  previousWords: string[];
  totalScores: Map<string, { name: string; total: number }>;
  word: BluffWord;
  phase: "collecting" | "voting" | "revealed";
  endUnix: number;
  entries: Map<string, { userId: string; author: string; meaning: string }>;
  shuffledItems: BluffChoiceItem[];
  votes: Map<string, number>; // voterId -> shuffledItems index
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, BluffSession>();

export function getBluffSession(channelId: string): BluffSession | undefined {
  return sessions.get(channelId);
}

export function startBluffSession(session: BluffSession): void {
  sessions.set(session.channelId, session);
}

export function cancelBluffSession(
  channelId: string,
): BluffSession | undefined {
  const session = sessions.get(channelId);
  if (session?.timer) {
    clearTimeout(session.timer);
  }
  sessions.delete(channelId);
  return session;
}

export function buildBluffCollectEmbed(session: BluffSession): EmbedBuilder {
  const wordTitle =
    session.word.reading && session.word.reading !== session.word.word
      ? `**${session.word.word}**（${session.word.reading}）`
      : `**${session.word.word}**`;

  return new EmbedBuilder()
    .setColor(0xd63031)
    .setTitle(`🤥 たほいや（Round ${session.round}）回答募集中！`)
    .setDescription(
      [
        `### 【お題ワード】\n${wordTitle}`,
        "",
        `⏳ 受付締切: <t:${session.endUnix}:F>（<t:${session.endUnix}:R>）`,
        `👥 現在 **${session.entries.size} 人** が嘘の意味を提出済み`,
      ].join("\n"),
    )
    .setFooter({
      text: "それっぽい「嘘の辞書の意味」を秘密投稿！本物の意味を1つ混ぜて投票で当て合います",
    });
}

export function buildBluffCollectButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("bluff_submit")
      .setLabel("🤥 嘘の意味を投稿する（秘密）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("bluff_start_vote")
      .setLabel("📢 締切ってシャッフル公開！（主催者）")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );
}

function buildVotingEmbed(session: BluffSession): EmbedBuilder {
  const wordTitle =
    session.word.reading && session.word.reading !== session.word.word
      ? `**${session.word.word}**（${session.word.reading}）`
      : `**${session.word.word}**`;

  const lines = session.shuffledItems.map(
    (item, idx) => `**${idx + 1}番**: ${item.meaning}`,
  );

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle("📖 どれが本物の意味だ！？投票タイム")
    .setDescription(
      [
        `【お題ワード】${wordTitle}`,
        "",
        ...lines,
        "",
        `🗳️ 投票済み: **${session.votes.size} 人**`,
      ].join("\n"),
    )
    .setFooter({
      text: "本物の辞書の意味だと思う番号を押してください！（自分の嘘には投票できません）",
    });
}

function buildVotingComponents(
  session: BluffSession,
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
            .setCustomId(`bluff_vote_${i + offset}`)
            .setLabel(`${num}番`)
            .setStyle(ButtonStyle.Primary);
        }),
      ),
    );
  }

  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("bluff_reveal")
        .setLabel("📢 答え合わせ＆スコア発表！（主催者）")
        .setStyle(ButtonStyle.Success),
    ),
  );

  return rows;
}

export async function moveToBluffVote(session: BluffSession): Promise<void> {
  if (session.phase !== "collecting" || session.busy) return;
  session.busy = true;

  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }

  const humans = [...session.entries.values()];
  if (humans.length === 0) {
    sessions.delete(session.channelId);
    if (session.boardMessage) {
      const emptyEmbed = new EmbedBuilder()
        .setColor(0x99aab5)
        .setTitle("🤥 たほいや終了（投稿なし）")
        .setDescription(
          `**${session.word.word}**（${session.word.reading}）\n📖 本物の意味: ${session.word.realMeaning}`,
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
      .edit({ components: [buildBluffCollectButtons(true)] })
      .catch(() => {});
  }

  const allItems: BluffChoiceItem[] = [
    ...humans.map((h) => ({
      id: h.userId,
      author: h.author,
      meaning: h.meaning,
      isReal: false,
    })),
    {
      id: "REAL",
      author: "📖 本物の辞書",
      meaning: session.word.realMeaning,
      isReal: true,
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

  session.busy = false;
}

function buildResultButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("bluff_next")
      .setLabel("➡️ 次のラウンドへ！（得点引き継ぎ）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("bluff_end")
      .setLabel("🏁 ゲーム終了（最終結果）")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

async function revealBluffResults(session: BluffSession): Promise<void> {
  if (session.busy) return;
  session.busy = true;

  const realIndex = session.shuffledItems.findIndex((i) => i.isReal);
  const votersByChoice: string[][] = Array.from(
    { length: session.shuffledItems.length },
    () => [],
  );

  // 今回ラウンドのスコア計算: 正解 +1pt、自分の嘘に引っ掛けた人数 × +1pt
  const roundScores = new Map<
    string,
    { name: string; total: number; hitReal: boolean; fooled: number }
  >();
  for (const e of session.entries.values()) {
    roundScores.set(e.userId, {
      name: e.author,
      total: 0,
      hitReal: false,
      fooled: 0,
    });
  }

  for (const [voterId, choiceIdx] of session.votes.entries()) {
    const voterName =
      session.entries.get(voterId)?.author ??
      session.totalScores.get(voterId)?.name ??
      `<@${voterId}>`;
    if (choiceIdx >= 0 && choiceIdx < votersByChoice.length) {
      votersByChoice[choiceIdx].push(voterName);
    }

    const picked = session.shuffledItems[choiceIdx];
    if (!picked) continue;

    if (picked.isReal) {
      const rec = roundScores.get(voterId) ?? {
        name: voterName,
        total: 0,
        hitReal: false,
        fooled: 0,
      };
      rec.hitReal = true;
      rec.total += 1;
      roundScores.set(voterId, rec);
    } else if (picked.id !== voterId) {
      const authorRec = roundScores.get(picked.id);
      if (authorRec) {
        authorRec.fooled += 1;
        authorRec.total += 1;
      }
    }
  }

  // 累計スコアへ加算
  for (const [uid, rec] of roundScores.entries()) {
    const prev = session.totalScores.get(uid);
    session.totalScores.set(uid, {
      name: rec.name,
      total: (prev?.total ?? 0) + rec.total,
    });
  }

  const revealLines = session.shuffledItems.map((item, idx) => {
    const voters = votersByChoice[idx];
    const voterNote =
      voters.length > 0 ? `（投票: ${voters.join("、")}）` : "（0票）";
    const label = item.isReal
      ? "📖 **【本物の意味！】**"
      : `🤥 ${item.author} の嘘`;
    return `**${idx + 1}番** ${label} ${voterNote}\n> ${item.meaning}`;
  });

  const sortedRound = [...roundScores.values()].sort(
    (a, b) => b.total - a.total,
  );
  const medals = ["👑", "🥈", "🥉"];
  const roundScoreLines = sortedRound.map((s, idx) => {
    const badge = medals[idx] ?? "•";
    const details: string[] = [];
    if (s.hitReal) details.push("正解+1");
    if (s.fooled > 0) details.push(`騙し+${s.fooled}`);
    return `${badge} **${s.name}**: +**${s.total}pt**${details.length > 0 ? `（${details.join(" / ")}）` : ""}`;
  });

  const sortedTotals = [...session.totalScores.values()].sort(
    (a, b) => b.total - a.total,
  );
  const totalScoreLines = sortedTotals.map((s, idx) => {
    const badge = medals[idx] ?? `${idx + 1}位`;
    return `${badge} **${s.name}**: **${s.total}pt**`;
  });

  const resultEmbed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle(
      `📖 Round ${session.round} 正解は「${realIndex + 1}番」！ — ${session.word.word}（${session.word.reading}）`,
    )
    .setDescription(revealLines.join("\n"))
    .addFields(
      {
        name: "💡 豆知識",
        value: session.word.trivia,
      },
      {
        name: "🎯 今回ラウンドの得点",
        value: roundScoreLines.length > 0 ? roundScoreLines.join("\n") : "なし",
        inline: true,
      },
      {
        name: `🏆 累計スコア（Round ${session.round} 終了）`,
        value: totalScoreLines.length > 0 ? totalScoreLines.join("\n") : "なし",
        inline: true,
      },
    )
    .setFooter({
      text: "「➡️ 次のラウンドへ！」で得点を引き継いで続けられます",
    });

  session.phase = "revealed";
  session.busy = false;

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [resultEmbed],
        components: [buildResultButtons(false)],
      })
      .catch(() => {});
  }
}

export async function handleBluffButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("bluff_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このたほいやはすでに終了しています（`/bluff start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;

  if (interaction.customId === "bluff_submit") {
    if (session.phase !== "collecting") {
      await interaction.reply({
        content: "すでに回答受付は終了しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const existing = session.entries.get(userId);
    if (!existing && session.entries.size >= MAX_HUMAN_BLUFFS) {
      await interaction.reply({
        content: `定員（${MAX_HUMAN_BLUFFS}人）に達しています。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const modal = new ModalBuilder()
      .setCustomId("bluff_modal")
      .setTitle(`🤥「${session.word.word.slice(0, 20)}」の嘘の意味`);

    const input = new TextInputBuilder()
      .setCustomId("bluff_meaning")
      .setLabel("辞書っぽく「それっぽい嘘の意味」を入力！")
      .setPlaceholder("例: 江戸時代に旅人が雨宿りの際にお礼として渡した小石のこと。")
      .setStyle(TextInputStyle.Paragraph)
      .setMaxLength(120)
      .setRequired(true);

    if (existing) {
      input.setValue(existing.meaning);
    }

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (interaction.customId === "bluff_start_vote") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "締切ボタンは主催者のみ押せます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await moveToBluffVote(session);
    return true;
  }

  if (interaction.customId.startsWith("bluff_vote_")) {
    if (session.phase !== "voting") {
      await interaction.reply({
        content: "現在は投票受付中ではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const idx = Number(interaction.customId.replace("bluff_vote_", ""));
    const target = session.shuffledItems[idx];
    if (!target) return true;

    if (target.id === userId) {
      await interaction.reply({
        content:
          "🚫 自分が書いた嘘の意味には投票できません！他の番号を選んでください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.votes.set(userId, idx);
    await interaction.reply({
      content: `🗳️ **${idx + 1}番** を本物の意味だと予想して投票しました！（結果発表まで変更できます）`,
      flags: MessageFlags.Ephemeral,
    });

    const allSubmittersVoted = [...session.entries.keys()].every((id) =>
      session.votes.has(id),
    );
    if (allSubmittersVoted && session.entries.size >= 2) {
      await revealBluffResults(session);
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

  if (interaction.customId === "bluff_reveal") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "結果発表できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await revealBluffResults(session);
    return true;
  }

  if (interaction.customId === "bluff_next") {
    if (session.phase !== "revealed" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      if (session.boardMessage) {
        await session.boardMessage.edit({ components: [] }).catch(() => {});
      }

      const nextWord = await generateBluffWord(
        session.genre,
        session.previousWords,
      );
      session.round += 1;
      session.word = nextWord;
      session.previousWords.push(nextWord.word);
      session.entries.clear();
      session.shuffledItems = [];
      session.votes.clear();
      session.phase = "collecting";
      session.endUnix = Math.floor((Date.now() + session.durationMs) / 1000);

      if (session.boardMessage && "send" in session.boardMessage.channel) {
        const nextMsg = await session.boardMessage.channel.send({
          embeds: [buildBluffCollectEmbed(session)],
          components: [buildBluffCollectButtons(false)],
        });
        session.boardMessage = nextMsg;
      }

      session.timer = setTimeout(() => {
        void moveToBluffVote(session);
      }, session.durationMs);
    } catch (error) {
      console.error("Gemini API error (/bluff next):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  if (interaction.customId === "bluff_end") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "終了できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    cancelBluffSession(session.channelId);
    await interaction.update({ components: [] });

    const sorted = [...session.totalScores.values()].sort(
      (a, b) => b.total - a.total,
    );
    const medals = ["👑", "🥈", "🥉"];
    const lines = sorted.map(
      (s, idx) => `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.total}pt**`,
    );

    const finalEmbed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle(`🏆 たほいや 最終結果発表！（全 ${session.round} ラウンド）`)
      .setDescription(
        lines.length > 0 ? lines.join("\n") : "スコア記録はありませんでした。",
      )
      .setFooter({ text: "お疲れさまでした！また遊ぶには /bluff start" });

    await interaction.followUp({ embeds: [finalEmbed] });
    return true;
  }

  return true;
}

export async function handleBluffModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== "bluff_modal") return false;
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session || session.phase !== "collecting") {
    await interaction.reply({
      content: "すでに回答受付は終了しています！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const meaning = interaction.fields.getTextInputValue("bluff_meaning").trim();
  if (!meaning) {
    await interaction.reply({
      content: "意味を入力してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const author = interaction.user.displayName || interaction.user.username;
  const isUpdate = session.entries.has(interaction.user.id);
  session.entries.set(interaction.user.id, {
    userId: interaction.user.id,
    author,
    meaning,
  });

  await interaction.reply({
    content: isUpdate
      ? `🤥 嘘の意味を更新しました！\n> ${meaning}`
      : `🤥 嘘の意味を受け付けました！（公開まで他の人には見えません）\n> ${meaning}`,
    flags: MessageFlags.Ephemeral,
  });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [buildBluffCollectEmbed(session)],
        components: [buildBluffCollectButtons(false)],
      })
      .catch(() => {});
  }

  return true;
}
