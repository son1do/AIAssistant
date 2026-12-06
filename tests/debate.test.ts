import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDebateComponents,
  buildDebateEmbed,
  createDebateSession,
  formatVoteBar,
  getDebateVoteTally,
} from "../src/discord/debateGame.js";

describe("debateGame", () => {
  it("投票集計・押し直しによる陣営変更・締切時の勝者表示とボタン無効化が正しく動く", () => {
    const session = createDebateSession("owner1", "heated", {
      topic: "きのこ vs たけのこ",
      sideAName: "きのこ派",
      sideBName: "たけのこ派",
      openingA: "きのこの山はチョコとクラッカーのバランスが最高！",
      openingB: "たけのこの里のクッキー生地こそ至高！",
      rebuttalA: "クッキーは重すぎる！",
      rebuttalB: "クラッカーはあっさりしすぎ！",
      closingA: "きのこに清き一票を！",
      closingB: "たけのここそ正義！",
      moderatorNote: "さあ投票しよう！",
    });

    assert.equal(getDebateVoteTally(session).total, 0);
    assert.match(formatVoteBar(session), /まだ投票はありません/);

    // 3人投票（A:2, B:1）
    session.votes.set("u1", "a");
    session.votes.set("u2", "a");
    session.votes.set("u3", "b");
    const tally1 = getDebateVoteTally(session);
    assert.equal(tally1.votesA, 2);
    assert.equal(tally1.votesB, 1);
    assert.equal(tally1.pctA, 67);
    assert.equal(tally1.pctB, 33);

    // u2 が B に変更 → A:1, B:2
    session.votes.set("u2", "b");
    const tally2 = getDebateVoteTally(session);
    assert.equal(tally2.votesA, 1);
    assert.equal(tally2.votesB, 2);

    // 締切前はボタン有効
    const openBtns = buildDebateComponents(session)[0].toJSON()
      .components as Array<{ disabled?: boolean }>;
    assert.equal(openBtns.length, 3);
    assert.ok(openBtns.every((b) => !b.disabled));

    // 締切後は勝者表示＆全ボタン無効
    session.closed = true;
    const closedEmbed = buildDebateEmbed(session).toJSON();
    assert.match(closedEmbed.description ?? "", /勝者: 🔵 たけのこ派/);
    const closedBtns = buildDebateComponents(session)[0].toJSON()
      .components as Array<{ disabled?: boolean }>;
    assert.ok(closedBtns.every((b) => b.disabled === true));
  });
});
