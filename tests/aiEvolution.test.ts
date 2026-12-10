import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import {
  buildFaqRagPrompt,
  searchGuildKnowledge,
} from "../src/discord/faqRag.js";
import {
  buildMemorySuggestionV2Payload,
  parseMemorySuggestionCandidates,
  registerPendingMemorySuggestion,
} from "../src/discord/memorySuggest.js";
import {
  applyDefaultDailyPersonaSchedule,
  isRuleActiveAt,
  resolveScheduledPersona,
} from "../src/discord/personaScheduler.js";
import { buildChannelSystemInstruction } from "../src/gemini/core.js";
import { selectOptimalGeminiModel } from "../src/gemini/modelRouter.js";
import {
  isAutoModelRoutingEnabled,
  resetAiExtrasForTests,
  setAutoModelRouting,
  upsertGuildFaq,
} from "../src/state.js";

describe("AI evolution features (FAQ RAG, memory suggest, auto model routing, scheduled persona)", () => {
  it("サーバー専用 FAQ / ナレッジ検索（軽量 RAG）が関連ドキュメントをスコアリング抽出しプロンプトを構築する", () => {
    resetAiExtrasForTests();
    upsertGuildFaq({
      id: "faq_vc",
      guildId: "g-ai-1",
      title: "VC の利用ルール",
      content: "ロビーVCに入ると自動で一時VCが作成されます。聞き専テキストチャンネルも利用可能です。",
      tags: ["VC", "ルール", "初心者"],
      createdBy: "u-admin",
      createdAt: Date.now(),
    });
    upsertGuildFaq({
      id: "faq_event",
      guildId: "g-ai-1",
      title: "週末イベント参加方法",
      content: "/event パネルの参加ボタンを押すと登録できます。",
      tags: ["イベント"],
      createdBy: "u-admin",
      createdAt: Date.now(),
    });

    const hits = searchGuildKnowledge("g-ai-1", "VCの使い方を教えて");
    assert.ok(hits.length >= 1);
    assert.equal(hits[0].title, "VC の利用ルール");

    const prompt = buildFaqRagPrompt("VCの使い方を教えて", hits);
    assert.ok(prompt.includes("VC の利用ルール"));
    assert.ok(prompt.includes("質問: VCの使い方を教えて"));
  });

  it("自動記憶メモ提案が JSON 配列・箇条書きをパースし、保存ボタン付き V2 カードを生成する", () => {
    const parsed = parseMemorySuggestionCandidates(
      '```json\n["毎週金曜21時は定例会", "開発言語はTypeScriptに統一"]\n```',
    );
    assert.deepEqual(parsed, [
      "毎週金曜21時は定例会",
      "開発言語はTypeScriptに統一",
    ]);

    const pending = registerPendingMemorySuggestion("ch-mem-1", parsed);
    const v2 = buildMemorySuggestionV2Payload(pending);
    assert.equal(v2.flags, MessageFlags.IsComponentsV2);
    const json = JSON.stringify(v2.components[0].toJSON());
    assert.ok(json.includes(`memsug:save:${pending.id}:0`));
    assert.ok(json.includes(`memsug:save:${pending.id}:1`));
  });

  it("AI コスト自動最適化（モデル自動ルーティング）が短文を軽量モデル・複雑質問を上位モデルへ振り分ける", () => {
    resetAiExtrasForTests();
    assert.equal(isAutoModelRoutingEnabled("ch-rt-1"), false);
    setAutoModelRouting("ch-rt-1", true);
    assert.equal(isAutoModelRoutingEnabled("ch-rt-1"), true);

    const light = selectOptimalGeminiModel({
      prompt: "こんにちは！今日の調子はどう？",
      baseModel: "gemini-4-hydrogen",
      lightModel: "gemini-3.8-flash",
    });
    assert.equal(light.tier, "light");
    assert.equal(light.model, "gemini-3.8-flash");

    const heavyCode = selectOptimalGeminiModel({
      prompt: "この TypeScript のアーキテクチャ設計とリファクタ方針を詳しく比較してください",
      baseModel: "gemini-4-hydrogen",
      lightModel: "gemini-3.8-flash",
    });
    assert.equal(heavyCode.tier, "heavy");
    assert.equal(heavyCode.model, "gemini-4-hydrogen");

    const heavyAttach = selectOptimalGeminiModel({
      prompt: "要約して",
      attachmentsCount: 1,
      baseModel: "gemini-4-hydrogen",
      lightModel: "gemini-3.8-flash",
    });
    assert.equal(heavyAttach.tier, "heavy");
    assert.equal(heavyAttach.model, "gemini-4-hydrogen");
  });

  it("時間帯・曜日別ペルソナ自動切替（日またぎ・週末優先）がシステムプロンプトへ反映される", () => {
    resetAiExtrasForTests();
    const rules = applyDefaultDailyPersonaSchedule("ch-ps-1");
    assert.equal(rules.length, 3);

    // 平日朝 8:00 JST (= 23:00 UTC 前日)
    const weekdayMorning = new Date(Date.UTC(2026, 11, 9, 23, 0, 0)); // 木曜 08:00 JST
    const morningRule = resolveScheduledPersona("ch-ps-1", weekdayMorning);
    assert.equal(morningRule?.label, "朝の爽やかモード");

    // 深夜 01:00 JST (= 16:00 UTC 前日)
    const lateNight = new Date(Date.UTC(2026, 11, 10, 16, 0, 0)); // 金曜 01:00 JST
    const nightRule = resolveScheduledPersona("ch-ps-1", lateNight);
    assert.equal(nightRule?.label, "深夜のゆるめモード");

    // 土曜昼 14:00 JST (= 05:00 UTC)
    const weekendNoon = new Date(Date.UTC(2026, 11, 12, 5, 0, 0)); // 土曜 14:00 JST
    const weekendRule = resolveScheduledPersona("ch-ps-1", weekendNoon);
    assert.equal(weekendRule?.label, "週末テンション高め");

    // 日またぎ判定単体テスト
    assert.equal(
      isRuleActiveAt(
        {
          id: "r1",
          channelId: "c",
          label: "night",
          instruction: "x",
          startHour: 23,
          endHour: 5,
        },
        2,
        1,
      ),
      true,
    );

    // buildChannelSystemInstruction が例外なく動作すること
    const built = buildChannelSystemInstruction("ch-ps-1");
    assert.ok(built.systemInstruction.length > 0);
  });
});
