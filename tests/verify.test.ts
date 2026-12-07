import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { verifyCommand } from "../src/commands/verify.js";
import {
  buildVerifyPanelComponents,
  buildVerifyPanelEmbed,
  generateMathChallenge,
  isChallengeAnswerCorrect,
  VERIFY_CHALLENGE_PREFIX,
  VERIFY_GRANT_PREFIX,
} from "../src/discord/verifyPanel.js";

describe("verifyPanel", () => {
  it("計算クイズ生成と正誤判定（全角数字対応）が正しく動く", () => {
    const c = generateMathChallenge();
    assert.match(c.question, /^\d+ \+ \d+$/);
    assert.equal(c.answer >= 3 && c.answer <= 18, true);

    assert.equal(isChallengeAnswerCorrect("12", 12), true);
    assert.equal(isChallengeAnswerCorrect(" １２ ", 12), true);
    assert.equal(isChallengeAnswerCorrect("11", 12), false);
    assert.equal(isChallengeAnswerCorrect("abc", 12), false);
  });

  it("通常認証パネル・クイズ認証パネルの Embed とボタンが正しく構築される", () => {
    const roleId = "123456789012345678";

    const normalEmbed = buildVerifyPanelEmbed({
      roleId,
      challenge: false,
    }).toJSON();
    assert.match(normalEmbed.title ?? "", /ルール同意/);
    assert.match(normalEmbed.fields?.[0]?.value ?? "", /<@&123456789012345678>/);

    const normalBtn = buildVerifyPanelComponents(roleId, false)[0].toJSON()
      .components[0];
    assert.equal(
      "custom_id" in normalBtn && normalBtn.custom_id,
      `${VERIFY_GRANT_PREFIX}${roleId}`,
    );

    const challengeBtn = buildVerifyPanelComponents(roleId, true)[0].toJSON()
      .components[0];
    assert.equal(
      "custom_id" in challengeBtn && challengeBtn.custom_id,
      `${VERIFY_CHALLENGE_PREFIX}${roleId}`,
    );

    const json = verifyCommand.data.toJSON();
    assert.equal(json.name, "verify");
  });
});
