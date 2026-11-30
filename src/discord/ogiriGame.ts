import {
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
import {
  OGIRI_JUDGE_LABELS,
  generateOgiriTopic,
  judgeOgiriEntries,
  type OgiriJudgeStyle,
  type OgiriSubmission,
} from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

export interface OgiriSession {
  channelId: string;
  hostId: string;
  theme?: string;
  judgeStyle: OgiriJudgeStyle;
  durationMs: number;
  round: number;
  previousTopics: string[];
  totalScores: Map<string, { name: string; total: number }>;
  topic: string;
  phase: "collecting" | "revealed";
  endUnix: number;
  entries: Map<string, OgiriSubmission>;
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
  judging: boolean;
}

const sessions = new Map<string, OgiriSession>();

export function getOgiriSession(channelId: string): OgiriSession | undefined {
  return sessions.get(channelId);
}

export function startOgiriSession(session: OgiriSession): void {
  sessions.set(session.channelId, session);
}

export function cancelOgiriSession(
  channelId: string,
): OgiriSession | undefined {
  const session = sessions.get(channelId);
  if (session?.timer) {
    clearTimeout(session.timer);
  }
  sessions.delete(channelId);
  return session;
}

export function buildOgiriBoardEmbed(session: OgiriSession): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xff9f43)
    .setTitle(`🎤 AI 審査員の大喜利バトル！（Round ${session.round}）`)
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        `🎭 審査員: **${OGIRI_JUDGE_LABELS[session.judgeStyle]}**`,
        `⏳ 締切: <t:${session.endUnix}:F>（<t:${session.endUnix}:R>）`,
        `👥 現在 **${session.entries.size} 人** が投稿済み`,
      ].join("\n"),
    )
    .setFooter({
      text: "下の「ボケを投稿する」ボタンから回答できます（再投稿で上書きOK）。AIが採点と講評します。",
    });
}

export function buildOgiriButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ogiri_submit")
      .setLabel("🎤 ボケを投稿する")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ogiri_reroll")
      .setLabel("🎲 お題を変える（主催者）")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ogiri_finish")
      .setLabel("📢 締切って審査する（主催者）")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );
}

const OGIRI_JUDGE_BUTTONS: Array<{
  style: OgiriJudgeStyle;
  label: string;
}> = [
  { style: "standard", label: "🎤 標準" },
  { style: "strict", label: "🔥 超辛口" },
  { style: "sweet", label: "🍯 甘々" },
  { style: "kansai", label: "🐙 関西師匠" },
];

function buildOgiriResultButtons(
  session: OgiriSession,
  disabled = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ogiri_next")
      .setLabel("➡️ 次のお題へ！（累計得点引き継ぎ）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ogiri_end")
      .setLabel("🏁 終了（最終優勝発表）")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    OGIRI_JUDGE_BUTTONS.map(({ style, label }) => {
      const active = session.judgeStyle === style;
      return new ButtonBuilder()
        .setCustomId(`ogiri_judge_${style}`)
        .setLabel(active ? `✓ ${label}` : label)
        .setStyle(active ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(disabled);
    }),
  );

  return [row1, row2];
}

export async function finishAndJudgeOgiri(
  session: OgiriSession,
): Promise<void> {
  if (session.judging || session.phase !== "collecting") return;
  session.judging = true;

  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }

  const list = [...session.entries.values()];
  if (list.length === 0) {
    session.phase = "revealed";
    session.judging = false;
    if (session.boardMessage) {
      const emptyEmbed = new EmbedBuilder()
        .setColor(0x99aab5)
        .setTitle(`🎤 大喜利バトル Round ${session.round} 終了（投稿なし）`)
        .setDescription(
          `**【お題】** ${session.topic}\n\n今回は投稿がありませんでした！`,
        );
      await session.boardMessage
        .edit({
          embeds: [emptyEmbed],
          components: buildOgiriResultButtons(session, false),
        })
        .catch(() => {});
    }
    return;
  }

  if (session.boardMessage) {
    const judgingEmbed = new EmbedBuilder()
      .setColor(0xff9f43)
      .setTitle("🎤 受付終了！AI 審査員が採点中…")
      .setDescription(
        `**【お題】** ${session.topic}\n\n**${list.length} 件** のボケを審査しています…`,
      );
    await session.boardMessage
      .edit({ embeds: [judgingEmbed], components: [buildOgiriButtons(true)] })
      .catch(() => {});
  }

  try {
    const judged = await judgeOgiriEntries(
      session.topic,
      list,
      session.judgeStyle,
    );
    const medals = ["🥇", "🥈", "🥉"];

    // 累計スコアへ加算
    for (const r of judged.results) {
      const matched = list.find((e) => e.author === r.author);
      const key = matched?.userId ?? r.author;
      const prev = session.totalScores.get(key);
      session.totalScores.set(key, {
        name: r.author,
        total: (prev?.total ?? 0) + r.score,
      });
    }

    const resultEmbed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle(
        `🏆 大喜利 Round ${session.round} 結果発表！（MVP: ${judged.mvpAuthor}）`,
      )
      .setDescription(`**【お題】** ${session.topic}`);

    for (let i = 0; i < Math.min(judged.results.length, 18); i++) {
      const r = judged.results[i];
      const prefix = medals[i] ?? `${i + 1}位`;
      resultEmbed.addFields({
        name: `${prefix} ${r.author} — ${r.score}点`,
        value: `> 「${r.answer}」\n💬 ${r.tsukkomi}`,
      });
    }

    const sortedTotals = [...session.totalScores.values()].sort(
      (a, b) => b.total - a.total,
    );
    const totalLines = sortedTotals.map(
      (s, idx) => `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.total}点**`,
    );

    resultEmbed.addFields(
      {
        name: `📈 累計スコア（Round ${session.round} 終了）`,
        value: totalLines.join("\n").slice(0, 1020) || "なし",
      },
      {
        name: `🎙️ 審査員の総評（${OGIRI_JUDGE_LABELS[session.judgeStyle]}）`,
        value: judged.overallComment,
      },
    );
    resultEmbed.setFooter({
      text: "「➡️ 次のお題へ！」で累計得点を引き継いで連続バトルできます（下段で審査員チェンジOK）",
    });

    session.phase = "revealed";
    session.judging = false;

    if (session.boardMessage) {
      await session.boardMessage
        .edit({ components: [buildOgiriButtons(true)] })
        .catch(() => {});

      const channel = session.boardMessage.channel;
      if ("send" in channel) {
        const resultMsg = await channel
          .send({
            embeds: [resultEmbed],
            components: buildOgiriResultButtons(session, false),
          })
          .catch(() => undefined);
        if (resultMsg) {
          session.boardMessage = resultMsg;
        }
      } else {
        await session.boardMessage
          .edit({
            embeds: [resultEmbed],
            components: buildOgiriResultButtons(session, false),
          })
          .catch(() => {});
      }
    }
  } catch (error) {
    session.judging = false;
    console.error("Gemini API error (/ogiri judge):", error);
    if (session.boardMessage && "send" in session.boardMessage.channel) {
      await session.boardMessage.channel
        .send(formatErrorMessage(error))
        .catch(() => {});
    }
  }
}

export async function handleOgiriButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("ogiri_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "この大喜利バトルはすでに終了しています（`/ogiri start` で新しく始められます）。",
      ephemeral: true,
    });
    return true;
  }

  const userId = interaction.user.id;

  if (interaction.customId === "ogiri_submit") {
    if (session.phase !== "collecting") {
      await interaction.reply({
        content: "すでに締切が終了しています！",
        ephemeral: true,
      });
      return true;
    }

    const existing = session.entries.get(userId);
    const modal = new ModalBuilder()
      .setCustomId("ogiri_modal")
      .setTitle("🎤 大喜利のボケを投稿");

    const input = new TextInputBuilder()
      .setCustomId("ogiri_answer")
      .setLabel("あなたのボケを入力してください")
      .setStyle(TextInputStyle.Paragraph)
      .setMaxLength(200)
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

  if (interaction.customId === "ogiri_reroll") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "お題を変更できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }
    if (session.phase !== "collecting" || session.judging) {
      await interaction.deferUpdate();
      return true;
    }

    session.judging = true;
    await interaction.deferUpdate();

    try {
      if (session.timer) {
        clearTimeout(session.timer);
        session.timer = undefined;
      }

      const nextTopic = await generateOgiriTopic(
        session.theme,
        session.previousTopics,
      );
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);
      session.entries.clear();
      session.endUnix = Math.floor((Date.now() + session.durationMs) / 1000);

      await interaction.editReply({
        embeds: [buildOgiriBoardEmbed(session)],
        components: [buildOgiriButtons(false)],
      });

      session.timer = setTimeout(() => {
        void finishAndJudgeOgiri(session);
      }, session.durationMs);
    } catch (error) {
      console.error("Gemini API error (/ogiri reroll):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        ephemeral: true,
      });
    } finally {
      session.judging = false;
    }
    return true;
  }

  if (interaction.customId === "ogiri_finish") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "締切ボタンは主催者のみ押せます。",
        ephemeral: true,
      });
      return true;
    }
    await interaction.deferUpdate();
    await finishAndJudgeOgiri(session);
    return true;
  }

  if (interaction.customId.startsWith("ogiri_judge_")) {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "審査員を変更できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }
    if (session.phase !== "revealed" || session.judging) {
      await interaction.deferUpdate();
      return true;
    }

    const nextStyle = interaction.customId.replace(
      "ogiri_judge_",
      "",
    ) as OgiriJudgeStyle;
    if (nextStyle in OGIRI_JUDGE_LABELS) {
      session.judgeStyle = nextStyle;
    }

    await interaction.update({
      components: buildOgiriResultButtons(session, false),
    });
    return true;
  }

  if (interaction.customId === "ogiri_next") {
    if (session.phase !== "revealed" || session.judging) {
      await interaction.deferUpdate();
      return true;
    }

    session.judging = true;
    await interaction.deferUpdate();

    try {
      if (session.boardMessage) {
        await session.boardMessage.edit({ components: [] }).catch(() => {});
      }

      const nextTopic = await generateOgiriTopic(
        session.theme,
        session.previousTopics,
      );
      session.round += 1;
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);
      session.entries.clear();
      session.phase = "collecting";
      session.endUnix = Math.floor((Date.now() + session.durationMs) / 1000);

      if (session.boardMessage && "send" in session.boardMessage.channel) {
        const nextMsg = await session.boardMessage.channel.send({
          embeds: [buildOgiriBoardEmbed(session)],
          components: [buildOgiriButtons(false)],
        });
        session.boardMessage = nextMsg;
      }

      session.timer = setTimeout(() => {
        void finishAndJudgeOgiri(session);
      }, session.durationMs);
    } catch (error) {
      console.error("Gemini API error (/ogiri next):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        ephemeral: true,
      });
    } finally {
      session.judging = false;
    }
    return true;
  }

  if (interaction.customId === "ogiri_end") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "終了できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }

    cancelOgiriSession(session.channelId);
    await interaction.update({ components: [] });

    const sorted = [...session.totalScores.values()].sort(
      (a, b) => b.total - a.total,
    );
    const medals = ["👑", "🥈", "🥉"];
    const lines = sorted.map(
      (s, idx) =>
        `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.total}点**`,
    );

    const finalEmbed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle(`🏆 大喜利バトル 最終結果発表！（全 ${session.round} ラウンド）`)
      .setDescription(
        lines.length > 0 ? lines.join("\n") : "スコア記録はありませんでした。",
      )
      .setFooter({ text: "お疲れさまでした！また遊ぶには /ogiri start" });

    await interaction.followUp({ embeds: [finalEmbed] });
    return true;
  }

  return true;
}

export async function handleOgiriModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== "ogiri_modal") return false;
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session || session.phase !== "collecting" || session.judging) {
    await interaction.reply({
      content: "すでに締切が終了しています！",
      ephemeral: true,
    });
    return true;
  }

  const answer = interaction.fields.getTextInputValue("ogiri_answer").trim();
  if (!answer) {
    await interaction.reply({
      content: "ボケを入力してください。",
      ephemeral: true,
    });
    return true;
  }

  const author = interaction.user.displayName || interaction.user.username;
  const isUpdate = session.entries.has(interaction.user.id);
  session.entries.set(interaction.user.id, {
    userId: interaction.user.id,
    author,
    answer,
  });

  await interaction.reply({
    content: isUpdate
      ? `🎤 ボケを更新しました！\n> 「${answer}」`
      : `🎤 ボケを受け付けました！（結果発表まで他の人には見えません）\n> 「${answer}」`,
    ephemeral: true,
  });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [buildOgiriBoardEmbed(session)],
        components: [buildOgiriButtons(false)],
      })
      .catch(() => {});
  }

  return true;
}
