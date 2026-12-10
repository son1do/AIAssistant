import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { messageContextCommands } from "../src/commands/contextMenus.js";
import {
  buildMonthlyRecapEmbed,
  collectMonthlyRecapData,
} from "../src/discord/recapGenerator.js";
import {
  isThanksEmoji,
  resetThanksGuardsForTests,
  sendThanksTip,
  THANKS_COOLDOWN_MS,
  THANKS_TIP_COINS,
} from "../src/discord/thanksManager.js";
import { formatVcMonthKey } from "../src/discord/vcStatsManager.js";
import {
  clearGuildCoins,
  getGuildCoinUser,
  resetCommunityExtrasForTests,
} from "../src/state.js";

describe("メンバー間「ありがとう（サンクス）」チップ送信 ＆ /recap 統合", () => {
  it("🙏 絵文字判定・自演/Bot/二重送信/クールダウン防止・コイン＆月間集計が動作する", () => {
    assert.equal(isThanksEmoji("🙏"), true);
    assert.equal(isThanksEmoji("🙏🏻"), true);
    assert.equal(isThanksEmoji("👍"), false);

    const gid = "g-thanks-1";
    clearGuildCoins(gid);
    resetCommunityExtrasForTests();
    resetThanksGuardsForTests();

    const t0 = Date.UTC(2026, 11, 10, 12, 0, 0);
    // 自演・Bot は拒否
    assert.equal(
      sendThanksTip({
        guildId: gid,
        messageId: "m1",
        fromUserId: "u1",
        fromUserName: "Alice",
        toUserId: "u1",
        toUserName: "Alice",
        now: t0,
      }).ok,
      false,
    );
    assert.equal(
      sendThanksTip({
        guildId: gid,
        messageId: "m1",
        fromUserId: "u1",
        fromUserName: "Alice",
        toUserId: "bot1",
        toUserName: "Bot",
        toIsBot: true,
        now: t0,
      }).ok,
      false,
    );

    // 正常送信
    const ok1 = sendThanksTip({
      guildId: gid,
      messageId: "m1",
      fromUserId: "u1",
      fromUserName: "Alice",
      toUserId: "u2",
      toUserName: "Bob",
      now: t0,
    });
    assert.equal(ok1.ok, true);
    assert.equal(ok1.coinsAwarded, THANKS_TIP_COINS);
    assert.equal(ok1.receiverStats?.count, 1);
    assert.equal(getGuildCoinUser(gid, "u2")?.balance, THANKS_TIP_COINS);

    // 同一メッセージ二重送信は拒否
    assert.equal(
      sendThanksTip({
        guildId: gid,
        messageId: "m1",
        fromUserId: "u1",
        fromUserName: "Alice",
        toUserId: "u2",
        toUserName: "Bob",
        now: t0 + THANKS_COOLDOWN_MS + 1000,
      }).ok,
      false,
    );

    // クールダウン中の別メッセージも拒否
    assert.equal(
      sendThanksTip({
        guildId: gid,
        messageId: "m2",
        fromUserId: "u1",
        fromUserName: "Alice",
        toUserId: "u2",
        toUserName: "Bob",
        now: t0 + 10_000,
      }).ok,
      false,
    );

    // クールダウン経過後の別メッセージは成功
    const ok2 = sendThanksTip({
      guildId: gid,
      messageId: "m2",
      fromUserId: "u1",
      fromUserName: "Alice",
      toUserId: "u2",
      toUserName: "Bob",
      now: t0 + THANKS_COOLDOWN_MS + 1000,
    });
    assert.equal(ok2.ok, true);
    assert.equal(ok2.receiverStats?.count, 2);
    assert.equal(getGuildCoinUser(gid, "u2")?.balance, THANKS_TIP_COINS * 2);

    // /recap 月間新聞にサンクス MVP が掲載されること
    const month = formatVcMonthKey(new Date(t0));
    const recap = collectMonthlyRecapData(gid, month);
    assert.equal(recap.totalThanks, 2);
    assert.equal(recap.thanksTop?.[0]?.userName, "Bob");
    const embed = buildMonthlyRecapEmbed("テスト鯖", recap, "今月もありがとう！");
    const fields = embed.data.fields ?? [];
    assert.ok(fields.some((f) => f.name.includes("サンクス") && f.value.includes("Bob")));

    // コンテキストメニュー上限（5個以内）＆登録確認
    assert.ok(messageContextCommands.length <= 5);
    assert.ok(
      messageContextCommands.some((c) => c.data.name === "🙏 ありがとうを送る"),
    );
  });
});
