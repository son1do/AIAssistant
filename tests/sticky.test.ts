import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildStickyEmbed,
  normalizeStickyContent,
} from "../src/discord/stickyManager.js";
import {
  getChannelSticky,
  removeChannelSticky,
  setChannelSticky,
} from "../src/state.js";

describe("stickyManager", () => {
  it("改行エスケープ変換とスティッキー Embed 構築が正しく動く", () => {
    assert.equal(
      normalizeStickyContent("1行目\\n2行目\\n3行目"),
      "1行目\n2行目\n3行目",
    );

    const embed = buildStickyEmbed({
      title: "雑談チャンネルの使い方",
      content: "仲良く話そう！",
    }).toJSON();
    assert.equal(embed.title, "📌 雑談チャンネルの使い方");
    assert.equal(embed.description, "仲良く話そう！");

    const defaultTitle = buildStickyEmbed({ content: "テスト" }).toJSON();
    assert.match(defaultTitle.title ?? "", /このチャンネルの案内/);
  });

  it("チャンネル別スティッキー設定の永続化と解除が正しく動く", () => {
    const chId = `__test_sticky_ch_${Date.now()}__`;
    try {
      removeChannelSticky(chId);
      setChannelSticky({
        channelId: chId,
        title: "ルール",
        content: "ネタバレは隠してね",
        lastMessageId: "msg-1",
        cooldownSec: 15,
        updatedAt: Date.now(),
      });
      const loaded = getChannelSticky(chId);
      assert.ok(loaded);
      assert.equal(loaded.title, "ルール");
      assert.equal(loaded.cooldownSec, 15);
      assert.equal(loaded.lastMessageId, "msg-1");

      const removed = removeChannelSticky(chId);
      assert.equal(removed?.lastMessageId, "msg-1");
      assert.equal(getChannelSticky(chId), undefined);
    } finally {
      removeChannelSticky(chId);
    }
  });
});
