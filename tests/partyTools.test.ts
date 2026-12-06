import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseMemberList,
  rollDiceExpression,
  splitIntoTeams,
} from "../src/discord/partyTools.js";

describe("partyTools", () => {
  it("2d6+3 / kh / 目標値判定 / クリティカル等のダイス式を正しく評価できる", () => {
    // 2d6+3: rng が 0.5 → floor(0.5*6)+1 = 4 が2回 → 4+4+3 = 11
    const r1 = rollDiceExpression("2d6+3", () => 0.5);
    assert.ok(r1);
    assert.equal(r1.normalizedExpr, "2d6+3");
    assert.deepEqual(r1.rolls, [4, 4]);
    assert.equal(r1.total, 11);

    // 4d6kh3: 出目 [1, 6, 3, 5] → 採用 [6, 3, 5] = 14、除外 [1]
    const seq = [0.0, 0.99, 0.4, 0.7];
    let idx = 0;
    const r2 = rollDiceExpression("4d6kh3", () => seq[idx++]);
    assert.ok(r2);
    assert.deepEqual(r2.rolls, [1, 6, 3, 5]);
    assert.deepEqual(r2.keptRolls, [6, 3, 5]);
    assert.deepEqual(r2.droppedRolls, [1]);
    assert.equal(r2.total, 14);

    // 1d100<=50 で出目 3 → 成功 + クリティカル
    const r3 = rollDiceExpression("1d100<=50", () => 0.02);
    assert.ok(r3);
    assert.equal(r3.total, 3);
    assert.equal(r3.comparison?.success, true);
    assert.equal(r3.special, "critical");

    // 1d20 で出目 1 → ファンブル
    const r4 = rollDiceExpression("d20", () => 0.0);
    assert.ok(r4);
    assert.equal(r4.total, 1);
    assert.equal(r4.special, "fumble");

    // 不正・上限超過
    assert.equal(rollDiceExpression("abc"), null);
    assert.equal(rollDiceExpression("101d6"), null);
    assert.equal(rollDiceExpression("2d6kh3"), null);
  });

  it("メンバー文字列を分割・重複除去し、チームへ均等分配できる", () => {
    const members = parseMemberList("太郎, 花子、次郎 三郎\n太郎");
    assert.deepEqual(members, ["太郎", "花子", "次郎", "三郎"]);

    const teams = splitIntoTeams(["A", "B", "C", "D", "E"], 2, () => 0.5);
    assert.equal(teams.length, 2);
    assert.equal(teams[0].length, 3);
    assert.equal(teams[1].length, 2);
    assert.deepEqual([...teams[0], ...teams[1]].sort(), ["A", "B", "C", "D", "E"]);
  });
});
