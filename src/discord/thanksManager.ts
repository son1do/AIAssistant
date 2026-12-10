import {
  MessageFlags,
  type MessageContextMenuCommandInteraction,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import {
  addGuildCoins,
  recordGuildThanks,
  type GuildThanksUserEntry,
} from "../state.js";
import { formatVcMonthKey } from "./vcStatsManager.js";

export const THANKS_TIP_COINS = 30;
export const THANKS_COOLDOWN_MS = 60_000;

const sentPairs = new Set<string>();
const senderCooldowns = new Map<string, number>();

export function resetThanksGuardsForTests(): void {
  sentPairs.clear();
  senderCooldowns.clear();
}

export function isThanksEmoji(emojiName?: string | null): boolean {
  if (!emojiName) return false;
  return emojiName === "🙏" || emojiName.startsWith("🙏");
}

export interface SendThanksResult {
  ok: boolean;
  reason?: string;
  coinsAwarded: number;
  receiverStats?: GuildThanksUserEntry;
}

export function sendThanksTip(input: {
  guildId: string;
  messageId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  toIsBot?: boolean;
  now?: number;
}): SendThanksResult {
  const now = input.now ?? Date.now();
  if (input.toIsBot) {
    return {
      ok: false,
      reason: "Bot のメッセージにはありがとうチップを贈れません。",
      coinsAwarded: 0,
    };
  }
  if (input.fromUserId === input.toUserId) {
    return {
      ok: false,
      reason: "自分自身のメッセージにはありがとうチップを贈れません。",
      coinsAwarded: 0,
    };
  }

  const pairKey = `${input.messageId}:${input.fromUserId}`;
  if (sentPairs.has(pairKey)) {
    return {
      ok: false,
      reason: "このメッセージにはすでにありがとうを贈っています。",
      coinsAwarded: 0,
    };
  }

  const cdKey = `${input.guildId}:${input.fromUserId}`;
  const lastAt = senderCooldowns.get(cdKey) ?? 0;
  if (now - lastAt < THANKS_COOLDOWN_MS) {
    const waitSec = Math.ceil((THANKS_COOLDOWN_MS - (now - lastAt)) / 1000);
    return {
      ok: false,
      reason: `ありがとうチップは ${waitSec} 秒後にまた贈れます。`,
      coinsAwarded: 0,
    };
  }

  sentPairs.add(pairKey);
  if (sentPairs.size > 2000) {
    const oldest = sentPairs.values().next().value;
    if (oldest) sentPairs.delete(oldest);
  }
  senderCooldowns.set(cdKey, now);

  const month = formatVcMonthKey(new Date(now));
  addGuildCoins(
    input.guildId,
    input.toUserId,
    input.toUserName,
    THANKS_TIP_COINS,
    now,
  );
  const receiverStats = recordGuildThanks({
    guildId: input.guildId,
    month,
    toUserId: input.toUserId,
    toUserName: input.toUserName,
    coinReward: THANKS_TIP_COINS,
  });

  return {
    ok: true,
    coinsAwarded: THANKS_TIP_COINS,
    receiverStats,
  };
}

/**
 * Events.MessageReactionAdd フック: 🙏 リアクションで自動ありがとうチップ贈呈
 */
export async function handleThanksReaction(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<boolean> {
  if (user.bot) return false;
  if (!isThanksEmoji(reaction.emoji.name)) return false;

  const fullReaction = reaction.partial
    ? await reaction.fetch().catch(() => null)
    : reaction;
  if (!fullReaction) return false;

  const msg = fullReaction.message.partial
    ? await fullReaction.message.fetch().catch(() => null)
    : fullReaction.message;
  if (!msg?.guildId || !msg.author) return false;

  const fromName =
    msg.guild?.members.cache.get(user.id)?.displayName ||
    ("displayName" in user && user.displayName) ||
    user.username ||
    user.id;
  const toName =
    msg.member?.displayName || msg.author.displayName || msg.author.username;

  const res = sendThanksTip({
    guildId: msg.guildId,
    messageId: msg.id,
    fromUserId: user.id,
    fromUserName: fromName,
    toUserId: msg.author.id,
    toUserName: toName,
    toIsBot: msg.author.bot,
  });

  if (!res.ok || !res.receiverStats) return false;

  if (msg.channel.isTextBased() && "send" in msg.channel) {
    await msg.channel
      .send({
        content: `🙏 **${fromName}** さんから **${toName}** さんへ「ありがとう」チップ（**+${res.coinsAwarded} C** / 今月 **${res.receiverStats.count} 回目**）が贈られました！`,
        allowedMentions: { parse: [] },
      })
      .catch(() => {});
  }
  return true;
}

/**
 * 右クリックメニュー「🙏 ありがとうを送る」ハンドラ
 */
export async function handleThanksContextMenu(
  interaction: MessageContextMenuCommandInteraction,
): Promise<void> {
  if (!interaction.guildId || !interaction.guild) {
    await interaction.reply({
      content: "この機能はサーバー内でのみ利用できます。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const targetMsg = interaction.targetMessage;
  const fromName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;
  const toName =
    targetMsg.member?.displayName ||
    targetMsg.author.displayName ||
    targetMsg.author.username;

  const res = sendThanksTip({
    guildId: interaction.guildId,
    messageId: targetMsg.id,
    fromUserId: interaction.user.id,
    fromUserName: fromName,
    toUserId: targetMsg.author.id,
    toUserName: toName,
    toIsBot: targetMsg.author.bot,
  });

  if (!res.ok || !res.receiverStats) {
    await interaction.reply({
      content: `⚠️ ${res.reason}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    content: `🙏 **${fromName}** さんから <@${targetMsg.author.id}> さんへ「ありがとう」チップ（**+${res.coinsAwarded} C** / 今月 **${res.receiverStats.count} 回目**）を贈りました！`,
    allowedMentions: { parse: [] },
  });
}
