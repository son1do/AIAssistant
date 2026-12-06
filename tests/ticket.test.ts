import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildTicketCloseComponents,
  buildTicketPanelComponents,
  buildTicketPanelEmbed,
  buildTicketThreadName,
  formatTicketTranscript,
  TICKET_CLOSE_BUTTON_PREFIX,
  TICKET_OPEN_BUTTON_ID,
} from "../src/discord/ticketManager.js";
import {
  getGuildTicketConfig,
  incrementGuildTicketCounter,
  removeGuildTicketConfig,
  setGuildTicketConfig,
} from "../src/state.js";

describe("ticketManager", () => {
  it("スレッド名生成・トランスクリプト整形・パネル/クローズUI構築が正しく動く", () => {
    assert.equal(
      buildTicketThreadName(1, "ロール の相談"),
      "🎫-0001-ロール-の相談",
    );
    assert.equal(buildTicketThreadName(42, "a".repeat(120)).length <= 100, true);

    const transcript = formatTicketTranscript("🎫-0001-相談", "admin#0001", [
      {
        timestampIso: "2026-12-07T01:00:00.000Z",
        authorTag: "alice#0001",
        content: "こんにちは",
        attachmentUrls: ["https://cdn.example.com/a.png"],
      },
      {
        timestampIso: "2026-12-07T01:05:00.000Z",
        authorTag: "admin#0001",
        content: "対応しました！",
      },
    ]);
    assert.match(transcript, /=== Ticket Transcript: 🎫-0001-相談 ===/);
    assert.match(transcript, /Messages: 2/);
    assert.match(transcript, /alice#0001: こんにちは/);
    assert.match(transcript, /https:\/\/cdn\.example\.com\/a\.png/);

    const panelEmbed = buildTicketPanelEmbed("目安箱", "気軽にどうぞ").toJSON();
    assert.match(panelEmbed.title ?? "", /目安箱/);
    assert.match(panelEmbed.description ?? "", /気軽にどうぞ/);

    const openBtn = buildTicketPanelComponents()[0].toJSON().components[0];
    assert.equal(
      "custom_id" in openBtn && openBtn.custom_id,
      TICKET_OPEN_BUTTON_ID,
    );

    const closeBtn = buildTicketCloseComponents("u999", true)[0].toJSON()
      .components[0];
    assert.equal(
      "custom_id" in closeBtn && closeBtn.custom_id,
      `${TICKET_CLOSE_BUTTON_PREFIX}u999`,
    );
    assert.equal("disabled" in closeBtn && closeBtn.disabled, true);
  });

  it("サーバー別チケット設定と通番インクリメントの永続化が正しく動く", () => {
    const guildId = `__test_ticket_guild_${Date.now()}__`;
    try {
      removeGuildTicketConfig(guildId);
      setGuildTicketConfig({
        guildId,
        supportRoleId: "role-mod",
        logChannelId: "ch-log",
        counter: 0,
        updatedAt: Date.now(),
      });

      assert.equal(incrementGuildTicketCounter(guildId), 1);
      assert.equal(incrementGuildTicketCounter(guildId), 2);
      const loaded = getGuildTicketConfig(guildId);
      assert.equal(loaded?.counter, 2);
      assert.equal(loaded?.supportRoleId, "role-mod");

      assert.equal(removeGuildTicketConfig(guildId), true);
      assert.equal(getGuildTicketConfig(guildId), undefined);
    } finally {
      removeGuildTicketConfig(guildId);
    }
  });
});
