import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { muteCommand } from "../src/commands/mute.js";
import {
  getMutedChannels,
  isChannelMuted,
  muteChannel,
  unmuteChannel,
} from "../src/state.js";

describe("channel mute", () => {
  it("チャンネルのミュート登録・重複チェック・解除が正しく動く", () => {
    const testChannelId = "__test_mute_channel_999999__";
    try {
      assert.equal(isChannelMuted(testChannelId), false);
      assert.equal(muteChannel(testChannelId), true);
      assert.equal(isChannelMuted(testChannelId), true);
      assert.ok(getMutedChannels().includes(testChannelId));

      // すでにミュート済みなら false
      assert.equal(muteChannel(testChannelId), false);

      // 解除
      assert.equal(unmuteChannel(testChannelId), true);
      assert.equal(isChannelMuted(testChannelId), false);
      assert.equal(unmuteChannel(testChannelId), false);
    } finally {
      unmuteChannel(testChannelId);
    }
  });

  it("/mute コマンドが on / off / list の3サブコマンドを持つ", () => {
    const json = muteCommand.data.toJSON();
    assert.equal(json.name, "mute");
    const subNames = (json.options ?? []).map((o) => o.name);
    assert.deepEqual(subNames, ["on", "off", "list"]);
  });
});
