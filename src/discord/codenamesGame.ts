import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import {
  generateCodenamesClue,
  generateCodenamesWords,
  type CodenamesClue,
} from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

export type CodenamesRole = "ally" | "neutral" | "assassin";

export interface CodenamesCard {
  word: string;
  role: CodenamesRole;
  revealed: boolean;
  pickedBy?: string;
}

export interface CodenamesClueLog {
  turn: number;
  clue: CodenamesClue;
}

export interface CodenamesSession {
  channelId: string;
  hostId: string;
  theme?: string;
  cards: CodenamesCard[]; // 16枚（4×4）
  totalAllies: number;
  foundAllies: number;
  turn: number;
  maxTurns: number;
  currentClue: CodenamesClue;
  remainingGuesses: number;
  clueLogs: CodenamesClueLog[];
  lastEvent: string;
  phase: "playing" | "won" | "lost";
  boardMessage?: Message;
  busy: boolean;
}

const ALLY_COUNT = 6;
const MAX_TURNS = 5;

const sessions = new Map<string, CodenamesSession>();

export function getCodenamesSession(
  channelId: string,
): CodenamesSession | undefined {
  return sessions.get(channelId);
}

export function startCodenamesSession(session: CodenamesSession): void {
  sessions.set(session.channelId, session);
}

export function cancelCodenamesSession(
  channelId: string,
): CodenamesSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function createNewCodenamesSession(
  channelId: string,
  hostId: string,
  theme?: string,
): Promise<CodenamesSession> {
  const words = await generateCodenamesWords(theme);
  const roles: CodenamesRole[] = [
    ...Array<CodenamesRole>(ALLY_COUNT).fill("ally"),
    "assassin",
    ...Array<CodenamesRole>(words.length - ALLY_COUNT - 1).fill("neutral"),
  ];
  const shuffledRoles = shuffle(roles);
  const cards: CodenamesCard[] = words.map((word, idx) => ({
    word,
    role: shuffledRoles[idx],
    revealed: false,
  }));

  const allies = cards.filter((c) => c.role === "ally").map((c) => c.word);
  const neutrals = cards.filter((c) => c.role === "neutral").map((c) => c.word);
  const assassin = cards.find((c) => c.role === "assassin")?.word ?? "";

  const firstClue = await generateCodenamesClue(allies, neutrals, assassin, []);

  return {
    channelId,
    hostId,
    theme,
    cards,
    totalAllies: ALLY_COUNT,
    foundAllies: 0,
    turn: 1,
    maxTurns: MAX_TURNS,
    currentClue: firstClue,
    remainingGuesses: firstClue.count + 1,
    clueLogs: [{ turn: 1, clue: firstClue }],
    lastEvent: "AI スパイマスターから最初のヒントが届きました！みんなで相談して味方ワードを選ぼう！",
    phase: "playing",
    busy: false,
  };
}

export function buildCodenamesEmbed(session: CodenamesSession): EmbedBuilder {
  const remainingAllies = session.totalAllies - session.foundAllies;
  const color =
    session.phase === "won"
      ? 0x57f287
      : session.phase === "lost"
        ? 0xe74c3c
        : 0x3498db;

  const title =
    session.phase === "won"
      ? "🎉 コードネーム 完全クリア！！全エージェント確保！"
      : session.phase === "lost"
        ? "💀 コードネーム ミッション失敗…"
        : `🕵️ コードネーム（Turn ${session.turn} / ${session.maxTurns}）`;

  const lines: string[] = [];
  if (session.phase === "playing") {
    lines.push(
      `### 🔎 AI スパイマスターのヒント\n**「${session.currentClue.clueWord}」：${session.currentClue.count} 個**`,
      "",
      `🟦 味方エージェント: **${session.foundAllies} / ${session.totalAllies}**（残り **${remainingAllies}**）`,
      `🎯 このターンの残り解答権: **${session.remainingGuesses} 回**（ボーナス+1込み）`,
      `📝 ${session.lastEvent}`,
    );
  } else {
    lines.push(
      `📝 ${session.lastEvent}`,
      "",
      `🟦 確保した味方エージェント: **${session.foundAllies} / ${session.totalAllies}**（${session.turn} ターン）`,
    );
  }

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(lines.join("\n"));

  if (session.phase !== "playing") {
    const clueSummary = session.clueLogs
      .map(
        (log) =>
          `• Turn ${log.turn} **「${log.clue.clueWord}」(${log.clue.count})** → ${log.clue.intendedWords.join("・")}`,
      )
      .join("\n");
    embed.addFields({
      name: "🧠 AI スパイマスターの意図（ネタバラシ）",
      value: clueSummary.slice(0, 1020) || "なし",
    });
    embed.setFooter({
      text: "🟩=味方エージェント / ⬜=市民 / 💀=暗殺者｜「🔄 もう一戦！」で新しい盤面を遊べます",
    });
  } else {
    embed.setFooter({
      text: "相談しながら下の単語ボタンをタップ！迷ったら「⏭️ 次のヒントへ」で安全にターン終了できます",
    });
  }

  return embed;
}

export function buildCodenamesComponents(
  session: CodenamesSession,
): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const revealAll = session.phase !== "playing";

  // 4行 × 4列 = 16枚の単語ボタン
  for (let r = 0; r < 4; r++) {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c;
      const card = session.cards[idx];
      if (!card) continue;

      const showRole = card.revealed || revealAll;
      let style = ButtonStyle.Primary;
      let label = card.word.slice(0, 75);

      if (showRole) {
        if (card.role === "ally") {
          style = ButtonStyle.Success;
          label = `🟦 ${label}`;
        } else if (card.role === "assassin") {
          style = ButtonStyle.Danger;
          label = `💀 ${label}`;
        } else {
          style = ButtonStyle.Secondary;
          label = `⬜ ${label}`;
        }
      }

      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`codenames_pick_${idx}`)
          .setLabel(label.slice(0, 80))
          .setStyle(style)
          .setDisabled(card.revealed || revealAll),
      );
    }
    rows.push(row);
  }

  // 5行目：操作ボタン
  if (session.phase === "playing") {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("codenames_pass")
          .setLabel("⏭️ ターン終了（次のヒントへ）")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("codenames_giveup")
          .setLabel("🏳️ 降参して答えを見る（主催者）")
          .setStyle(ButtonStyle.Danger),
      ),
    );
  } else {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("codenames_rematch")
          .setLabel("🔄 もう一戦！（新しい盤面）")
          .setStyle(ButtonStyle.Primary),
      ),
    );
  }

  return rows;
}

async function advanceCodenamesTurn(
  session: CodenamesSession,
  reasonPrefix: string,
): Promise<void> {
  if (session.turn >= session.maxTurns) {
    session.phase = "lost";
    session.lastEvent = `${reasonPrefix}\n⏰ 規定ターン（${session.maxTurns}ターン）終了！惜しくも全員確保できませんでした…`;
    return;
  }

  const remainingAllies = session.cards
    .filter((c) => !c.revealed && c.role === "ally")
    .map((c) => c.word);
  const remainingNeutrals = session.cards
    .filter((c) => !c.revealed && c.role === "neutral")
    .map((c) => c.word);
  const assassinWord =
    session.cards.find((c) => c.role === "assassin")?.word ?? "";

  const nextClue = await generateCodenamesClue(
    remainingAllies,
    remainingNeutrals,
    assassinWord,
    session.clueLogs.map((l) => l.clue.clueWord),
  );

  session.turn += 1;
  session.currentClue = nextClue;
  session.remainingGuesses = nextClue.count + 1;
  session.clueLogs.push({ turn: session.turn, clue: nextClue });
  session.lastEvent = `${reasonPrefix}\n🔎 Turn ${session.turn} の新しいヒントが届きました！`;
}

export async function handleCodenamesButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("codenames_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content:
        "このコードネームはすでに終了しています（`/codenames start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userId = interaction.user.id;
  const displayName = interaction.user.displayName || interaction.user.username;

  // 1. もう一戦！
  if (interaction.customId === "codenames_rematch") {
    if (session.busy) {
      await interaction.deferUpdate();
      return true;
    }
    session.busy = true;
    await interaction.deferUpdate();

    try {
      const nextSession = await createNewCodenamesSession(
        session.channelId,
        session.hostId,
        session.theme,
      );
      startCodenamesSession(nextSession);

      const msg = await interaction.editReply({
        embeds: [buildCodenamesEmbed(nextSession)],
        components: buildCodenamesComponents(nextSession),
      });
      nextSession.boardMessage = msg;
    } catch (error) {
      session.busy = false;
      console.error("Gemini API error (/codenames rematch):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    }
    return true;
  }

  // 2. 降参して答えを見る
  if (interaction.customId === "codenames_giveup") {
    if (userId !== session.hostId) {
      await interaction.reply({
        content: "降参できるのは主催者のみです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (session.phase !== "playing" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }

    session.phase = "lost";
    session.lastEvent = `🏳️ **${displayName}** さんが降参しました。全カードの正体を公開します！`;
    await interaction.update({
      embeds: [buildCodenamesEmbed(session)],
      components: buildCodenamesComponents(session),
    });
    return true;
  }

  // 3. ターン終了（次のヒントへ）
  if (interaction.customId === "codenames_pass") {
    if (session.phase !== "playing" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      await advanceCodenamesTurn(
        session,
        `⏭️ **${displayName}** さんがターンを終了しました。`,
      );
      await interaction.editReply({
        embeds: [buildCodenamesEmbed(session)],
        components: buildCodenamesComponents(session),
      });
    } catch (error) {
      console.error("Gemini API error (/codenames pass):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  // 4. 単語ボタンを選択
  if (interaction.customId.startsWith("codenames_pick_")) {
    if (session.phase !== "playing" || session.busy) {
      await interaction.deferUpdate();
      return true;
    }

    const idx = Number.parseInt(
      interaction.customId.replace("codenames_pick_", ""),
      10,
    );
    const card = session.cards[idx];
    if (!card || card.revealed) {
      await interaction.deferUpdate();
      return true;
    }

    session.busy = true;
    await interaction.deferUpdate();

    try {
      card.revealed = true;
      card.pickedBy = displayName;

      if (card.role === "assassin") {
        session.phase = "lost";
        session.lastEvent = `💀 **${displayName}** さんが **「${card.word}」** を選択……暗殺者だった！！即ゲームオーバー！`;
      } else if (card.role === "ally") {
        session.foundAllies += 1;
        session.remainingGuesses -= 1;

        if (session.foundAllies >= session.totalAllies) {
          session.phase = "won";
          session.lastEvent = `🎉 **${displayName}** さんが最後の味方 **「${card.word}」** を確保！見事ミッション完全クリア！！`;
        } else if (session.remainingGuesses <= 0) {
          await advanceCodenamesTurn(
            session,
            `🟦 **${displayName}** さんが味方 **「${card.word}」** を発見！（解答権を使い切ったため次のターンへ）`,
          );
        } else {
          session.lastEvent = `🟦 ナイス！**${displayName}** さんが味方エージェント **「${card.word}」** を発見！（続けて選ぶか「⏭️ ターン終了」できます）`;
        }
      } else {
        await advanceCodenamesTurn(
          session,
          `⬜ **${displayName}** さんが選んだ **「${card.word}」** は市民でした…（ターン終了）`,
        );
      }

      await interaction.editReply({
        embeds: [buildCodenamesEmbed(session)],
        components: buildCodenamesComponents(session),
      });
    } catch (error) {
      console.error("Gemini API error (/codenames pick):", error);
      await interaction.followUp({
        content: formatErrorMessage(error),
        flags: MessageFlags.Ephemeral,
      });
    } finally {
      session.busy = false;
    }
    return true;
  }

  return true;
}
