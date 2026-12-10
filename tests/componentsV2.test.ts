import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import { buildHelpV2Payload } from "../src/commands/help.js";
import { buildEventV2Payload } from "../src/discord/eventManager.js";
import {
  buildQaPanelV2Payload,
  buildQaQuestionV2Payload,
} from "../src/discord/qaManager.js";
import { buildRolePanelV2Payload } from "../src/discord/rolePanel.js";
import { buildSchedulePollV2Payload } from "../src/discord/schedulePoll.js";
import {
  aggregateGuildStats,
  buildGuildStatsV2Payload,
} from "../src/discord/statsManager.js";
import { buildSuggestionV2Payload } from "../src/discord/suggestManager.js";
import { buildTicketPanelV2Payload } from "../src/discord/ticketManager.js";
import { buildVerifyPanelV2Payload } from "../src/discord/verifyPanel.js";

describe("Components V2 payloads", () => {
  const fakeGuild = {
    emojis: {
      cache: new Map([
        ["e1", { id: "101", name: "join", animated: true }],
        ["e2", { id: "102", name: "ok", animated: false }],
        ["e3", { id: "103", name: "wait", animated: true }],
        ["e4", { id: "104", name: "cancel", animated: false }],
        ["e5", { id: "105", name: "lock", animated: false }],
      ]),
    },
  };

  it("全 V2 パネルが IsComponentsV2 フラグと有効な JSON コンポーネントを生成し標準 Unicode 絵文字を使用する", () => {
    const verify = buildVerifyPanelV2Payload(
      { roleId: "r-1", challenge: true },
      fakeGuild as never,
    );
    assert.equal(verify.flags, MessageFlags.IsComponentsV2);
    const verifyJson = JSON.stringify(verify.components[0].toJSON());
    assert.ok(verifyJson.includes("✅"));
    assert.equal(verifyJson.includes("102"), false);

    const ticket = buildTicketPanelV2Payload(
      "問い合わせ",
      undefined,
      fakeGuild as never,
    );
    assert.equal(ticket.flags, MessageFlags.IsComponentsV2);
    const ticketJson = JSON.stringify(ticket.components[0].toJSON());
    assert.ok(ticketJson.includes("⚡"));
    assert.equal(ticketJson.includes("101"), false);

    const rolePanel = buildRolePanelV2Payload(
      "ロール選択",
      [
        { id: "r-1", name: "Apex" },
        { id: "r-2", name: "Valorant" },
      ],
      undefined,
      fakeGuild as never,
    );
    assert.equal(rolePanel.flags, MessageFlags.IsComponentsV2);
    const rpJson = JSON.stringify(rolePanel.components[0].toJSON());
    assert.ok(rpJson.includes("rolepanel_toggle_r-1"));
    assert.ok(rpJson.includes("rolepanel_toggle_r-2"));

    const help = buildHelpV2Payload("overview", "ch-1", "g-1");
    assert.equal(help.flags, MessageFlags.IsComponentsV2);
    assert.ok(
      JSON.stringify(help.components[0].toJSON()).includes(
        "help_category_select",
      ),
    );

    const schedule = buildSchedulePollV2Payload(
      {
        id: "abcd1234",
        channelId: "ch-1",
        creatorId: "u-1",
        title: "ゲーム会",
        candidates: ["12/10", "12/11"],
        responses: {},
        closed: false,
        createdAt: Date.now(),
      },
      fakeGuild as never,
    );
    assert.equal(schedule.flags, MessageFlags.IsComponentsV2);
    assert.ok(
      JSON.stringify(schedule.components[0].toJSON()).includes(
        "sched_open_abcd1234",
      ),
    );

    const event = buildEventV2Payload(
      {
        id: "ev1234",
        channelId: "ch-1",
        creatorId: "u-1",
        title: "忘年会",
        eventAt: Date.now() + 86400_000,
        rsvps: {},
        closed: false,
        reminded24h: false,
        reminded1h: false,
        createdAt: Date.now(),
      },
      fakeGuild as never,
    );
    assert.equal(event.flags, MessageFlags.IsComponentsV2);

    const qaPanel = buildQaPanelV2Payload({}, fakeGuild as never);
    assert.equal(qaPanel.flags, MessageFlags.IsComponentsV2);

    const qaQ = buildQaQuestionV2Payload(
      {
        id: "qa1",
        number: 1,
        guildId: "g-1",
        channelId: "ch-1",
        question: "好きなゲームは？",
        status: "open",
        createdAt: Date.now(),
      },
      { guild: fakeGuild as never },
    );
    assert.equal(qaQ.flags, MessageFlags.IsComponentsV2);

    const sug = buildSuggestionV2Payload(
      {
        id: "sug1",
        number: 1,
        guildId: "g-1",
        channelId: "ch-1",
        authorId: "u-1",
        authorName: "Alice",
        anonymous: false,
        title: "新チャンネル案",
        body: "雑談チャンネルを追加してほしい",
        status: "open",
        upvotes: ["u-1"],
        downvotes: [],
        createdAt: Date.now(),
      },
      fakeGuild as never,
    );
    assert.equal(sug.flags, MessageFlags.IsComponentsV2);
    assert.ok(
      JSON.stringify(sug.components[0].toJSON()).includes(
        "suggest_select:sug1",
      ),
    );

    const summary = aggregateGuildStats({}, 7);
    const stats = buildGuildStatsV2Payload(
      "テストサーバー",
      summary,
      "trend",
      fakeGuild as never,
    );
    assert.equal(stats.flags, MessageFlags.IsComponentsV2);
  });
});
