import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildRolePanelComponents,
  buildRolePanelEmbed,
  deduplicateRoleItems,
  ROLE_PANEL_BUTTON_PREFIX,
  validateRoleForPanel,
} from "../src/discord/rolePanel.js";

describe("rolePanel", () => {
  it("通常ロールを許可し、@everyone・managed・管理者権限・上位ロールを拒否できる", () => {
    const base = {
      id: "111111111111111111",
      name: "ゲーム通知",
      guildId: "999999999999999999",
      managed: false,
      position: 5,
      hasDangerousPermissions: false,
    };

    assert.deepEqual(validateRoleForPanel(base, 10, 8, false), { ok: true });

    // @everyone は不可
    assert.equal(
      validateRoleForPanel({ ...base, id: base.guildId }, 10, 8, true).ok,
      false,
    );
    // 外部連携・Botロールは不可
    assert.equal(
      validateRoleForPanel({ ...base, managed: true }, 10, 8, true).ok,
      false,
    );
    // 管理者権限ロールは不可（権限昇格防止）
    assert.equal(
      validateRoleForPanel(
        { ...base, hasDangerousPermissions: true },
        10,
        8,
        true,
      ).ok,
      false,
    );
    // Bot より上位または同順位は不可
    assert.equal(validateRoleForPanel(base, 5, 8, true).ok, false);
    // 実行者（非オーナー）より上位または同順位は不可
    assert.equal(validateRoleForPanel(base, 10, 5, false).ok, false);
    // サーバーオーナーなら実行者ロール順位は不問（Bot 順位未満なら OK）
    assert.deepEqual(validateRoleForPanel(base, 10, 1, true), { ok: true });
  });

  it("重複ロールを除去し、Embed とボタン行を正しく構築できる", () => {
    const deduped = deduplicateRoleItems([
      { id: "100000000000000001", name: "ゲーム通知" },
      { id: "100000000000000002", name: "雑談" },
      { id: "100000000000000001", name: "ゲーム通知" },
    ]);
    assert.equal(deduped.length, 2);

    const embed = buildRolePanelEmbed("通知ロール", deduped, "自由に選んでね").toJSON();
    assert.match(embed.title ?? "", /通知ロール/);
    assert.match(embed.description ?? "", /自由に選んでね/);
    assert.match(embed.description ?? "", /<@&100000000000000001>/);
    assert.match(embed.description ?? "", /<@&100000000000000002>/);

    const rows = buildRolePanelComponents(deduped);
    assert.equal(rows.length, 1);
    const buttons = rows[0].toJSON().components;
    assert.equal(buttons.length, 2);
    assert.equal(
      "custom_id" in buttons[0] && buttons[0].custom_id,
      `${ROLE_PANEL_BUTTON_PREFIX}100000000000000001`,
    );
    assert.equal("label" in buttons[1] && buttons[1].label, "雑談");
  });
});
