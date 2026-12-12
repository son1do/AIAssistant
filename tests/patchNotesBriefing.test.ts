import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildBriefingEmbedFields,
  isLikelyEnglishText,
  parseBriefingJson,
} from "../src/discord/patchNotesBriefing.js";

describe("English patch notes & tech article auto-translation briefing", () => {
  it("isLikelyEnglishText が英語パッチノート・技術記事と日本語記事を正確に判別できる", () => {
    assert.equal(
      isLikelyEnglishText(
        "Patch 2.4.0 Release Notes",
        "Major weapon balance adjustments, new raid dungeon, and critical networking fixes.",
      ),
      true,
    );
    assert.equal(
      isLikelyEnglishText(
        "大型アップデート 2.4.0 パッチノート公開",
        "武器バランスの調整と新レイドダンジョンを追加しました。https://example.com/patch-notes-240",
      ),
      false,
    );
    assert.equal(isLikelyEnglishText("v1.0.0", ""), false);
  });

  it("parseBriefingJson と buildBriefingEmbedFields が日本語 5 行まとめ＋影響ポイントを構築できる", () => {
    const raw = `{"translatedTitle":"パッチ 2.4.0: 新レイド＆武器バランス調整","summaryLines":["1. 新レイドダンジョンを追加","2. スナイパーライフルの威力を上方修正","3. マッチメイキング速度を改善","4. クラッシュ不具合を修正","5. 新シーズン報酬を実装"],"impactPoints":["遠距離武器の採用率が上がる見込み","旧バージョンからの自動アップデートが必要"],"impactLevel":"high"}`;
    const briefing = parseBriefingJson(raw, "Patch 2.4.0");
    assert.ok(briefing);
    assert.equal(briefing.translatedTitle, "パッチ 2.4.0: 新レイド＆武器バランス調整");
    assert.equal(briefing.summaryLines.length, 5);
    assert.equal(briefing.summaryLines[0], "新レイドダンジョンを追加");
    assert.equal(briefing.impactPoints.length, 2);
    assert.equal(briefing.impactLevel, "high");

    const fields = buildBriefingEmbedFields(briefing);
    assert.equal(fields.length, 2);
    assert.equal(fields[0]?.name, "🌐 日本語 5 行まとめ");
    assert.ok(fields[0]?.value.includes("1. 新レイドダンジョンを追加"));
    assert.ok(fields[0]?.value.includes("5. 新シーズン報酬を実装"));
    assert.ok(fields[1]?.name.includes("🔴 影響度: 大"));
    assert.ok(fields[1]?.value.includes("• 遠距離武器の採用率が上がる見込み"));
  });
});
