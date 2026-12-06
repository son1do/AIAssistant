import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildReplyActionComponents,
  clearReplyActionContextsForTest,
  getReplyActionContext,
  parseReplyActionCustomId,
  registerReplyActionContext,
} from "../src/discord/replyActions.js";

describe("replyActions", () => {
  it("再生成・要約・翻訳・削除の4ボタンを構築し、customIdを正しくパースできる", () => {
    const ownerId = "123456789012345678";
    const rows = buildReplyActionComponents(ownerId);
    assert.equal(rows.length, 1);

    const buttons = rows[0].toJSON().components as Array<{
      custom_id?: string;
    }>;
    assert.deepEqual(
      buttons.map((b) => b.custom_id),
      [
        `replyact_regen_${ownerId}`,
        `replyact_sum_${ownerId}`,
        `replyact_trans_${ownerId}`,
        `replyact_del_${ownerId}`,
      ],
    );

    assert.deepEqual(parseReplyActionCustomId(`replyact_regen_${ownerId}`), {
      action: "regen",
      ownerUserId: ownerId,
    });
    assert.deepEqual(parseReplyActionCustomId(`replyact_del_${ownerId}`), {
      action: "del",
      ownerUserId: ownerId,
    });
    assert.equal(parseReplyActionCustomId("replyact_unknown_123456789012345678"), null);
    assert.equal(parseReplyActionCustomId("other_button"), null);
  });

  it("再生成コンテキストを保持し、TTL超過後は自動失効する", () => {
    clearReplyActionContextsForTest();
    const t0 = 1_000_000;
    registerReplyActionContext(
      "msg-1",
      { userId: "123456789012345678", channelId: "ch-1", prompt: "こんにちは" },
      t0,
    );

    const fresh = getReplyActionContext("msg-1", t0 + 1000);
    assert.equal(fresh?.prompt, "こんにちは");

    // 6時間超過で自動失効
    const expired = getReplyActionContext("msg-1", t0 + 6 * 60 * 60 * 1000 + 1);
    assert.equal(expired, undefined);
  });
});
