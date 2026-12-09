import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  answerQaEntry,
  buildQaPanelComponents,
  buildQaPanelEmbed,
  buildQaQuestionComponents,
  buildQaQuestionEmbed,
  canAnswerQaEntry,
  createQaEntry,
  dismissQaEntry,
} from "../src/discord/qaManager.js";
import {
  getGuildQaEntry,
  removeGuildQaEntry,
  setGuildQaConfig,
} from "../src/state.js";

describe("qaManager", () => {
  it("匿名質問の作成・連番採番・回答権限判定・Q&A公開カード・非表示処理が正しく動く", () => {
    const guildId = `g-qa-${Date.now()}`;
    setGuildQaConfig({
      guildId,
      channelId: "ch-qa",
      defaultTargetId: "u-default",
      counter: 0,
      updatedAt: 1_700_000_000_000,
    });

    const q1 = createQaEntry({
      guildId,
      channelId: "ch-qa",
      question: "おすすめのキーボードはありますか？",
      targetUserId: "u-target",
      targetUserName: "Alice",
      now: 1_700_000_001_000,
    });
    const q2 = createQaEntry({
      guildId,
      channelId: "ch-qa",
      question: "好きなラーメンの味は？",
      now: 1_700_000_002_000,
    });

    try {
      assert.equal(q1.number, 1);
      assert.equal(q2.number, 2);
      assert.equal(getGuildQaEntry(q1.id)?.status, "open");

      // 回答権限チェック（宛先本人・既定担当・管理者のみ許可）
      assert.equal(canAnswerQaEntry(q1, "u-target"), true);
      assert.equal(
        canAnswerQaEntry(q1, "u-default", { defaultTargetId: "u-default" }),
        true,
      );
      assert.equal(canAnswerQaEntry(q1, "u-admin", { isAdmin: true }), true);
      assert.equal(canAnswerQaEntry(q1, "u-other"), false);

      // 未回答時は回答・非表示ボタンが付く
      assert.equal(buildQaQuestionComponents(q1)[0].components.length, 2);
      const openEmbed = buildQaQuestionEmbed(q1).toJSON();
      assert.match(openEmbed.title ?? "", /#1/);
      assert.match(openEmbed.description ?? "", /おすすめのキーボード/);

      // 回答すると綺麗な Q&A カードになりボタンが消える
      const answered = answerQaEntry(
        q1,
        "HHKB と Keychron がおすすめです！",
        "Alice",
        1_700_000_010_000,
      );
      assert.equal(answered.status, "answered");
      assert.equal(buildQaQuestionComponents(answered).length, 0);
      const ansEmbed = buildQaQuestionEmbed(answered).toJSON();
      assert.match(ansEmbed.title ?? "", /Q&A #1/);
      assert.equal(ansEmbed.fields?.length, 2);
      assert.match(ansEmbed.fields?.[1].value ?? "", /HHKB/);

      // 非表示処理
      const dismissed = dismissQaEntry(q2, "Admin", 1_700_000_020_000);
      assert.equal(dismissed.status, "dismissed");
      assert.equal(buildQaQuestionComponents(dismissed).length, 0);

      // 質問箱パネル
      const panelEmbed = buildQaPanelEmbed({
        targetUserId: "u-target",
      }).toJSON();
      assert.match(panelEmbed.title ?? "", /匿名質問箱/);
      assert.equal(buildQaPanelComponents("u-target")[0].components.length, 1);
    } finally {
      removeGuildQaEntry(q1.id);
      removeGuildQaEntry(q2.id);
    }
  });
});
