import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_TEMP_VC_TEMPLATE,
  formatTempVcName,
} from "../src/discord/tempVc.js";
import {
  addTrackedTempVc,
  getGuildTempVcConfig,
  isTrackedTempVc,
  removeGuildTempVcConfig,
  removeTrackedTempVc,
  setGuildTempVcConfig,
} from "../src/state.js";

describe("tempVc", () => {
  it("部屋名テンプレートの {user} 置換・フォールバック・100文字制限が正しく動く", () => {
    assert.equal(formatTempVcName("{user}の部屋", "太郎"), "太郎の部屋");
    assert.equal(formatTempVcName("🎮 {USER} の作業部屋", "Alice"), "🎮 Alice の作業部屋");
    assert.equal(formatTempVcName("", "Bob"), `Bobの部屋`);
    assert.equal(formatTempVcName(DEFAULT_TEMP_VC_TEMPLATE, ""), "メンバーの部屋");
    assert.equal(formatTempVcName("{user}", "a".repeat(150)).length, 100);
  });

  it("サーバー別 TempVC 設定と追跡中の一時 VC ID の永続化・削除が正しく動く", () => {
    const guildId = `__test_tempvc_guild_${Date.now()}__`;
    const chId = `__test_tempvc_ch_${Date.now()}__`;
    try {
      removeGuildTempVcConfig(guildId);
      removeTrackedTempVc(chId);

      setGuildTempVcConfig({
        guildId,
        lobbyChannelId: "vc-lobby-1",
        categoryId: "cat-1",
        nameTemplate: "🔊 {user}の部屋",
        userLimit: 4,
        updatedAt: Date.now(),
      });
      const loaded = getGuildTempVcConfig(guildId);
      assert.ok(loaded);
      assert.equal(loaded.lobbyChannelId, "vc-lobby-1");
      assert.equal(loaded.userLimit, 4);

      addTrackedTempVc(chId);
      assert.equal(isTrackedTempVc(chId), true);
      assert.equal(removeTrackedTempVc(chId), true);
      assert.equal(isTrackedTempVc(chId), false);

      assert.equal(removeGuildTempVcConfig(guildId), true);
      assert.equal(getGuildTempVcConfig(guildId), undefined);
    } finally {
      removeGuildTempVcConfig(guildId);
      removeTrackedTempVc(chId);
    }
  });
});
