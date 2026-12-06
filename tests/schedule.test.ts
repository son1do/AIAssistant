import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSchedulePollEmbed,
  evaluateScheduleCandidates,
  nextScheduleMark,
  parseScheduleCandidates,
} from "../src/discord/schedulePoll.js";
import {
  deleteSchedulePollForTest,
  getSchedulePoll,
  saveSchedulePoll,
  type SchedulePollEntry,
} from "../src/state.js";

describe("schedulePoll", () => {
  it("候補日文字列をカンマ・読点・改行で分割し、スラッシュ付き日付を壊さず重複除去できる", () => {
    const parsed = parseScheduleCandidates(
      "12/10(木) 21:00, 12/11(金) 21:00、12/12(土) 20:00\n12/10(木) 21:00",
    );
    assert.deepEqual(parsed, [
      "12/10(木) 21:00",
      "12/11(金) 21:00",
      "12/12(土) 20:00",
    ]);
  });

  it("○△×マークのトグル遷移と最適日（全員OK / おすすめ）ハイライトが正しく動く", () => {
    assert.equal(nextScheduleMark(undefined), "ok");
    assert.equal(nextScheduleMark("ok"), "maybe");
    assert.equal(nextScheduleMark("maybe"), "ng");
    assert.equal(nextScheduleMark("ng"), undefined);

    const poll: SchedulePollEntry = {
      id: "__test_sched_001__",
      channelId: "ch1",
      creatorId: "u1",
      title: "ゲーム会",
      candidates: ["12/10(木) 21:00", "12/11(金) 21:00", "12/12(土) 20:00"],
      responses: {
        u1: { name: "太郎", marks: { "0": "ok", "1": "ok", "2": "maybe" } },
        u2: { name: "花子", marks: { "0": "ng", "1": "ok", "2": "ok" } },
      },
      closed: false,
      createdAt: 1_700_000_000_000,
    };

    try {
      saveSchedulePoll(poll);
      assert.equal(getSchedulePoll(poll.id)?.title, "ゲーム会");

      const scores = evaluateScheduleCandidates(poll);
      assert.equal(scores[0].isBest, false);
      assert.equal(scores[1].isAllOk, true);
      assert.equal(scores[1].isBest, true);
      assert.equal(scores[2].isBest, false);

      const embed = buildSchedulePollEmbed(poll).toJSON();
      assert.match(embed.description ?? "", /全員 OK の最適日.*12\/11\(金\) 21:00/);
      assert.match(embed.fields?.[1].name ?? "", /全員OK/);
    } finally {
      deleteSchedulePollForTest(poll.id);
    }
  });
});
