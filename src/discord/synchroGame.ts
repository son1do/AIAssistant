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
  SYNCHRO_DIFFICULTY_LABELS,
  generateSynchroTopic,
  judgeSynchroAnswers,
  type SynchroDifficulty,
  type SynchroMode,
  type SynchroSubmission,
} from "../gemini.js";
import {
  recordSynchroGameResult,
  type SynchroPairRecord,
  type SynchroUserStats,
} from "../state.js";
import { formatErrorMessage } from "./stream.js";

export interface SynchroSession {
  channelId: string;
  guildId?: string;
  hostId: string;
  mode: SynchroMode;
  difficulty: SynchroDifficulty;
  theme?: string;
  goalCount?: number;
  round: number;
  successCount: number;
  currentStreak: number;
  bestStreak: number;
  topic: string;
  previousTopics: string[];
  phase: "collecting" | "revealed";
  entries: Map<string, SynchroSubmission>;
  playerStats: Map<string, SynchroUserStats>;
  pairStats: Map<string, SynchroPairRecord>;
  boardMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, SynchroSession>();

export function getSynchroSession(
  channelId: string,
): SynchroSession | undefined {
  return sessions.get(channelId);
}

export function startSynchroSession(session: SynchroSession): void {
  sessions.set(session.channelId, session);
}

export function cancelSynchroSession(
  channelId: string,
): SynchroSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

export function buildSynchroCollectEmbed(
  session: SynchroSession,
): EmbedBuilder {
  const names =
    session.entries.size > 0
      ? [...session.entries.values()].map((e) => `✅ ${e.author}`).join("　")
      : "まだ誰も回答していません";

  const isUnique = session.mode === "unique";
  const statusLines: string[] = [
    `🎚️ **難易度**: ${SYNCHRO_DIFFICULTY_LABELS[session.difficulty]}`,
  ];
  if (session.goalCount) {
    const filled = Math.min(session.successCount, session.goalCount);
    const remaining = Math.max(0, session.goalCount - session.successCount);
    const bar = "🟢".repeat(filled) + "⚪".repeat(remaining);
    statusLines.push(
      `🎯 **終われまテン目標**: ${bar}（${session.successCount}/${session.goalCount}回・あと **${remaining}回**！）`,
    );
  }
  if (session.currentStreak >= 2) {
    statusLines.push(`🔥 **${session.currentStreak} 連続クリア中！**`);
  }

  const titleSuffix = session.goalCount
    ? `Round ${session.round} / 目標 ${session.successCount}/${session.goalCount}回`
    : `Round ${session.round} / 成功: ${session.successCount}回`;

  return new EmbedBuilder()
    .setColor(isUnique ? 0xe67e22 : session.goalCount ? 0xe17055 : 0xa29bfe)
    .setTitle(
      isUnique
        ? `⚡ 全員バラバラチャレンジ！（${titleSuffix}）`
        : `🔮 全員一致チャレンジ！（${titleSuffix}）`,
    )
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        ...(isUnique
          ? ["_⚡ ルール: 誰とも答えが被らなければ成功！1組でも被ったらドボン💥_"]
          : []),
        ...(statusLines.length > 0 ? ["", ...statusLines] : []),
        "",
        `👥 回答済み（**${session.entries.size} 人**）`,
        names,
      ].join("\n"),
    )
    .setFooter({
      text: isUnique
        ? "他の人と答えが被らないように回答しよう！全員回答したら主催者が「せーのでオープン！」を押してください"
        : "みんなで答えを合わせよう！全員回答したら主催者が「せーのでオープン！」を押してください",
    });
}

export function buildSynchroCollectButtons(
  answerCount: number,
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("synchro_answer")
      .setLabel("✏️ 回答を送信する")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("synchro_reroll")
      .setLabel("🎲 お題を変える（主催者）")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("synchro_reveal")
      .setLabel("📢 せーので一斉オープン！（主催者）")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled || answerCount < 2),
    new ButtonBuilder()
      .setCustomId("synchro_end")
      .setLabel("🏁 終了")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

function buildSynchroFinalEmbed(
  session: SynchroSession,
  completedRounds: number,
  goalCleared: boolean,
): EmbedBuilder {
  const users = [...session.playerStats.values()];
  const pairs = [...session.pairStats.values()];
  const awardLines: string[] = [];

  // 💞 ベストシンクロコンビ
  const matchedPairs = pairs.filter((p) => p.matches > 0);
  if (matchedPairs.length > 0) {
    matchedPairs.sort((a, b) => {
      const rateDiff =
        b.matches / b.sharedRounds - a.matches / a.sharedRounds;
      if (Math.abs(rateDiff) > 1e-9) return rateDiff;
      return b.matches - a.matches;
    });
    const bestPair = matchedPairs[0];
    const pairPct = Math.round(
      (bestPair.matches / bestPair.sharedRounds) * 100,
    );
    awardLines.push(
      `💞 **ベストシンクロコンビ**: **${bestPair.nameA}** ＆ **${bestPair.nameB}**（シンクロ率 ${pairPct}% / ${bestPair.matches}/${bestPair.sharedRounds}回）`,
    );
  }

  // 👑 多数派マスター & 👽 孤高の異星人
  const activeUsers = users.filter((u) => u.rounds > 0);
  if (activeUsers.length > 0) {
    const byMajority = [...activeUsers].sort((a, b) => {
      const diff = b.matchScoreSum / b.rounds - a.matchScoreSum / a.rounds;
      if (Math.abs(diff) > 1e-9) return diff;
      if (b.majorityHits !== a.majorityHits) {
        return b.majorityHits - a.majorityHits;
      }
      return b.rounds - a.rounds;
    });
    const master = byMajority[0];
    const masterPct = Math.round(
      (master.matchScoreSum / master.rounds) * 100,
    );
    awardLines.push(
      `👑 **多数派マスター**: **${master.name}**（平均一致率 ${masterPct}%）`,
    );

    const byAlien = [...activeUsers].sort((a, b) => {
      const diff = a.matchScoreSum / a.rounds - b.matchScoreSum / b.rounds;
      if (Math.abs(diff) > 1e-9) return diff;
      return a.majorityHits - b.majorityHits;
    });
    const alien = byAlien[0];
    const alienPct = Math.round((alien.matchScoreSum / alien.rounds) * 100);
    if (alienPct < 100) {
      awardLines.push(
        `👽 **孤高の異星人**: **${alien.name}**（平均一致率 ${alienPct}%）`,
      );
    }
  }

  const successPct =
    completedRounds > 0
      ? Math.round((session.successCount / completedRounds) * 100)
      : 0;

  const finalEmbed = new EmbedBuilder()
    .setColor(goalCleared ? 0xf1c40f : 0xa29bfe)
    .setTitle(
      goalCleared && session.goalCount
        ? `🎊🎉 目標 ${session.goalCount}回 達成！終われまテン完全クリア！！ 🎉🎊`
        : `🔮 全員一致チャレンジ 最終リザルト！（全 ${completedRounds} ラウンド）`,
    )
    .setDescription(
      [
        ...(goalCleared && session.goalCount
          ? [
              `✨ **${completedRounds} ラウンド** で目標 **${session.goalCount}回一致** を見事クリアしました！おめでとうございます！！`,
              "",
            ]
          : []),
        `🎉 **全員一致成功**: **${session.successCount} / ${completedRounds} 回**（成功率 ${successPct}%）`,
        `🔥 **今回の最高連続シンクロ**: **${session.bestStreak} 連続**`,
      ].join("\n"),
    )
    .setFooter({
      text:
        completedRounds > 0
          ? "サーバー記録に保存しました！ /synchro stats で歴代記録を確認できます"
          : "お疲れさまでした！また遊ぶには /synchro start",
    });

  if (awardLines.length > 0) {
    finalEmbed.addFields({
      name: "🏅 相性＆特別表彰",
      value: awardLines.join("\n"),
    });
  }

  return finalEmbed;
}

function buildSynchroResultButtons(
  session: SynchroSession,
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("synchro_next")
      .setLabel("➡️ 次のお題へ！")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("synchro_custom_next")
      .setLabel("📝 次のお題を入力")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("synchro_toggle_mode")
      .setLabel(
        session.mode === "unique"
          ? "⚡ 次: 全員バラバラ"
          : "🔮 次: 全員一致",
      )
      .setStyle(
        session.mode === "unique" ? ButtonStyle.Success : ButtonStyle.Secondary,
      )
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("synchro_end")
      .setLabel("🏁 ゲーム終了")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

export async function handleSynchroButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("synchro_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "この全員一致チャレンジはすでに終了しています（`/synchro start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;

  // 1. 回答入力モーダルを開く
  if (interaction.customId === "synchro_answer") {
    if (session.phase !== "collecting") {
      await interaction.reply({
        content: "このお題の受付は終了しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const existing = session.entries.get(userId);
    const modal = new ModalBuilder()
      .setCustomId("synchro_modal")
      .setTitle(
        session.mode === "unique"
          ? "⚡ 全員バラバラチャレンジ 回答入力"
          : "🔮 全員一致チャレンジ 回答入力",
      );

    const input = new TextInputBuilder()
      .setCustomId("synchro_input")
      .setLabel(`お題「${session.topic.slice(0, 30)}」`)
      .setPlaceholder(
        session.mode === "unique"
          ? "他の人と被らなさそうな答えを入力！"
          : "みんなと一致しそうな答えを入力！",
      )
      .setStyle(TextInputStyle.Short)
      .setMaxLength(50)
      .setRequired(true);

    if (existing) {
      input.setValue(existing.answer);
    }

    const reasonInput = new TextInputBuilder()
      .setCustomId("synchro_reason")
      .setLabel("ひとこと理由・言い訳（任意）")
      .setPlaceholder("例: いや、普通これでしょ！")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(80)
      .setRequired(false);

    if (existing?.reason) {
      reasonInput.setValue(existing.reason);
    }

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
      new ActionRowBuilder<TextInputBuilder>().addComponents(reasonInput),
    );
    await interaction.showModal(modal);
    return true;
  }

  // 1.5 お題リロール（主催者のみ）
  if (interaction.customId === "synchro_reroll") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "お題を変更できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "collecting" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      const nextTopic = await generateSynchroTopic(
        session.theme,
        session.previousTopics,
        session.mode,
        session.difficulty,
      );
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);
      session.entries.clear();

      await interaction.editReply({
        embeds: [buildSynchroCollectEmbed(session)],
        components: [buildSynchroCollectButtons(0, false)],
      });
    } catch (error) {
      console.error("Gemini API error (/synchro reroll):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  // 2. せーので一斉オープン！
  if (interaction.customId === "synchro_reveal") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "一斉オープンできるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "collecting" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }
    if (session.entries.size < 2) {
      await interaction.reply({
        content: "オープンするには最低 2 人の回答が必要です。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      const list = [...session.entries.values()];
      const judged = await judgeSynchroAnswers(
        session.topic,
        list,
        session.mode,
      );
      const isUniqueMode = session.mode === "unique";
      const succeeded = isUniqueMode ? judged.allUnique : judged.allMatched;

      if (succeeded) {
        session.successCount += 1;
        session.currentStreak += 1;
        session.bestStreak = Math.max(session.bestStreak, session.currentStreak);
      } else {
        session.currentStreak = 0;
      }

      const maxGroupSize = judged.groups[0]?.members.length ?? 1;
      const syncRate = Math.round((maxGroupSize / list.length) * 100);
      const collisionGroups = judged.groups.filter((g) => g.members.length >= 2);

      // 各プレイヤーの所属グループ番号を特定し、相性＆多数派スコアを集計
      const groupIndexByUser = new Map<string, number>();
      const groupSizeByUser = new Map<string, number>();
      for (const entry of list) {
        const gIdx = judged.groups.findIndex((g) =>
          g.members.includes(entry.author),
        );
        if (gIdx !== -1) {
          groupIndexByUser.set(entry.userId, gIdx);
          groupSizeByUser.set(entry.userId, judged.groups[gIdx].members.length);
        } else {
          groupIndexByUser.set(entry.userId, -1);
          groupSizeByUser.set(entry.userId, 1);
        }
      }

      const possiblePeers = Math.max(1, list.length - 1);
      for (const entry of list) {
        const gSize = groupSizeByUser.get(entry.userId) ?? 1;
        const roundRatio = Math.max(0, gSize - 1) / possiblePeers;
        const isMajority = gSize === maxGroupSize && maxGroupSize >= 2;
        const prev = session.playerStats.get(entry.userId);
        session.playerStats.set(entry.userId, {
          userId: entry.userId,
          name: entry.author,
          rounds: (prev?.rounds ?? 0) + 1,
          matchScoreSum: (prev?.matchScoreSum ?? 0) + roundRatio,
          majorityHits: (prev?.majorityHits ?? 0) + (isMajority ? 1 : 0),
        });
      }

      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          const [first, second] = a.userId < b.userId ? [a, b] : [b, a];
          const key = `${first.userId}:${second.userId}`;
          const gA = groupIndexByUser.get(first.userId) ?? -1;
          const gB = groupIndexByUser.get(second.userId) ?? -2;
          const matched = gA !== -1 && gA === gB;
          const prev = session.pairStats.get(key);
          session.pairStats.set(key, {
            key,
            nameA: first.author,
            nameB: second.author,
            sharedRounds: (prev?.sharedRounds ?? 0) + 1,
            matches: (prev?.matches ?? 0) + (matched ? 1 : 0),
          });
        }
      }

      const streakNote =
        session.currentStreak >= 2
          ? `　🔥 **${session.currentStreak}連続シンクロ中！**`
          : "";
      const goalCleared = Boolean(
        session.goalCount && session.successCount >= session.goalCount,
      );
      const goalNote = session.goalCount
        ? goalCleared
          ? `\n🎊 **目標 ${session.goalCount}回 達成！！終われまテン完全クリア！！**`
          : `\n🎯 目標まであと **${session.goalCount - session.successCount} 回**（${session.successCount}/${session.goalCount}）`
        : "";

      const answerLines = list.map(
        (e) =>
          `• **${e.author}**: 「${e.answer}」${e.reason ? `（💬 ${e.reason}）` : ""}`,
      );
      const groupLines = judged.groups.map(
        (g) => `• **「${g.canonical}」**（${g.members.length}人）: ${g.members.join("、")}`,
      );

      const resultTitle = isUniqueMode
        ? succeeded
          ? "⚡ 全員バラバラ達成！！被りゼロで完全回避！"
          : `💥 被り発生でドボン…！（${collisionGroups.length}組が衝突）`
        : succeeded
          ? "🎉 全員一致！！以心伝心大成功！（100%）"
          : `💥 不一致…！（最大一致率 ${syncRate}%）`;

      const resultEmbed = new EmbedBuilder()
        .setColor(succeeded ? 0x57f287 : isUniqueMode ? 0xe74c3c : 0xf1c40f)
        .setTitle(resultTitle)
        .setDescription(
          `**【Round ${session.round} お題】** ${session.topic}\n（通算クリア: **${session.successCount} / ${session.round} 回**${streakNote}）${goalNote}`,
        )
        .addFields(
          {
            name: "📋 みんなの回答（せーの！）",
            value: answerLines.join("\n").slice(0, 1020),
          },
          {
            name: "📊 グループ集計（表記揺れ統一）",
            value: groupLines.join("\n").slice(0, 1020),
          },
          {
            name: "🎙️ AI のツッコミ",
            value: judged.comment,
          },
        )
        .setFooter({
          text: goalCleared
            ? "目標達成おめでとうございます！最終リザルトを発表します！"
            : "「➡️ 次のお題へ！」で続行できます（ボタンで 全員一致 ⇔ 全員バラバラ 切替OK）",
        });

      session.phase = "revealed";
      await interaction.editReply({
        embeds: [resultEmbed],
        components: goalCleared ? [] : [buildSynchroResultButtons(session, false)],
      });

      if (goalCleared) {
        cancelSynchroSession(session.channelId);
        recordSynchroGameResult(
          interaction.guildId ?? session.guildId ?? session.channelId,
          {
            completedRounds: session.round,
            successCount: session.successCount,
            bestStreak: session.bestStreak,
            users: [...session.playerStats.values()],
            pairs: [...session.pairStats.values()],
          },
        );
        const clearEmbed = buildSynchroFinalEmbed(session, session.round, true);
        await interaction.followUp({ embeds: [clearEmbed] });
      }
    } catch (error) {
      console.error("Gemini API error (/synchro reveal):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  // 2.5 ラウンド間のモード切替（全員一致 ⇔ 全員バラバラ）
  if (interaction.customId === "synchro_toggle_mode") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "モードを切り替えられるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "revealed" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }

    session.mode = session.mode === "unique" ? "match" : "unique";
    await interaction.update({
      components: [buildSynchroResultButtons(session, false)],
    });
    return true;
  }

  // 2.6 次のお題を自分で入力するモーダルを開く
  if (interaction.customId === "synchro_custom_next") {
    if (session.phase !== "revealed" || session.busy) {
      await interaction.reply({
        content: "現在は次のお題を入力できるタイミングではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const modal = new ModalBuilder()
      .setCustomId("synchro_custom_topic_modal")
      .setTitle("📝 次のお題を入力");

    const topicInput = new TextInputBuilder()
      .setCustomId("synchro_custom_topic_input")
      .setLabel("次ラウンドのお題（例: 〇〇といえば？）")
      .setPlaceholder("例: このサーバーで一番朝に弱そうな人といえば？")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(100)
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(topicInput),
    );
    await interaction.showModal(modal);
    return true;
  }

  // 3. 次のお題へ！
  if (interaction.customId === "synchro_next") {
    if (session.phase !== "revealed" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      // 前の結果カードのボタンだけ無効化
      if (session.boardMessage) {
        await session.boardMessage
          .edit({ components: [] })
          .catch(() => {});
      }

      const nextTopic = await generateSynchroTopic(
        session.theme,
        session.previousTopics,
        session.mode,
        session.difficulty,
      );
      session.round += 1;
      session.topic = nextTopic;
      session.previousTopics.push(nextTopic);
      session.entries.clear();
      session.phase = "collecting";

      if (session.boardMessage && "send" in session.boardMessage.channel) {
        const nextMsg = await session.boardMessage.channel.send({
          embeds: [buildSynchroCollectEmbed(session)],
          components: [buildSynchroCollectButtons(0, false)],
        });
        session.boardMessage = nextMsg;
      }
    } catch (error) {
      console.error("Gemini API error (/synchro next):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  // 4. 終了
  if (interaction.customId === "synchro_end") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "終了できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    cancelSynchroSession(session.channelId);
    const completedRounds =
      session.phase === "revealed" ? session.round : session.round - 1;
    await interaction.update({
      components: [],
    });

    const users = [...session.playerStats.values()];
    const pairs = [...session.pairStats.values()];

    if (completedRounds > 0) {
      recordSynchroGameResult(
        interaction.guildId ?? session.guildId ?? session.channelId,
        {
          completedRounds,
          successCount: session.successCount,
          bestStreak: session.bestStreak,
          users,
          pairs,
        },
      );
    }

    const finalEmbed = buildSynchroFinalEmbed(session, completedRounds, false);
    await interaction.followUp({ embeds: [finalEmbed] });
    return true;
  }

  return true;
}

export async function handleSynchroModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (
    interaction.customId !== "synchro_modal" &&
    interaction.customId !== "synchro_custom_topic_modal"
  ) {
    return false;
  }
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);

  if (interaction.customId === "synchro_custom_topic_modal") {
    if (!session || session.phase !== "revealed" || session.busy) {
      await interaction.reply({
        content: "現在は次のお題を設定できるタイミングではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const customTopic = interaction.fields
      .getTextInputValue("synchro_custom_topic_input")
      .trim();
    if (!customTopic) {
      await interaction.reply({
        content: "お題を入力してください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.busy = true;
    try {
      if (session.boardMessage) {
        await session.boardMessage.edit({ components: [] }).catch(() => {});
      }

      session.round += 1;
      session.topic = customTopic;
      session.previousTopics.push(customTopic);
      session.entries.clear();
      session.phase = "collecting";

      if (session.boardMessage && "send" in session.boardMessage.channel) {
        const nextMsg = await session.boardMessage.channel.send({
          embeds: [buildSynchroCollectEmbed(session)],
          components: [buildSynchroCollectButtons(0, false)],
        });
        session.boardMessage = nextMsg;
      }

      await interaction.reply({
        content: `📝 お題 **「${customTopic}」** で Round ${session.round} を開始しました！`,
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  if (!session || session.phase !== "collecting") {
    await interaction.reply({
      content: "このお題の回答受付は終了しています！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const answer = interaction.fields.getTextInputValue("synchro_input").trim();
  const reason =
    interaction.fields.getTextInputValue("synchro_reason").trim() || undefined;
  if (!answer) {
    await interaction.reply({
      content: "回答を入力してください。",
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
    reason,
  });

  const reasonSuffix = reason ? `\n💬 理由: 「${reason}」` : "";
  await interaction.reply({
    content: isUpdate
      ? `✏️ 回答を **「${answer}」** に変更しました！${reasonSuffix}`
      : `✏️ **「${answer}」** で回答を受け付けました！（オープンまで他の人には見えません）${reasonSuffix}`,
    flags: MessageFlags.Ephemeral,
  });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [buildSynchroCollectEmbed(session)],
        components: [buildSynchroCollectButtons(session.entries.size, false)],
      })
      .catch(() => {});
  }

  return true;
}
