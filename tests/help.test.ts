import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HELP_SELECT_CUSTOM_ID,
  buildHelpEmbed,
  buildHelpSelectMenu,
  type HelpCategory,
} from "../src/commands/help.js";
import {
  GEMINI_BILLING_COMMAND_NAMES,
  buildCommandPayloadForGuild,
} from "../src/commands/index.js";
import { setGuildGeminiBillingDisabled } from "../src/state.js";

describe("/help category menu", () => {
  it("全5カテゴリのEmbedを生成でき、全フィールドがDiscordの1024文字制限以内である", () => {
    const categories: HelpCategory[] = [
      "overview",
      "chat",
      "games",
      "tools",
      "admin",
    ];
    for (const cat of categories) {
      const embed = buildHelpEmbed(cat, "test-channel").toJSON();
      assert.ok(embed.title && embed.title.length > 0);
      assert.ok(embed.fields && embed.fields.length >= 2);
      for (const f of embed.fields) {
        assert.ok(
          f.value.length <= 1024,
          `${cat} / ${f.name} exceeded 1024 chars (${f.value.length})`,
        );
      }
    }
  });

  it("セレクトメニューが5カテゴリを持ち、選択中カテゴリのみ default=true になる", () => {
    const rows = buildHelpSelectMenu("games");
    assert.equal(rows.length, 1);
    const menu = rows[0].toJSON().components[0] as {
      custom_id?: string;
      options?: Array<{ value: string; default?: boolean }>;
    };
    assert.equal(menu.custom_id, HELP_SELECT_CUSTOM_ID);
    assert.equal(menu.options?.length, 5);
    const defaults = (menu.options ?? []).filter((o) => o.default);
    assert.deepEqual(
      defaults.map((o) => o.value),
      ["games"],
    );
  });

  it("課金停止中サーバーでは AI コマンドと右クリックメニューが除外され、/help も無料機能のみ表示される", () => {
    const guildId = `g-help-billing-${Date.now()}`;
    try {
      const fullPayload = buildCommandPayloadForGuild(guildId) as Array<{
        name: string;
        type?: number;
      }>;
      assert.ok(fullPayload.some((c) => c.name === "ask"));
      assert.ok(fullPayload.some((c) => c.name === "birthday"));
      assert.ok(fullPayload.some((c) => c.type === 3)); // Message Context Menu

      setGuildGeminiBillingDisabled(guildId, true, {
        reason: "テスト停止",
        updatedAt: Date.now(),
        updatedBy: "test",
      });

      const restrictedPayload = buildCommandPayloadForGuild(guildId) as Array<{
        name: string;
        type?: number;
      }>;
      assert.ok(restrictedPayload.length < fullPayload.length);
      for (const cmd of restrictedPayload) {
        assert.equal(
          GEMINI_BILLING_COMMAND_NAMES.has(cmd.name),
          false,
          `AI command ${cmd.name} should be hidden`,
        );
        assert.notEqual(cmd.type, 3, "AI context menus should be hidden");
      }
      for (const freeCmd of [
        "birthday",
        "coin",
        "rank",
        "event",
        "monitor",
        "remind",
        "help",
      ]) {
        assert.ok(
          restrictedPayload.some((c) => c.name === freeCmd),
          `free command ${freeCmd} should remain available`,
        );
      }

      // /help が停止中サーバーで全5カテゴリ安全に生成され、AI項目を非表示にすること
      const categories: HelpCategory[] = [
        "overview",
        "chat",
        "games",
        "tools",
        "admin",
      ];
      for (const cat of categories) {
        const embed = buildHelpEmbed(cat, "test-channel", guildId).toJSON();
        assert.match(embed.footer?.text ?? "", /停止中/);
        for (const f of embed.fields ?? []) {
          assert.ok(
            f.value.length <= 1024,
            `${cat} / ${f.name} exceeded 1024 chars (${f.value.length})`,
          );
        }
      }
      const chatEmbed = buildHelpEmbed("chat", "test-channel", guildId).toJSON();
      assert.match(chatEmbed.description ?? "", /停止されています/);
      const gamesEmbed = buildHelpEmbed("games", "test-channel", guildId).toJSON();
      const gamesText = (gamesEmbed.fields ?? []).map((f) => f.value).join("\n");
      assert.doesNotMatch(gamesText, /\/ogiri/);
      assert.match(gamesText, /\/coin/);

      // 再開すると全コマンドが復元される
      setGuildGeminiBillingDisabled(guildId, false, {
        updatedAt: Date.now(),
        updatedBy: "test",
      });
      const restoredPayload = buildCommandPayloadForGuild(guildId) as Array<{
        name: string;
        type?: number;
      }>;
      assert.equal(restoredPayload.length, fullPayload.length);
      assert.ok(restoredPayload.some((c) => c.name === "ask"));
    } finally {
      setGuildGeminiBillingDisabled(guildId, false, {
        updatedAt: Date.now(),
        updatedBy: "test-cleanup",
      });
    }
  });
});
