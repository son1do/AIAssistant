import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitMessage } from "../src/utils.js";

describe("splitMessage", () => {
  it("上限以下の短いテキストは分割されない", () => {
    assert.deepEqual(splitMessage("こんにちは", 2000), ["こんにちは"]);
  });

  it("改行位置で自然に分割される", () => {
    const text = "1行目のテキスト\n2行目のテキスト\n3行目のテキスト";
    const chunks = splitMessage(text, 16);
    assert.ok(chunks.length >= 2);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 16);
    }
    assert.equal(chunks.join("\n"), text);
  });

  it("空白も改行もない長文を上限以内で漏れなく分割できる", () => {
    const text = "あ".repeat(4500);
    const chunks = splitMessage(text, 2000);
    assert.equal(chunks.length, 3);
    assert.equal(chunks[0].length, 2000);
    assert.equal(chunks[1].length, 2000);
    assert.equal(chunks[2].length, 500);
    assert.equal(chunks.join(""), text);
  });
});
