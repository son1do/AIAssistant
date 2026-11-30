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
  generateSynchroTopic,
  judgeSynchroAnswers,
  type SynchroSubmission,
} from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

export interface SynchroSession {
  channelId: string;
  hostId: string;
  theme?: string;
  round: number;
  successCount: number;
  topic: string;
  previousTopics: string[];
  phase: "collecting" | "revealed";
  entries: Map<string, SynchroSubmission>;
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

  return new EmbedBuilder()
    .setColor(0xa29bfe)
    .setTitle(
      `🔮 全員一致チャレンジ！（Round ${session.round} / シンクロ成功: ${session.successCount}回）`,
    )
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        `👥 回答済み（**${session.entries.size} 人**）`,
        names,
      ].join("\n"),
    )
    .setFooter({
      text: "みんなで答えを合わせよう！全員回答したら主催者が「せーのでオープン！」を押してください",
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

function buildSynchroResultButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("synchro_next")
      .setLabel("➡️ 次のお題へ！")
      .setStyle(ButtonStyle.Primary)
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
      ephemeral: true,
    });
    return true;
  }

  const userId = interaction.user.id;

  // 1. 回答入力モーダルを開く
  if (interaction.customId === "synchro_answer") {
    if (session.phase !== "collecting") {
      await interaction.reply({
        content: "このお題の受付は終了しています！",
        ephemeral: true,
      });
      return true;
    }

    const existing = session.entries.get(userId);
    const modal = new ModalBuilder()
      .setCustomId("synchro_modal")
      .setTitle("🔮 全員一致チャレンジ 回答入力");

    const input = new TextInputBuilder()
      .setCustomId("synchro_input")
      .setLabel(`お題「${session.topic.slice(0, 30)}」`)
      .setPlaceholder("みんなと一致しそうな答えを入力！")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(50)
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

  // 2. せーので一斉オープン！
  if (interaction.customId === "synchro_reveal") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "一斉オープンできるのは主催者のみです。",
        ephemeral: true,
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
        ephemeral: true,
      });
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      const list = [...session.entries.values()];
      const judged = await judgeSynchroAnswers(session.topic, list);

      if (judged.allMatched) {
        session.successCount += 1;
      }

      const maxGroupSize = judged.groups[0]?.members.length ?? 1;
      const syncRate = Math.round((maxGroupSize / list.length) * 100);

      const answerLines = list.map(
        (e) => `• **${e.author}**: 「${e.answer}」`,
      );
      const groupLines = judged.groups.map(
        (g) => `• **「${g.canonical}」**（${g.members.length}人）: ${g.members.join("、")}`,
      );

      const resultEmbed = new EmbedBuilder()
        .setColor(judged.allMatched ? 0x57f287 : 0xf1c40f)
        .setTitle(
          judged.allMatched
            ? `🎉 全員一致！！以心伝心大成功！（100%）`
            : `💥 不一致…！（最大一致率 ${syncRate}%）`,
        )
        .setDescription(
          `**【Round ${session.round} お題】** ${session.topic}\n（通算シンクロ成功: **${session.successCount} / ${session.round} 回**）`,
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
          text: "「➡️ 次のお題へ！」でそのまま次のラウンドを遊べます！",
        });

      session.phase = "revealed";
      await interaction.editReply({
        embeds: [resultEmbed],
        components: [buildSynchroResultButtons(false)],
      });
    } catch (error) {
      console.error("Gemini API error (/synchro reveal):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        ephemeral: true,
      });
    } finally {
      session.busy = false;
    }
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
        ephemeral: true,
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
        ephemeral: true,
      });
      return true;
    }
    cancelSynchroSession(session.channelId);
    const completedRounds =
      session.phase === "revealed" ? session.round : session.round - 1;
    await interaction.update({
      components: [],
    });
    await interaction.followUp(
      `🏁 全員一致チャレンジ終了！（全 **${completedRounds}** ラウンド中 **${session.successCount}** 回シンクロ成功！）お疲れさまでした！`,
    );
    return true;
  }

  return true;
}

export async function handleSynchroModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== "synchro_modal") return false;
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session || session.phase !== "collecting") {
    await interaction.reply({
      content: "このお題の回答受付は終了しています！",
      ephemeral: true,
    });
    return true;
  }

  const answer = interaction.fields.getTextInputValue("synchro_input").trim();
  if (!answer) {
    await interaction.reply({
      content: "回答を入力してください。",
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
      ? `✏️ 回答を **「${answer}」** に変更しました！`
      : `✏️ **「${answer}」** で回答を受け付けました！（オープンまで他の人には見えません）`,
    ephemeral: true,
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
