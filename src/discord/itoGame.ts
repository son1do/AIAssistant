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
import { commentOnItoResult, type ItoTopic } from "../gemini.js";

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;

export interface ItoPlayer {
  userId: string;
  name: string;
  number: number;
  clue?: string;
}

export interface ItoSession {
  channelId: string;
  hostId: string;
  topic: ItoTopic;
  phase: "lobby" | "playing";
  players: Map<string, ItoPlayer>;
  playedOrder: string[]; // 場に出た順に userId を格納
  boardMessage?: Message;
  finishing: boolean;
}

const sessions = new Map<string, ItoSession>();

export function getItoSession(channelId: string): ItoSession | undefined {
  return sessions.get(channelId);
}

export function startItoSession(session: ItoSession): void {
  sessions.set(session.channelId, session);
}

export function cancelItoSession(channelId: string): ItoSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

export function buildItoLobbyEmbed(session: ItoSession): EmbedBuilder {
  const memberLines =
    session.players.size > 0
      ? [...session.players.values()].map((p) => `• **${p.name}**`).join("\n")
      : "まだ参加者はいません";

  return new EmbedBuilder()
    .setColor(0x00cec9)
    .setTitle("🎯 ito（価値観合わせ協力ゲーム）参加者募集中！")
    .setDescription(
      [
        `### 【お題】\n**${session.topic.topic}**`,
        `1️⃣ ${session.topic.lowLabel}  ↔  💯 ${session.topic.highLabel}`,
        "",
        `👥 参加者（**${session.players.size} 人** / ${MIN_PLAYERS}〜${MAX_PLAYERS}人）`,
        memberLines,
      ].join("\n"),
    )
    .setFooter({
      text: "参加者が集まったら、主催者が「数字を配ってスタート！」を押してください",
    });
}

export function buildItoLobbyButtons(
  playerCount: number,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ito_join")
      .setLabel("🙋 参加 / キャンセル")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ito_begin")
      .setLabel(`▶️ 数字を配ってスタート！（${MIN_PLAYERS}人〜）`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(playerCount < MIN_PLAYERS),
    new ButtonBuilder()
      .setCustomId("ito_cancel")
      .setLabel("❌ 中止")
      .setStyle(ButtonStyle.Danger),
  );
}

function buildPlayingEmbed(session: ItoSession): EmbedBuilder {
  const unplayedLines = [...session.players.values()]
    .filter((p) => !session.playedOrder.includes(p.userId))
    .map(
      (p) =>
        `• **${p.name}**: ${p.clue ? `「${p.clue}」` : "_（例え未宣言）_"}`,
    );

  const playedLines = session.playedOrder.map((id, idx) => {
    const p = session.players.get(id)!;
    const prev = idx > 0 ? session.players.get(session.playedOrder[idx - 1])! : null;
    const reversed = prev !== null && p.number < prev.number;
    return `${idx + 1}. **${p.name}**「${p.clue ?? "例えなし"}」→ **【${p.number}】**${reversed ? " 💥逆転！" : ""}`;
  });

  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🎯 ito 進行中！（${session.playedOrder.length}/${session.players.size} 枚オープン）`)
    .setDescription(
      [
        `### 【お題】\n**${session.topic.topic}**`,
        `1️⃣ ${session.topic.lowLabel}  ↔  💯 ${session.topic.highLabel}`,
      ].join("\n"),
    )
    .addFields(
      {
        name: "🃏 場に出たカード（小さい順チャレンジ）",
        value: playedLines.length > 0 ? playedLines.join("\n") : "まだ誰も出していません",
      },
      {
        name: "💬 まだ出していないメンバーの例え",
        value: unplayedLines.length > 0 ? unplayedLines.join("\n") : "全員オープン済み！",
      },
    )
    .setFooter({
      text: "数字は言わずに例えを相談し、小さいと思う人から「自分のカードを出す！」を押してください",
    });

  return embed;
}

function buildPlayingButtons(
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ito_check_num")
      .setLabel("🔢 自分の数字を見る（秘密）")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ito_clue")
      .setLabel("💬 例えを宣言する")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("ito_play_card")
      .setLabel("🃏 自分のカードを出す！")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );
}

async function finishItoGame(session: ItoSession): Promise<void> {
  if (session.finishing) return;
  session.finishing = true;
  sessions.delete(session.channelId);

  let cleared = true;
  const playedLines = session.playedOrder.map((id, idx) => {
    const p = session.players.get(id)!;
    const prev = idx > 0 ? session.players.get(session.playedOrder[idx - 1])! : null;
    const reversed = prev !== null && p.number < prev.number;
    if (reversed) cleared = false;
    return `${idx + 1}. **${p.name}**「${p.clue ?? "例えなし"}」→ **【${p.number}】**${reversed ? " 💥逆転！" : ""}`;
  });

  const correctOrderLines = [...session.players.values()]
    .sort((a, b) => a.number - b.number)
    .map(
      (p, idx) =>
        `${idx + 1}. **【${p.number}】** ${p.name}「${p.clue ?? "例えなし"}」`,
    );

  const resultEmbed = new EmbedBuilder()
    .setColor(cleared ? 0x57f287 : 0xed4245)
    .setTitle(
      cleared
        ? "🎉 完全クリア！！価値観シンクロ大成功！"
        : "💥 残念… 失敗！（途中で数字が逆転しました）",
    )
    .setDescription(
      [
        `### 【お題】\n**${session.topic.topic}**`,
        `1️⃣ ${session.topic.lowLabel}  ↔  💯 ${session.topic.highLabel}`,
      ].join("\n"),
    )
    .addFields(
      {
        name: "🃏 みんなが出した順",
        value: playedLines.join("\n"),
      },
      {
        name: "✅ 本当の小さい順",
        value: correctOrderLines.join("\n"),
      },
    )
    .setFooter({ text: "AI がツッコミ総評を作成中…" });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({ embeds: [resultEmbed], components: [] })
      .catch(() => {});
  }

  try {
    const comment = await commentOnItoResult(
      session.topic,
      cleared,
      playedLines.join("\n"),
    );
    resultEmbed
      .addFields({ name: "🎙️ AI のツッコミ総評", value: comment })
      .setFooter({ text: "また遊ぶには /ito start" });
    await session.boardMessage
      ?.edit({ embeds: [resultEmbed], components: [] })
      .catch(() => {});
  } catch (error) {
    console.error("Gemini API error (/ito comment):", error);
    resultEmbed.setFooter({ text: "また遊ぶには /ito start" });
    await session.boardMessage
      ?.edit({ embeds: [resultEmbed], components: [] })
      .catch(() => {});
  }
}

export async function handleItoButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("ito_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "この ito はすでに終了しています（`/ito start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;
  const displayName = interaction.user.displayName || interaction.user.username;

  // 1. 参加 / キャンセル
  if (interaction.customId === "ito_join") {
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
      session.players.set(userId, { userId, name: displayName, number: 0 });
    }

    await interaction.update({
      embeds: [buildItoLobbyEmbed(session)],
      components: [buildItoLobbyButtons(session.players.size)],
    });
    return true;
  }

  // 2. 中止
  if (interaction.customId === "ito_cancel") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "中止できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    cancelItoSession(session.channelId);
    await interaction.update({
      content: "🛑 ito を中止しました。",
      embeds: [],
      components: [],
    });
    return true;
  }

  // 3. スタート（1〜100の重複なし数字を配布）
  if (interaction.customId === "ito_begin") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "開始できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.players.size < MIN_PLAYERS) {
      await interaction.reply({
        content: `開始するには最低 ${MIN_PLAYERS} 人の参加者が必要です。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const deck = Array.from({ length: 100 }, (_, i) => i + 1);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    let idx = 0;
    for (const player of session.players.values()) {
      player.number = deck[idx++];
    }

    session.phase = "playing";
    await interaction.update({
      embeds: [buildPlayingEmbed(session)],
      components: [buildPlayingButtons(false)],
    });
    return true;
  }

  // 4. 自分の数字を確認
  if (interaction.customId === "ito_check_num") {
    const player = session.players.get(userId);
    if (!player) {
      await interaction.reply({
        content: "この回の参加者ではないため数字はありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.reply({
      content: `🤫 **あなたの数字**: **【${player.number}】**（1〜100）\nお題「${session.topic.topic}」に合わせて、数字を言わずに例えを考えてください！`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // 5. 例えを宣言するモーダルを開く
  if (interaction.customId === "ito_clue") {
    const player = session.players.get(userId);
    if (!player) {
      await interaction.reply({
        content: "この回の参加者のみ宣言できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.playedOrder.includes(userId)) {
      await interaction.reply({
        content: "すでにカードを出しているため変更できません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const modal = new ModalBuilder()
      .setCustomId("ito_clue_modal")
      .setTitle("💬 あなたの例えを宣言");

    const input = new TextInputBuilder()
      .setCustomId("ito_clue_input")
      .setLabel(`お題「${session.topic.topic.slice(0, 28)}」の例え`)
      .setPlaceholder("数字は絶対に書かず、言葉の例えだけを入力！")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(60)
      .setRequired(true);

    if (player.clue) {
      input.setValue(player.clue);
    }

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  // 6. 自分のカードを場に出す！
  if (interaction.customId === "ito_play_card") {
    const player = session.players.get(userId);
    if (!player) {
      await interaction.reply({
        content: "この回の参加者のみカードを出せます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.playedOrder.includes(userId)) {
      await interaction.reply({
        content: "あなたはすでにカードを出しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    session.playedOrder.push(userId);

    if (session.playedOrder.length >= session.players.size) {
      await interaction.deferUpdate();
      await finishItoGame(session);
    } else {
      await interaction.update({
        embeds: [buildPlayingEmbed(session)],
        components: [buildPlayingButtons(false)],
      });
    }
    return true;
  }

  return true;
}

export async function handleItoModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== "ito_clue_modal") return false;
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session || session.phase !== "playing") {
    await interaction.reply({
      content: "すでにゲームは終了しています！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const player = session.players.get(interaction.user.id);
  if (!player) return true;

  const clue = interaction.fields.getTextInputValue("ito_clue_input").trim();
  if (!clue) return true;

  player.clue = clue;

  await interaction.reply({
    content: `💬 例えを **「${clue}」** に設定しました！ボードに反映しました。`,
    flags: MessageFlags.Ephemeral,
  });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({
        embeds: [buildPlayingEmbed(session)],
        components: [buildPlayingButtons(false)],
      })
      .catch(() => {});
  }

  return true;
}
