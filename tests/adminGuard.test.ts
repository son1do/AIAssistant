import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { guardCommand } from "../src/commands/guard.js";
import {
  canBypassAdminGuard,
  isAdminGuardedButton,
  isAdminGuardedCommand,
} from "../src/discord/adminGuard.js";
import {
  isGuildAdminGuardEnabled,
  setGuildAdminGuard,
} from "../src/state.js";

describe("adminGuard", () => {
  it("設定変更系コマンドと参照系・通常コマンドを正しく分類できる", () => {
    assert.equal(isAdminGuardedCommand("usage", "now"), true);
    assert.equal(isAdminGuardedCommand("model", null), true);
    assert.equal(isAdminGuardedCommand("persona", null), true);
    assert.equal(isAdminGuardedCommand("thinking", null), true);
    assert.equal(isAdminGuardedCommand("reset", null), true);

    assert.equal(isAdminGuardedCommand("digest", "set"), true);
    assert.equal(isAdminGuardedCommand("digest", "off"), true);
    assert.equal(isAdminGuardedCommand("digest", "status"), false);

    assert.equal(isAdminGuardedCommand("memory", "clear"), true);
    assert.equal(isAdminGuardedCommand("memory", "list"), false);
    assert.equal(isAdminGuardedCommand("memory", "add"), false);

    assert.equal(isAdminGuardedCommand("ask", null), false);
    assert.equal(isAdminGuardedCommand("help", null), false);

    assert.equal(isAdminGuardedButton("usage_nav_2026-11"), true);
    assert.equal(isAdminGuardedButton("usage_csv_2026-12"), true);
    assert.equal(isAdminGuardedButton("launcher_ask"), false);
  });

  it("Botオーナー・サーバーオーナー・管理者のみバイパス許可される", () => {
    assert.equal(
      canBypassAdminGuard(
        { userId: "owner1", guildOwnerId: "gOwner", hasAdminOrManageGuild: false },
        "owner1",
      ),
      true,
    );
    assert.equal(
      canBypassAdminGuard(
        { userId: "gOwner", guildOwnerId: "gOwner", hasAdminOrManageGuild: false },
        "owner1",
      ),
      true,
    );
    assert.equal(
      canBypassAdminGuard(
        { userId: "admin1", guildOwnerId: "gOwner", hasAdminOrManageGuild: true },
        "owner1",
      ),
      true,
    );
    assert.equal(
      canBypassAdminGuard(
        { userId: "member1", guildOwnerId: "gOwner", hasAdminOrManageGuild: false },
        "owner1",
      ),
      false,
    );
  });

  it("サーバーごとのガードON/OFF永続化と /guard サブコマンド定義が正しい", () => {
    const guildId = "__test_guard_guild_999999__";
    try {
      assert.equal(isGuildAdminGuardEnabled(guildId), false);
      assert.equal(setGuildAdminGuard(guildId, true), true);
      assert.equal(isGuildAdminGuardEnabled(guildId), true);
      assert.equal(setGuildAdminGuard(guildId, true), false);
      assert.equal(setGuildAdminGuard(guildId, false), true);
      assert.equal(isGuildAdminGuardEnabled(guildId), false);
    } finally {
      setGuildAdminGuard(guildId, false);
    }

    const json = guardCommand.data.toJSON();
    assert.equal(json.name, "guard");
    assert.deepEqual(
      (json.options ?? []).map((o) => o.name),
      ["on", "off", "status"],
    );
  });
});
