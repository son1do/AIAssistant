import crypto from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
} from "discord.js";
import type { DebateContent, DebateStyle } from "../gemini.js";

export type DebateVoteSide = "a" | "b";

export interface DebateSession {
  id: string;
  creatorId: string;
  style: DebateStyle;
  content: DebateContent;
  votes: Map<string, DebateVoteSide>;
  closed: boolean;
  createdAt: number;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 100;
const debateSessions = new Map<string, DebateSession>();

const STYLE_LABELS: Record<DebateStyle, string> = {
  heated: "🔥 白熱ガチ討論",
  serious: "🧠 論理的ディベート",
  funny: "😂 ボケ＆ツッコミ系",
  kansai: "🐙 関西弁バトル",
};

function pruneExpiredSessions(now = Date.now()): void {
  for (const [id, session] of debateSessions) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      debateSessions.delete(id);
    }
  }
  while (debateSessions.size > MAX_SESSIONS) {
    const oldest = debateSessions.keys().next().value;
    if (!oldest) break;
    debateSessions.delete(oldest);
  }
}

export function createDebateSession(
  creatorId: string,
  style: DebateStyle,
  content: DebateContent,
): DebateSession {
  pruneExpiredSessions();
  const id = crypto.randomBytes(4).toString("hex");
  const session: DebateSession = {
    id,
    creatorId,
    style,
    content,
    votes: new Map(),
    closed: false,
    createdAt: Date.now(),
  };
  debateSessions.set(id, session);
  return session;
}

export function getDebateVoteTally(session: DebateSession): {
  votesA: number;
  votesB: number;
  total: number;
  pctA: number;
  pctB: number;
} {
  let votesA = 0;
  let votesB = 0;
  for (const side of session.votes.values()) {
    if (side === "a") votesA += 1;
    else votesB += 1;
  }
  const total = votesA + votesB;
  const pctA = total > 0 ? Math.round((votesA / total) * 100) : 50;
  const pctB = total > 0 ? 100 - pctA : 50;
  return { votesA, votesB, total, pctA, pctB };
}

export function formatVoteBar(session: DebateSession): string {
  const { votesA, votesB, total, pctA, pctB } = getDebateVoteTally(session);
  const { sideAName, sideBName } = session.content;
  if (total === 0) {
    return `🔴 **${sideAName}**: 0票　｜　🔵 **${sideBName}**: 0票\n\`░░░░░░░░░░\`（まだ投票はありません）`;
  }
  const blocksA = Math.round((votesA / total) * 10);
  const blocksB = 10 - blocksA;
  const bar = `${"🟥".repeat(blocksA)}${"🟦".repeat(blocksB)}`;
  return [
    `🔴 **${sideAName}**: **${votesA}票 (${pctA}%)**　vs　🔵 **${sideBName}**: **${votesB}票 (${pctB}%)**`,
    `${bar}（計 ${total} 票）`,
  ].join("\n");
}

export function buildDebateEmbed(session: DebateSession): EmbedBuilder {
  const c = session.content;
  const { votesA, votesB, total } = getDebateVoteTally(session);

  let color = 0x5865f2;
  let resultBanner = "";
  if (session.closed) {
    if (votesA > votesB) {
      color = 0xe53935;
      resultBanner = `\n\n🏆 **勝者: 🔴 ${c.sideAName}！**（${votesA} 対 ${votesB}）`;
    } else if (votesB > votesA) {
      color = 0x1e88e5;
      resultBanner = `\n\n🏆 **勝者: 🔵 ${c.sideBName}！**（${votesB} 対 ${votesA}）`;
    } else {
      color = 0xfbbc04;
      resultBanner =
        total === 0
          ? "\n\n🤝 **投票なしで終了しました**"
          : `\n\n🤝 **引き分け！**（${votesA} 対 ${votesB}）`;
    }
  }

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`⚔️ AI 討論バトル：${c.topic.slice(0, 200)}`)
    .setDescription(
      `🔴 **${c.sideAName}**　vs　🔵 **${c.sideBName}**（${STYLE_LABELS[session.style]}）${resultBanner}`,
    )
    .addFields(
      {
        name: `📣 【立論】🔴 ${c.sideAName}`,
        value: c.openingA.slice(0, 1020),
        inline: true,
      },
      {
        name: `📣 【立論】🔵 ${c.sideBName}`,
        value: c.openingB.slice(0, 1020),
        inline: true,
      },
      { name: "\u200b", value: "\u200b", inline: true },
      {
        name: `⚡ 【反論】🔴 ${c.sideAName}`,
        value: c.rebuttalA.slice(0, 1020),
        inline: true,
      },
      {
        name: `⚡ 【反論】🔵 ${c.sideBName}`,
        value: c.rebuttalB.slice(0, 1020),
        inline: true,
      },
      { name: "\u200b", value: "\u200b", inline: true },
      {
        name: `🔥 【最終主張】🔴 ${c.sideAName}`,
        value: c.closingA.slice(0, 1020),
        inline: true,
      },
      {
        name: `🔥 【最終主張】🔵 ${c.sideBName}`,
        value: c.closingB.slice(0, 1020),
        inline: true,
      },
      { name: "\u200b", value: "\u200b", inline: true },
      {
        name: session.closed ? "🏁 最終投票結果" : "🗳️ リアルタイム勝敗投票",
        value: `${formatVoteBar(session)}\n_${c.moderatorNote}_`,
      },
    )
    .setFooter({
      text: session.closed
        ? "この討論バトルの投票は終了しました"
        : "ボタンで投票（押し直しで変更可）｜開始者または管理者が締切可能",
    })
    .setTimestamp();
}

export function buildDebateComponents(
  session: DebateSession,
): ActionRowBuilder<ButtonBuilder>[] {
  const labelA = `${session.content.sideAName} に投票`.slice(0, 80);
  const labelB = `${session.content.sideBName} に投票`.slice(0, 80);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`debate_vote_a_${session.id}`)
      .setLabel(labelA)
      .setEmoji("🔴")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(session.closed),
    new ButtonBuilder()
      .setCustomId(`debate_vote_b_${session.id}`)
      .setLabel(labelB)
      .setEmoji("🔵")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(session.closed),
    new ButtonBuilder()
      .setCustomId(`debate_close_${session.id}`)
      .setLabel("投票締切")
      .setEmoji("🏁")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(session.closed),
  );

  return [row];
}

export async function handleDebateButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("debate_")) return false;

  const voteMatch = /^debate_vote_(a|b)_([a-f0-9]+)$/.exec(
    interaction.customId,
  );
  if (voteMatch) {
    const side = voteMatch[1] as DebateVoteSide;
    const sessionId = voteMatch[2];
    const session = debateSessions.get(sessionId);
    if (!session) {
      await interaction.reply({
        content: "この討論バトルは終了したか、期限切れです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.closed) {
      await interaction.reply({
        content: "この討論バトルの投票はすでに締め切られています。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.votes.set(interaction.user.id, side);
    await interaction.update({
      embeds: [buildDebateEmbed(session)],
      components: buildDebateComponents(session),
    });
    return true;
  }

  const closeMatch = /^debate_close_([a-f0-9]+)$/.exec(interaction.customId);
  if (closeMatch) {
    const sessionId = closeMatch[1];
    const session = debateSessions.get(sessionId);
    if (!session) {
      await interaction.reply({
        content: "この討論バトルはすでに終了しています。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const canClose =
      interaction.user.id === session.creatorId ||
      Boolean(
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages),
      );
    if (!canClose) {
      await interaction.reply({
        content: "投票の締め切りは討論の開始者または管理者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.closed = true;
    await interaction.update({
      embeds: [buildDebateEmbed(session)],
      components: buildDebateComponents(session),
    });
    return true;
  }

  return false;
}
