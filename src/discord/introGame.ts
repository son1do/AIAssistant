import {
  MessageFlags,
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import {
  ANISON_ERA_LABELS,
  INTRO_GENRE_LABELS,
  type AnisonEra,
  type IntroChoiceItem,
  type IntroGenre,
} from "../gemini.js";
import {
  fetchNextIntroQuestion,
  type ResolvedIntroQuestion,
} from "./introFetcher.js";
import { formatErrorMessage } from "./stream.js";

const LABELS = ["A", "B", "C", "D"] as const;

export interface IntroSession {
  channelId: string;
  hostId: string;
  genre: IntroGenre;
  artistFilter?: string;
  era: AnisonEra;
  durationSec: number;
  round: number;
  previousSongs: string[];
  totalScores: Map<string, { name: string; score: number }>;
  question: ResolvedIntroQuestion;
  choices: IntroChoiceItem[]; // 4曲（シャッフル済み）
  correctIndex: number;
  answers: Map<string, { name: string; choiceIndex: number }>;
  endUnix: number;
  phase: "answering" | "revealed";
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, IntroSession>();

export function getIntroSession(channelId: string): IntroSession | undefined {
  return sessions.get(channelId);
}

export function startIntroSession(session: IntroSession): void {
  sessions.set(session.channelId, session);
}

export function cancelIntroSession(
  channelId: string,
): IntroSession | undefined {
  const session = sessions.get(channelId);
  if (session?.timer) {
    clearTimeout(session.timer);
  }
  sessions.delete(channelId);
  return session;
}

export function buildShuffledIntroChoices(question: ResolvedIntroQuestion): {
  choices: IntroChoiceItem[];
  correctIndex: number;
} {
  const correct: IntroChoiceItem = {
    songTitle: question.candidate.songTitle,
    artist: question.candidate.artist,
  };
  const all: IntroChoiceItem[] = [correct, ...question.candidate.distractors];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const correctIndex = all.indexOf(correct);
  return { choices: all, correctIndex };
}

export function buildIntroAudioAttachment(
  session: IntroSession,
): AttachmentBuilder {
  return new AttachmentBuilder(session.question.audioBuffer, {
    name: `intro_round_${session.round}.m4a`,
  });
}

export function buildIntroBoardEmbed(session: IntroSession): EmbedBuilder {
  const showArtistInChoices = !session.artistFilter;
  const choiceLines = session.choices.map((c, idx) =>
    showArtistInChoices
      ? `**${LABELS[idx]}.** ${c.songTitle}（${c.artist}）`
      : `**${LABELS[idx]}.** ${c.songTitle}`,
  );

  const scopeLabel = session.artistFilter
    ? `🎤 アーティスト縛り: **${session.artistFilter}**`
    : `🎵 ジャンル: **${INTRO_GENRE_LABELS[session.genre]}**${session.era !== "all" ? `（${ANISON_ERA_LABELS[session.era]}）` : ""}`;

  return new EmbedBuilder()
    .setColor(0x1db954)
    .setTitle(`🎵 イントロドン！（Round ${session.round}）`)
    .setDescription(
      [
        "上の再生ボタン ▶ で 30 秒試聴音源を聴いて、曲名を当てよう！",
        "",
        ...choiceLines,
        "",
        scopeLabel,
        `⏳ 締切: <t:${session.endUnix}:R>　｜　👥 回答済み: **${session.answers.size} 人**`,
      ].join("\n"),
    )
    .setFooter({
      text: "下の A〜D ボタンから回答！（締切まで選び直しOK）",
    });
}

export function buildIntroButtons(
  session: IntroSession,
  disabled = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    LABELS.map((label, idx) =>
      new ButtonBuilder()
        .setCustomId(`intro_pick_${idx}`)
        .setLabel(`${label}. ${(session.choices[idx]?.songTitle ?? "").slice(0, 30)}`)
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disabled),
    ),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("intro_reveal")
      .setLabel("📢 締切って答え合わせ（主催者）")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );

  return [row1, row2];
}

function buildIntroResultButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("intro_next")
      .setLabel("➡️ 次の曲へ！（スコア引き継ぎ）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("intro_end")
      .setLabel("🏁 終了（最終優勝発表）")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

export async function revealIntroAnswer(session: IntroSession): Promise<void> {
  if (session.phase !== "answering" || session.busy) return;
  session.busy = true;

  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }

  try {
    const c = session.question.candidate;
    const correctLabel = LABELS[session.correctIndex];
    const winners: string[] = [];
    const others: string[] = [];

    for (const [uid, ans] of session.answers.entries()) {
      if (ans.choiceIndex === session.correctIndex) {
        winners.push(ans.name);
        const prev = session.totalScores.get(uid);
        session.totalScores.set(uid, {
          name: ans.name,
          score: (prev?.score ?? 0) + 1,
        });
      } else {
        others.push(`${ans.name}（${LABELS[ans.choiceIndex]}）`);
        if (!session.totalScores.has(uid)) {
          session.totalScores.set(uid, { name: ans.name, score: 0 });
        }
      }
    }

    const sortedTotals = [...session.totalScores.values()].sort(
      (a, b) => b.score - a.score,
    );
    const medals = ["👑", "🥈", "🥉"];
    const scoreLines = sortedTotals.map(
      (s, idx) =>
        `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.score}問正解**`,
    );

    const resultEmbed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle(`🎶 正解は 【${correctLabel}. ${c.songTitle}】！`)
      .setDescription(
        [
          `🎵 **曲名**: **${c.songTitle}**`,
          `🎤 **アーティスト**: **${c.artist}**${c.year ? `（${c.year}）` : ""}`,
          "",
          `💡 ${c.trivia}`,
        ].join("\n"),
      )
      .addFields(
        {
          name: `🎉 正解者（${winners.length}人 / +1pt）`,
          value: winners.length > 0 ? winners.join("、") : "正解者なし…！",
          inline: true,
        },
        {
          name: `🏆 累計スコア（Round ${session.round} 終了）`,
          value:
            scoreLines.length > 0
              ? scoreLines.join("\n").slice(0, 1020)
              : "まだ記録なし",
          inline: true,
        },
      )
      .setFooter({
        text: "「➡️ 次の曲へ！」でスコアを引き継いで連続プレイできます！",
      });

    if (others.length > 0) {
      resultEmbed.addFields({
        name: "💨 惜しかったメンバー",
        value: others.join("、").slice(0, 1020),
      });
    }

    session.phase = "revealed";

    if (session.boardMessage) {
      await session.boardMessage
        .edit({ components: buildIntroButtons(session, true) })
        .catch(() => {});

      const channel = session.boardMessage.channel;
      if ("send" in channel) {
        const resultMsg = await channel
          .send({
            embeds: [resultEmbed],
            components: [buildIntroResultButtons(false)],
          })
          .catch(() => undefined);
        if (resultMsg) {
          session.boardMessage = resultMsg;
        }
      }
    }
  } finally {
    session.busy = false;
  }
}

export async function handleIntroButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("intro_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このイントロクイズはすでに終了しています（`/intro start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;
  const displayName = interaction.user.displayName || interaction.user.username;

  // 1. 選択肢 A〜D を回答
  if (interaction.customId.startsWith("intro_pick_")) {
    if (session.phase !== "answering") {
      await interaction.reply({
        content: "すでにこの問題の締切は終了しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const idx = Number.parseInt(
      interaction.customId.replace("intro_pick_", ""),
      10,
    );
    if (Number.isNaN(idx) || idx < 0 || idx >= session.choices.length) {
      await interaction.deferUpdate();
      return true;
    }

    const picked = session.choices[idx];
    const isUpdate = session.answers.has(userId);
    session.answers.set(userId, { name: displayName, choiceIndex: idx });

    await interaction.reply({
      content: isUpdate
        ? `🎵 回答を **${LABELS[idx]}. ${picked.songTitle}** に変更しました！`
        : `🎵 **${LABELS[idx]}. ${picked.songTitle}** を選択しました！（締切まで変更OK）`,
      flags: MessageFlags.Ephemeral,
    });

    if (session.boardMessage) {
      await session.boardMessage
        .edit({
          embeds: [buildIntroBoardEmbed(session)],
          components: buildIntroButtons(session, false),
        })
        .catch(() => {});
    }
    return true;
  }

  // 2. 主催者が締切って答え合わせ
  if (interaction.customId === "intro_reveal") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "締切ボタンは主催者のみ押せます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await revealIntroAnswer(session);
    return true;
  }

  // 3. 次の曲へ！
  if (interaction.customId === "intro_next") {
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

      const nextQuestion = await fetchNextIntroQuestion(
        session.genre,
        session.artistFilter,
        session.era,
        session.previousSongs,
      );
      const { choices, correctIndex } = buildShuffledIntroChoices(nextQuestion);

      session.round += 1;
      session.question = nextQuestion;
      session.choices = choices;
      session.correctIndex = correctIndex;
      session.previousSongs.push(
        `${nextQuestion.candidate.songTitle} (${nextQuestion.candidate.artist})`,
      );
      session.answers.clear();
      session.phase = "answering";
      session.endUnix = Math.floor(Date.now() / 1000) + session.durationSec;

      if (session.boardMessage && "send" in session.boardMessage.channel) {
        const nextMsg = await session.boardMessage.channel.send({
          embeds: [buildIntroBoardEmbed(session)],
          components: buildIntroButtons(session, false),
          files: [buildIntroAudioAttachment(session)],
        });
        session.boardMessage = nextMsg;
      }

      session.timer = setTimeout(() => {
        void revealIntroAnswer(session);
      }, session.durationSec * 1000);
    } catch (error) {
      console.error("Intro next error:", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  // 4. 終了（最終優勝発表）
  if (interaction.customId === "intro_end") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "終了できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    cancelIntroSession(session.channelId);
    await interaction.update({ components: [] });

    const sorted = [...session.totalScores.values()].sort(
      (a, b) => b.score - a.score,
    );
    const medals = ["👑", "🥈", "🥉"];
    const lines = sorted.map(
      (s, idx) =>
        `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.score}問正解**`,
    );

    const finalEmbed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle(`🏆 イントロドン 最終結果発表！（全 ${session.round} 問）`)
      .setDescription(
        lines.length > 0 ? lines.join("\n") : "スコア記録はありませんでした。",
      )
      .setFooter({ text: "お疲れさまでした！また遊ぶには /intro start" });

    await interaction.followUp({ embeds: [finalEmbed] });
    return true;
  }

  return true;
}
