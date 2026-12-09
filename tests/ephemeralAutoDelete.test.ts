import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import {
  attachEphemeralAutoDelete,
  isEphemeralOptions,
} from "../src/discord/ephemeralAutoDelete.js";
import {
  EPHEMERAL_AUTO_DELETE_MAX_SEC,
  EPHEMERAL_AUTO_DELETE_MIN_SEC,
  getEphemeralAutoDeleteSeconds,
  setEphemeralAutoDeleteSeconds,
} from "../src/state.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("ephemeralAutoDelete", () => {
  it("isEphemeralOptions が flags 数値・配列・ephemeral フラグを正しく判定する", () => {
    assert.equal(isEphemeralOptions(undefined), false);
    assert.equal(isEphemeralOptions("hello"), false);
    assert.equal(isEphemeralOptions({ content: "public" }), false);
    assert.equal(
      isEphemeralOptions({ content: "secret", flags: MessageFlags.Ephemeral }),
      true,
    );
    assert.equal(
      isEphemeralOptions({
        content: "secret",
        flags: [MessageFlags.Ephemeral],
      }),
      true,
    );
    assert.equal(
      isEphemeralOptions({ content: "secret", ephemeral: true }),
      true,
    );
    assert.equal(
      isEphemeralOptions({
        flags: { has: (bit: number) => bit === MessageFlags.Ephemeral },
      }),
      true,
    );
  });

  it("設定秒数のクランプと無効化 (0) が正しく動作する", () => {
    const prev = getEphemeralAutoDeleteSeconds();
    try {
      assert.equal(setEphemeralAutoDeleteSeconds(0), 0);
      assert.equal(getEphemeralAutoDeleteSeconds(), 0);
      assert.equal(
        setEphemeralAutoDeleteSeconds(1),
        EPHEMERAL_AUTO_DELETE_MIN_SEC,
      );
      assert.equal(
        setEphemeralAutoDeleteSeconds(9999),
        EPHEMERAL_AUTO_DELETE_MAX_SEC,
      );
      assert.equal(setEphemeralAutoDeleteSeconds(30), 30);
      assert.equal(getEphemeralAutoDeleteSeconds(), 30);
      assert.equal(setEphemeralAutoDeleteSeconds(-5), 0);
    } finally {
      setEphemeralAutoDeleteSeconds(prev);
    }
  });

  it("ON のときは Ephemeral reply のみ自動削除され、通常 reply は削除されない", async () => {
    const deleted: Array<string | undefined> = [];
    const ephemeralIx = {
      reply: async (_opts: unknown) => ({ id: "msg-1" }),
      deleteReply: async (id?: string) => {
        deleted.push(id);
      },
    };
    attachEphemeralAutoDelete(ephemeralIx, () => 25);
    await ephemeralIx.reply({ content: "hi", flags: MessageFlags.Ephemeral });
    assert.equal(deleted.length, 0);
    await sleep(60);
    assert.equal(deleted.length, 1);
    assert.equal(deleted[0], undefined);

    const publicDeleted: number[] = [];
    const publicIx = {
      reply: async (_opts: unknown) => ({ id: "msg-2" }),
      deleteReply: async () => {
        publicDeleted.push(1);
      },
    };
    attachEphemeralAutoDelete(publicIx, () => 25);
    await publicIx.reply({ content: "public" });
    await sleep(60);
    assert.equal(publicDeleted.length, 0);
  });

  it("OFF (0ms) のときは Ephemeral reply も削除されない", async () => {
    let deleted = 0;
    const ix = {
      reply: async (_opts: unknown) => ({ id: "msg-off" }),
      deleteReply: async () => {
        deleted += 1;
      },
    };
    attachEphemeralAutoDelete(ix, () => 0);
    await ix.reply({ content: "keep", flags: MessageFlags.Ephemeral });
    await sleep(50);
    assert.equal(deleted, 0);
  });

  it("deferReply + editReply と followUp の Ephemeral も指定時間後に自動削除される", async () => {
    const deletedIds: Array<string | undefined> = [];
    const ix = {
      deferReply: async (_opts: unknown) => {},
      editReply: async (_opts: unknown) => {},
      followUp: async (_opts: unknown) => ({ id: "followup-99" }),
      deleteReply: async (id?: string) => {
        deletedIds.push(id);
      },
    };
    attachEphemeralAutoDelete(ix, () => 30);
    await ix.deferReply({ flags: MessageFlags.Ephemeral });
    await sleep(15);
    await ix.editReply({ content: "done" });
    await ix.followUp({ content: "extra", flags: MessageFlags.Ephemeral });
    await sleep(70);
    assert.ok(deletedIds.includes(undefined));
    assert.ok(deletedIds.includes("followup-99"));
  });
});
