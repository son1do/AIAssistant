import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSuggestionComponents,
  buildSuggestionEmbed,
  toggleSuggestionVote,
  updateSuggestionStatus,
} from "../src/discord/suggestManager.js";
import {
  getGuildSuggestConfig,
  getGuildSuggestion,
  getGuildSuggestionsByGuild,
  nextGuildSuggestionNumber,
  removeGuildSuggestConfig,
  removeGuildSuggestion,
  setGuildSuggestConfig,
  upsertGuildSuggestion,
} from "../src/state.js";
import type { GuildSuggestionEntry } from "../src/state/types.js";

describe("suggestManager", () => {
  it("投票のトグル・賛否切替・匿名投稿の非露出・管理者ステータス更新が正しく動く", () => {
    const base: GuildSuggestionEntry = {
      id: "s-1",
      number: 1,
      guildId: "g-1",
      channelId: "ch-1",
      authorId: "u-secret",
      authorName: "SecretName",
      anonymous: true,
      title: "ゲーム大会を開きたい",
      body: "月末にみんなでワードウルフ大会をやりませんか？",
      status: "open",
      upvotes: [],
      downvotes: [],
      createdAt: 1_700_000_000_000,
    };

    // 賛成票追加
    const up1 = toggleSuggestionVote(base, "u1", "up");
    assert.deepEqual(up1.upvotes, ["u1"]);
    assert.deepEqual(up1.downvotes, []);

    // 反対票へ切り替え（賛成は自動取消）
    const down1 = toggleSuggestionVote(up1, "u1", "down");
    assert.deepEqual(down1.upvotes, []);
    assert.deepEqual(down1.downvotes, ["u1"]);

    // 同じボタンを押すと取消
    const cleared = toggleSuggestionVote(down1, "u1", "down");
    assert.deepEqual(cleared.upvotes, []);
    assert.deepEqual(cleared.downvotes, []);

    // 匿名Embedに本名が出ないこと
    const anonEmbed = buildSuggestionEmbed(up1).toJSON();
    assert.ok(anonEmbed.title?.includes("#1"));
    const allText = JSON.stringify(anonEmbed);
    assert.equal(allText.includes("SecretName"), false);
    assert.ok(allText.includes("匿名メンバー"));

    // 管理者ステータス更新
    const accepted = updateSuggestionStatus(up1, "accepted", "AdminUser");
    assert.equal(accepted.status, "accepted");
    assert.equal(accepted.reviewedBy, "AdminUser");
    const accEmbed = buildSuggestionEmbed(accepted).toJSON();
    assert.ok(JSON.stringify(accEmbed).includes("採用"));
    assert.ok(JSON.stringify(accEmbed).includes("AdminUser"));

    const rows = buildSuggestionComponents(accepted);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].components.length, 2);
    assert.equal(rows[1].components.length, 3);
  });

  it("意見箱設定・連番採番・提案の永続化と削除が正しく動く", () => {
    const guildId = `guild-suggest-test-${Date.now()}`;
    const id = `${guildId}-1`;

    try {
      removeGuildSuggestConfig(guildId);
      setGuildSuggestConfig({
        guildId,
        channelId: "ch-box",
        counter: 0,
        updatedAt: Date.now(),
      });
      assert.equal(getGuildSuggestConfig(guildId)?.channelId, "ch-box");

      const num1 = nextGuildSuggestionNumber(guildId, "ch-box");
      const num2 = nextGuildSuggestionNumber(guildId, "ch-box");
      assert.equal(num1, 1);
      assert.equal(num2, 2);

      upsertGuildSuggestion({
        id,
        number: num1,
        guildId,
        channelId: "ch-box",
        authorId: "u1",
        authorName: "Alice",
        anonymous: false,
        title: "スタンプ追加案",
        body: "新しいリアクション絵文字を追加してほしい",
        status: "reviewing",
        upvotes: ["u1", "u2"],
        downvotes: [],
        createdAt: Date.now(),
      });

      const loaded = getGuildSuggestion(id);
      assert.equal(loaded?.title, "スタンプ追加案");
      assert.equal(loaded?.upvotes.length, 2);
      assert.equal(getGuildSuggestionsByGuild(guildId).length, 1);

      assert.equal(removeGuildSuggestion(id), true);
      assert.equal(removeGuildSuggestConfig(guildId), true);
    } finally {
      removeGuildSuggestion(id);
      removeGuildSuggestConfig(guildId);
    }
  });
});
