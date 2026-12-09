import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildEmojiRankingEmbed,
  buildUnusedEmojiEmbed,
  extractCustomEmojisFromContent,
  recordMessageEmojiAndStickerUsage,
  recordReactionEmojiUsage,
} from "../src/discord/emojiStats.js";
import { clearGuildEmojiUsage, getGuildEmojiUsage } from "../src/state.js";

describe("emojiStats", () => {
  it("extractCustomEmojisFromContent が通常・アニメ絵文字を抽出し同一メッセージ内上限を適用する", () => {
    const content =
      "おはよう <:kusa:123456789012345678> <:kusa:123456789012345678> <:kusa:123456789012345678> <:kusa:123456789012345678> <a:party:987654321098765432>";
    const res = extractCustomEmojisFromContent(content);
    assert.equal(res.length, 2);
    const kusa = res.find((e) => e.id === "123456789012345678");
    const party = res.find((e) => e.id === "987654321098765432");
    assert.equal(kusa?.count, 3); // 1メッセージあたり最大3回キャップ
    assert.equal(kusa?.animated, false);
    assert.equal(party?.count, 1);
    assert.equal(party?.animated, true);
  });

  it("メッセージ・スタンプ・リアクションの利用を自動集計しランキングと未使用一覧を構築できる", () => {
    const guildId = `g-emoji-${Date.now()}`;
    try {
      clearGuildEmojiUsage(guildId);

      // メッセージ + スタンプ
      recordMessageEmojiAndStickerUsage(
        {
          author: { bot: false } as never,
          guildId,
          content: "<:kusa:111111111111111111> <a:wave:222222222222222222>",
          stickers: new Map([
            [
              "333333333333333333",
              { id: "333333333333333333", name: "おつかれ" },
            ],
          ]) as never,
        },
        1_700_000_000_000,
      );

      // Bot メッセージは無視
      recordMessageEmojiAndStickerUsage(
        {
          author: { bot: true } as never,
          guildId,
          content: "<:kusa:111111111111111111>",
          stickers: new Map() as never,
        },
        1_700_000_001_000,
      );

      // リアクション集計（2回）
      const fakeReaction = {
        message: { guildId },
        emoji: { id: "111111111111111111", name: "kusa", animated: false },
      };
      recordReactionEmojiUsage(
        fakeReaction as never,
        { bot: false } as never,
        1_700_000_002_000,
      );
      recordReactionEmojiUsage(
        fakeReaction as never,
        { bot: false } as never,
        1_700_000_003_000,
      );

      const entries = getGuildEmojiUsage(guildId);
      assert.equal(entries.length, 3);

      const kusa = entries.find((e) => e.id === "111111111111111111");
      assert.equal(kusa?.messageCount, 1);
      assert.equal(kusa?.reactionCount, 2);

      // ランキング Embed（kusa が 3回で 1位）
      const rankEmbed = buildEmojiRankingEmbed({
        guildName: "テストサーバー",
        entries,
        filterType: "all",
        serverEmojiIds: new Set(["111111111111111111", "222222222222222222"]),
        serverStickerIds: new Set(["333333333333333333"]),
      }).toJSON();
      assert.match(rankEmbed.title ?? "", /利用ランキング/);
      assert.match(rankEmbed.description ?? "", /🥇.*:kusa:.*3回/);
      assert.match(rankEmbed.description ?? "", /おつかれ/);

      // 未使用一覧 Embed（未集計の 444444444444444444 のみ表示）
      const unusedEmbed = buildUnusedEmojiEmbed({
        guildName: "テストサーバー",
        entries,
        serverAssets: [
          { id: "111111111111111111", name: "kusa", kind: "emoji" },
          { id: "444444444444444444", name: "unused_star", kind: "emoji" },
          { id: "333333333333333333", name: "おつかれ", kind: "sticker" },
        ],
        filterType: "all",
      }).toJSON();
      assert.match(unusedEmbed.title ?? "", /未使用/);
      assert.match(unusedEmbed.description ?? "", /unused_star/);
      assert.ok(!(unusedEmbed.description ?? "").includes(":kusa:"));
      assert.match(
        unusedEmbed.description ?? "",
        /使用済み: \*\*2 件 \(67%\)\*\*/,
      );
    } finally {
      clearGuildEmojiUsage(guildId);
    }
  });
});
