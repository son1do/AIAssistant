import assert from "node:assert/strict";
import test from "node:test";
import { ActivityType } from "discord.js";
import {
  buildAutoPresenceCandidates,
  buildPresenceActivityPayload,
  mapPresenceKindToActivityType,
} from "../src/discord/presenceManager.js";
import { getBotPresenceConfig, setBotPresenceConfig } from "../src/state.js";

test("mapPresenceKindToActivityType maps all 5 presence kinds correctly", () => {
  assert.equal(mapPresenceKindToActivityType("playing"), ActivityType.Playing);
  assert.equal(
    mapPresenceKindToActivityType("watching"),
    ActivityType.Watching,
  );
  assert.equal(
    mapPresenceKindToActivityType("listening"),
    ActivityType.Listening,
  );
  assert.equal(
    mapPresenceKindToActivityType("competing"),
    ActivityType.Competing,
  );
  assert.equal(mapPresenceKindToActivityType("custom"), ActivityType.Custom);
});

test("buildPresenceActivityPayload sets state for Custom activity and trims text", () => {
  const custom = buildPresenceActivityPayload("custom", "  メンテナンス中  ");
  assert.equal(custom.type, ActivityType.Custom);
  assert.equal(custom.name, "メンテナンス中");
  assert.equal(custom.state, "メンテナンス中");

  const playing = buildPresenceActivityPayload("playing", "  /help で機能一覧 ");
  assert.equal(playing.type, ActivityType.Playing);
  assert.equal(playing.name, "/help で機能一覧");
  assert.equal("state" in playing, false);
});

test("buildAutoPresenceCandidates reflects guild count and uses 6 custom statuses", () => {
  const candidates = buildAutoPresenceCandidates(7);
  assert.equal(candidates.length, 6);
  assert.ok(candidates.every((c) => c.kind === "custom"));
  assert.ok(candidates.some((c) => c.text.includes("7 サーバーで稼働中")));
  assert.ok(candidates.some((c) => c.text.includes("/help")));
});

test("setBotPresenceConfig and getBotPresenceConfig persist manual and auto modes", () => {
  setBotPresenceConfig({
    mode: "manual",
    kind: "watching",
    text: "みんなの会話",
    updatedAt: 1700000000000,
  });
  const saved = getBotPresenceConfig();
  assert.equal(saved.mode, "manual");
  assert.equal(saved.kind, "watching");
  assert.equal(saved.text, "みんなの会話");

  setBotPresenceConfig({
    mode: "auto",
    updatedAt: 1700000001000,
  });
  const reset = getBotPresenceConfig();
  assert.equal(reset.mode, "auto");
  assert.equal(reset.text, undefined);
});
