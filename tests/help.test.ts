import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HELP_SELECT_CUSTOM_ID,
  buildHelpEmbed,
  buildHelpSelectMenu,
  type HelpCategory,
} from "../src/commands/help.js";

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
});
