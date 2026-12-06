import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import { generateAkinatorSecret, judgeAkinatorQuestion } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 10;

export interface InsiderPlayer {
  userId: string;
  name: string;
}

export interface InsiderSession {
  channelId: string;
  hostId: string;
  category: string;
  minutes: number;
  phase: "lobby" | "questioning" | "voting";
  players: Map<string, InsiderPlayer>;
  insiderId?: string;
  secretAnswer?: string;
  startedAt?: number;
  endUnix?: number;
  questionCount: number;
  solverName?: string;
  votes: Map<string, string>; // voterId -> targetId
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, InsiderSession>();

export function getInsiderSession(
  channelId: string,
): InsiderSession | undefined {
  return sessions.get(channelId);
}

export function startInsiderSession(session: InsiderSession): void {
  sessions.set(session.channelId, session);
}

export function cancelInsiderSession(
  channelId: string,
): InsiderSession | undefined {
  const session = sessions.get(channelId);
  if (session?.timer) {
    clearTimeout(session.timer);
  }
  sessions.delete(channelId);
  return session;
}

export function buildInsiderLobbyEmbed(session: InsiderSession): EmbedBuilder {
  const list =
    session.players.size > 0
      ? [...session.players.values()].map((p) => `• **${p.name}**`).join("\n")
      : "まだ参加者はいません";

  return new EmbedBuilder()
    .setColor(0x2d3436)
    .setTitle(
      `🕵️ インサイダーゲーム 参加者募集中！（ジャンル: ${session.category}）`,
    )
    .setDescription(
      [
        `質問フェーズ制限時間: **${session.minutes} 分** / 参加者: **${session.players.size} 人**（${MIN_PLAYERS}〜${MAX_PLAYERS}人）`,
        "",
        "**参加者一覧**",
        list,
      ].join("\n"),
    )
    .setFooter({
      text: "AI がマスター役を務めます！集まったら主催者が「ゲーム開始」を押してください",
    });
}

export function buildInsiderLobbyButtons(
  playerCount: number,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ins_join")
      .setLabel("🙋 参加 / キャンセル")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ins_begin")
      .setLabel(`▶️ ゲーム開始！（${MIN_PLAYERS}人〜）`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(playerCount < MIN_PLAYERS),
    new ButtonBuilder()
      .setCustomId("ins_cancel")
      .setLabel("❌ 中止")
      .setStyle(ButtonStyle.Danger),
  );
}

function buildQuestioningEmbed(session: InsiderSession): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🕵️ 質問フェーズ開始！（ジャンル: ${session.category}）`)
    .setDescription(
      [
        `⏳ 制限時間: <t:${session.endUnix}:R>`,
        "",
        "1. まず **「🤫 自分の役職を見る」** ボタンで役職を確認してください（**インサイダー 1 人だけ**に正解のお題が表示されます）",
        "2. このスレッドにそのまま「生き物ですか？」「食べられますか？」と質問を書き込んでお題を当てましょう！（雑談スキップは先頭に `//`）",
        "3. 時間内に正解できなければ **全員敗北** です！",
      ].join("\n"),
    );
}

function buildQuestioningButtons(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ins_check_role")
      .setLabel("🤫 自分の役職を見る（秘密）")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ins_giveup")
      .setLabel("🏳️ ギブアップ（主催者）")
      .setStyle(ButtonStyle.Secondary),
  );
}

function buildVotingEmbed(
  session: InsiderSession,
  elapsedSec: number,
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xe67e22)
    .setTitle("🗳️ お題クリア！インサイダーを探せ！")
    .setDescription(
      [
        `🎉 **${session.solverName}** さんが **「${session.secretAnswer}」** を当てました！（${elapsedSec}秒 / 質問 ${session.questionCount}回）`,
        "",
        "さあ、誰が正解を知っていて裏で誘導していた **インサイダー** でしょうか？",
        `🗳️ 投票済み: **${session.votes.size} / ${session.players.size} 人**`,
      ].join("\n"),
    )
    .setFooter({
      text: "インサイダーだと思う人のボタンを押してください（秘密投票・変更OK）",
    });
}

function buildVotingComponents(
  session: InsiderSession,
): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const players = [...session.players.values()];

  for (let i = 0; i < players.length; i += 5) {
    const slice = players.slice(i, i + 5);
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        slice.map((p) =>
          new ButtonBuilder()
            .setCustomId(`ins_vote_${p.userId}`)
            .setLabel(p.name.slice(0, 80))
            .setStyle(ButtonStyle.Primary),
        ),
      ),
    );
  }

  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("ins_reveal")
        .setLabel("📢 結果発表！（主催者）")
        .setStyle(ButtonStyle.Success),
    ),
  );

  return rows;
}

async function handleTimeoutLose(session: InsiderSession): Promise<void> {
  if (session.phase !== "questioning") return;
  sessions.delete(session.channelId);

  const insiderName = session.insiderId
    ? (session.players.get(session.insiderId)?.name ?? "不明")
    : "不明";

  const loseEmbed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle("💀 時間切れ！全員敗北…")
    .setDescription(
      [
        "制限時間内にお題を当てられませんでした！",
        "",
        `🔑 **正解のお題**: **「${session.secretAnswer}」**`,
        `🕵️ **インサイダー**: **${insiderName}**`,
      ].join("\n"),
    )
    .setFooter({ text: "また遊ぶには /insider start" });

  if (session.boardMessage && "send" in session.boardMessage.channel) {
    await session.boardMessage.channel
      .send({ embeds: [loseEmbed] })
      .catch(() => {});
  }
}

async function revealInsiderResults(session: InsiderSession): Promise<void> {
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }
  sessions.delete(session.channelId);

  const tally = new Map<string, number>();
  for (const p of session.players.values()) {
    tally.set(p.userId, 0);
  }
  for (const targetId of session.votes.values()) {
    tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
  }

  let maxVotes = 0;
  for (const c of tally.values()) {
    if (c > maxVotes) maxVotes = c;
  }

  const topVotedIds = [...tally.entries()]
    .filter(([, c]) => c === maxVotes && maxVotes > 0)
    .map(([id]) => id);

  const caughtInsider =
    session.insiderId !== undefined && topVotedIds.includes(session.insiderId);
  const insiderName = session.insiderId
    ? (session.players.get(session.insiderId)?.name ?? "不明")
    : "不明";

  const breakdown = [...tally.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, count]) => {
      const name = session.players.get(id)?.name ?? id;
      const mark = id === session.insiderId ? " 🕵️" : "";
      return `• ${name}${mark}: **${count}票**`;
    })
    .join("\n");

  const resultEmbed = new EmbedBuilder()
    .setColor(caughtInsider ? 0x57f287 : 0xed4245)
    .setTitle(
      caughtInsider
        ? "🎉 庶民チームの勝利！インサイダーを見抜きました！"
        : "🕵️ インサイダーの勝利！見事に紛れ込みました！",
    )
    .addFields(
      {
        name: "🕵️ インサイダーの正体",
        value: `**${insiderName}**`,
        inline: true,
      },
      {
        name: "🔑 お題",
        value: `**${session.secretAnswer}**（正解者: ${session.solverName ?? "なし"}）`,
        inline: true,
      },
      {
        name: "📊 投票結果",
        value: breakdown || "なし",
      },
    )
    .setFooter({ text: "また遊ぶには /insider start" });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({ embeds: [resultEmbed], components: [] })
      .catch(() => {});
  }
}

const VERDICT_EMOJI: Record<string, string> = {
  "はい": "⭕",
  "いいえ": "❌",
  "部分的にそう": "🔺",
  "どちらとも言えない": "🤔",
  "正解！": "🎉",
};

export async function handleInsiderMessage(message: Message): Promise<boolean> {
  const session = sessions.get(message.channelId);
  if (!session || session.phase !== "questioning") return false;

  const text = message.content.trim();
  if (!text || text.startsWith("//")) return true;

  if (!session.players.has(message.author.id)) return true;

  if (session.busy) {
    await message.react("⏳").catch(() => {});
    return true;
  }

  session.busy = true;
  if ("sendTyping" in message.channel) {
    await message.channel.sendTyping().catch(() => {});
  }

  try {
    const result = await judgeAkinatorQuestion(
      session.secretAnswer!,
      session.category,
      text,
    );
    session.questionCount += 1;

    if (result.solved) {
      if (session.timer) {
        clearTimeout(session.timer);
        session.timer = undefined;
      }

      const elapsedSec = session.startedAt
        ? Math.round((Date.now() - session.startedAt) / 1000)
        : 0;
      session.solverName =
        session.players.get(message.author.id)?.name ||
        message.author.displayName ||
        message.author.username;
      session.phase = "voting";

      const voteMsg = await message.reply({
        embeds: [buildVotingEmbed(session, elapsedSec)],
        components: buildVotingComponents(session),
      });
      session.boardMessage = voteMsg;
      return true;
    }

    const emoji = VERDICT_EMOJI[result.verdict] ?? "💬";
    await message.reply({
      content: `${emoji} **${result.verdict}**${result.comment ? ` — ${result.comment}` : ""}`,
      allowedMentions: { repliedUser: false },
    });
  } catch (error) {
    console.error("Gemini API error (/insider question):", error);
    await message.reply({
      content: formatErrorMessage(error),
      allowedMentions: { repliedUser: false },
    });
  } finally {
    session.busy = false;
  }

  return true;
}

export async function handleInsiderButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("ins_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このインサイダーゲームはすでに終了しています（`/insider start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;
  const displayName = interaction.user.displayName || interaction.user.username;

  if (interaction.customId === "ins_join") {
    if (session.phase !== "lobby") {
      await interaction.reply({
        content: "すでにゲームが始まっています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    if (session.players.has(userId)) {
      session.players.delete(userId);
    } else {
      if (session.players.size >= MAX_PLAYERS) {
        await interaction.reply({
          content: `定員（${MAX_PLAYERS}人）に達しています。`,
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }
      session.players.set(userId, { userId, name: displayName });
    }

    await interaction.update({
      embeds: [buildInsiderLobbyEmbed(session)],
      components: [buildInsiderLobbyButtons(session.players.size)],
    });
    return true;
  }

  if (interaction.customId === "ins_cancel") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "中止できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    cancelInsiderSession(session.channelId);
    await interaction.update({
      content: "🛑 インサイダーゲームを中止しました。",
      embeds: [],
      components: [],
    });
    return true;
  }

  if (interaction.customId === "ins_begin") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "開始できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "lobby" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }
    if (session.players.size < MIN_PLAYERS) {
      await interaction.reply({
        content: `開始するには最低 ${MIN_PLAYERS} 人の参加者が必要です。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      const secret = await generateAkinatorSecret(session.category);
      const ids = [...session.players.keys()];
      session.insiderId = ids[Math.floor(Math.random() * ids.length)];
      session.secretAnswer = secret.answer;
      session.phase = "questioning";
      session.startedAt = Date.now();
      session.endUnix = Math.floor(
        (session.startedAt + session.minutes * 60 * 1000) / 1000,
      );

      session.timer = setTimeout(() => {
        void handleTimeoutLose(session);
      }, session.minutes * 60 * 1000);

      await interaction.editReply({
        embeds: [buildQuestioningEmbed(session)],
        components: [buildQuestioningButtons()],
      });
    } catch (error) {
      console.error("Gemini API error (/insider begin):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  if (interaction.customId === "ins_check_role") {
    if (!session.players.has(userId)) {
      await interaction.reply({
        content: "この回の参加者ではないため確認できません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (userId === session.insiderId) {
      await interaction.reply({
        content: `🕵️ あなたは **インサイダー** です！\n🔑 正解のお題: **「${session.secretAnswer}」**\n\n時間内にみんなが正解できるよう、怪しまれずに質問で誘導してください！`,
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content:
          "👤 あなたは **庶民** です！\nAI に「はい/いいえ」で答えられる質問をして、制限時間内にお題を当ててください！（そして怪しい動きをするインサイダーを見抜こう！）",
        flags: MessageFlags.Ephemeral,
      });
    }
    return true;
  }

  if (interaction.customId === "ins_giveup") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "ギブアップできるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await handleTimeoutLose(session);
    return true;
  }

  if (interaction.customId.startsWith("ins_vote_")) {
    if (session.phase !== "voting") {
      await interaction.reply({
        content: "現在は投票受付中ではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (!session.players.has(userId)) {
      await interaction.reply({
        content: "この回の参加者のみ投票できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const targetId = interaction.customId.replace("ins_vote_", "");
    const target = session.players.get(targetId);
    if (!target) return true;

    session.votes.set(userId, targetId);
    await interaction.reply({
      content: `🗳️ **${target.name}** さんをインサイダーだと予想して投票しました！`,
      flags: MessageFlags.Ephemeral,
    });

    if (session.votes.size >= session.players.size) {
      await revealInsiderResults(session);
    } else if (session.boardMessage) {
      const elapsedSec = session.startedAt
        ? Math.round((Date.now() - session.startedAt) / 1000)
        : 0;
      await session.boardMessage
        .edit({
          embeds: [buildVotingEmbed(session, elapsedSec)],
          components: buildVotingComponents(session),
        })
        .catch(() => {});
    }
    return true;
  }

  if (interaction.customId === "ins_reveal") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "結果発表できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await revealInsiderResults(session);
    return true;
  }

  return true;
}
