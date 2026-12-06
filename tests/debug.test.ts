import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDebugPrompt, debugCommand } from "../src/commands/debug.js";

describe("/debug command", () => {
  it("エラー文・言語・補足・添付ファイル有無に応じて構造化プロンプトを構築できる", () => {
    const prompt = buildDebugPrompt({
      error: "TypeError: Cannot read properties of undefined (reading 'id')",
      language: "TypeScript / Node.js",
      context: "Discord ボタン押下時に落ちる",
      hasFile: true,
    });

    assert.match(prompt, /## 🔍 原因の特定/);
    assert.match(prompt, /## 🛠️ 修正コード \/ 対処手順/);
    assert.match(prompt, /## ✅ 確認コマンド \/ 検証手順/);
    assert.match(prompt, /TypeScript \/ Node\.js/);
    assert.match(prompt, /Discord ボタン押下時に落ちる/);
    assert.match(prompt, /TypeError: Cannot read properties of undefined/);
    assert.match(prompt, /添付ファイルあり/);

    const fileOnly = buildDebugPrompt({ hasFile: true });
    assert.match(fileOnly, /添付ファイルあり/);
    assert.doesNotMatch(fileOnly, /エラー内容 \/ コード:/);
  });

  it("/debug コマンド定義に error / file / language / context オプションが含まれる", () => {
    const json = debugCommand.data.toJSON();
    assert.equal(json.name, "debug");
    const optionNames = (json.options ?? []).map((o) => o.name);
    assert.deepEqual(optionNames, ["error", "file", "language", "context"]);
  });
});
