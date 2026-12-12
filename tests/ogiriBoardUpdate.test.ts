import assert from "node:assert/strict";
import test from "node:test";
import type { EmbedBuilder, Message, ModalSubmitInteraction } from "discord.js";
import {
  cancelOgiriSession,
  handleOgiriModal,
  type OgiriSession,
  startOgiriSession,
} from "../src/discord/ogiriGame.js";

test("ogiriGame: ボケ投稿・再投稿・同時投稿で channel.messages.edit により投稿済み人数が正確に更新される", async () => {
  const channelId = `ch-ogiri-${Date.now()}`;
  const editedDescriptions: string[] = [];

  const mockChannel = {
    messages: {
      edit: async (_id: string, payload: { embeds?: EmbedBuilder[] }) => {
        const desc = payload.embeds?.[0]?.data.description ?? "";
        editedDescriptions.push(desc);
      },
    },
  };

  const mockBoardMessage = {
    id: "msg-board-1",
    channel: mockChannel,
    edit: async () => {
      throw new Error("should prefer channel.messages.edit over webhook edit");
    },
  } as unknown as Message;

  const session: OgiriSession = {
    channelId,
    hostId: "host-1",
    mode: "text",
    judgeStyle: "standard",
    durationMs: 3600_000,
    round: 1,
    previousTopics: ["テストお題"],
    previousPhotoUrls: [],
    totalScores: new Map(),
    topic: "テストお題",
    phase: "collecting",
    endUnix: Math.floor(Date.now() / 1000) + 3600,
    entries: new Map(),
    boardMessage: mockBoardMessage,
    judging: false,
  };
  startOgiriSession(session);

  const makeModal = (userId: string, name: string, answer: string) =>
    ({
      customId: "ogiri_modal",
      channelId,
      channel: mockChannel,
      user: { id: userId, displayName: name, username: name },
      fields: { getTextInputValue: () => answer },
      reply: async () => {},
    }) as unknown as ModalSubmitInteraction;

  try {
    // 1人目投稿 -> 1人
    await handleOgiriModal(makeModal("u1", "Alice", "ボケ1"));
    assert.ok(editedDescriptions.at(-1)?.includes("現在 **1 人** が投稿済み"));

    // 1人目再投稿（上書き）-> 1人のまま
    await handleOgiriModal(makeModal("u1", "Alice", "ボケ1改"));
    assert.ok(editedDescriptions.at(-1)?.includes("現在 **1 人** が投稿済み"));

    // 2人目・3人目が同時投稿 -> 最終的に必ず 3人
    await Promise.all([
      handleOgiriModal(makeModal("u2", "Bob", "ボケ2")),
      handleOgiriModal(makeModal("u3", "Carol", "ボケ3")),
    ]);
    assert.equal(session.entries.size, 3);
    assert.ok(editedDescriptions.at(-1)?.includes("現在 **3 人** が投稿済み"));
  } finally {
    cancelOgiriSession(channelId);
  }
});
