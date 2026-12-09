import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buttonRouter,
  createPrefixRouter,
  modalRouter,
  selectMenuRouter,
} from "../src/discord/interactionRouter.js";

describe("interactionRouter", () => {
  it("createPrefixRouter は最長プレフィックス優先でルーティングし未登録IDは false を返す", async () => {
    const called: string[] = [];
    const router = createPrefixRouter<{ customId: string }>([
      [
        "foo_",
        async () => {
          called.push("generic");
          return true;
        },
      ],
      [
        "foo_special_",
        async () => {
          called.push("special");
          return true;
        },
      ],
    ]);

    assert.equal(await router.dispatch({ customId: "foo_special_123" }), true);
    assert.equal(await router.dispatch({ customId: "foo_other_123" }), true);
    assert.equal(await router.dispatch({ customId: "unknown_id" }), false);
    assert.deepEqual(called, ["special", "generic"]);
  });

  it("createPrefixRouter は重複プレフィックス登録時にエラーを投げる", () => {
    assert.throws(
      () =>
        createPrefixRouter<{ customId: string }>([
          ["dup_", async () => true],
          ["dup_", async () => true],
        ]),
      /Duplicate interaction route prefix/,
    );
  });

  it("buttonRouter・modalRouter・selectMenuRouter に全主要プレフィックスが登録されている", () => {
    const sampleButtons = [
      "rpg_action_0",
      "ww_toggle_join",
      "ogiri_submit",
      "nazo_hint",
      "survival_enter_abc",
      "ranking_submit",
      "turing_vote_0",
      "ito_submit",
      "jo_join",
      "synchro_answer",
      "bluff_vote_1",
      "ins_join",
      "codenames_pick_0",
      "anison_pick_1",
      "usage_prev_2026-12",
      "launcher_ask",
      "replyact_regen_123456789012345678",
      "debate_vote_a",
      "sched_open_abcd1234",
      "event_join_123",
      "rolepanel_toggle_999",
      "ticket_open",
      "ticket_close_111",
      "verify_grant_222",
      "verify_challenge_222",
      "stats:7",
      "pet:feed",
      "gacha:single:111",
      "suggest:up:1",
      "qa:ask",
      "recruit:join:abc123",
      "intro_pick_0",
    ];
    for (const id of sampleButtons) {
      assert.ok(buttonRouter.resolve(id), `button route missing for ${id}`);
    }

    const sampleModals = [
      "ogiri_modal",
      "survival_modal_abc",
      "ranking_comment_modal",
      "ranking_custom_items_modal",
      "ranking_add_item_modal",
      "turing_modal",
      "ito_clue_modal",
      "jo_clue_modal",
      "jo_guess_modal",
      "synchro_modal",
      "synchro_custom_topic_modal",
      "launcher_ask_modal",
      "ticket_modal_create",
      "verify_modal_123_42",
      "qa_modal:ask",
      "recruit_modal:edit:abc",
      "bluff_modal",
    ];
    for (const id of sampleModals) {
      assert.ok(modalRouter.resolve(id), `modal route missing for ${id}`);
    }

    assert.ok(selectMenuRouter.resolve("help_category_select"));
    assert.ok(selectMenuRouter.resolve("pet:select:room"));
    assert.ok(selectMenuRouter.resolve("recruit_select:abc"));
    assert.ok(selectMenuRouter.resolve("suggest_select:1"));
  });
});
