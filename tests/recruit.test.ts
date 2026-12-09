import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import {
  applyRecruitAction,
  buildRecruitComponents,
  buildRecruitEmbed,
  buildRecruitV2Payload,
  createRecruitEntry,
  getRecruitRemainingSlots,
  resolveRecruitButtonEmojis,
  updateRecruitMeta,
  updateRecruitSlots,
} from "../src/discord/recruitManager.js";
import { getGuildRecruit, removeGuildRecruit } from "../src/state.js";

describe("recruitManager", () => {
  it("募集作成・参加・満員達成通知フラグ・補欠繰り上げ・〆切が一連で正しく動作する", () => {
    const guildId = `g-recruit-${Date.now()}`;
    const entry = createRecruitEntry({
      guildId,
      channelId: "ch-1",
      title: "Apex カジュアル",
      need: 2,
      note: "21時からVCあり",
      hostId: "u-host",
      hostName: "Alice",
      includeHost: true,
      now: 1_700_000_000_000,
    });

    try {
      // 主催者込みで 1/3、残り @2
      assert.equal(entry.slots, 3);
      assert.deepEqual(entry.members, ["u-host"]);
      assert.equal(getRecruitRemainingSlots(entry), 2);
      assert.equal(getGuildRecruit(entry.id)?.title, "Apex カジュアル");

      // 1人目参加 -> 2/3（まだ満員ではない）
      const j1 = applyRecruitAction(entry, "join", "u-2");
      assert.equal(j1.ok, true);
      assert.equal(j1.becameFull, false);
      assert.equal(getRecruitRemainingSlots(j1.entry!), 1);

      // 重複参加は拒否
      const dup = applyRecruitAction(j1.entry!, "join", "u-2");
      assert.equal(dup.ok, false);

      // 2人目参加 -> 3/3 で満員達成（becameFull: true）
      const j2 = applyRecruitAction(j1.entry!, "join", "u-3");
      assert.equal(j2.ok, true);
      assert.equal(j2.becameFull, true);
      assert.equal(j2.entry!.fullNotified, true);
      assert.equal(getRecruitRemainingSlots(j2.entry!), 0);

      // 満員時の新規参加は拒否され、補欠登録できる
      const over = applyRecruitAction(j2.entry!, "join", "u-4");
      assert.equal(over.ok, false);

      const w1 = applyRecruitAction(j2.entry!, "wait", "u-4");
      assert.equal(w1.ok, true);
      assert.deepEqual(w1.entry!.waitlist, ["u-4"]);

      // 参加確定メンバーがキャンセル -> 補欠先頭 u-4 が自動繰り上げ
      const left = applyRecruitAction(w1.entry!, "leave", "u-2");
      assert.equal(left.ok, true);
      assert.equal(left.promotedUserId, "u-4");
      assert.deepEqual(left.entry!.members, ["u-host", "u-3", "u-4"]);
      assert.deepEqual(left.entry!.waitlist, []);

      // 補欠がいない状態でキャンセル -> 空きができて fullNotified リセット
      const left2 = applyRecruitAction(left.entry!, "leave", "u-3");
      assert.equal(left2.ok, true);
      assert.equal(left2.promotedUserId, undefined);
      assert.equal(left2.entry!.fullNotified, false);
      assert.equal(getRecruitRemainingSlots(left2.entry!), 1);

      // 一般メンバーは〆切不可、主催者は〆切可
      const denyClose = applyRecruitAction(left2.entry!, "close", "u-4", {
        isAdmin: false,
      });
      assert.equal(denyClose.ok, false);

      const closed = applyRecruitAction(left2.entry!, "close", "u-host");
      assert.equal(closed.ok, true);
      assert.equal(closed.entry!.closed, true);

      // 〆切後は参加不可 & 全ボタン無効
      const afterClose = applyRecruitAction(closed.entry!, "join", "u-5");
      assert.equal(afterClose.ok, false);
      const rows = buildRecruitComponents(closed.entry!);
      assert.equal(rows[0].components.length, 4);
      for (const btn of rows[0].components) {
        assert.equal(btn.toJSON().disabled, true);
      }

      const embedJson = buildRecruitEmbed(closed.entry!).toJSON();
      assert.match(embedJson.title ?? "", /Apex カジュアル/);
      assert.match(embedJson.title ?? "", /〆切/);
    } finally {
      removeGuildRecruit(entry.id);
    }
  });

  it("includeHost: false の場合は主催者を含めず指定人数ぶんの枠を作る", () => {
    const entry = createRecruitEntry({
      guildId: `g-recruit-nohost-${Date.now()}`,
      channelId: "ch-2",
      title: "雑談VC",
      need: 3,
      hostId: "u-host",
      hostName: "Bob",
      includeHost: false,
    });
    try {
      assert.equal(entry.slots, 3);
      assert.deepEqual(entry.members, []);
      assert.equal(getRecruitRemainingSlots(entry), 3);
      const embedJson = buildRecruitEmbed(entry).toJSON();
      assert.match(embedJson.title ?? "", /@3/);
    } finally {
      removeGuildRecruit(entry.id);
    }
  });

  it("Components V2 ペイロード・3タブ切替・管理セレクトメニュー・定員増減・タイトル編集・カスタム絵文字解決が動作する", () => {
    const entry = createRecruitEntry({
      guildId: `g-recruit-v2-${Date.now()}`,
      channelId: "ch-v2",
      title: "Valorant フルパ",
      need: 1,
      note: "22時から",
      hostId: "u-host",
      hostName: "Alice",
      includeHost: true,
    });
    try {
      // カスタム絵文字マッチ解決
      const fakeGuild = {
        emojis: {
          cache: new Map([
            ["e1", { id: "111", name: "ok_cat", animated: true }],
            ["e2", { id: "222", name: "wait_spin", animated: false }],
          ]),
        },
      };
      const emojis = resolveRecruitButtonEmojis(fakeGuild as never);
      assert.deepEqual(emojis.join, {
        id: "111",
        name: "ok_cat",
        animated: true,
      });
      assert.deepEqual(emojis.wait, {
        id: "222",
        name: "wait_spin",
        animated: false,
      });

      // Components V2 ペイロード検証 (members / waitlist / manage)
      const pMembers = buildRecruitV2Payload(entry, {
        tab: "members",
        mentionText: "<@&999> 募集開始！",
        emojis,
      });
      assert.equal(pMembers.flags, MessageFlags.IsComponentsV2);
      assert.equal(pMembers.components.length, 2); // mention TextDisplay + Container

      const pManage = buildRecruitV2Payload(entry, { tab: "manage", emojis });
      const manageJson = JSON.stringify(
        pManage.components.map((c) => c.toJSON()),
      );
      assert.ok(manageJson.includes(`recruit_select:${entry.id}`));

      // 定員 +1 / タイトル・メモ編集
      const expanded = updateRecruitSlots(entry, 1);
      assert.equal(expanded.ok, true);
      assert.equal(expanded.entry?.slots, 3);

      const edited = updateRecruitMeta(
        expanded.entry!,
        "Valorant ランク",
        "23時開始に変更",
      );
      assert.equal(edited.ok, true);
      assert.equal(edited.entry?.title, "Valorant ランク");
      assert.equal(edited.entry?.note, "23時開始に変更");
    } finally {
      removeGuildRecruit(entry.id);
    }
  });
});
