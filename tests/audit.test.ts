import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMessageDeleteAuditEmbed,
  buildMessageUpdateAuditEmbed,
  shouldSkipAuditUpdate,
} from "../src/discord/auditLog.js";
import {
  getGuildAuditLogConfig,
  removeGuildAuditLogConfig,
  setGuildAuditLogConfig,
} from "../src/state.js";

describe("auditLog", () => {
  it("削除ログ Embed に送信者・チャンネル・本文・添付ファイル一覧を正しく整形できる", () => {
    const embed = buildMessageDeleteAuditEmbed({
      messageId: "m12345",
      channelId: "ch100",
      authorId: "u200",
      authorTag: "alice#0001",
      content: "誤って消したメッセージ",
      attachmentNames: ["photo.png", "notes.pdf"],
    }).toJSON();

    assert.match(embed.title ?? "", /削除ログ/);
    assert.match(embed.fields?.[0]?.value ?? "", /<@u200>/);
    assert.equal(embed.fields?.[1]?.value, "<#ch100>");
    assert.equal(embed.fields?.[2]?.value, "誤って消したメッセージ");
    assert.match(embed.fields?.[3]?.name ?? "", /添付ファイル \(2件\)/);
    assert.match(embed.fields?.[3]?.value ?? "", /photo\.png/);
  });

  it("キャッシュ外の削除メッセージや編集ログの差分・スキップ判定が正しく動く", () => {
    const partialEmbed = buildMessageDeleteAuditEmbed({
      messageId: "m999",
      channelId: "ch100",
      isPartial: true,
    }).toJSON();
    assert.match(partialEmbed.fields?.[2]?.value ?? "", /キャッシュ外/);

    assert.equal(shouldSkipAuditUpdate("同じ本文", "同じ本文"), true);
    assert.equal(shouldSkipAuditUpdate(null, ""), true);
    assert.equal(shouldSkipAuditUpdate("編集前", "編集後"), false);

    const updateEmbed = buildMessageUpdateAuditEmbed({
      messageId: "m777",
      channelId: "ch100",
      messageUrl: "https://discord.com/channels/1/2/3",
      authorId: "u200",
      authorTag: "alice",
      beforeContent: "誤字あり",
      afterContent: "修正済み",
    }).toJSON();
    assert.match(updateEmbed.title ?? "", /編集ログ/);
    assert.match(updateEmbed.description ?? "", /discord\.com\/channels\/1\/2\/3/);
    assert.equal(updateEmbed.fields?.[2]?.value, "誤字あり");
    assert.equal(updateEmbed.fields?.[3]?.value, "修正済み");
  });

  it("サーバー別監査ログ設定の永続化と解除が正しく動く", () => {
    const guildId = `__test_audit_guild_${Date.now()}__`;
    try {
      removeGuildAuditLogConfig(guildId);
      setGuildAuditLogConfig({
        guildId,
        logChannelId: "ch-audit-log",
        updatedAt: Date.now(),
      });
      assert.equal(getGuildAuditLogConfig(guildId)?.logChannelId, "ch-audit-log");
      assert.equal(removeGuildAuditLogConfig(guildId), true);
      assert.equal(getGuildAuditLogConfig(guildId), undefined);
    } finally {
      removeGuildAuditLogConfig(guildId);
    }
  });
});
