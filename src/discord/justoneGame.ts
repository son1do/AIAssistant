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
import { generateJustOneWord, type JustOneWord } from "../gemini.js";
import { normalizeNazoAnswer } from "./nazoGame.js";
import { formatErrorMessage } from "./stream.js";

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 10;

export interface JustOnePlayer {
  userId: string;
  name: string;
}

export interface JustOneClue {
  userId: string;
  author: string;
  word: string;
  normalized: string;
  eliminatedReason?: "duplicate" | "same_as_answer";
}

export interface JustOneSession {
  channelId: string;
  hostId: string;
  theme: string;
  phase: "lobby" | "clues" | "guessing";
  players: Map<string, JustOnePlayer>;
  guesserId?: string;
  secret?: JustOneWord;
  normalizedAnswers: Set<string>;
  clues: Map<string, JustOneClue>;
  boardMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, JustOneSession>();

export function getJustOneSession(
  channelId: string,
): JustOneSession | undefined {
  return sessions.get(channelId);
}

export function startJustOneSession(session: JustOneSession): void {
  sessions.set(session.channelId, session);
}

export function cancelJustOneSession(
  channelId: string,
): JustOneSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

export function buildJustOneLobbyEmbed(session: JustOneSession): EmbedBuilder {
  const memberLines =
    session.players.size > 0
      ? [...session.players.values()].map((p) => `• **${p.name}**`).join("\n")
      : "まだ参加者はいません";

  return new EmbedBuilder()
    .setColor(0xfdcb6e)
    .setTitle(`💡 ジャストワン！参加者募集中（テーマ: ${session.theme}）`)
    .setDescription(
      [
        `👥 参加者（**${session.players.size} 人** / ${MIN_PLAYERS}〜${MAX_PLAYERS}人）`,
        memberLines,
      ].join("\n"),
    )
    .setFooter({
      text: "1人が回答者、他の全員がヒント役になります！集まったら主催者がスタートを押してください",
    });
}

export function buildJustOneLobbyButtons(
  playerCount: number,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("jo_join")
      .setLabel("🙋 参加 / キャンセル")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("jo_begin")
      .setLabel(`▶️ ゲーム開始！（${MIN_PLAYERS}人〜）`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(playerCount < MIN_PLAYERS),
    new ButtonBuilder()
      .setCustomId("jo_cancel")
      .setLabel("❌ 中止")
      .setStyle(ButtonStyle.Danger),
  );
}

function getHintGivers(session: JustOneSession): JustOnePlayer[] {
  return [...session.players.values()].filter(
    (p) => p.userId !== session.guesserId,
  );
}

function buildCluesPhaseEmbed(session: JustOneSession): EmbedBuilder {
  const guesser = session.guesserId
    ? session.players.get(session.guesserId)
    : undefined;
  const hintGivers = getHintGivers(session);
  const statusLines = hintGivers.map((p) =>
    `${session.clues.has(p.userId) ? "✅" : "⏳"} ${p.name}`,
  );

  return new EmbedBuilder()
    .setColor(0x0984e3)
    .setTitle("💡 ジャストワン！ヒント作成タイム")
    .setDescription(
      [
        `🎯 **今回の回答者**: **${guesser?.name ?? "不明"}** さん`,
        "",
        "ヒント役の皆さんは **「👀 お題を見る」** で確認し、他の人とかぶらない **単語 1 つ** を提出してください！",
        "",
        `📝 ヒント提出状況（**${session.clues.size} / ${hintGivers.length} 人**）`,
        ...statusLines,
      ].join("\n"),
    )
    .setFooter({
      text: "ヒント役全員が提出すると、自動でかぶりチェック＆回答フェーズへ進みます！",
    });
}

function buildCluesPhaseButtons(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("jo_check_word")
      .setLabel("👀 お題を見る（ヒント役専用）")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("jo_submit_clue")
      .setLabel("✏️ ヒントを1語提出")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("jo_reveal_clues")
      .setLabel("📢 締切って公開（主催者）")
      .setStyle(ButtonStyle.Secondary),
  );
}

function evaluateClues(session: JustOneSession): {
  surviving: JustOneClue[];
  eliminated: JustOneClue[];
} {
  const counts = new Map<string, number>();
  for (const clue of session.clues.values()) {
    counts.set(clue.normalized, (counts.get(clue.normalized) ?? 0) + 1);
  }

  const surviving: JustOneClue[] = [];
  const eliminated: JustOneClue[] = [];

  for (const clue of session.clues.values()) {
    if (session.normalizedAnswers.has(clue.normalized)) {
      clue.eliminatedReason = "same_as_answer";
      eliminated.push(clue);
    } else if ((counts.get(clue.normalized) ?? 0) >= 2) {
      clue.eliminatedReason = "duplicate";
      eliminated.push(clue);
    } else {
      clue.eliminatedReason = undefined;
      surviving.push(clue);
    }
  }

  return { surviving, eliminated };
}

function buildGuessingEmbed(session: JustOneSession): EmbedBuilder {
  const guesser = session.guesserId
    ? session.players.get(session.guesserId)
    : undefined;
  const { surviving, eliminated } = evaluateClues(session);

  const survivingText =
    surviving.length > 0
      ? surviving.map((c) => `• **「${c.word}」**（by ${c.author}）`).join("\n")
      : "😱 **全滅！！生き残ったヒントが 0 件です…！**";

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle("🎯 回答タイム！お題は何でしょう？")
    .setDescription(
      [
        `回答者: **${guesser?.name ?? "不明"}** さん`,
        "",
        "**✨ 生き残ったヒント**",
        survivingText,
        "",
        `💥 かぶり等で消滅したヒント: **${eliminated.length} 件**`,
      ].join("\n"),
    )
    .setFooter({
      text: "回答者は下のボタンから答えを入力してください！（1発勝負！）",
    });
}

function buildGuessingButtons(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("jo_guess")
      .setLabel("🎯 答えを回答する！（回答者）")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("jo_pass")
      .setLabel("🏳️ パス（答えを見る）")
      .setStyle(ButtonStyle.Secondary),
  );
}

async function revealFinalResult(
  session: JustOneSession,
  guessText: string | null,
): Promise<void> {
  sessions.delete(session.channelId);

  const guesser = session.guesserId
    ? session.players.get(session.guesserId)
    : undefined;
  const isCorrect =
    guessText !== null &&
    session.normalizedAnswers.has(normalizeNazoAnswer(guessText));

  const { surviving, eliminated } = evaluateClues(session);

  const survivingText =
    surviving.length > 0
      ? surviving.map((c) => `• ${c.author}: **「${c.word}」**`).join("\n")
      : "なし";

  const eliminatedText =
    eliminated.length > 0
      ? eliminated
          .map(
            (c) =>
              `• ~~${c.author}: 「${c.word}」~~（${c.eliminatedReason === "same_as_answer" ? "お題と同一" : "かぶり消滅"}）`,
          )
          .join("\n")
      : "なし（かぶりゼロ！）";

  const title =
    guessText === null
      ? "🏳️ パス！答え合わせ"
      : isCorrect
        ? `🎉 全員クリア！！ ${guesser?.name ?? ""} さん大正解！`
        : `💥 残念… 不正解！（${guesser?.name ?? ""} さんの回答: 「${guessText}」）`;

  const embed = new EmbedBuilder()
    .setColor(isCorrect ? 0x57f287 : guessText === null ? 0x99aab5 : 0xed4245)
    .setTitle(title)
    .setDescription(`🔑 **正解のお題**: **「${session.secret?.word ?? ""}」**`)
    .addFields(
      { name: "✨ 生き残ったヒント", value: survivingText },
      { name: "💥 消滅したヒント（ネタばらし）", value: eliminatedText },
    )
    .setFooter({ text: "また遊ぶには /justone start" });

  if (session.boardMessage) {
    await session.boardMessage
      .edit({ embeds: [embed], components: [] })
      .catch(() => {});
  }
}

export async function handleJustOneButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("jo_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このジャストワンはすでに終了しています（`/justone start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;
  const displayName = interaction.user.displayName || interaction.user.username;

  // 1. 参加 / キャンセル
  if (interaction.customId === "jo_join") {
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
      embeds: [buildJustOneLobbyEmbed(session)],
      components: [buildJustOneLobbyButtons(session.players.size)],
    });
    return true;
  }

  // 2. 中止
  if (interaction.customId === "jo_cancel") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "中止できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    cancelJustOneSession(session.channelId);
    await interaction.update({
      content: "🛑 ジャストワンを中止しました。",
      embeds: [],
      components: [],
    });
    return true;
  }

  // 3. ゲーム開始
  if (interaction.customId === "jo_begin") {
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
      const secret = await generateJustOneWord(session.theme);
      const ids = [...session.players.keys()];
      session.guesserId = ids[Math.floor(Math.random() * ids.length)];
      session.secret = secret;
      session.normalizedAnswers = new Set(
        secret.acceptedAnswers.map(normalizeNazoAnswer).filter(Boolean),
      );
      session.phase = "clues";

      await interaction.editReply({
        embeds: [buildCluesPhaseEmbed(session)],
        components: [buildCluesPhaseButtons()],
      });
    } catch (error) {
      console.error("Gemini API error (/justone begin):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  // 4. お題を見る（ヒント役専用）
  if (interaction.customId === "jo_check_word") {
    if (!session.players.has(userId)) {
      await interaction.reply({
        content: "この回の参加者ではないためお題は見られません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (userId === session.guesserId) {
      await interaction.reply({
        content: "🚫 あなたは **回答者** なのでお題は見られません！ヒントが揃うのを待ってください！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    await interaction.reply({
      content: `🤫 **今回のお題**: **「${session.secret?.word}」**\n他のヒント役とかぶらない **単語 1 つ** を考えて提出してください！`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // 5. ヒント提出モーダル
  if (interaction.customId === "jo_submit_clue") {
    if (session.phase !== "clues") {
      await interaction.reply({
        content: "ヒント受付は終了しています。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (!session.players.has(userId) || userId === session.guesserId) {
      await interaction.reply({
        content: "ヒントを提出できるのはヒント役の参加者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const existing = session.clues.get(userId);
    const modal = new ModalBuilder()
      .setCustomId("jo_clue_modal")
      .setTitle("✏️ ヒントを 1 語だけ提出");

    const input = new TextInputBuilder()
      .setCustomId("jo_clue_input")
      .setLabel("連想する単語を1つだけ入力（かぶり注意！）")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(30)
      .setRequired(true);

    if (existing) {
      input.setValue(existing.word);
    }

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  // 6. ヒント締切＆公開
  if (interaction.customId === "jo_reveal_clues") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "締切できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    session.phase = "guessing";
    await interaction.update({
      embeds: [buildGuessingEmbed(session)],
      components: [buildGuessingButtons()],
    });
    return true;
  }

  // 7. 回答者の回答モーダル
  if (interaction.customId === "jo_guess") {
    if (session.phase !== "guessing") {
      await interaction.reply({
        content: "現在は回答受付中ではありません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (userId !== session.guesserId) {
      await interaction.reply({
        content: "回答できるのは今回の **回答者** のみです！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const modal = new ModalBuilder()
      .setCustomId("jo_guess_modal")
      .setTitle("🎯 お題を回答！");

    const input = new TextInputBuilder()
      .setCustomId("jo_guess_input")
      .setLabel("生き残ったヒントから連想されるお題は？")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(40)
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  // 8. パス
  if (interaction.customId === "jo_pass") {
    if (userId !== session.guesserId && userId !== session.hostId) {
      await interaction.reply({
        content: "パスできるのは回答者または主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferUpdate();
    await revealFinalResult(session, null);
    return true;
  }

  return true;
}

export async function handleJustOneModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (
    interaction.customId !== "jo_clue_modal" &&
    interaction.customId !== "jo_guess_modal"
  ) {
    return false;
  }
  if (!interaction.channelId) return true;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content: "このジャストワンはすでに終了しています！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // ヒント提出
  if (interaction.customId === "jo_clue_modal") {
    if (session.phase !== "clues") {
      await interaction.reply({
        content: "すでにヒント受付は終了しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const word = interaction.fields.getTextInputValue("jo_clue_input").trim();
    const normalized = normalizeNazoAnswer(word);
    if (!word || !normalized) {
      await interaction.reply({
        content: "有効な単語を入力してください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const author = interaction.user.displayName || interaction.user.username;
    session.clues.set(interaction.user.id, {
      userId: interaction.user.id,
      author,
      word,
      normalized,
    });

    await interaction.reply({
      content: `✏️ ヒント **「${word}」** を受け付けました！（全員揃うまで他の人には見えません）`,
      flags: MessageFlags.Ephemeral,
    });

    const hintGivers = getHintGivers(session);
    if (session.clues.size >= hintGivers.length) {
      session.phase = "guessing";
      if (session.boardMessage) {
        await session.boardMessage
          .edit({
            embeds: [buildGuessingEmbed(session)],
            components: [buildGuessingButtons()],
          })
          .catch(() => {});
      }
    } else if (session.boardMessage) {
      await session.boardMessage
        .edit({
          embeds: [buildCluesPhaseEmbed(session)],
          components: [buildCluesPhaseButtons()],
        })
        .catch(() => {});
    }
    return true;
  }

  // 回答者の最終回答
  if (interaction.customId === "jo_guess_modal") {
    if (session.phase !== "guessing") {
      await interaction.reply({
        content: "すでに終了しています！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const guess = interaction.fields.getTextInputValue("jo_guess_input").trim();
    await interaction.reply({
      content: `🎯 **「${guess}」** で回答しました！結果を発表します…`,
      flags: MessageFlags.Ephemeral,
    });
    await revealFinalResult(session, guess);
    return true;
  }

  return true;
}
