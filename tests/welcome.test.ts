import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLeaveEmbed,
  buildWelcomeEmbed,
  renderWelcomeTemplate,
} from "../src/discord/welcomeManager.js";
import {
  getGuildWelcomeConfig,
  removeGuildWelcomeConfig,
  setGuildWelcomeConfig,
} from "../src/state.js";

describe("welcomeManager", () => {
  it("テンプレート変数展開とウェルカム・退出 Embed 構築が正しく動く", () => {
    const rendered = renderWelcomeTemplate(
      "ようこそ {user} さん！\\n{server} の {memberCount} 人目（{username}）です",
      {
        userMention: "<@123>",
        username: "太郎",
        serverName: "テスト鯖",
        memberCount: 42,
      },
    );
    assert.equal(
      rendered,
      "ようこそ <@123> さん！\nテスト鯖 の 42 人目（太郎）です",
    );

    const welcomeEmbed = buildWelcomeEmbed({
      username: "太郎",
      serverName: "テスト鯖",
      memberCount: 42,
      body: rendered,
      autoRoleId: "role-member",
    }).toJSON();
    assert.match(welcomeEmbed.title ?? "", /太郎/);
    assert.match(welcomeEmbed.fields?.[0]?.value ?? "", /<@&role-member>/);

    const leaveEmbed = buildLeaveEmbed({
      username: "太郎",
      serverName: "テスト鯖",
      memberCount: 41,
      body: "太郎さんが退出しました",
    }).toJSON();
    assert.match(leaveEmbed.title ?? "", /退出/);
    assert.match(leaveEmbed.footer?.text ?? "", /41/);
  });

  it("サーバー別ウェルカム設定の永続化と解除が正しく動く", () => {
    const guildId = `__test_welcome_guild_${Date.now()}__`;
    try {
      removeGuildWelcomeConfig(guildId);
      setGuildWelcomeConfig({
        guildId,
        channelId: "ch-welcome-1",
        welcomeMessage: "ようこそ {user}！",
        sendLeave: false,
        autoRoleId: "role-1",
        updatedAt: Date.now(),
      });
      const loaded = getGuildWelcomeConfig(guildId);
      assert.ok(loaded);
      assert.equal(loaded.channelId, "ch-welcome-1");
      assert.equal(loaded.sendLeave, false);
      assert.equal(loaded.autoRoleId, "role-1");

      assert.equal(removeGuildWelcomeConfig(guildId), true);
      assert.equal(getGuildWelcomeConfig(guildId), undefined);
    } finally {
      removeGuildWelcomeConfig(guildId);
    }
  });
});
