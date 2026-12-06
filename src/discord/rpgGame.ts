import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Message,
} from "discord.js";
import { advanceRpgTurn, type RpgTurnResult } from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

export interface RpgSession {
  channelId: string;
  hostId: string;
  world: string;
  title: string;
  goal: string;
  hp: number;
  maxHp: number;
  inventory: string[];
  turnCount: number;
  maxTurns: number;
  recentLog: string[];
  currentChoices: [string, string, string];
  lastPromptMessage?: Message;
  busy: boolean;
}

const sessions = new Map<string, RpgSession>();

export function getRpgSession(channelId: string): RpgSession | undefined {
  return sessions.get(channelId);
}

export function startRpgSession(session: RpgSession): void {
  sessions.set(session.channelId, session);
}

export function endRpgSession(channelId: string): RpgSession | undefined {
  const session = sessions.get(channelId);
  sessions.delete(channelId);
  return session;
}

export function rollD20(): { roll: number; verdict: string; emoji: string } {
  const roll = Math.floor(Math.random() * 20) + 1;
  if (roll === 20) return { roll, verdict: "クリティカル！（大成功）", emoji: "🌟" };
  if (roll >= 15) return { roll, verdict: "成功！", emoji: "✨" };
  if (roll >= 8) return { roll, verdict: "まずまず（部分的成功）", emoji: "🎲" };
  if (roll >= 2) return { roll, verdict: "失敗…", emoji: "💥" };
  return { roll, verdict: "ファンブル！（大失敗）", emoji: "💀" };
}

export function formatHpBar(hp: number, maxHp: number): string {
  const clamped = Math.max(0, Math.min(maxHp, hp));
  const filled = Math.round((clamped / maxHp) * 5);
  return `${"❤️".repeat(filled)}${"🖤".repeat(5 - filled)} **${clamped}/${maxHp}**`;
}

export function buildRpgActionButtons(
  choices: [string, string, string],
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  const buttons = choices.map((choice, idx) =>
    new ButtonBuilder()
      .setCustomId(`rpg_action_${idx}`)
      .setLabel(`${idx + 1}. ${choice.slice(0, 72)}`)
      .setStyle(disabled ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(disabled),
  );
  return new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);
}

export function buildRpgTurnEmbed(
  session: RpgSession,
  turn: RpgTurnResult,
  meta?: {
    actorName: string;
    action: string;
    diceRoll: number;
    diceVerdict: string;
    diceEmoji: string;
  },
): EmbedBuilder {
  const color =
    turn.status === "clear"
      ? 0x57f287
      : turn.status === "gameover"
        ? 0xed4245
        : 0xf1c40f;

  const titlePrefix =
    turn.status === "clear"
      ? "🏆 冒険クリア！"
      : turn.status === "gameover"
        ? "💀 ゲームオーバー…"
        : `🗡️ ${session.title}（ターン ${session.turnCount}/${session.maxTurns}）`;

  const lines: string[] = [];
  if (meta) {
    lines.push(
      `> **${meta.actorName}の行動**: ${meta.action}\n> ${meta.diceEmoji} **1d20 → ${meta.diceRoll}**（${meta.diceVerdict}）`,
    );
    lines.push("");
  }
  lines.push(turn.narration);

  const statusChanges: string[] = [];
  if (turn.hpDelta !== 0) {
    statusChanges.push(
      turn.hpDelta > 0
        ? `💚 HPが **+${turn.hpDelta}** 回復！`
        : `💔 **${Math.abs(turn.hpDelta)}** ダメージを受けた！`,
    );
  }
  if (turn.itemGained) {
    statusChanges.push(`🎒 **${turn.itemGained}** を手に入れた！`);
  }
  if (statusChanges.length > 0) {
    lines.push("", statusChanges.join(" / "));
  }

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(titlePrefix)
    .setDescription(lines.join("\n"))
    .addFields(
      { name: "HP", value: formatHpBar(session.hp, session.maxHp), inline: true },
      {
        name: "🎒 所持品",
        value: session.inventory.length > 0 ? session.inventory.join("、") : "なし",
        inline: true,
      },
      { name: "🎯 目標", value: session.goal },
    );

  if (turn.status === "ongoing") {
    embed.setFooter({
      text: "下のボタンで行動を選ぶか、自由にメッセージを入力して行動できます（雑談は先頭に //）",
    });
  } else {
    embed.setFooter({
      text: `冒険終了（全 ${session.turnCount} ターン）• また遊ぶには /rpg start`,
    });
  }

  return embed;
}

async function disablePreviousButtons(session: RpgSession): Promise<void> {
  if (!session.lastPromptMessage) return;
  const prev = session.lastPromptMessage;
  session.lastPromptMessage = undefined;
  await prev
    .edit({
      components: [buildRpgActionButtons(session.currentChoices, true)],
    })
    .catch(() => {});
}

async function executeRpgAction(
  session: RpgSession,
  actorName: string,
  action: string,
  sendTurnMessage: (payload: {
    embeds: EmbedBuilder[];
    components: ActionRowBuilder<ButtonBuilder>[];
  }) => Promise<Message>,
): Promise<void> {
  session.busy = true;
  try {
    await disablePreviousButtons(session);

    const dice = rollD20();
    const nextTurnNum = session.turnCount + 1;

    const result = await advanceRpgTurn({
      world: session.world,
      title: session.title,
      goal: session.goal,
      hp: session.hp,
      maxHp: session.maxHp,
      inventory: session.inventory,
      turnCount: nextTurnNum,
      maxTurns: session.maxTurns,
      recentLog: session.recentLog,
      actorName,
      action,
      diceRoll: dice.roll,
      diceVerdict: dice.verdict,
    });

    session.turnCount = nextTurnNum;
    session.hp = Math.max(0, Math.min(session.maxHp, session.hp + result.hpDelta));
    if (result.itemGained && !session.inventory.includes(result.itemGained)) {
      session.inventory.push(result.itemGained);
    }
    if (session.hp <= 0) {
      result.status = "gameover";
    }

    session.recentLog.push(
      `[T${nextTurnNum}] ${actorName}「${action}」(1d20=${dice.roll}) -> ${result.narration.slice(0, 120)}`,
    );
    session.currentChoices = result.choices;

    const embed = buildRpgTurnEmbed(session, result, {
      actorName,
      action,
      diceRoll: dice.roll,
      diceVerdict: dice.verdict,
      diceEmoji: dice.emoji,
    });

    const isOngoing = result.status === "ongoing";
    const sent = await sendTurnMessage({
      embeds: [embed],
      components: isOngoing ? [buildRpgActionButtons(result.choices, false)] : [],
    });

    if (isOngoing) {
      session.lastPromptMessage = sent;
    } else {
      sessions.delete(session.channelId);
    }
  } finally {
    session.busy = false;
  }
}

export async function handleRpgButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("rpg_action_")) return false;

  const session = sessions.get(interaction.channelId);
  if (!session) {
    await interaction.reply({
      content: "この冒険はすでに終了しています（`/rpg start` で新しく始められます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (session.busy) {
    await interaction.reply({
      content: "前の行動を処理中です。少しだけ待ってください！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const choiceIdx = Number(interaction.customId.replace("rpg_action_", ""));
  const action = session.currentChoices[choiceIdx];
  if (!action) return true;

  const actorName =
    interaction.user.displayName || interaction.user.username;

  await interaction.deferReply();

  try {
    await executeRpgAction(session, actorName, action, (payload) =>
      interaction.editReply(payload),
    );
  } catch (error) {
    console.error("Gemini API error (rpg button):", error);
    await interaction.editReply(formatErrorMessage(error));
  }
  return true;
}

export async function handleRpgMessage(message: Message): Promise<boolean> {
  const session = sessions.get(message.channelId);
  if (!session) return false;

  const text = message.content.trim();
  if (!text || text.startsWith("//")) return true;

  if (session.busy) {
    await message.react("⏳").catch(() => {});
    return true;
  }

  const actorName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;

  if ("sendTyping" in message.channel) {
    await message.channel.sendTyping().catch(() => {});
  }

  try {
    await executeRpgAction(session, actorName, text, (payload) =>
      message.reply(payload),
    );
  } catch (error) {
    console.error("Gemini API error (rpg message):", error);
    await message.reply(formatErrorMessage(error));
  }
  return true;
}
