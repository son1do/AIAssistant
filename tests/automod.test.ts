import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractDiscordInviteCodes,
  recordAndCheckSpam,
  resetSpamTrackerForTest,
} from "../src/discord/autoMod.js";
import {
  getGuildAutoModConfig,
  removeGuildAutoModConfig,
  setGuildAutoModConfig,
} from "../src/state.js";

describe("autoMod", () => {
  it("Discord 招待リンクを各種ドメイン形式から抽出し、通常 URL は誤検知しない", () => {
    assert.deepEqual(
      extractDiscordInviteCodes("来てね！ https://discord.gg/abc123XY"),
      ["abc123XY"],
    );
    assert.deepEqual(
      extractDiscordInviteCodes(
        "discord.com/invite/MyServer-1 と https://discordapp.com/invite/Test99",
      ),
      ["MyServer-1", "Test99"],
    );
    assert.deepEqual(
      extractDiscordInviteCodes("https://example.com/invite/abc123"),
      [],
    );
  });

  it("スライディングウィンドウで連投スパムを検知し、クールダウンと時間経過で正しく振る舞う", () => {
    const guildId = "g-spam-test";
    const userId = "u-spam-test";
    resetSpamTrackerForTest(guildId, userId);

    const t0 = 1_700_000_000_000;
    // 5秒間に4件でスパム判定
    assert.equal(recordAndCheckSpam(guildId, userId, t0, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, t0 + 1000, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, t0 + 2000, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, t0 + 3000, 4, 5), true);

    // 発火直後のクールダウン（10秒）内は再発火しない
    assert.equal(recordAndCheckSpam(guildId, userId, t0 + 3100, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, t0 + 3200, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, t0 + 3300, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, t0 + 3400, 4, 5), false);

    // クールダウン経過後に再び連投すれば検知される
    const tLater = t0 + 20_000;
    assert.equal(recordAndCheckSpam(guildId, userId, tLater, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, tLater + 500, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, tLater + 1000, 4, 5), false);
    assert.equal(recordAndCheckSpam(guildId, userId, tLater + 1500, 4, 5), true);

    resetSpamTrackerForTest(guildId, userId);
  });

  it("サーバー別 AutoMod 設定の永続化と解除が正しく動く", () => {
    const guildId = `__test_automod_guild_${Date.now()}__`;
    try {
      removeGuildAutoModConfig(guildId);
      setGuildAutoModConfig({
        guildId,
        blockInvites: true,
        blockSpam: true,
        spamMaxMessages: 6,
        spamWindowSec: 10,
        deleteOffending: false,
        updatedAt: Date.now(),
      });
      const loaded = getGuildAutoModConfig(guildId);
      assert.ok(loaded);
      assert.equal(loaded.spamMaxMessages, 6);
      assert.equal(loaded.deleteOffending, false);

      assert.equal(removeGuildAutoModConfig(guildId), true);
      assert.equal(getGuildAutoModConfig(guildId), undefined);
    } finally {
      removeGuildAutoModConfig(guildId);
    }
  });
});
