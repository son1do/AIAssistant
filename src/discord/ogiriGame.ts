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
import { judgeOgiriEntries, type OgiriSubmission } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

export interface OgiriSession {
  channelId: string;
  hostId: string;
  topic: string;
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
    .setTitle("🎤 AI 審査員の大喜利バトル！")
    .setDescription(
      [
        `### 【お題】\n**${session.topic}**`,
        "",
        `⏳ 締切: <t:${session.endUnix}:F>（<t:${session.endUnix}:R>）`,
        `👥 現在 **${session.entries.size} 人** が投稿済み`,
      ].join("\n"),
    )
    .setFooter({
      text: "下のボタンからボケを投稿してください（締切まで他の人には見えません・再投稿で上書きOK）、AIがボケを採点して講評します。",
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
      .setCustomId("ogiri_finish")
      .setLabel("📢 締切って審査する（主催者）")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );
}

export async function finishAndJudgeOgiri(
  session: OgiriSession,
): Promise<void> {
  if (session.judging) return;
  session.judging = true;

  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }
  sessions.delete(session.channelId);

  const list = [...session.entries.values()];
  if (list.length === 0) {
    if (session.boardMessage) {
      const emptyEmbed = new EmbedBuilder()
        .setColor(0x99aab5)
        .setTitle("🎤 大喜利バトル終了（投稿なし）")
        .setDescription(`**【お題】** ${session.topic}\n\n今回は投稿がありませんでした！`);
      await session.boardMessage
        .edit({ embeds: [emptyEmbed], components: [] })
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
    const judged = await judgeOgiriEntries(session.topic, list);
    const medals = ["🥇", "🥈", "🥉"];

    const resultEmbed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle(`🏆 大喜利 結果発表！（MVP: ${judged.mvpAuthor}）`)
      .setDescription(`**【お題】** ${session.topic}`);

    for (let i = 0; i < Math.min(judged.results.length, 20); i++) {
      const r = judged.results[i];
      const prefix = medals[i] ?? `${i + 1}位`;
      resultEmbed.addFields({
        name: `${prefix} ${r.author} — ${r.score}点`,
        value: `> 「${r.answer}」\n💬 ${r.tsukkomi}`,
      });
    }

    resultEmbed.addFields({
      name: "🎙️ 審査員の総評",
      value: judged.overallComment,
    });
    resultEmbed.setFooter({ text: "また遊ぶには /ogiri start" });

    if (session.boardMessage) {
      await session.boardMessage
        .edit({ components: [buildOgiriButtons(true)] })
        .catch(() => {});

      const channel = session.boardMessage.channel;
      if ("send" in channel) {
        await channel.send({ embeds: [resultEmbed] }).catch(() => {});
      } else {
        await session.boardMessage
          .edit({ embeds: [resultEmbed], components: [] })
          .catch(() => {});
      }
    }
  } catch (error) {
    console.error("Gemini API error (/ogiri judge):", error);
    if (session.boardMessage) {
      await session.boardMessage
        .edit({
          content: formatErrorMessage(error),
          embeds: [],
          components: [],
        })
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

  if (interaction.customId === "ogiri_submit") {
    const existing = session.entries.get(interaction.user.id);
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

  if (interaction.customId === "ogiri_finish") {
    if (interaction.user.id !== session.hostId) {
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

  return true;
}

export async function handleOgiriModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== "ogiri_modal") return false;
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session || session.judging) {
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
