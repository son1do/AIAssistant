import assert from "node:assert/strict";
import test from "node:test";
import { buildEventChoices } from "../src/commands/event.js";
import {
  applyEventRsvp,
  buildEventComponents,
  buildEventEmbed,
  evaluateEventReminderDue,
  getEventRsvpGroups,
} from "../src/discord/eventManager.js";
import {
  getGuildEvent,
  removeGuildEvent,
  saveGuildEvent,
  type GuildEventEntry,
} from "../src/state.js";

function makeSampleEvent(overrides: Partial<GuildEventEntry> = {}): GuildEventEntry {
  const now = 1_700_000_000_000;
  return {
    id: "evtest01",
    guildId: "g-test-event",
    channelId: "ch-test-event",
    creatorId: "u-owner",
    title: "週末ボードゲーム会",
    eventAt: now + 48 * 60 * 60 * 1000,
    description: "途中参加OK",
    rsvps: {},
    reminded24h: false,
    reminded1h: false,
    closed: false,
    createdAt: now,
    ...overrides,
  };
}

test("applyEventRsvp updates status, enforces capacity, and rejects closed events", () => {
  const ev = makeSampleEvent({ capacity: 2 });

  assert.deepEqual(applyEventRsvp(ev, "u1", "Alice", "join", 100), { ok: true });
  assert.deepEqual(applyEventRsvp(ev, "u2", "Bob", "join", 200), { ok: true });

  // 定員到達で新規参加は拒否される
  const full = applyEventRsvp(ev, "u3", "Carol", "join", 300);
  assert.equal(full.ok, false);

  // 未定・欠席なら定員満員でも登録できる
  assert.deepEqual(applyEventRsvp(ev, "u3", "Carol", "maybe", 301), { ok: true });

  // 既存参加者が欠席へ変更すると空きができる
  assert.deepEqual(applyEventRsvp(ev, "u2", "Bob", "decline", 400), { ok: true });
  assert.deepEqual(applyEventRsvp(ev, "u3", "Carol", "join", 500), { ok: true });

  const groups = getEventRsvpGroups(ev);
  assert.deepEqual(
    groups.joined.map((u) => u.name),
    ["Alice", "Carol"],
  );
  assert.deepEqual(
    groups.declined.map((u) => u.name),
    ["Bob"],
  );

  // 締切後は変更不可
  ev.closed = true;
  const afterClose = applyEventRsvp(ev, "u4", "Dave", "join", 600);
  assert.equal(afterClose.ok, false);
});

test("evaluateEventReminderDue triggers 24h and 1h reminders at proper windows", () => {
  const eventAt = 1_700_100_000_000;
  const ev = makeSampleEvent({ eventAt });
  const hour = 60 * 60 * 1000;

  // 25時間前はまだ発火しない
  assert.equal(evaluateEventReminderDue(ev, eventAt - 25 * hour), null);
  // 23時間前なら 24h リマインド発火
  assert.equal(evaluateEventReminderDue(ev, eventAt - 23 * hour), "24h");

  // 24h 送信済みなら 2時間前は発火しない
  ev.reminded24h = true;
  assert.equal(evaluateEventReminderDue(ev, eventAt - 2 * hour), null);

  // 50分前なら 1h リマインド発火
  assert.equal(evaluateEventReminderDue(ev, eventAt - 50 * 60 * 1000), "1h");

  // 1h 送信済みなら発火しない
  ev.reminded1h = true;
  assert.equal(evaluateEventReminderDue(ev, eventAt - 10 * 60 * 1000), null);

  // 開催時刻を過ぎたら発火しない
  const evPast = makeSampleEvent({ eventAt });
  assert.equal(evaluateEventReminderDue(evPast, eventAt + 1000), null);

  // 締切済みなら発火しない
  const evClosed = makeSampleEvent({ eventAt, closed: true });
  assert.equal(evaluateEventReminderDue(evClosed, eventAt - 23 * hour), null);
});

test("buildEventEmbed and buildEventComponents reflect capacity and closed state", () => {
  const ev = makeSampleEvent({ capacity: 1 });
  applyEventRsvp(ev, "u1", "Alice", "join", 100);

  const openEmbed = buildEventEmbed(ev).toJSON();
  assert.match(openEmbed.title ?? "", /週末ボードゲーム会/);
  assert.match(openEmbed.fields?.[0]?.name ?? "", /満員/);

  const openButtons = buildEventComponents(ev)[0].toJSON().components;
  assert.equal(openButtons.length, 4);
  assert.equal(openButtons.every((b) => !("disabled" in b && b.disabled)), true);

  ev.closed = true;
  const closedEmbed = buildEventEmbed(ev).toJSON();
  assert.match(closedEmbed.description ?? "", /締め切られました/);

  const closedButtons = buildEventComponents(ev)[0].toJSON().components;
  assert.equal(closedButtons.every((b) => "disabled" in b && b.disabled === true), true);
});

test("guildEvent persistence and buildEventChoices autocomplete work and clean up", () => {
  const id = `ev_unit_${Date.now()}`;
  const ev = makeSampleEvent({
    id,
    channelId: "ch-unit-event-ac",
    title: "秋の撮影会",
  });
  try {
    saveGuildEvent(ev);
    const loaded = getGuildEvent(id);
    assert.ok(loaded);
    assert.equal(loaded.title, "秋の撮影会");

    const choices = buildEventChoices("撮影", [loaded]);
    assert.equal(choices.some((c) => c.value === id), true);

    const noMatchChoices = buildEventChoices("存在しないイベント", [loaded]);
    assert.equal(noMatchChoices.length, 0);
  } finally {
    removeGuildEvent(id);
  }
  assert.equal(getGuildEvent(id), undefined);
});
