import {
  EmbedBuilder,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import { type GuildEmojiUsageEntry, recordGuildEmojiUsage } from "../state.js";

const CUSTOM_EMOJI_RE = /<(a?):([a-zA-Z0-9_]+):(\d{15,22})>/g;
const MAX_SAME_EMOJI_PER_MESSAGE = 3;

export interface ExtractedCustomEmoji {
  id: string;
  name: string;
  animated: boolean;
  count: number;
}

export function extractCustomEmojisFromContent(
  content: string,
): ExtractedCustomEmoji[] {
  if (!content) return [];
  const counts = new Map<string, ExtractedCustomEmoji>();
  for (const match of content.matchAll(CUSTOM_EMOJI_RE)) {
    const animated = match[1] === "a";
    const name = match[2];
    const id = match[3];
    const existing = counts.get(id);
    if (existing) {
      if (existing.count < MAX_SAME_EMOJI_PER_MESSAGE) {
        existing.count += 1;
      }
    } else {
      counts.set(id, { id, name, animated, count: 1 });
    }
  }
  return [...counts.values()];
}

export function recordMessageEmojiAndStickerUsage(
  message: Pick<Message, "author" | "guildId" | "content" | "stickers">,
  now = Date.now(),
): void {
  if (!message.guildId || message.author?.bot) return;
  const items: Array<{
    id: string;
    name: string;
    kind: "emoji" | "sticker";
    animated?: boolean;
    source: "message" | "reaction";
    delta?: number;
  }> = [];

  for (const em of extractCustomEmojisFromContent(message.content || "")) {
    items.push({
      id: em.id,
      name: em.name,
      kind: "emoji",
      animated: em.animated,
      source: "message",
      delta: em.count,
    });
  }

  if (message.stickers && message.stickers.size > 0) {
    for (const st of message.stickers.values()) {
      items.push({
        id: st.id,
        name: st.name,
        kind: "sticker",
        source: "message",
        delta: 1,
      });
    }
  }

  if (items.length > 0) {
    recordGuildEmojiUsage(message.guildId, items, now);
  }
}

export function recordReactionEmojiUsage(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  now = Date.now(),
): void {
  if (user.bot) return;
  const guildId = reaction.message.guildId;
  const emojiId = reaction.emoji.id;
  if (!guildId || !emojiId) return;
  recordGuildEmojiUsage(
    guildId,
    [
      {
        id: emojiId,
        name: reaction.emoji.name || emojiId,
        kind: "emoji",
        animated: Boolean(reaction.emoji.animated),
        source: "reaction",
        delta: 1,
      },
    ],
    now,
  );
}

export type EmojiStatsFilterType = "all" | "emoji" | "sticker";

export interface ServerAssetSummary {
  id: string;
  name: string;
  kind: "emoji" | "sticker";
  animated?: boolean;
}

function formatAssetDisplay(asset: {
  id: string;
  name: string;
  kind: "emoji" | "sticker";
  animated?: boolean;
}): string {
  if (asset.kind === "sticker") {
    return `🏷️ **${asset.name}**`;
  }
  const prefix = asset.animated ? "a" : "";
  return `<${prefix}:${asset.name}:${asset.id}> \`:${asset.name}:\``;
}

export function buildEmojiRankingEmbed(params: {
  guildName: string;
  entries: GuildEmojiUsageEntry[];
  filterType: EmojiStatsFilterType;
  serverEmojiIds?: Set<string>;
  serverStickerIds?: Set<string>;
  limit?: number;
}): EmbedBuilder {
  const { guildName, entries, filterType, serverEmojiIds, serverStickerIds } =
    params;
  const limit = params.limit ?? 15;
  const filtered = entries
    .filter((e) => filterType === "all" || e.kind === filterType)
    .map((e) => ({
      ...e,
      total: e.messageCount + e.reactionCount,
    }))
    .filter((e) => e.total > 0)
    .sort((a, b) => b.total - a.total || b.lastUsedAt - a.lastUsedAt);

  const totalUses = filtered.reduce((s, e) => s + e.total, 0);
  const filterLabel =
    filterType === "emoji"
      ? "カスタム絵文字"
      : filterType === "sticker"
        ? "スタンプ"
        : "カスタム絵文字・スタンプ";

  const medals = ["🥇", "🥈", "🥉"];
  const lines = filtered.slice(0, limit).map((e, idx) => {
    const rank = medals[idx] ?? `**#${idx + 1}**`;
    const isExternal =
      (e.kind === "emoji" && serverEmojiIds && !serverEmojiIds.has(e.id)) ||
      (e.kind === "sticker" && serverStickerIds && !serverStickerIds.has(e.id));
    const extTag = isExternal ? " *(外部)*" : "";
    const breakdown =
      e.kind === "emoji"
        ? `💬${e.messageCount} / 👆${e.reactionCount}`
        : `送信 ${e.messageCount}回`;
    return `${rank} ${formatAssetDisplay(e)}${extTag} — **${e.total.toLocaleString()}回** (${breakdown})`;
  });

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`📊 ${guildName} — ${filterLabel}利用ランキング`)
    .setDescription(
      lines.length > 0
        ? [
            `記録種類数: **${filtered.length} 種** / 累計利用: **${totalUses.toLocaleString()} 回**`,
            "",
            ...lines,
          ].join("\n")
        : "まだ利用データがありません。カスタム絵文字やスタンプが使われると自動集計されます！",
    )
    .setFooter({
      text: "💬 メッセージ送信 / 👆 リアクション ・ 未使用確認は /emojistats unused",
    })
    .setTimestamp();
}

export function buildUnusedEmojiEmbed(params: {
  guildName: string;
  entries: GuildEmojiUsageEntry[];
  serverAssets: ServerAssetSummary[];
  filterType: EmojiStatsFilterType;
}): EmbedBuilder {
  const { guildName, entries, serverAssets, filterType } = params;
  const usedKeys = new Set(
    entries
      .filter((e) => e.messageCount + e.reactionCount > 0)
      .map((e) => `${e.kind}:${e.id}`),
  );
  const targetAssets = serverAssets.filter(
    (a) => filterType === "all" || a.kind === filterType,
  );
  const unused = targetAssets.filter((a) => !usedKeys.has(`${a.kind}:${a.id}`));
  const usedCount = targetAssets.length - unused.length;
  const usageRate =
    targetAssets.length > 0
      ? Math.round((usedCount / targetAssets.length) * 100)
      : 0;

  const filterLabel =
    filterType === "emoji"
      ? "カスタム絵文字"
      : filterType === "sticker"
        ? "スタンプ"
        : "カスタム絵文字・スタンプ";

  const previewLines = unused
    .slice(0, 30)
    .map((a) => `• ${formatAssetDisplay(a)}`);
  if (unused.length > 30) {
    previewLines.push(`…ほか **${unused.length - 30} 件**`);
  }

  return new EmbedBuilder()
    .setColor(unused.length > 0 ? 0xf59e0b : 0x22c55e)
    .setTitle(`🧹 ${guildName} — 未使用${filterLabel}一覧`)
    .setDescription(
      [
        `登録数: **${targetAssets.length} 件** / 使用済み: **${usedCount} 件 (${usageRate}%)** / 未使用: **${unused.length} 件**`,
        "",
        ...(unused.length > 0
          ? previewLines
          : ["🎉 すべての登録済み絵文字・スタンプが利用されています！"]),
      ].join("\n"),
    )
    .setFooter({
      text: "枠整理の参考に活用できます（Bot導入後の集計ベース）",
    })
    .setTimestamp();
}
