import {
  EmbedBuilder,
  type Message,
  type TextBasedChannel,
} from "discord.js";
import {
  getChannelSticky,
  setChannelSticky,
  type ChannelStickyConfig,
} from "../state.js";

const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const refreshingChannels = new Set<string>();

export function normalizeStickyContent(raw: string): string {
  return raw.replace(/\\n/g, "\n").trim().slice(0, 2000);
}

export function buildStickyEmbed(
  cfg: Pick<ChannelStickyConfig, "title" | "content">,
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xfbbc04)
    .setTitle(`📌 ${cfg.title?.trim() || "このチャンネルの案内"}`)
    .setDescription(cfg.content)
    .setFooter({ text: "固定案内メッセージ (/sticky)" });
}

export function cancelPendingStickyTimer(channelId: string): void {
  const timer = pendingTimers.get(channelId);
  if (timer) {
    clearTimeout(timer);
    pendingTimers.delete(channelId);
  }
}

export function clearAllPendingStickyTimers(): number {
  const count = pendingTimers.size;
  for (const timer of pendingTimers.values()) {
    clearTimeout(timer);
  }
  pendingTimers.clear();
  return count;
}

export async function refreshStickyMessage(
  channel: TextBasedChannel,
): Promise<void> {
  const channelId = channel.id;
  if (refreshingChannels.has(channelId)) return;
  const cfg = getChannelSticky(channelId);
  if (!cfg || !("send" in channel)) return;

  refreshingChannels.add(channelId);
  try {
    if (cfg.lastMessageId && "messages" in channel) {
      await channel.messages.delete(cfg.lastMessageId).catch(() => {});
    }
    const sent = await channel.send({
      embeds: [buildStickyEmbed(cfg)],
      allowedMentions: { parse: [] },
    });

    // 送信中に /sticky off されていないか再確認
    const latest = getChannelSticky(channelId);
    if (latest) {
      setChannelSticky({
        ...latest,
        lastMessageId: sent.id,
        updatedAt: Date.now(),
      });
    }
  } catch (error) {
    console.error(`[Sticky] 再掲エラー (${channelId}):`, error);
  } finally {
    refreshingChannels.delete(channelId);
  }
}

export function handleStickyOnMessage(message: Message): void {
  if (!message.guild || message.author.bot) return;

  const cfg = getChannelSticky(message.channelId);
  if (!cfg) return;

  // 連続発言時はデバウンスしてひと段落してから 1 回だけ最下部へ再掲
  cancelPendingStickyTimer(message.channelId);
  const delayMs = Math.max(3, cfg.cooldownSec || 10) * 1000;
  const timer = setTimeout(() => {
    pendingTimers.delete(message.channelId);
    void refreshStickyMessage(message.channel);
  }, delayMs);
  timer.unref();
  pendingTimers.set(message.channelId, timer);
}
