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
import {
  commentOnTierList,
  generateItemRankingTopic,
  generatePotluckRankingTopic,
  generateRankingItemsPack,
  generateRankingTopic,
} from "../gemini.js";
import { recordRankingGameResult } from "../state.js";
import { formatErrorMessage } from "./stream.js";

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 10;

export type RankingTargetMode =
  | "members"
  | "custom_items"
  | "ai_items"
  | "potluck_items";
export type RankingRuleMode = "consensus" | "parent";

export interface RankingMember {
  userId: string;
  name: string;
}

export interface RankingTarget {
  id: string;
  name: string;
  addedBy?: string;
}

export interface RankingSubmissionData {
  order: string[];
  comment?: string;
}

export interface RankingScoreRecord {
  userId: string;
  name: string;
  total: number;
  exactMatches: number;
  totalSlots: number;
  totalRankDiff: number;
  perfectCount: number;
  roundsPlayed: number;
}

export interface RankingSession {
  channelId: string;
  hostId: string;
  theme?: string;
  targetMode: RankingTargetMode;
  ruleMode: RankingRuleMode;
  parentId?: string;
  parentHistory: string[];
  targets?: RankingTarget[];
  pendingCustomTopic?: string;
  round: number;
  previousTopics: string[];
  totalScores: Map<string, RankingScoreRecord>;
  topic: string;
  phase: "lobby" | "voting" | "revealed";
  members: Map<string, RankingMember>;
  drafts: Map<string, string[]>; // voterId -> ordered targetIds (作成中)
  draftComments: Map<string, string>; // voterId -> 一言コメント (作成中)
  submissions: Map<string, RankingSubmissionData>; // voterId -> 提出済みデータ
  boardMessage?: Message;
  finalizing: boolean;
}

function pickNextParent(session: RankingSession): string | undefined {
  const memberIds = [...session.members.keys()];
  if (memberIds.length === 0) {
    session.parentId = undefined;
    return undefined;
  }

  let candidate = memberIds.find((id) => !session.parentHistory.includes(id));
  if (!candidate) {
    session.parentHistory = [];
    candidate =
      memberIds.find((id) => id !== session.parentId) ?? memberIds[0];
  }

  session.parentId = candidate;
  session.parentHistory.push(candidate);
  return candidate;
}

export function createRankingTargets(names: string[]): RankingTarget[] {
  return names.map((name, idx) => ({ id: `item_${idx}`, name }));
}

function getSessionTargets(session: RankingSession): RankingTarget[] {
  if (session.targetMode === "members") {
    return [...session.members.values()].map((m) => ({
      id: m.userId,
      name: m.name,
    }));
  }
  return session.targets ?? [];
}

function getTargetName(session: RankingSession, targetId: string): string {
  if (session.targetMode === "members") {
    return session.members.get(targetId)?.name ?? targetId;
  }
  return (
    session.targets?.find((t) => t.id === targetId)?.name ??
    session.members.get(targetId)?.name ??
    targetId
  );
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

  let targetSection: string[] = [];
  if (session.targetMode === "potluck_items") {
    const items = session.targets ?? [];
    targetSection = [
      "",
      `🧺 持ち寄り項目（**${items.length} / ${MAX_PARTICIPANTS} 個**・最低${MIN_PARTICIPANTS}個）`,
      items.length > 0
        ? items
            .map(
              (t, i) =>
                `${i + 1}. **${t.name}**${t.addedBy ? `（${t.addedBy}）` : ""}`,
            )
            .join("\n")
        : "_まだ項目がありません。「➕ 項目を追加する」から持ち寄ろう！_",
    ];
  } else if (
    session.targetMode !== "members" &&
    session.targets &&
    session.targets.length > 0
  ) {
    targetSection = [
      "",
      `🏷️ 順位付けする項目（**${session.targets.length} 個** / ${session.targetMode === "ai_items" ? "AI自動生成" : "カスタム"}）`,
      session.targets.map((t, i) => `${i + 1}. **${t.name}**`).join("　"),
    ];
  }

  const ruleSection =
    session.ruleMode === "parent"
      ? ["", "🎯 ルール: **親のランキング当て**（毎ラウンド1人の親の順位をみんなで予想！）"]
      : [];

  const roundLabel = session.round > 1 ? `（Round ${session.round}）` : "";
  const title =
    session.targetMode === "potluck_items"
      ? `🧺 みんなでランキング（持ち寄りモード${roundLabel}）項目＆参加者募集中`
      : session.ruleMode === "parent"
        ? `🎯 みんなでランキング（親当てモード${roundLabel}）参加者募集中`
        : session.targetMode === "members"
          ? `🏆 みんなでランキング！${roundLabel}参加者募集中`
          : `🏆 みんなでランキング（項目モード${roundLabel}）参加者募集中`;

  return new EmbedBuilder()
    .setColor(0xe84393)
    .setTitle(title)
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        ...ruleSection,
        ...targetSection,
        "",
        `👥 参加者（**${session.members.size} 人** / ${MIN_PARTICIPANTS}〜${MAX_PARTICIPANTS}人）`,
        memberLines,
      ].join("\n"),
    )
    .setFooter({
      text:
        session.targetMode === "potluck_items"
          ? "参加者と持ち寄り項目がそれぞれ2つ以上集まったら、主催者が「順位付けスタート！」を押してください"
          : "参加者が集まったら、主催者が「順位付けスタート！」を押してください",
    });
}

export function buildRankingLobbyButtons(
  session: RankingSession,
): ActionRowBuilder<ButtonBuilder>[] {
  const memberCount = session.members.size;

  if (session.targetMode === "potluck_items") {
    const itemCount = session.targets?.length ?? 0;
    const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("ranking_join")
        .setLabel("🙋 参加 / キャンセル")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("ranking_add_item")
        .setLabel(`➕ 項目を追加する（${itemCount}/${MAX_PARTICIPANTS}）`)
        .setStyle(ButtonStyle.Primary)
        .setDisabled(itemCount >= MAX_PARTICIPANTS),
      new ButtonBuilder()
        .setCustomId("ranking_begin")
        .setLabel(`▶️ 順位付けスタート！`)
        .setStyle(ButtonStyle.Success)
        .setDisabled(
          memberCount < MIN_PARTICIPANTS || itemCount < MIN_PARTICIPANTS,
        ),
      new ButtonBuilder()
        .setCustomId("ranking_cancel")
        .setLabel("❌ 中止")
        .setStyle(ButtonStyle.Danger),
    );
    const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("ranking_reroll")
        .setLabel("🎲 お題を変える（主催者）")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("ranking_clear_items")
        .setLabel("🗑️ 項目クリア（主催者）")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(itemCount === 0),
      new ButtonBuilder()
        .setCustomId("ranking_toggle_mode")
        .setLabel("🔄 モード切替（主催者）")
        .setStyle(ButtonStyle.Secondary),
    );
    return [row1, row2];
  }

  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("ranking_join")
        .setLabel("🙋 参加 / キャンセル")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("ranking_reroll")
        .setLabel("🎲 お題を変える（主催者）")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("ranking_toggle_mode")
        .setLabel("🔄 モード切替（主催者）")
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
    ),
  ];
}

function buildVotingBoardEmbed(session: RankingSession): EmbedBuilder {
  const isParentRule = session.ruleMode === "parent" && Boolean(session.parentId);
  const parentName = session.parentId
    ? (session.members.get(session.parentId)?.name ?? "親")
    : undefined;

  const statusLines = [...session.members.values()].map((m) => {
    const done = session.submissions.has(m.userId);
    const parentMark = isParentRule && m.userId === session.parentId ? " 👑（親）" : "";
    return `${done ? "✅" : "⏳"} ${m.name}${parentMark}`;
  });

  const parentSection =
    isParentRule && parentName
      ? ["", `👑 **今回の親**: **${parentName}** さん（他のメンバーは親の順位を予想！）`]
      : [];

  const targetSection =
    session.targetMode !== "members" && session.targets && session.targets.length > 0
      ? [
          "",
          `🏷️ **対象項目**: ${session.targets.map((t) => t.name).join(" / ")}`,
        ]
      : [];

  return new EmbedBuilder()
    .setColor(isParentRule ? 0x9b59b6 : 0xf1c40f)
    .setTitle(
      isParentRule
        ? `🎯 親のランキング当て（Round ${session.round}）回答受付中`
        : `🏆 みんなでランキング（Round ${session.round}）回答受付中`,
    )
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        ...parentSection,
        ...targetSection,
        "",
        `📊 提出状況: **${session.submissions.size} / ${session.members.size} 人**`,
        ...statusLines,
      ].join("\n"),
    )
    .setFooter({
      text:
        isParentRule && parentName
          ? `親（${parentName}）は本音で順位付け、他のメンバーは親の順位を予想して提出！`
          : "「順位を入力する」から各自こっそり 1位〜最下位 を決めて提出！総合順位と一致するほど高得点！",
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
      .setCustomId("ranking_toggle_mode")
      .setLabel("🔄 モード切替（主催者）")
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
  const targets = getSessionTargets(session);
  const draft = session.drafts.get(voterId) ?? [];
  const draftComment = session.draftComments.get(voterId);
  const total = targets.length;
  const remaining = targets.filter((t) => !draft.includes(t.id));

  const lines: string[] = [];
  for (let i = 0; i < total; i++) {
    const pickedId = draft[i];
    const pickedName = pickedId ? getTargetName(session, pickedId) : undefined;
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
  const isMemberMode = session.targetMode === "members";
  const isParentRule = session.ruleMode === "parent" && Boolean(session.parentId);
  const isSelfParent = isParentRule && voterId === session.parentId;
  const parentName = session.parentId
    ? (session.members.get(session.parentId)?.name ?? "親")
    : undefined;

  let promptText: string;
  if (remaining.length > 0) {
    if (isSelfParent) {
      promptText = `👑 あなたは今回の【親】です！本音で **${nextRank}位** の${isMemberMode ? "人" : "項目"}をタップしてください`;
    } else if (isParentRule && parentName) {
      promptText = `🔮 **${parentName}** さんが **${nextRank}位** に選びそうな${isMemberMode ? "人" : "項目"}を予想してください`;
    } else {
      promptText = `👉 **${nextRank}位** に選ぶ${isMemberMode ? "人" : "項目"}を下のボタンからタップしてください`;
    }
  } else {
    promptText = `✅ ${isMemberMode ? "全員" : "全項目"}の順位が決まりました！「この順位で提出！」を押してください`;
  }

  const editorTitle = isSelfParent
    ? `👑 親のランキング作成（お題: ${session.topic}）`
    : isParentRule && parentName
      ? `🔮 ${parentName} さんのランキングを予想！（お題: ${session.topic}）`
      : `✏️ あなたのランキング作成（お題: ${session.topic}）`;

  const embed = new EmbedBuilder()
    .setColor(isParentRule ? 0x9b59b6 : 0x5865f2)
    .setTitle(editorTitle.slice(0, 256))
    .setDescription([...lines, "", promptText].join("\n"));

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];

  // 未選択ターゲットのボタン（最大2行×5ボタン = 10個）
  for (let i = 0; i < remaining.length; i += 5) {
    const slice = remaining.slice(i, i + 5);
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        slice.map((t) =>
          new ButtonBuilder()
            .setCustomId(`ranking_pick_${t.id}`)
            .setLabel(t.name.slice(0, 80))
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
  if (diff <= 0) return str;
  // Discord の等幅フォント（gg mono + 日本語フォント）は全角1文字≠半角2文字のため、
  // 2幅ぶんごとに全角スペース(\u3000)で埋めることで日本語列のズレを抑える
  return str + "\u3000".repeat(Math.floor(diff / 2)) + " ".repeat(diff % 2);
}

const FULLWIDTH_DIGITS = ["０", "１", "２", "３", "４", "５", "６", "７", "８", "９"];

function formatRankLabel(rank: number): string {
  if (rank >= 1 && rank <= 9) {
    return `${FULLWIDTH_DIGITS[rank]}位`;
  }
  return `${rank}位`;
}

function formatRankingsTable(
  session: RankingSession,
  submittedEntries: [string, RankingSubmissionData][],
): string {
  const targetCount = getSessionTargets(session).length;
  const maxCellWidth = submittedEntries.length <= 4 ? 12 : 8;

  const orderedEntries =
    session.ruleMode === "parent" && session.parentId
      ? [...submittedEntries].sort(([a], [b]) =>
          a === session.parentId ? -1 : b === session.parentId ? 1 : 0,
        )
      : submittedEntries;

  const headers = [
    "順位",
    ...orderedEntries.map(([voterId]) => {
      const rawName = session.members.get(voterId)?.name ?? voterId;
      const label =
        session.ruleMode === "parent" && voterId === session.parentId
          ? `👑${rawName}`
          : rawName;
      return truncateWidth(label, maxCellWidth);
    }),
  ];

  const rows = Array.from({ length: targetCount }, (_, rankIdx) => {
    const rankLabel = formatRankLabel(rankIdx + 1);
    const cells = orderedEntries.map(([, data]) => {
      const targetId = data.order[rankIdx];
      const name = targetId ? getTargetName(session, targetId) : "-";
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
  session: RankingSession,
  disabled = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const memberCount = session.members.size;
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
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

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ranking_mode_members")
      .setLabel(
        session.targetMode === "members"
          ? "✓ 👥 次: メンバー"
          : "👥 次: メンバー",
      )
      .setStyle(
        session.targetMode === "members"
          ? ButtonStyle.Success
          : ButtonStyle.Secondary,
      )
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ranking_mode_ai_items")
      .setLabel(
        session.targetMode === "ai_items" ? "✓ 🎲 次: AI 5択" : "🎲 次: AI 5択",
      )
      .setStyle(
        session.targetMode === "ai_items"
          ? ButtonStyle.Success
          : ButtonStyle.Secondary,
      )
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ranking_mode_custom_items")
      .setLabel(
        session.targetMode === "custom_items"
          ? "✓ 🏷️ カスタム…"
          : "🏷️ カスタム…",
      )
      .setStyle(
        session.targetMode === "custom_items"
          ? ButtonStyle.Success
          : ButtonStyle.Secondary,
      )
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ranking_mode_potluck_items")
      .setLabel(
        session.targetMode === "potluck_items"
          ? "✓ 🧺 持ち寄り"
          : "🧺 持ち寄り",
      )
      .setStyle(
        session.targetMode === "potluck_items"
          ? ButtonStyle.Success
          : ButtonStyle.Secondary,
      )
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ranking_toggle_rule")
      .setLabel(
        session.ruleMode === "parent"
          ? "🎯 ルール: 親当て"
          : "📊 ルール: 総合順位",
      )
      .setStyle(
        session.ruleMode === "parent"
          ? ButtonStyle.Primary
          : ButtonStyle.Secondary,
      )
      .setDisabled(disabled),
  );

  return [row1, row2];
}

async function revealAllRankings(session: RankingSession): Promise<void> {
  if (session.finalizing) return;
  session.finalizing = true;

  if (session.boardMessage) {
    await session.boardMessage
      .edit({ components: [buildVotingBoardButtons(true)] })
      .catch(() => {});
  }

  const targets = getSessionTargets(session);
  const targetCount = targets.length;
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
    { id: string; name: string; totalRank: number; points: number; count: number }
  >();
  for (const t of targets) {
    stats.set(t.id, {
      id: t.id,
      name: t.name,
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
      s.points += targetCount - idx;
      s.count += 1;
    });
  }

  const overall = [...stats.values()].sort(
    (a, b) => b.points - a.points || a.totalRank - b.totalRank,
  );
  const overallOrderIds = overall.map((s) => s.id);
  const medals = ["👑", "🥈", "🥉"];

  const parentSubmission =
    session.ruleMode === "parent" && session.parentId
      ? session.submissions.get(session.parentId)
      : undefined;
  const isParentScored = Boolean(parentSubmission && session.parentId);
  const parentName = session.parentId
    ? (session.members.get(session.parentId)?.name ?? "親")
    : undefined;
  const referenceOrderIds = isParentScored
    ? parentSubmission!.order
    : overallOrderIds;

  // 一致スコア計算（1位〜最下位の各一致 +1pt / 完全一致ボーナス +2pt）
  const roundScores: Array<{
    userId: string;
    name: string;
    exactMatches: number;
    perfectBonus: boolean;
    earned: number;
    isParent?: boolean;
  }> = [];

  const refIndexMap = new Map(referenceOrderIds.map((id, idx) => [id, idx]));

  for (const [voterId, data] of submittedEntries) {
    if (isParentScored && voterId === session.parentId) {
      continue;
    }
    const voterName = session.members.get(voterId)?.name ?? voterId;
    let exactMatches = 0;
    let rankDiff = 0;
    for (let i = 0; i < referenceOrderIds.length; i++) {
      if (data.order[i] === referenceOrderIds[i]) {
        exactMatches += 1;
      }
      const refIdx = refIndexMap.get(data.order[i]);
      if (refIdx !== undefined) {
        rankDiff += Math.abs(i - refIdx);
      }
    }
    const perfectBonus = exactMatches === referenceOrderIds.length;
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
      userId: voterId,
      name: voterName,
      total: (prev?.total ?? 0) + earned,
      exactMatches: (prev?.exactMatches ?? 0) + exactMatches,
      totalSlots: (prev?.totalSlots ?? 0) + referenceOrderIds.length,
      totalRankDiff: (prev?.totalRankDiff ?? 0) + rankDiff,
      perfectCount: (prev?.perfectCount ?? 0) + (perfectBonus ? 1 : 0),
      roundsPlayed: (prev?.roundsPlayed ?? 0) + 1,
    });
  }

  // 親当てモードでは、親にも予想者たちの平均点（四捨五入）を親ボーナスとして付与
  if (isParentScored && session.parentId && parentName) {
    const guesserTotal = roundScores.reduce((acc, s) => acc + s.earned, 0);
    const parentEarned =
      roundScores.length > 0 ? Math.round(guesserTotal / roundScores.length) : 0;
    roundScores.push({
      userId: session.parentId,
      name: parentName,
      exactMatches: 0,
      perfectBonus: false,
      earned: parentEarned,
      isParent: true,
    });
    const prev = session.totalScores.get(session.parentId);
    session.totalScores.set(session.parentId, {
      userId: session.parentId,
      name: parentName,
      total: (prev?.total ?? 0) + parentEarned,
      exactMatches: prev?.exactMatches ?? 0,
      totalSlots: prev?.totalSlots ?? 0,
      totalRankDiff: prev?.totalRankDiff ?? 0,
      perfectCount: prev?.perfectCount ?? 0,
      roundsPlayed: prev?.roundsPlayed ?? 0,
    });
  }

  roundScores.sort((a, b) => b.earned - a.earned);

  const roundScoreLines = roundScores.map((s, idx) => {
    if (s.isParent) {
      return `👑 **${s.name}（親）**: +**${s.earned}pt**（親ボーナス・予想平均）`;
    }
    const badge = medals[idx] ?? "•";
    const note = s.perfectBonus
      ? `全${s.exactMatches}一致＋完全ボーナス!`
      : `${s.exactMatches}/${referenceOrderIds.length}一致`;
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

  const parentAnswerLines = isParentScored
    ? parentSubmission!.order.map((id, idx) => {
        const badge = medals[idx] ?? `${idx + 1}位`;
        return `${badge} **${idx + 1}位　${getTargetName(session, id)}**`;
      })
    : [];

  const individualLines = submittedEntries.map(([voterId, data]) => {
    const voterName = session.members.get(voterId)?.name ?? voterId;
    const prefix =
      isParentScored && voterId === session.parentId ? "👑(親) " : "";
    const rankedNames = data.order
      .map((id, i) => `${i + 1}.${getTargetName(session, id)}`)
      .join(" ＞ ");
    return `• ${prefix}**${voterName}**: ${rankedNames}${data.comment ? `（💬「${data.comment}」）` : ""}`;
  });

  const commentLines = submittedEntries
    .filter(([, data]) => Boolean(data.comment))
    .map(([voterId, data]) => {
      const voterName = session.members.get(voterId)?.name ?? voterId;
      const prefix =
        isParentScored && voterId === session.parentId ? "👑(親) " : "";
      return `• ${prefix}**${voterName}**: 「${data.comment}」`;
    });

  const tableText = formatRankingsTable(session, submittedEntries);
  const individualFieldValue =
    tableText.length <= 1024
      ? tableText
      : individualLines.join("\n").slice(0, 1020);

  const topRankingSection = isParentScored
    ? [`**👑 親（${parentName}）の正解ランキング**`, ...parentAnswerLines]
    : [
        ...(session.ruleMode === "parent"
          ? ["_※ 親の提出がなかったため、総合ランキングで集計しました_", ""]
          : []),
        "**📊 総合ランキング**",
        ...overallTableLines,
      ];

  const resultEmbed = new EmbedBuilder()
    .setColor(isParentScored ? 0x9b59b6 : 0x57f287)
    .setTitle(
      isParentScored
        ? `🎯 親のランキング当て（Round ${session.round}）一斉結果開示！`
        : `🏆 みんなでランキング（Round ${session.round}）一斉結果開示！`,
    )
    .setDescription(
      [`### 【お題】\n**${session.topic}**`, "", ...topRankingSection].join("\n"),
    )
    .addFields(
      {
        name: `📋 みんなの回答一覧（${submittedEntries.length}人提出）`,
        value: individualFieldValue,
      },
      {
        name: isParentScored
          ? "🎯 親当て得点（+1pt / 完全一致+2pt）"
          : "🎯 今回の一致得点（+1pt / 完全一致+2pt）",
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
        components: buildResultButtons(session, false),
      })
      .catch(() => undefined);
    if (resultMessage) {
      session.boardMessage = resultMessage;
    }
  }

  try {
    const summaryText = [
      ...(isParentScored
        ? [`【親（${parentName}）の正解ランキング】`, ...parentAnswerLines]
        : ["【総合ランキング】", ...overallTableLines]),
      "",
      "【みんなの回答一覧】",
      ...individualLines,
    ].join("\n");
    const comment = await commentOnTierList(
      session.topic,
      summaryText,
      session.targetMode !== "members",
      isParentScored ? parentName : undefined,
    );
    resultEmbed
      .addFields({ name: "🎙️ AI の総評ツッコミ", value: comment })
      .setFooter({
        text: "「➡️ 次のラウンドへ！」で得点とメンバーを引き継いで続けられます（下段でモード切替OK）",
      });
    await resultMessage
      ?.edit({
        embeds: [resultEmbed],
        components: buildResultButtons(session, false),
      })
      .catch(() => {});
  } catch (error) {
    console.error("Gemini API error (/ranking comment):", error);
    resultEmbed.setFooter({
      text: "「➡️ 次のラウンドへ！」で得点とメンバーを引き継いで続けられます（下段でモード切替OK）",
    });
    await resultMessage
      ?.edit({
        embeds: [resultEmbed],
        components: buildResultButtons(session, false),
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
      flags: MessageFlags.Ephemeral,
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
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    if (session.members.has(userId)) {
      session.members.delete(userId);
    } else {
      if (session.members.size >= MAX_PARTICIPANTS) {
        await interaction.reply({
          content: `定員（${MAX_PARTICIPANTS}人）に達しています。`,
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }
      session.members.set(userId, { userId, name: displayName });
    }

    await interaction.update({
      embeds: [buildRankingLobbyEmbed(session)],
      components: buildRankingLobbyButtons(session),
    });
    return true;
  }

  // 1.5 持ち寄りモード：項目追加モーダルを開く
  if (interaction.customId === "ranking_add_item") {
    if (session.phase !== "lobby" || session.targetMode !== "potluck_items") {
      await interaction.reply({
        content: "現在は持ち寄り項目の受付中ではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const currentCount = session.targets?.length ?? 0;
    if (currentCount >= MAX_PARTICIPANTS) {
      await interaction.reply({
        content: `持ち寄り項目は上限（${MAX_PARTICIPANTS}個）に達しています！`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const modal = new ModalBuilder()
      .setCustomId("ranking_add_item_modal")
      .setTitle("🧺 持ち寄り項目を追加する");

    const input = new TextInputBuilder()
      .setCustomId("ranking_add_item_input")
      .setLabel("持ち寄る項目（1〜2個・カンマ区切りOK）")
      .setPlaceholder("例: 家系ラーメン, 二郎系")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(80)
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  // 1.6 持ち寄りモード：項目クリア（主催者のみ）
  if (interaction.customId === "ranking_clear_items") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "項目をクリアできるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "lobby" || session.targetMode !== "potluck_items") {
      await interaction.deferUpdate();
      return true;
    }

    session.targets = [];
    await interaction.update({
      embeds: [buildRankingLobbyEmbed(session)],
      components: buildRankingLobbyButtons(session),
    });
    return true;
  }

  // 2. 中止
  if (interaction.customId === "ranking_cancel") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "中止できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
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
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.members.size < MIN_PARTICIPANTS) {
      await interaction.reply({
        content: `開始するには最低 ${MIN_PARTICIPANTS} 人の参加者が必要です。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (
      session.targetMode === "potluck_items" &&
      (session.targets?.length ?? 0) < MIN_PARTICIPANTS
    ) {
      await interaction.reply({
        content: `開始するには持ち寄り項目が最低 ${MIN_PARTICIPANTS} 個必要です！「➕ 項目を追加する」から追加してください。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.phase = "voting";
    if (session.ruleMode === "parent") {
      pickNextParent(session);
    } else {
      session.parentId = undefined;
    }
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
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (!session.members.has(userId)) {
      await interaction.reply({
        content: "この回の参加者のみ回答できます。",
        flags: MessageFlags.Ephemeral,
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
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // 4.5 個人エディタ：一言コメント入力モーダルを開く
  if (interaction.customId === "ranking_comment_btn") {
    if (session.phase !== "voting") {
      await interaction.reply({
        content: "すでに締切が終了しています。",
        flags: MessageFlags.Ephemeral,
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

  // 5. 個人エディタ：対象を順番に選択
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
    const validIds = new Set(getSessionTargets(session).map((t) => t.id));
    const draft = session.drafts.get(userId) ?? [];
    if (validIds.has(targetId) && !draft.includes(targetId)) {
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

    const targets = getSessionTargets(session);
    const draft = session.drafts.get(userId) ?? [];
    if (draft.length !== targets.length) {
      await interaction.reply({
        content:
          session.targetMode === "members"
            ? "全員の順位を選んでから提出してください！"
            : "すべての項目の順位を選んでから提出してください！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const comment = session.draftComments.get(userId)?.trim() || undefined;
    session.submissions.set(userId, { order: [...draft], comment });
    const preview = draft
      .map((id, i) => `${i + 1}位 ${getTargetName(session, id)}`)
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
        flags: MessageFlags.Ephemeral,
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
        flags: MessageFlags.Ephemeral,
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
      let nextTopic: string;
      if (session.targetMode === "ai_items") {
        const pack = await generateRankingItemsPack(
          session.theme,
          undefined,
          session.previousTopics,
        );
        nextTopic = pack.topic;
        session.targets = createRankingTargets(pack.items);
      } else if (session.targetMode === "potluck_items") {
        nextTopic = await generatePotluckRankingTopic(
          session.theme,
          session.previousTopics,
        );
      } else if (session.targetMode === "custom_items" && session.targets) {
        nextTopic = await generateItemRankingTopic(
          session.targets.map((t) => t.name),
          session.theme,
          session.previousTopics,
        );
      } else {
        nextTopic = await generateRankingTopic(
          session.theme,
          session.previousTopics,
        );
      }
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);

      if (session.phase === "lobby") {
        await interaction.editReply({
          embeds: [buildRankingLobbyEmbed(session)],
          components: buildRankingLobbyButtons(session),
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
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.finalizing = false;
    }
    return true;
  }

  // 10.2 進行中のモード切替（ロビー・回答受付中に主催者が メンバー ⇔ AI 5択 を切替）
  if (interaction.customId === "ranking_toggle_mode") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "モードを変更できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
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
      const nextMode: RankingTargetMode =
        session.targetMode === "members" ? "ai_items" : "members";
      let nextTopic: string;
      let nextTargets: RankingTarget[] | undefined;

      if (nextMode === "ai_items") {
        const pack = await generateRankingItemsPack(
          session.theme,
          undefined,
          session.previousTopics,
        );
        nextTopic = pack.topic;
        nextTargets = createRankingTargets(pack.items);
      } else {
        nextTopic = await generateRankingTopic(
          session.theme,
          session.previousTopics,
        );
        nextTargets = undefined;
      }

      session.targetMode = nextMode;
      session.targets = nextTargets;
      session.pendingCustomTopic = undefined;
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);

      if (session.phase === "lobby") {
        await interaction.editReply({
          embeds: [buildRankingLobbyEmbed(session)],
          components: buildRankingLobbyButtons(session),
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
      console.error("Gemini API error (/ranking toggle_mode):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.finalizing = false;
    }
    return true;
  }

  // 10.3 ラウンド間のモード選択（結果画面：メンバー / AI 5択 / カスタム項目 / 持ち寄り）
  if (
    interaction.customId === "ranking_mode_members" ||
    interaction.customId === "ranking_mode_ai_items" ||
    interaction.customId === "ranking_mode_custom_items" ||
    interaction.customId === "ranking_mode_potluck_items"
  ) {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "次ラウンドのモードを変更できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "revealed") {
      await interaction.reply({
        content: "モード選択はラウンド間の結果画面でのみ変更できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    if (interaction.customId === "ranking_mode_custom_items") {
      const modal = new ModalBuilder()
        .setCustomId("ranking_custom_items_modal")
        .setTitle("🏷️ 次ラウンドのカスタム項目を設定");

      const itemsInput = new TextInputBuilder()
        .setCustomId("ranking_custom_items_input")
        .setLabel("順位付けする項目（カンマ区切り・2〜10個）")
        .setPlaceholder("例: ラーメン, 寿司, カレー, 焼肉, ピザ")
        .setStyle(TextInputStyle.Paragraph)
        .setMaxLength(300)
        .setRequired(true);

      if (session.targetMode === "custom_items" && session.targets?.length) {
        itemsInput.setValue(session.targets.map((t) => t.name).join(", "));
      }

      const topicInput = new TextInputBuilder()
        .setCustomId("ranking_custom_topic_input")
        .setLabel("お題（任意・空欄ならAIが自動生成）")
        .setPlaceholder("例: 人生最後に1回だけ食べるならどれ？")
        .setStyle(TextInputStyle.Short)
        .setMaxLength(150)
        .setRequired(false);

      if (session.pendingCustomTopic) {
        topicInput.setValue(session.pendingCustomTopic);
      }

      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(itemsInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(topicInput),
      );
      await interaction.showModal(modal);
      return true;
    }

    const nextMode: RankingTargetMode =
      interaction.customId === "ranking_mode_members"
        ? "members"
        : interaction.customId === "ranking_mode_potluck_items"
          ? "potluck_items"
          : "ai_items";
    session.targetMode = nextMode;
    session.pendingCustomTopic = undefined;

    await interaction.update({
      components: buildResultButtons(session, false),
    });
    return true;
  }

  // 10.4 ラウンド間のルール切替（総合順位合わせ ⇔ 親のランキング当て）
  if (interaction.customId === "ranking_toggle_rule") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "ルールを変更できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "revealed") {
      await interaction.reply({
        content: "ルール切替はラウンド間の結果画面でのみ変更できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.ruleMode =
      session.ruleMode === "parent" ? "consensus" : "parent";
    await interaction.update({
      components: buildResultButtons(session, false),
    });
    return true;
  }

  // 10.5 次ラウンドからの途中参加 / 離脱（結果画面で受付）
  if (interaction.customId === "ranking_late_join") {
    if (session.phase !== "revealed") {
      await interaction.reply({
        content: "途中参加・離脱はラウンド間の結果画面でのみ変更できます。",
        flags: MessageFlags.Ephemeral,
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
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }
      session.members.set(userId, { userId, name: displayName });
      replyText = `🙋 **${displayName}** さんが次ラウンドから途中参加します！（現在の次ラウンド予定: **${session.members.size}人**）`;
    }

    await interaction.reply({ content: replyText, flags: MessageFlags.Ephemeral });
    if (session.boardMessage) {
      await session.boardMessage
        .edit({
          components: buildResultButtons(session, false),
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

      let nextTopic: string;
      if (session.targetMode === "potluck_items") {
        nextTopic = await generatePotluckRankingTopic(
          session.theme,
          session.previousTopics,
        );
        session.targets = [];
        session.round += 1;
        session.topic = nextTopic;
        session.previousTopics.push(nextTopic);
        session.drafts.clear();
        session.draftComments.clear();
        session.submissions.clear();
        session.phase = "lobby";

        if (session.boardMessage && "send" in session.boardMessage.channel) {
          const nextMsg = await session.boardMessage.channel.send({
            embeds: [buildRankingLobbyEmbed(session)],
            components: buildRankingLobbyButtons(session),
          });
          session.boardMessage = nextMsg;
        }
        return true;
      }

      if (session.targetMode === "ai_items") {
        const pack = await generateRankingItemsPack(
          session.theme,
          undefined,
          session.previousTopics,
        );
        nextTopic = pack.topic;
        session.targets = createRankingTargets(pack.items);
      } else if (session.targetMode === "custom_items" && session.targets) {
        nextTopic =
          session.pendingCustomTopic ??
          (await generateItemRankingTopic(
            session.targets.map((t) => t.name),
            session.theme,
            session.previousTopics,
          ));
        session.pendingCustomTopic = undefined;
      } else {
        session.targets = undefined;
        nextTopic = await generateRankingTopic(
          session.theme,
          session.previousTopics,
        );
      }
      session.round += 1;
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);
      session.drafts.clear();
      session.draftComments.clear();
      session.submissions.clear();
      session.phase = "voting";
      if (session.ruleMode === "parent") {
        pickNextParent(session);
      } else {
        session.parentId = undefined;
      }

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
        flags: MessageFlags.Ephemeral,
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
        flags: MessageFlags.Ephemeral,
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

    const eligible = sorted.filter((s) => s.totalSlots > 0);
    const titleLines: string[] = [];
    let masterId: string | undefined;
    let contrarianId: string | undefined;
    const sniperIds = new Set<string>();

    if (eligible.length > 0) {
      // 👑 世論マスター（総合一致率トップ）
      const byMatchRate = [...eligible].sort((a, b) => {
        const rateDiff =
          b.exactMatches / b.totalSlots - a.exactMatches / a.totalSlots;
        if (Math.abs(rateDiff) > 1e-9) return rateDiff;
        if (b.exactMatches !== a.exactMatches) {
          return b.exactMatches - a.exactMatches;
        }
        return a.totalRankDiff / a.totalSlots - b.totalRankDiff / b.totalSlots;
      });
      const master = byMatchRate[0];
      masterId = master.userId;
      const masterPct = Math.round(
        (master.exactMatches / master.totalSlots) * 100,
      );
      titleLines.push(
        `👑 **世論マスター**: **${master.name}**（一致率 ${masterPct}% / ${master.exactMatches}/${master.totalSlots}）`,
      );

      // 😈 孤高の逆張り王（総合順位から一番ズレていた人）
      const byContrarian = [...eligible].sort((a, b) => {
        const avgDiff =
          b.totalRankDiff / b.totalSlots - a.totalRankDiff / a.totalSlots;
        if (Math.abs(avgDiff) > 1e-9) return avgDiff;
        return a.exactMatches / a.totalSlots - b.exactMatches / b.totalSlots;
      });
      const contrarian = byContrarian[0];
      if (contrarian.totalRankDiff > 0) {
        contrarianId = contrarian.userId;
        const contrarianAvg = (
          contrarian.totalRankDiff / contrarian.totalSlots
        ).toFixed(2);
        const contrarianPct = Math.round(
          (contrarian.exactMatches / contrarian.totalSlots) * 100,
        );
        titleLines.push(
          `😈 **孤高の逆張り王**: **${contrarian.name}**（平均ズレ ${contrarianAvg}位 / 一致率 ${contrarianPct}%）`,
        );
      }

      // 🎯 完全一致スナイパー（パーフェクト回数最多）
      const maxPerfect = Math.max(...eligible.map((s) => s.perfectCount));
      if (maxPerfect > 0) {
        const sniperList = eligible.filter(
          (s) => s.perfectCount === maxPerfect,
        );
        for (const s of sniperList) {
          sniperIds.add(s.userId);
        }
        const snipers = sniperList.map((s) => `**${s.name}**`).join("・");
        titleLines.push(
          `🎯 **完全一致スナイパー**: ${snipers}（完全一致 ${maxPerfect}回！）`,
        );
      } else {
        titleLines.push(
          "🎯 **完全一致スナイパー**: 該当者なし（次回パーフェクトを狙おう！）",
        );
      }
    }

    if (sorted.length > 0) {
      const topScore = sorted[0].total;
      const scopeId = interaction.guildId ?? session.channelId;
      recordRankingGameResult(
        scopeId,
        sorted.map((s) => ({
          userId: s.userId,
          name: s.name,
          totalPoints: s.total,
          exactMatches: s.exactMatches,
          totalSlots: s.totalSlots,
          perfectCount: s.perfectCount,
          isWinner: topScore > 0 && s.total === topScore,
          gotMaster: s.userId === masterId,
          gotContrarian: s.userId === contrarianId,
          gotSniper: sniperIds.has(s.userId),
        })),
      );
    }

    const finalEmbed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle(
        `🏆 みんなでランキング 最終結果発表！（全 ${session.round} ラウンド）`,
      )
      .setDescription(
        lines.length > 0 ? lines.join("\n") : "スコア記録はありませんでした。",
      )
      .setFooter({
        text:
          sorted.length > 0
            ? "戦績を保存しました！ /ranking stats でサーバー歴代ランキングを確認できます"
            : "お疲れさまでした！また遊ぶには /ranking start",
      });

    if (titleLines.length > 0) {
      finalEmbed.addFields({
        name: "🏅 特別称号",
        value: titleLines.join("\n"),
      });
    }

    await interaction.followUp({ embeds: [finalEmbed] });
    return true;
  }

  return true;
}

export async function handleRankingModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (
    interaction.customId !== "ranking_comment_modal" &&
    interaction.customId !== "ranking_custom_items_modal" &&
    interaction.customId !== "ranking_add_item_modal"
  ) {
    return false;
  }
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);

  if (interaction.customId === "ranking_add_item_modal") {
    if (!session || session.phase !== "lobby" || session.targetMode !== "potluck_items") {
      await interaction.reply({
        content: "現在は持ち寄り項目の受付中ではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const raw = interaction.fields
      .getTextInputValue("ranking_add_item_input")
      .trim();
    const candidates = [
      ...new Set(
        raw
          .split(/[,、，\n]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      ),
    ];

    if (candidates.length === 0) {
      await interaction.reply({
        content: "項目を1つ以上入力してください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const targets = session.targets ?? [];
    const existingNames = new Set(targets.map((t) => t.name.toLowerCase()));
    const remainingSlots = MAX_PARTICIPANTS - targets.length;
    if (remainingSlots <= 0) {
      await interaction.reply({
        content: `持ち寄り項目はすでに上限（${MAX_PARTICIPANTS}個）に達しています！`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const displayName =
      interaction.user.displayName || interaction.user.username;
    const added: string[] = [];
    for (const name of candidates) {
      if (added.length >= remainingSlots) break;
      if (existingNames.has(name.toLowerCase())) continue;
      existingNames.add(name.toLowerCase());
      targets.push({
        id: `item_${Date.now()}_${targets.length}`,
        name,
        addedBy: displayName,
      });
      added.push(name);
    }

    if (added.length === 0) {
      await interaction.reply({
        content: "入力された項目はすでに登録されています！別の項目を追加してみてください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.targets = targets;
    // 項目を追加した人がまだ未参加で定員内なら自動参加
    if (
      !session.members.has(interaction.user.id) &&
      session.members.size < MAX_PARTICIPANTS
    ) {
      session.members.set(interaction.user.id, {
        userId: interaction.user.id,
        name: displayName,
      });
    }

    if (session.boardMessage) {
      await session.boardMessage
        .edit({
          embeds: [buildRankingLobbyEmbed(session)],
          components: buildRankingLobbyButtons(session),
        })
        .catch(() => {});
    }

    await interaction.reply({
      content: `🧺 持ち寄り項目を追加しました: **${added.join("**, **")}**（現在 ${targets.length}/${MAX_PARTICIPANTS}個）`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (interaction.customId === "ranking_custom_items_modal") {
    if (!session || session.phase !== "revealed") {
      await interaction.reply({
        content: "カスタム項目の設定はラウンド間の結果画面でのみ行えます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (interaction.user.id !== session.hostId) {
      await interaction.reply({
        content: "次ラウンドのモードを変更できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const itemsRaw = interaction.fields
      .getTextInputValue("ranking_custom_items_input")
      .trim();
    const customTopic = interaction.fields
      .getTextInputValue("ranking_custom_topic_input")
      .trim();

    const unique = [
      ...new Set(
        itemsRaw
          .split(/[,、，\n]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      ),
    ];

    if (unique.length < MIN_PARTICIPANTS || unique.length > MAX_PARTICIPANTS) {
      await interaction.reply({
        content: `項目は重複なしで **${MIN_PARTICIPANTS}〜${MAX_PARTICIPANTS} 個** 指定してください（例: \`ラーメン, 寿司, カレー, 焼肉, ピザ\`）。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.targetMode = "custom_items";
    session.targets = createRankingTargets(unique);
    session.pendingCustomTopic = customTopic || undefined;

    if (session.boardMessage) {
      await session.boardMessage
        .edit({ components: buildResultButtons(session, false) })
        .catch(() => {});
    }

    await interaction.reply({
      content: [
        `🏷️ 次ラウンドを **カスタム項目モード** に設定しました！（${unique.length}個）`,
        `> ${unique.join(" / ")}`,
        customTopic ? `📝 お題: **${customTopic}**` : "📝 お題: AI が自動生成します",
        "準備ができたら **「➡️ 次のラウンドへ！」** を押してください。",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (!session || session.phase !== "voting") {
    await interaction.reply({
      content: "すでに締切が終了しています！",
      flags: MessageFlags.Ephemeral,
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
      flags: MessageFlags.Ephemeral,
    });
  }

  return true;
}
