import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import {
  REQUIRED_BOT_PERMISSIONS,
  findMissingPermissions,
} from "../src/discord/permissionCheck.js";

describe("permissionCheck", () => {
  it("必要権限がすべて揃っている場合（または管理者権限あり）は不足 0 件になる", () => {
    const allRequired = new PermissionsBitField(
      REQUIRED_BOT_PERMISSIONS.map((p) => p.flag),
    );
    assert.deepEqual(findMissingPermissions(allRequired), []);

    const admin = new PermissionsBitField([PermissionFlagsBits.Administrator]);
    assert.deepEqual(findMissingPermissions(admin), []);
  });

  it("ファイル添付やスレッド作成などの不足権限を正確に検出できる", () => {
    const partial = new PermissionsBitField([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.SendMessagesInThreads,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.AddReactions,
    ]);

    const missing = findMissingPermissions(partial);
    assert.deepEqual(
      missing.map((m) => m.name),
      ["CreatePublicThreads", "AttachFiles"],
    );
  });
});
