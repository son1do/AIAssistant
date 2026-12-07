import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterMessagesForPurge,
  purgeCommand,
  type PurgeCandidate,
} from "../src/commands/purge.js";

describe("/purge command", () => {
  it("件数上限・ユーザー絞り込み・Botのみ・キーワード・ピン留め保護・14日超スキップが正しく動く", () => {
    const now = 1_700_000_000_000;
    const day = 24 * 60 * 60 * 1000;

    const msgs: PurgeCandidate[] = [
      { id: "1", authorId: "u1", authorBot: false, content: "hello spam", pinned: false, createdTimestamp: now - 1000 },
      { id: "2", authorId: "b1", authorBot: true, content: "bot message", pinned: false, createdTimestamp: now - 2000 },
      { id: "3", authorId: "u1", authorBot: false, content: "pinned notice", pinned: true, createdTimestamp: now - 3000 },
      { id: "4", authorId: "u2", authorBot: false, content: "SPAM link", pinned: false, createdTimestamp: now - 4000 },
      { id: "5", authorId: "u1", authorBot: false, content: "old spam", pinned: false, createdTimestamp: now - 15 * day },
    ];

    // 全体から最大3件（ピン留め id=3 と 14日超 id=5 は自動除外）
    const allRes = filterMessagesForPurge(msgs, { count: 10 }, now);
    assert.deepEqual(
      allRes.deletable.map((m) => m.id),
      ["1", "2", "4"],
    );
    assert.equal(allRes.skippedPinned, 1);
    assert.equal(allRes.skippedTooOld, 1);

    // Bot のみ
    const botRes = filterMessagesForPurge(msgs, { count: 10, botsOnly: true }, now);
    assert.deepEqual(
      botRes.deletable.map((m) => m.id),
      ["2"],
    );

    // 特定ユーザーのみ
    const userRes = filterMessagesForPurge(msgs, { count: 10, targetUserId: "u1" }, now);
    assert.deepEqual(
      userRes.deletable.map((m) => m.id),
      ["1"],
    );
    assert.equal(userRes.skippedPinned, 1);
    assert.equal(userRes.skippedTooOld, 1);

    // キーワード一致（大文字小文字無視）＋件数上限 1
    const kwRes = filterMessagesForPurge(msgs, { count: 1, contains: "spam" }, now);
    assert.deepEqual(
      kwRes.deletable.map((m) => m.id),
      ["1"],
    );
  });

  it("/purge コマンド定義に count / user / bots_only / contains オプションが含まれる", () => {
    const json = purgeCommand.data.toJSON();
    assert.equal(json.name, "purge");
    const optionNames = (json.options ?? []).map((o) => o.name);
    assert.deepEqual(optionNames, ["count", "user", "bots_only", "contains"]);
  });
});
