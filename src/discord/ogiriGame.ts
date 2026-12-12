import {
  MessageFlags,
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Message,
  type MessageEditOptions,
  type ModalSubmitInteraction,
} from "discord.js";
import {
  OGIRI_JUDGE_LABELS,
  generateOgiriTopic,
  judgeOgiriEntries,
  type OgiriJudgeStyle,
  type OgiriPhotoContext,
  type OgiriSubmission,
} from "../gemini.js";
import {
  downloadImageAsInlineData,
  downloadImageBuffer,
  fetchRandomPakutasoPhoto,
} from "./pakutasoOgiri.js";
import { recordOgiriGameWin, recordOgiriRoundStats } from "../state.js";
import { formatErrorMessage } from "./stream.js";

export type OgiriMode = "text" | "photo";

export interface OgiriSession {
  channelId: string;
  guildId?: string;
  hostId: string;
  mode: OgiriMode;
  theme?: string;
  judgeStyle: OgiriJudgeStyle;
  durationMs: number;
  round: number;
  previousTopics: string[];
  previousPhotoUrls: string[];
  totalScores: Map<string, { name: string; total: number }>;
  topic: string;
  photoUrl?: string;
  photoAlt?: string;
  photoPageUrl?: string;
  photoBuffer?: Buffer;
  photoMimeType?: string;
  photoFileName?: string;
  phase: "collecting" | "revealed";
  endUnix: number;
  entries: Map<string, OgiriSubmission>;
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
  boardUpdateChain?: Promise<void>;
  judging: boolean;
}

type EditableMessageChannel = {
  messages?: {
    edit: (id: string, data: MessageEditOptions) => Promise<unknown>;
  };
};

export async function editOgiriBoardMessage(
  session: OgiriSession,
  payload: MessageEditOptions,
  fallbackChannel?: EditableMessageChannel | null,
): Promise<boolean> {
  const msg = session.boardMessage;
  if (!msg) return false;
  const ch: EditableMessageChannel | null =
    fallbackChannel?.messages
      ? fallbackChannel
      : msg.channel && "messages" in msg.channel
        ? (msg.channel as EditableMessageChannel)
        : null;

  if (ch?.messages && typeof ch.messages.edit === "function") {
    try {
      await ch.messages.edit(msg.id, payload);
      return true;
    } catch {
      // fallback to msg.edit
    }
  }
  try {
    await msg.edit(payload);
    return true;
  } catch (err) {
    console.warn("[Ogiri] ボードメッセージの更新に失敗しました:", err);
    return false;
  }
}

export function queueOgiriBoardRefresh(
  session: OgiriSession,
  fallbackChannel?: EditableMessageChannel | null,
): Promise<void> {
  const prev = session.boardUpdateChain ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      if (session.phase !== "collecting" || session.judging) return;
      await editOgiriBoardMessage(
        session,
        {
          embeds: [buildOgiriBoardEmbed(session)],
          components: [buildOgiriButtons(false)],
        },
        fallbackChannel,
      );
    });
  session.boardUpdateChain = next;
  return next;
}

export async function attachSessionPhoto(
  session: OgiriSession,
  imageUrl: string,
): Promise<void> {
  const downloaded = await downloadImageBuffer(imageUrl);
  if (downloaded) {
    session.photoBuffer = downloaded.buffer;
    session.photoMimeType = downloaded.mimeType;
    session.photoFileName = `ogiri_photo_${Date.now()}.${downloaded.ext}`;
  } else {
    session.photoBuffer = undefined;
    session.photoMimeType = undefined;
    session.photoFileName = undefined;
  }
}

export function buildOgiriPhotoFiles(
  session: OgiriSession,
): AttachmentBuilder[] {
  if (session.mode === "photo" && session.photoBuffer && session.photoFileName) {
    return [
      new AttachmentBuilder(session.photoBuffer, {
        name: session.photoFileName,
      }),
    ];
  }
  return [];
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
  const creditLine = session.photoPageUrl
    ? `📸 写真提供: [ぱくたそ大喜利](${session.photoPageUrl})`
    : undefined;

  const embed = new EmbedBuilder()
    .setColor(0xff9f43)
    .setTitle(
      session.mode === "photo"
        ? `🖼️ 写真で一言バトル！（Round ${session.round}）`
        : `🎤 AI 審査員の大喜利バトル！（Round ${session.round}）`,
    )
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        `🎭 審査員: **${OGIRI_JUDGE_LABELS[session.judgeStyle]}**`,
        `⏳ 締切: <t:${session.endUnix}:F>（<t:${session.endUnix}:R>）`,
        `👥 現在 **${session.entries.size} 人** が投稿済み`,
        ...(creditLine ? [creditLine] : []),
      ].join("\n"),
    )
    .setFooter({
      text: "下の「ボケを投稿する」ボタンから回答できます（再投稿で上書きOK）。AIが採点と講評します。",
    });

  if (session.mode === "photo") {
    if (session.photoFileName) {
      embed.setImage(`attachment://${session.photoFileName}`);
    } else if (session.photoUrl) {
      embed.setImage(session.photoUrl);
    }
  }

  return embed;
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
      .setCustomId("ogiri_toggle_mode")
      .setLabel(
        session.mode === "photo"
          ? "🖼️ 次: 写真で一言"
          : "📝 次: テキストお題",
      )
      .setStyle(
        session.mode === "photo" ? ButtonStyle.Success : ButtonStyle.Secondary,
      )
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
      await editOgiriBoardMessage(session, {
        embeds: [emptyEmbed],
        components: buildOgiriResultButtons(session, false),
      });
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
    await editOgiriBoardMessage(session, {
      embeds: [judgingEmbed],
      components: [buildOgiriButtons(true)],
    });
  }

  try {
    let photoContext: OgiriPhotoContext | undefined;
    if (session.mode === "photo" && session.photoUrl) {
      const inlineData =
        session.photoBuffer && session.photoMimeType
          ? {
              mimeType: session.photoMimeType,
              data: session.photoBuffer.toString("base64"),
            }
          : await downloadImageAsInlineData(session.photoUrl);
      photoContext = {
        inlineData: inlineData ?? undefined,
        caption: session.photoAlt,
      };
    }

    const judged = await judgeOgiriEntries(
      session.topic,
      list,
      session.judgeStyle,
      photoContext,
    );
    const medals = ["🥇", "🥈", "🥉"];

    // 累計スコアへ加算＆サーバー通算戦績・殿堂入り記録
    const roundStatEntries: Array<{
      userId: string;
      author: string;
      answer: string;
      score: number;
      tsukkomi: string;
      isMvp: boolean;
    }> = [];
    for (let i = 0; i < judged.results.length; i++) {
      const r = judged.results[i];
      const matched = list.find((e) => e.author === r.author);
      const key = matched?.userId ?? r.author;
      const prev = session.totalScores.get(key);
      session.totalScores.set(key, {
        name: r.author,
        total: (prev?.total ?? 0) + r.score,
      });
      roundStatEntries.push({
        userId: key,
        author: r.author,
        answer: r.answer,
        score: r.score,
        tsukkomi: r.tsukkomi,
        isMvp: i === 0 || r.author === judged.mvpAuthor,
      });
    }
    recordOgiriRoundStats(
      session.guildId ?? session.channelId,
      roundStatEntries,
      {
        topic: session.topic,
        judgeLabel: OGIRI_JUDGE_LABELS[session.judgeStyle],
        photoUrl: session.photoUrl,
      },
    );

    const resultEmbed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle(
        `🏆 大喜利 Round ${session.round} 結果発表！（MVP: ${judged.mvpAuthor}）`,
      )
      .setDescription(`**【お題】** ${session.topic}`);

    const resultFiles = buildOgiriPhotoFiles(session);
    if (session.mode === "photo") {
      if (session.photoFileName && resultFiles.length > 0) {
        resultEmbed.setThumbnail(`attachment://${session.photoFileName}`);
      } else if (session.photoUrl) {
        resultEmbed.setThumbnail(session.photoUrl);
      }
    }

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
      await editOgiriBoardMessage(session, {
        components: [buildOgiriButtons(true)],
      });

      const channel = session.boardMessage.channel;
      if ("send" in channel) {
        const resultMsg = await channel
          .send({
            embeds: [resultEmbed],
            components: buildOgiriResultButtons(session, false),
            files: resultFiles,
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
            files: resultFiles,
            attachments: [],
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
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;

  if (interaction.customId === "ogiri_submit") {
    if (session.phase !== "collecting") {
      await interaction.reply({
        content: "すでに締切が終了しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    if (interaction.message) {
      session.boardMessage = interaction.message;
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
        flags: MessageFlags.Ephemeral,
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

      if (session.mode === "photo") {
        const photo = await fetchRandomPakutasoPhoto(session.previousPhotoUrls);
        session.photoUrl = photo.imageUrl;
        session.photoAlt = photo.alt;
        session.photoPageUrl = photo.pageUrl;
        session.previousPhotoUrls.push(photo.imageUrl);
        session.topic = "この写真で一言！";
        await attachSessionPhoto(session, photo.imageUrl);
      } else {
        const nextTopic = await generateOgiriTopic(
          session.theme,
          session.previousTopics,
        );
        session.topic = nextTopic;
        session.previousTopics.push(nextTopic);
      }
      session.entries.clear();
      session.endUnix = Math.floor((Date.now() + session.durationMs) / 1000);

      const rerolledMsg = await interaction.editReply({
        embeds: [buildOgiriBoardEmbed(session)],
        components: [buildOgiriButtons(false)],
        files: buildOgiriPhotoFiles(session),
        attachments: [],
      });
      session.boardMessage = rerolledMsg;

      session.timer = setTimeout(() => {
        void finishAndJudgeOgiri(session);
      }, session.durationMs);
    } catch (error) {
      console.error("Gemini API error (/ogiri reroll):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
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
        flags: MessageFlags.Ephemeral,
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
        flags: MessageFlags.Ephemeral,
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

  if (interaction.customId === "ogiri_toggle_mode") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "モードを変更できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "revealed" || session.judging) {
      await interaction.deferUpdate();
      return true;
    }

    session.mode = session.mode === "photo" ? "text" : "photo";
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

      if (session.mode === "photo") {
        const photo = await fetchRandomPakutasoPhoto(session.previousPhotoUrls);
        session.round += 1;
        session.photoUrl = photo.imageUrl;
        session.photoAlt = photo.alt;
        session.photoPageUrl = photo.pageUrl;
        session.previousPhotoUrls.push(photo.imageUrl);
        session.topic = "この写真で一言！";
        await attachSessionPhoto(session, photo.imageUrl);
      } else {
        const nextTopic = await generateOgiriTopic(
          session.theme,
          session.previousTopics,
        );
        session.round += 1;
        session.topic = nextTopic;
        session.previousTopics.push(nextTopic);
        session.photoUrl = undefined;
        session.photoAlt = undefined;
        session.photoPageUrl = undefined;
        session.photoBuffer = undefined;
        session.photoMimeType = undefined;
        session.photoFileName = undefined;
      }
      session.entries.clear();
      session.phase = "collecting";
      session.endUnix = Math.floor((Date.now() + session.durationMs) / 1000);

      if (session.boardMessage && "send" in session.boardMessage.channel) {
        const nextMsg = await session.boardMessage.channel.send({
          embeds: [buildOgiriBoardEmbed(session)],
          components: [buildOgiriButtons(false)],
          files: buildOgiriPhotoFiles(session),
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
        flags: MessageFlags.Ephemeral,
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
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    cancelOgiriSession(session.channelId);
    await interaction.update({ components: [] });

    const sortedEntries = [...session.totalScores.entries()].sort(
      ([, a], [, b]) => b.total - a.total,
    );
    const medals = ["👑", "🥈", "🥉"];
    const lines = sortedEntries.map(
      ([, s], idx) =>
        `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.total}点**`,
    );

    if (sortedEntries.length > 0) {
      const topScore = sortedEntries[0][1].total;
      recordOgiriGameWin(
        interaction.guildId ?? session.guildId ?? session.channelId,
        sortedEntries.map(([uid, s]) => ({
          userId: uid,
          name: s.name,
          isWinner: topScore > 0 && s.total === topScore,
        })),
      );
    }

    const finalEmbed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle(`🏆 大喜利バトル 最終結果発表！（全 ${session.round} ラウンド）`)
      .setDescription(
        lines.length > 0 ? lines.join("\n") : "スコア記録はありませんでした。",
      )
      .setFooter({
        text:
          sortedEntries.length > 0
            ? "戦績を保存しました！ /ogiri stats で歴代王者・殿堂入り神ボケを確認できます"
            : "お疲れさまでした！また遊ぶには /ogiri start",
      });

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
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const answer = interaction.fields.getTextInputValue("ogiri_answer").trim();
  if (!answer) {
    await interaction.reply({
      content: "ボケを入力してください。",
      flags: MessageFlags.Ephemeral,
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
      ? `🎤 ボケを更新しました！（現在 **${session.entries.size} 人** が投稿済み）\n> 「${answer}」`
      : `🎤 ボケを受け付けました！（結果発表まで他の人には見えません・現在 **${session.entries.size} 人** が投稿済み）\n> 「${answer}」`,
    flags: MessageFlags.Ephemeral,
  });

  if (session.boardMessage) {
    const ch =
      interaction.channel && "messages" in interaction.channel
        ? interaction.channel
        : null;
    await queueOgiriBoardRefresh(session, ch);
  }

  return true;
}
