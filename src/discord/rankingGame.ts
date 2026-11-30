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
import { commentOnTierList, generateRankingTopic } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 10;

export interface RankingMember {
  userId: string;
  name: string;
}

export interface RankingSubmissionData {
  order: string[];
  comment?: string;
}

export interface RankingSession {
  channelId: string;
  hostId: string;
  theme?: string;
  round: number;
  previousTopics: string[];
  totalScores: Map<string, { name: string; total: number }>;
  topic: string;
  phase: "lobby" | "voting" | "revealed";
  members: Map<string, RankingMember>;
  drafts: Map<string, string[]>; // voterId -> ordered memberIds (作成中)
  draftComments: Map<string, string>; // voterId -> 一言コメント (作成中)
  submissions: Map<string, RankingSubmissionData>; // voterId -> 提出済みデータ
  boardMessage?: Message;
  finalizing: boolean;
}

const sessions = new Map<string, RankingSession>();

export function getRankingSession(
  channelId: string,
): RankingSession | undefined {
  return sessions.get(channelId);
}

export function startRankingSession(session: RankingSession): void {
  sessions.set(session.channelId, session);
}

export function cancelRankingSession(
  channelId: string,
): RankingSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

export function buildRankingLobbyEmbed(session: RankingSession): EmbedBuilder {
  const memberLines =
    session.members.size > 0
      ? [...session.members.values()].map((m) => `• **${m.name}**`).join("\n")
      : "まだ参加者はいません";

  return new EmbedBuilder()
    .setColor(0xe84393)
    .setTitle("🏆 みんなでランキング！参加者募集中")
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        `👥 参加者（**${session.members.size} 人** / ${MIN_PARTICIPANTS}〜${MAX_PARTICIPANTS}人）`,
        memberLines,
      ].join("\n"),
    )
    .setFooter({
      text: "参加者が集まったら、主催者が「順位付けスタート！」を押してください",
    });
}

export function buildRankingLobbyButtons(
  memberCount: number,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ranking_join")
      .setLabel("🙋 参加 / キャンセル")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ranking_reroll")
      .setLabel("🎲 お題を変える（主催者）")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("ranking_begin")
      .setLabel(`▶️ 順位付けスタート！（${MIN_PARTICIPANTS}人〜）`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(memberCount < MIN_PARTICIPANTS),
    new ButtonBuilder()
      .setCustomId("ranking_cancel")
      .setLabel("❌ 中止")
      .setStyle(ButtonStyle.Danger),
  );
}

function buildVotingBoardEmbed(session: RankingSession): EmbedBuilder {
  const statusLines = [...session.members.values()].map((m) => {
    const done = session.submissions.has(m.userId);
    return `${done ? "✅" : "⏳"} ${m.name}`;
  });

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🏆 みんなでランキング（Round ${session.round}）回答受付中`)
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        `📊 提出状況: **${session.submissions.size} / ${session.members.size} 人**`,
        ...statusLines,
      ].join("\n"),
    )
    .setFooter({
      text: "「順位を入力する」から各自こっそり 1位〜最下位 を決めて提出！総合順位と一致するほど高得点！",
    });
}

function buildVotingBoardButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ranking_open_editor")
      .setLabel("✏️ 順位を入力する（自分だけ表示）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ranking_reroll")
      .setLabel("🎲 お題を変える（主催者）")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ranking_finalize")
      .setLabel("📢 締切って一斉開示！（主催者）")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );
}

function buildPersonalEditorContent(
  session: RankingSession,
  voterId: string,
): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const draft = session.drafts.get(voterId) ?? [];
  const draftComment = session.draftComments.get(voterId);
  const total = session.members.size;
  const remaining = [...session.members.values()].filter(
    (m) => !draft.includes(m.userId),
  );

  const lines: string[] = [];
  for (let i = 0; i < total; i++) {
    const pickedId = draft[i];
    const pickedName = pickedId ? session.members.get(pickedId)?.name : undefined;
    lines.push(
      pickedName
        ? `**${i + 1}位**: ${pickedName}`
        : `**${i + 1}位**: _（未選択）_`,
    );
  }

  if (draftComment) {
    lines.push("", `💬 **一言コメント**: 「${draftComment}」`);
  }

  const nextRank = draft.length + 1;
  const promptText =
    remaining.length > 0
      ? `👉 **${nextRank}位** に選ぶ人を下のボタンからタップしてください`
      : "✅ 全員の順位が決まりました！「この順位で提出！」を押してください";

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`✏️ あなたのランキング作成（お題: ${session.topic}）`)
    .setDescription([...lines, "", promptText].join("\n"));

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];

  // 未選択メンバーのボタン（最大2行×5ボタン = 10人）
  for (let i = 0; i < remaining.length; i += 5) {
    const slice = remaining.slice(i, i + 5);
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        slice.map((m) =>
          new ButtonBuilder()
            .setCustomId(`ranking_pick_${m.userId}`)
            .setLabel(m.name.slice(0, 80))
            .setStyle(ButtonStyle.Primary),
        ),
      ),
    );
  }

  // 操作ボタン行
  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("ranking_comment_btn")
        .setLabel(draftComment ? "💬 コメント編集" : "💬 一言コメント（任意）")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("ranking_undo")
        .setLabel("↩️ 1つ戻す")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(draft.length === 0),
      new ButtonBuilder()
        .setCustomId("ranking_clear_draft")
        .setLabel("🔄 最初から")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(draft.length === 0),
      new ButtonBuilder()
        .setCustomId("ranking_submit")
        .setLabel("✅ この順位で提出！")
        .setStyle(ButtonStyle.Success)
        .setDisabled(remaining.length > 0),
    ),
  );

  return { embeds: [embed], components: rows };
}

function getDisplayWidth(str: string): number {
  let width = 0;
  for (const ch of str) {
    // 全角文字（CJK / 全角記号など）は幅2、それ以外は幅1
    const code = ch.codePointAt(0) ?? 0;
    width += code > 0x7f ? 2 : 1;
  }
  return width;
}

function truncateWidth(str: string, maxWidth: number): string {
  let width = 0;
  let result = "";
  for (const ch of str) {
    const w = (ch.codePointAt(0) ?? 0) > 0x7f ? 2 : 1;
    if (width + w > maxWidth) {
      return result + "…";
    }
    width += w;
    result += ch;
  }
  return result;
}

function padEndWidth(str: string, targetWidth: number): string {
  const diff = targetWidth - getDisplayWidth(str);
  return diff > 0 ? str + " ".repeat(diff) : str;
}

function formatRankingsTable(
  session: RankingSession,
  submittedEntries: [string, RankingSubmissionData][],
): string {
  const memberCount = session.members.size;
  const maxCellWidth = submittedEntries.length <= 4 ? 12 : 8;

  const headers = [
    "順位",
    ...submittedEntries.map(([voterId]) =>
      truncateWidth(
        session.members.get(voterId)?.name ?? voterId,
        maxCellWidth,
      ),
    ),
  ];

  const rows = Array.from({ length: memberCount }, (_, rankIdx) => {
    const rankLabel = `${rankIdx + 1}位`;
    const cells = submittedEntries.map(([, data]) => {
      const targetId = data.order[rankIdx];
      const name = targetId
        ? (session.members.get(targetId)?.name ?? targetId)
        : "-";
      return truncateWidth(name, maxCellWidth);
    });
    return [rankLabel, ...cells];
  });

  const colWidths = headers.map((header, colIdx) => {
    let maxW = getDisplayWidth(header);
    for (const row of rows) {
      maxW = Math.max(maxW, getDisplayWidth(row[colIdx] ?? ""));
    }
    return maxW;
  });

  const formatRow = (cells: string[]) =>
    cells.map((cell, i) => padEndWidth(cell, colWidths[i])).join(" | ");

  const separator = colWidths.map((w) => "-".repeat(w)).join("-+-");
  const tableLines = [formatRow(headers), separator, ...rows.map(formatRow)];

  return `\`\`\`text\n${tableLines.join("\n")}\n\`\`\``;
}

function buildResultButtons(
  memberCount: number,
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ranking_next")
      .setLabel("➡️ 次のラウンドへ！（得点引き継ぎ）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled || memberCount < MIN_PARTICIPANTS),
    new ButtonBuilder()
      .setCustomId("ranking_late_join")
      .setLabel(`🙋 次ラウンド参加/離脱（${memberCount}人）`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ranking_end")
      .setLabel("🏁 ゲーム終了（最終結果）")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

async function revealAllRankings(session: RankingSession): Promise<void> {
  if (session.finalizing) return;
  session.finalizing = true;

  if (session.boardMessage) {
    await session.boardMessage
      .edit({ components: [buildVotingBoardButtons(true)] })
      .catch(() => {});
  }

  const memberCount = session.members.size;
  const submittedEntries = [...session.submissions.entries()];

  if (submittedEntries.length === 0) {
    sessions.delete(session.channelId);
    const emptyEmbed = new EmbedBuilder()
      .setColor(0x99aab5)
      .setTitle("🏆 みんなでランキング 終了（提出なし）")
      .setDescription(`**【お題】** ${session.topic}\n\n回答の提出がありませんでした。`);
    if (session.boardMessage && "send" in session.boardMessage.channel) {
      await session.boardMessage.channel.send({ embeds: [emptyEmbed] }).catch(() => {});
    }
    session.finalizing = false;
    return;
  }

  // 総合スコア集計（1位 = N点, 2位 = N-1点, ..., 最下位 = 1点）
  const stats = new Map<
    string,
    { userId: string; name: string; totalRank: number; points: number; count: number }
  >();
  for (const m of session.members.values()) {
    stats.set(m.userId, {
      userId: m.userId,
      name: m.name,
      totalRank: 0,
      points: 0,
      count: 0,
    });
  }

  for (const [, data] of submittedEntries) {
    data.order.forEach((targetId, idx) => {
      const s = stats.get(targetId);
      if (!s) return;
      s.totalRank += idx + 1;
      s.points += memberCount - idx;
      s.count += 1;
    });
  }

  const overall = [...stats.values()].sort(
    (a, b) => b.points - a.points || a.totalRank - b.totalRank,
  );
  const overallOrderIds = overall.map((s) => s.userId);

  // 総合ランキングとの一致スコア計算（1位〜最下位の各一致 +1pt / 完全一致ボーナス +2pt）
  const roundScores: Array<{
    userId: string;
    name: string;
    exactMatches: number;
    perfectBonus: boolean;
    earned: number;
  }> = [];

  for (const [voterId, data] of submittedEntries) {
    const voterName = session.members.get(voterId)?.name ?? voterId;
    let exactMatches = 0;
    for (let i = 0; i < overallOrderIds.length; i++) {
      if (data.order[i] === overallOrderIds[i]) {
        exactMatches += 1;
      }
    }
    const perfectBonus = exactMatches === overallOrderIds.length;
    const earned = exactMatches + (perfectBonus ? 2 : 0);

    roundScores.push({
      userId: voterId,
      name: voterName,
      exactMatches,
      perfectBonus,
      earned,
    });

    const prev = session.totalScores.get(voterId);
    session.totalScores.set(voterId, {
      name: voterName,
      total: (prev?.total ?? 0) + earned,
    });
  }

  roundScores.sort((a, b) => b.earned - a.earned);
  const medals = ["👑", "🥈", "🥉"];

  const roundScoreLines = roundScores.map((s, idx) => {
    const badge = medals[idx] ?? "•";
    const note = s.perfectBonus
      ? `全${s.exactMatches}一致＋完全ボーナス!`
      : `${s.exactMatches}/${overallOrderIds.length}一致`;
    return `${badge} **${s.name}**: +**${s.earned}pt**（${note}）`;
  });

  const sortedTotals = [...session.totalScores.values()].sort(
    (a, b) => b.total - a.total,
  );
  const totalScoreLines = sortedTotals.map(
    (s, idx) => `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.total}pt**`,
  );

  const overallTableLines = overall.map((s, idx) => {
    const badge = medals[idx] ?? `${idx + 1}位`;
    const avg = s.count > 0 ? (s.totalRank / s.count).toFixed(1) : "-";
    return `${badge} **${idx + 1}位　${s.name}**　（平均 ${avg}位 / ${s.points}pt）`;
  });

  const individualLines = submittedEntries.map(([voterId, data]) => {
    const voterName = session.members.get(voterId)?.name ?? voterId;
    const rankedNames = data.order
      .map((id, i) => `${i + 1}.${session.members.get(id)?.name ?? id}`)
      .join(" ＞ ");
    return `• **${voterName}**: ${rankedNames}${data.comment ? `（💬「${data.comment}」）` : ""}`;
  });

  const commentLines = submittedEntries
    .filter(([, data]) => Boolean(data.comment))
    .map(([voterId, data]) => {
      const voterName = session.members.get(voterId)?.name ?? voterId;
      return `• **${voterName}**: 「${data.comment}」`;
    });

  const tableText = formatRankingsTable(session, submittedEntries);
  const individualFieldValue =
    tableText.length <= 1024
      ? tableText
      : individualLines.join("\n").slice(0, 1020);

  const resultEmbed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle(`🏆 みんなでランキング（Round ${session.round}）一斉結果開示！`)
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        "**📊 総合ランキング**",
        ...overallTableLines,
      ].join("\n"),
    )
    .addFields(
      {
        name: `📋 みんなの回答一覧（${submittedEntries.length}人提出）`,
        value: individualFieldValue,
      },
      {
        name: "🎯 今回の一致得点（+1pt / 完全一致+2pt）",
        value: roundScoreLines.join("\n").slice(0, 1020),
        inline: true,
      },
      {
        name: `🏆 累計スコア（Round ${session.round} 終了）`,
        value: totalScoreLines.join("\n").slice(0, 1020),
        inline: true,
      },
    )
    .setFooter({ text: "AI が総評ツッコミを作成中…" });

  if (commentLines.length > 0) {
    resultEmbed.addFields({
      name: "💬 みんなの一言コメント",
      value: commentLines.join("\n").slice(0, 1020),
    });
  }

  session.phase = "revealed";
  session.finalizing = false;

  let resultMessage: Message | undefined;
  if (session.boardMessage && "send" in session.boardMessage.channel) {
    resultMessage = await session.boardMessage.channel
      .send({
        embeds: [resultEmbed],
        components: [buildResultButtons(session.members.size, false)],
      })
      .catch(() => undefined);
    if (resultMessage) {
      session.boardMessage = resultMessage;
    }
  }

  try {
    const summaryText = [
      "【総合ランキング】",
      ...overallTableLines,
      "",
      "【みんなの回答一覧】",
      ...individualLines,
    ].join("\n");
    const comment = await commentOnTierList(session.topic, summaryText);
    resultEmbed
      .addFields({ name: "🎙️ AI の総評ツッコミ", value: comment })
      .setFooter({
        text: "「➡️ 次のラウンドへ！」で得点とメンバーを引き継いで続けられます",
      });
    await resultMessage
      ?.edit({
        embeds: [resultEmbed],
        components: [buildResultButtons(session.members.size, false)],
      })
      .catch(() => {});
  } catch (error) {
    console.error("Gemini API error (/ranking comment):", error);
    resultEmbed.setFooter({
      text: "「➡️ 次のラウンドへ！」で得点とメンバーを引き継いで続けられます",
    });
    await resultMessage
      ?.edit({
        embeds: [resultEmbed],
        components: [buildResultButtons(session.members.size, false)],
      })
      .catch(() => {});
  }
}

export async function handleRankingButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("ranking_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このランキングはすでに終了しています（`/ranking start` で新しく始められます）。",
      ephemeral: true,
    });
    return true;
  }

  const userId = interaction.user.id;
  const displayName = interaction.user.displayName || interaction.user.username;

  // 1. 参加 / キャンセル
  if (interaction.customId === "ranking_join") {
    if (session.phase !== "lobby") {
      await interaction.reply({
        content: "すでに順位付けフェーズに入っています！",
        ephemeral: true,
      });
      return true;
    }

    if (session.members.has(userId)) {
      session.members.delete(userId);
    } else {
      if (session.members.size >= MAX_PARTICIPANTS) {
        await interaction.reply({
          content: `定員（${MAX_PARTICIPANTS}人）に達しています。`,
          ephemeral: true,
        });
        return true;
      }
      session.members.set(userId, { userId, name: displayName });
    }

    await interaction.update({
      embeds: [buildRankingLobbyEmbed(session)],
      components: [buildRankingLobbyButtons(session.members.size)],
    });
    return true;
  }

  // 2. 中止
  if (interaction.customId === "ranking_cancel") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "中止できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }
    cancelRankingSession(session.channelId);
    await interaction.update({
      content: "🛑 ランキングを中止しました。",
      embeds: [],
      components: [],
    });
    return true;
  }

  // 3. 順位付けフェーズ開始
  if (interaction.customId === "ranking_begin") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "開始できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }
    if (session.members.size < MIN_PARTICIPANTS) {
      await interaction.reply({
        content: `開始するには最低 ${MIN_PARTICIPANTS} 人の参加者が必要です。`,
        ephemeral: true,
      });
      return true;
    }

    session.phase = "voting";
    await interaction.update({
      embeds: [buildVotingBoardEmbed(session)],
      components: [buildVotingBoardButtons(false)],
    });
    return true;
  }

  // 4. 個人用ランキング作成画面を開く
  if (interaction.customId === "ranking_open_editor") {
    if (session.phase !== "voting") {
      await interaction.reply({
        content: "現在は回答受付中ではありません。",
        ephemeral: true,
      });
      return true;
    }
    if (!session.members.has(userId)) {
      await interaction.reply({
        content: "この回の参加者のみ回答できます。",
        ephemeral: true,
      });
      return true;
    }

    const existing = session.submissions.get(userId);
    session.drafts.set(userId, existing ? [...existing.order] : []);
    if (existing?.comment) {
      session.draftComments.set(userId, existing.comment);
    } else {
      session.draftComments.delete(userId);
    }

    await interaction.reply({
      ...buildPersonalEditorContent(session, userId),
      ephemeral: true,
    });
    return true;
  }

  // 4.5 個人エディタ：一言コメント入力モーダルを開く
  if (interaction.customId === "ranking_comment_btn") {
    if (session.phase !== "voting") {
      await interaction.reply({
        content: "すでに締切が終了しています。",
        ephemeral: true,
      });
      return true;
    }

    const existingComment = session.draftComments.get(userId);
    const modal = new ModalBuilder()
      .setCustomId("ranking_comment_modal")
      .setTitle("💬 順位の理由・一言コメント");

    const input = new TextInputBuilder()
      .setCustomId("ranking_comment_input")
      .setLabel("一言コメント（空にすると削除されます）")
      .setPlaceholder("例: 1位の人は完全に黒幕の目をしている")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(120)
      .setRequired(false);

    if (existingComment) {
      input.setValue(existingComment);
    }

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  // 5. 個人エディタ：メンバーを順番に選択
  if (interaction.customId.startsWith("ranking_pick_")) {
    if (session.phase !== "voting") {
      await interaction.update({
        content: "すでに締切が終了しています。",
        embeds: [],
        components: [],
      });
      return true;
    }
    const targetId = interaction.customId.replace("ranking_pick_", "");
    const draft = session.drafts.get(userId) ?? [];
    if (session.members.has(targetId) && !draft.includes(targetId)) {
      draft.push(targetId);
      session.drafts.set(userId, draft);
    }
    await interaction.update(buildPersonalEditorContent(session, userId));
    return true;
  }

  // 6. 個人エディタ：1つ戻す
  if (interaction.customId === "ranking_undo") {
    const draft = session.drafts.get(userId) ?? [];
    draft.pop();
    session.drafts.set(userId, draft);
    await interaction.update(buildPersonalEditorContent(session, userId));
    return true;
  }

  // 7. 個人エディタ：最初から
  if (interaction.customId === "ranking_clear_draft") {
    session.drafts.set(userId, []);
    await interaction.update(buildPersonalEditorContent(session, userId));
    return true;
  }

  // 8. 個人エディタ：提出
  if (interaction.customId === "ranking_submit") {
    if (session.phase !== "voting") {
      await interaction.update({
        content: "すでに締切が終了しています。",
        embeds: [],
        components: [],
      });
      return true;
    }

    const draft = session.drafts.get(userId) ?? [];
    if (draft.length !== session.members.size) {
      await interaction.reply({
        content: "全員の順位を選んでから提出してください！",
        ephemeral: true,
      });
      return true;
    }

    const comment = session.draftComments.get(userId)?.trim() || undefined;
    session.submissions.set(userId, { order: [...draft], comment });
    const preview = draft
      .map((id, i) => `${i + 1}位 ${session.members.get(id)?.name ?? id}`)
      .join(" ＞ ");

    await interaction.update({
      content: `✅ 提出完了！（結果開示まで他の人には見えません）\n> ${preview}${comment ? `\n💬 「${comment}」` : ""}`,
      embeds: [],
      components: [],
    });

    if (session.submissions.size >= session.members.size) {
      await revealAllRankings(session);
    } else if (session.boardMessage) {
      await session.boardMessage
        .edit({
          embeds: [buildVotingBoardEmbed(session)],
          components: [buildVotingBoardButtons(false)],
        })
        .catch(() => {});
    }
    return true;
  }

  // 9. 主催者による締切＆一斉開示
  if (interaction.customId === "ranking_finalize") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "一斉開示できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }
    await interaction.deferUpdate();
    await revealAllRankings(session);
    return true;
  }

  // 10. お題リロール（募集画面・回答受付画面の両方で主催者が実行可能）
  if (interaction.customId === "ranking_reroll") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "お題を変更できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }
    if (
      (session.phase !== "lobby" && session.phase !== "voting") ||
      session.finalizing
    ) {
      await interaction.deferUpdate();
      return true;
    }

    session.finalizing = true;
    await interaction.deferUpdate();

    try {
      const nextTopic = await generateRankingTopic(
        session.theme,
        session.previousTopics,
      );
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);

      if (session.phase === "lobby") {
        await interaction.editReply({
          embeds: [buildRankingLobbyEmbed(session)],
          components: [buildRankingLobbyButtons(session.members.size)],
        });
      } else {
        session.drafts.clear();
        session.draftComments.clear();
        session.submissions.clear();
        await interaction.editReply({
          embeds: [buildVotingBoardEmbed(session)],
          components: [buildVotingBoardButtons(false)],
        });
      }
    } catch (error) {
      console.error("Gemini API error (/ranking reroll):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        ephemeral: true,
      });
    } finally {
      session.finalizing = false;
    }
    return true;
  }

  // 10.5 次ラウンドからの途中参加 / 離脱（結果画面で受付）
  if (interaction.customId === "ranking_late_join") {
    if (session.phase !== "revealed") {
      await interaction.reply({
        content: "途中参加・離脱はラウンド間の結果画面でのみ変更できます。",
        ephemeral: true,
      });
      return true;
    }

    let replyText: string;
    if (session.members.has(userId)) {
      session.members.delete(userId);
      replyText = `👋 **${displayName}** さんを次ラウンドのメンバーから外しました（現在の次ラウンド予定: **${session.members.size}人**）。`;
    } else {
      if (session.members.size >= MAX_PARTICIPANTS) {
        await interaction.reply({
          content: `定員（${MAX_PARTICIPANTS}人）に達しているため参加できません。`,
          ephemeral: true,
        });
        return true;
      }
      session.members.set(userId, { userId, name: displayName });
      replyText = `🙋 **${displayName}** さんが次ラウンドから途中参加します！（現在の次ラウンド予定: **${session.members.size}人**）`;
    }

    await interaction.reply({ content: replyText, ephemeral: true });
    if (session.boardMessage) {
      await session.boardMessage
        .edit({
          components: [buildResultButtons(session.members.size, false)],
        })
        .catch(() => {});
    }
    return true;
  }

  // 11. 次のラウンドへ！（得点＆メンバー引き継ぎ）
  if (interaction.customId === "ranking_next") {
    if (session.phase !== "revealed" || session.finalizing) {
      await interaction.deferUpdate();
      return true;
    }

    session.finalizing = true;
    await interaction.deferUpdate();

    try {
      if (session.boardMessage) {
        await session.boardMessage.edit({ components: [] }).catch(() => {});
      }

      const nextTopic = await generateRankingTopic(
        session.theme,
        session.previousTopics,
      );
      session.round += 1;
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);
      session.drafts.clear();
      session.draftComments.clear();
      session.submissions.clear();
      session.phase = "voting";

      if (session.boardMessage && "send" in session.boardMessage.channel) {
        const nextMsg = await session.boardMessage.channel.send({
          embeds: [buildVotingBoardEmbed(session)],
          components: [buildVotingBoardButtons(false)],
        });
        session.boardMessage = nextMsg;
      }
    } catch (error) {
      console.error("Gemini API error (/ranking next):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        ephemeral: true,
      });
    } finally {
      session.finalizing = false;
    }
    return true;
  }

  // 11. ゲーム終了（最終結果発表）
  if (interaction.customId === "ranking_end") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "終了できるのは主催者のみです。",
        ephemeral: true,
      });
      return true;
    }

    cancelRankingSession(session.channelId);
    await interaction.update({ components: [] });

    const sorted = [...session.totalScores.values()].sort(
      (a, b) => b.total - a.total,
    );
    const medals = ["👑", "🥈", "🥉"];
    const lines = sorted.map(
      (s, idx) =>
        `${medals[idx] ?? `${idx + 1}位`} **${s.name}**: **${s.total}pt**`,
    );

    const finalEmbed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle(
        `🏆 みんなでランキング 最終結果発表！（全 ${session.round} ラウンド）`,
      )
      .setDescription(
        lines.length > 0 ? lines.join("\n") : "スコア記録はありませんでした。",
      )
      .setFooter({ text: "お疲れさまでした！また遊ぶには /ranking start" });

    await interaction.followUp({ embeds: [finalEmbed] });
    return true;
  }

  return true;
}

export async function handleRankingModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== "ranking_comment_modal") return false;
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session || session.phase !== "voting") {
    await interaction.reply({
      content: "すでに締切が終了しています！",
      ephemeral: true,
    });
    return true;
  }

  const comment = interaction.fields
    .getTextInputValue("ranking_comment_input")
    .trim();
  if (comment) {
    session.draftComments.set(interaction.user.id, comment);
  } else {
    session.draftComments.delete(interaction.user.id);
  }

  if (interaction.isFromMessage()) {
    await interaction.update(
      buildPersonalEditorContent(session, interaction.user.id),
    );
  } else {
    await interaction.reply({
      content: comment
        ? `💬 一言コメントを設定しました: 「${comment}」`
        : "💬 一言コメントを削除しました。",
      ephemeral: true,
    });
  }

  return true;
}
