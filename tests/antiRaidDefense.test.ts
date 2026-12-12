import assert from "node:assert/strict";
import test from "node:test";
import {
  detectPhishingUrlInText,
  evaluateAntiRaidThreat,
  resetAntiRaidForTests,
  updateAntiRaidGuildConfig,
} from "../src/discord/antiRaidDefense.js";

test("antiRaidDefense: 偽Nitro URL・クロスCH連投・バースト連投・大量メンションを正確に検知する", () => {
  resetAntiRaidForTests();
  const gid = "g-raid-1";
  const cfg = updateAntiRaidGuildConfig(gid, {
    enabled: true,
    burstMaxMessages: 4,
    burstWindowSec: 10,
    maxMentions: 4,
    blockPhishingUrls: true,
    blockCrossChannelSpam: true,
    timeoutMinutes: 10,
  });

  // 1. 偽 Nitro URL 検知 & 正規 Discord URL は安全
  assert.ok(
    detectPhishingUrlInText("Get free nitro at https://dlscord-gift.com/free"),
  );
  assert.ok(
    detectPhishingUrlInText("@everyone free nitro https://evil-example.xyz/claim"),
  );
  assert.equal(
    detectPhishingUrlInText("公式リンクはこちら https://discord.com/invite/abc"),
    null,
  );

  // 2. 大量メンション検知
  const mentionRes = evaluateAntiRaidThreat({
    guildId: gid,
    userId: "u-mention",
    channelId: "ch-1",
    content: "hey",
    mentionCount: 5,
    config: cfg,
  });
  assert.equal(mentionRes.threat, true);
  assert.equal(mentionRes.kind, "mention_spam");

  // 3. クロスチャンネル同一連投（乗っ取り型）
  const t0 = 1_800_000_000_000;
  const spamBody = "check out this amazing promo message right now!";
  assert.equal(
    evaluateAntiRaidThreat({
      guildId: gid,
      userId: "u-hijack",
      channelId: "ch-1",
      content: spamBody,
      mentionCount: 0,
      nowMs: t0,
      config: cfg,
    }).threat,
    false,
  );
  assert.equal(
    evaluateAntiRaidThreat({
      guildId: gid,
      userId: "u-hijack",
      channelId: "ch-2",
      content: spamBody,
      mentionCount: 0,
      nowMs: t0 + 1000,
      config: cfg,
    }).threat,
    false,
  );
  const crossRes = evaluateAntiRaidThreat({
    guildId: gid,
    userId: "u-hijack",
    channelId: "ch-3",
    content: spamBody,
    mentionCount: 0,
    nowMs: t0 + 2000,
    config: cfg,
  });
  assert.equal(crossRes.threat, true);
  assert.equal(crossRes.kind, "cross_channel_spam");

  // 4. 短時間バースト連投（4件目で発火）
  for (let i = 0; i < 3; i++) {
    assert.equal(
      evaluateAntiRaidThreat({
        guildId: gid,
        userId: "u-burst",
        channelId: "ch-1",
        content: `msg-${i}`,
        mentionCount: 0,
        nowMs: t0 + i * 500,
        config: cfg,
      }).threat,
      false,
    );
  }
  const burstRes = evaluateAntiRaidThreat({
    guildId: gid,
    userId: "u-burst",
    channelId: "ch-1",
    content: "msg-3",
    mentionCount: 0,
    nowMs: t0 + 1500,
    config: cfg,
  });
  assert.equal(burstRes.threat, true);
  assert.equal(burstRes.kind, "burst_spam");

  resetAntiRaidForTests();
});
