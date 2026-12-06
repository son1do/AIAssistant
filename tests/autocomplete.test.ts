import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMemoryChoices } from "../src/commands/memory.js";
import { buildReminderChoices } from "../src/commands/remind.js";
import { buildUsageMonthChoices } from "../src/commands/usage.js";
import type { MemoryEntry, ReminderEntry, UsageBucket } from "../src/state.js";

describe("autocomplete choice builders", () => {
  it("/usage month の候補を今月＋記録月の降順で返し、入力で絞り込める", () => {
    const empty: UsageBucket = {
      requests: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
    };
    const entries: Array<[string, UsageBucket]> = [
      ["2026-10", { ...empty, requests: 5, totalTokens: 1200 }],
      ["2026-11", { ...empty, requests: 20, totalTokens: 50000 }],
    ];
    const all = buildUsageMonthChoices("", entries, new Date(2026, 11, 6));
    assert.deepEqual(
      all.map((c) => c.value),
      ["2026-12", "2026-11", "2026-10"],
    );
    assert.match(all[0].name, /2026-12（今月/);
    assert.match(all[1].name, /2026-11（20回・50,000 tokens）/);

    const filtered = buildUsageMonthChoices("11", entries, new Date(2026, 11, 6));
    assert.deepEqual(
      filtered.map((c) => c.value),
      ["2026-11"],
    );
  });

  it("/memory remove id の候補を本文・IDで検索でき、100文字以内に収める", () => {
    const memories: MemoryEntry[] = [
      {
        id: "abc123",
        text: "毎週金曜21時はゲーム会",
        addedBy: "太郎",
        createdAt: 1,
      },
      {
        id: "def456",
        text: "あ".repeat(120),
        addedBy: "花子",
        createdAt: 2,
      },
    ];

    const byText = buildMemoryChoices("ゲーム", memories);
    assert.equal(byText.length, 1);
    assert.equal(byText[0].value, "abc123");
    assert.equal(byText[0].name, "[abc123] 毎週金曜21時はゲーム会");

    const all = buildMemoryChoices("", memories);
    assert.equal(all.length, 2);
    assert.ok(all[1].name.length <= 100);
  });

  it("/remind cancel id の候補を通知時刻順で返し、内容・IDで検索できる", () => {
    const reminders: ReminderEntry[] = [
      {
        id: "r2",
        channelId: "ch",
        userId: "u1",
        message: "夕方の買い物",
        remindAt: new Date(2026, 11, 6, 18, 0).getTime(),
      },
      {
        id: "r1",
        channelId: "ch",
        userId: "u1",
        message: "朝のミーティング",
        remindAt: new Date(2026, 11, 6, 9, 30).getTime(),
      },
    ];

    const all = buildReminderChoices("", reminders);
    assert.deepEqual(
      all.map((c) => c.value),
      ["r1", "r2"],
    );
    assert.match(all[0].name, /\[12\/06 09:30\] 朝のミーティング \(r1\)/);

    const filtered = buildReminderChoices("買い物", reminders);
    assert.deepEqual(
      filtered.map((c) => c.value),
      ["r2"],
    );
  });
});
