import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import { generateWordWolfTopics } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 10;

interface Player {
  id: string;
  displayName: string;
}

export interface WordWolfSession {
  channelId: string;
  hostId: string;
  theme: string;
  minutes: number;
  phase: "lobby" | "playing" | "voting";
  players: Map<string, Player>;
  majorityWord?: string;
  wolfWord?: string;
  wolfIds: Set<string>;
  votes: Map<string, string>; // voterId -> targetId
  endUnix?: number;
  timer?: ReturnType<typeof setTimeout>;
  boardMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, WordWolfSession>();

export function getWordWolfSession(
  channelId: string,
): WordWolfSession | undefined {
  return sessions.get(channelId);
}

export function createWordWolfSession(session: WordWolfSession): void {
  sessions.set(session.channelId, session);
}

export function cancelWordWolfSession(
  channelId: string,
): WordWolfSession | undefined {
  const session = sessions.get(channelId);
  if (session?.timer) {
    clearTimeout(session.timer);
  }
  sessions.delete(channelId);
  return session;
}

export function buildLobbyEmbed(session: WordWolfSession): EmbedBuilder {
  const playerList =
    session.players.size > 0
      ? [...session.players.values()].map((p) => `• ${p.displayName}`).join("\n")
      : "まだ参加者はいません";

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🐺 ワードウルフ 参加者募集中！（テーマ: ${session.theme}）`)
    .setDescription(
      [
        `議論時間: **${session.minutes} 分** / 参加人数: **${session.players.size} 人**（${MIN_PLAYERS}〜${MAX_PLAYERS}人）`,
        "",
        "**参加者一覧**",
        playerList,
      ].join("\n"),
    )
    .setFooter({
      text: "参加ボタンを押して集まったら、主催者が「ゲーム開始」を押してください",
    });
}

export function buildLobbyButtons(
  playerCount: number,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ww_toggle_join")
      .setLabel("🙋 参加 / キャンセル")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ww_begin")
      .setLabel(`▶️ ゲーム開始（${MIN_PLAYERS}人〜）`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(playerCount < MIN_PLAYERS),
    new ButtonBuilder()
      .setCustomId("ww_cancel")
      .setLabel("❌ 中止")
      .setStyle(ButtonStyle.Danger),
  );
}

function buildPlayingEmbed(session: WordWolfSession): EmbedBuilder {
  const wolfCount = session.wolfIds.size;
  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🐺 ワードウルフ 議論タイム！（テーマ: ${session.theme}）`)
    .setDescription(
      [
        `参加者: **${session.players.size} 人**（うちウルフ **${wolfCount} 人**）`,
        `⏳ 議論終了まで: <t:${session.endUnix}:R>`,
        "",
        "1. 下の **「👀 自分のお題を見る」** ボタンでお題を確認してください（自分にだけ表示されます）",
        "2. お題についてみんなで話し合い、少数派（ウルフ）を探しましょう！",
      ].join("\n"),
    )
    .setFooter({
      text: "時間になると自動で投票フェーズへ移ります",
    });
}

function buildPlayingButtons(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ww_check_word")
      .setLabel("👀 自分のお題を見る")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ww_start_vote")
      .setLabel("🗳️ 議論終了して投票へ（主催者）")
      .setStyle(ButtonStyle.Secondary),
  );
}

function buildVotingEmbed(session: WordWolfSession): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xe67e22)
    .setTitle("🗳️ 投票タイム！ウルフだと思う人を選んでください")
    .setDescription(
      [
        `現在 **${session.votes.size} / ${session.players.size} 人** が投票済み`,
        "",
        "全員が投票するか、主催者が「結果発表」を押すと結果が公開されます。",
      ].join("\n"),
    )
    .setFooter({ text: "投票は秘密です（締切まで変更できます）" });
}

function buildVotingComponents(
  session: WordWolfSession,
): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const players = [...session.players.values()];

  for (let i = 0; i < players.length; i += 5) {
    const slice = players.slice(i, i + 5);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      slice.map((p) =>
        new ButtonBuilder()
          .setCustomId(`ww_vote_${p.id}`)
          .setLabel(p.displayName.slice(0, 80))
          .setStyle(ButtonStyle.Primary),
      ),
    );
    rows.push(row);
  }

  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("ww_check_word")
        .setLabel("👀 お題を再確認")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("ww_reveal")
        .setLabel("📢 結果発表（主催者）")
        .setStyle(ButtonStyle.Success),
    ),
  );

  return rows;
}

async function moveToVoting(session: WordWolfSession): Promise<void> {
  if (session.phase !== "playing") return;
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }
  session.phase = "voting";

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [buildVotingEmbed(session)],
        components: buildVotingComponents(session),
      })
      .catch(() => {});
  }
}

async function finishAndReveal(session: WordWolfSession): Promise<void> {
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }
  sessions.delete(session.channelId);

  const tally = new Map<string, number>();
  for (const p of session.players.values()) {
    tally.set(p.id, 0);
  }
  for (const targetId of session.votes.values()) {
    tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
  }

  let maxVotes = 0;
  for (const count of tally.values()) {
    if (count > maxVotes) maxVotes = count;
  }

  const topVotedIds = [...tally.entries()]
    .filter(([, count]) => count === maxVotes && maxVotes > 0)
    .map(([id]) => id);

  const executedWolf = topVotedIds.some((id) => session.wolfIds.has(id));
  const wolfNames = [...session.wolfIds]
    .map((id) => session.players.get(id)?.displayName ?? id)
    .join("、");

  const topVotedNames =
    topVotedIds.length > 0
      ? topVotedIds
          .map((id) => session.players.get(id)?.displayName ?? id)
          .join("、")
      : "なし";

  const voteBreakdown = [...tally.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, count]) => {
      const name = session.players.get(id)?.displayName ?? id;
      const mark = session.wolfIds.has(id) ? " 🐺" : "";
      return `• ${name}${mark}: **${count}票**`;
    })
    .join("\n");

  const resultTitle =
    topVotedIds.length === 0
      ? "🐺 投票なし！ウルフの逃げ切り勝利！"
      : executedWolf
        ? "🎉 市民チームの勝利！ウルフを見抜きました！"
        : "🐺 ウルフの勝利！見事に紛れ込みました！";

  const resultEmbed = new EmbedBuilder()
    .setColor(executedWolf ? 0x57f287 : 0xed4245)
    .setTitle(resultTitle)
    .addFields(
      {
        name: "📖 お題の正体",
        value: `• 市民のお題: **${session.majorityWord}**\n• 🐺 ウルフのお題: **${session.wolfWord}**`,
      },
      {
        name: "🐺 ウルフ",
        value: wolfNames || "なし",
        inline: true,
      },
      {
        name: "🎯 最多得票",
        value: `${topVotedNames}（${maxVotes}票）`,
        inline: true,
      },
      {
        name: "📊 投票結果",
        value: voteBreakdown || "なし",
      },
    )
    .setFooter({ text: "また遊ぶには /wordwolf start" });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [resultEmbed],
        components: [],
      })
      .catch(() => {});
  }
}

export async function handleWordWolfButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("ww_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このワードウルフはすでに終了しています（`/wordwolf start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;
  const displayName = interaction.user.displayName || interaction.user.username;

  // 1. 参加 / キャンセル
  if (interaction.customId === "ww_toggle_join") {
    if (session.phase !== "lobby") {
      await interaction.reply({
        content: "すでにゲームが始まっています。",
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
      session.players.set(userId, { id: userId, displayName });
    }

    await interaction.update({
      embeds: [buildLobbyEmbed(session)],
      components: [buildLobbyButtons(session.players.size)],
    });
    return true;
  }

  // 2. 中止
  if (interaction.customId === "ww_cancel") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "中止できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    cancelWordWolfSession(session.channelId);
    await interaction.update({
      content: "🛑 ワードウルフを中止しました。",
      embeds: [],
      components: [],
    });
    return true;
  }

  // 3. ゲーム開始
  if (interaction.customId === "ww_begin") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "ゲームを開始できるのは主催者のみです。",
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
      const topics = await generateWordWolfTopics(session.theme);
      session.majorityWord = topics.majorityWord;
      session.wolfWord = topics.wolfWord;

      const playerIds = [...session.players.keys()];
      const wolfCount = playerIds.length >= 6 ? 2 : 1;
      const shuffled = [...playerIds].sort(() => Math.random() - 0.5);
      session.wolfIds = new Set(shuffled.slice(0, wolfCount));

      session.phase = "playing";
      session.endUnix = Math.floor(
        (Date.now() + session.minutes * 60 * 1000) / 1000,
      );

      session.timer = setTimeout(() => {
        void moveToVoting(session);
      }, session.minutes * 60 * 1000);

      await interaction.editReply({
        embeds: [buildPlayingEmbed(session)],
        components: [buildPlayingButtons()],
      });
    } catch (error) {
      console.error("Gemini API error (/wordwolf begin):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  // 4. 自分のお題を見る
  if (interaction.customId === "ww_check_word") {
    if (!session.players.has(userId)) {
      await interaction.reply({
        content: "この回の参加者ではないため、お題は確認できません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const word = session.wolfIds.has(userId)
      ? session.wolfWord
      : session.majorityWord;
    await interaction.reply({
      content: `🤫 **あなたのお題**: **「${word}」**\n（※自分が市民かウルフかは分かりません！）`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // 5. 議論終了して投票へ
  if (interaction.customId === "ww_start_vote") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "投票へ進められるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await moveToVoting(session);
    return true;
  }

  // 6. 投票
  if (interaction.customId.startsWith("ww_vote_")) {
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

    const targetId = interaction.customId.replace("ww_vote_", "");
    const targetPlayer = session.players.get(targetId);
    if (!targetPlayer) return true;

    session.votes.set(userId, targetId);
    await interaction.reply({
      content: `🗳️ **${targetPlayer.displayName}** さんに投票しました！（結果発表まで変更できます）`,
      flags: MessageFlags.Ephemeral,
    });

    if (session.votes.size >= session.players.size) {
      await finishAndReveal(session);
    } else if (session.boardMessage) {
      await session.boardMessage
        .edit({
          embeds: [buildVotingEmbed(session)],
          components: buildVotingComponents(session),
        })
        .catch(() => {});
    }
    return true;
  }

  // 7. 結果発表
  if (interaction.customId === "ww_reveal") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "結果発表できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await finishAndReveal(session);
    return true;
  }

  return true;
}
