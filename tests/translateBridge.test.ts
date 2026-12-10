import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { translateBridgeCommand } from "../src/commands/translateBridge.js";
import {
  detectTargetLanguageForBridge,
  shouldSkipAutoTranslate,
} from "../src/handlers/translateBridge.js";
import {
  getChannelTranslateBridge,
  removeChannelTranslateBridge,
  setChannelTranslateBridge,
} from "../src/state.js";

describe("translateBridge", () => {
  it("URLのみ・絵文字/記号のみ・短すぎる投稿をスキップし、通常文は翻訳対象にする", () => {
    assert.equal(shouldSkipAutoTranslate(""), true);
    assert.equal(shouldSkipAutoTranslate("https://example.com/test"), true);
    assert.equal(shouldSkipAutoTranslate("😂😂😂 !!! 123"), true);
    assert.equal(shouldSkipAutoTranslate("<@1234567890> <:wave:12345>"), true);

    assert.equal(shouldSkipAutoTranslate("Hello everyone!"), false);
    assert.equal(shouldSkipAutoTranslate("おはようございます"), false);
    assert.equal(shouldSkipAutoTranslate("안녕하세요"), false);
  });

  it("4つの翻訳ペアで入力言語に応じた翻訳先を正しく自動判定できる", () => {
    assert.equal(
      detectTargetLanguageForBridge("こんにちは世界", "ja-en").targetLanguage,
      "英語",
    );
    assert.equal(
      detectTargetLanguageForBridge("Hello world", "ja-en").targetLanguage,
      "日本語",
    );

    assert.equal(
      detectTargetLanguageForBridge("안녕하세요", "ja-ko").targetLanguage,
      "日本語",
    );
    assert.equal(
      detectTargetLanguageForBridge("はじめまして", "ja-ko").targetLanguage,
      "韓国語",
    );

    assert.equal(
      detectTargetLanguageForBridge("ありがとうございます", "ja-zh").targetLanguage,
      "中国語（簡体字）",
    );
    assert.equal(
      detectTargetLanguageForBridge("谢谢大家", "ja-zh").targetLanguage,
      "日本語",
    );

    assert.equal(
      detectTargetLanguageForBridge("반갑습니다", "en-ko").targetLanguage,
      "英語",
    );
    assert.equal(
      detectTargetLanguageForBridge("Nice to meet you", "en-ko").targetLanguage,
      "韓国語",
    );
  });

  it("チャンネル設定の永続化 ON/OFF とコマンド定義が正しい", () => {
    const chId = "__test_tb_channel_999999__";
    try {
      removeChannelTranslateBridge(chId);
      assert.equal(getChannelTranslateBridge(chId), undefined);

      setChannelTranslateBridge(chId, "ja-ko");
      assert.deepEqual(getChannelTranslateBridge(chId), {
        channelId: chId,
        pair: "ja-ko",
        useWebhook: true,
      });

      assert.equal(removeChannelTranslateBridge(chId), true);
      assert.equal(getChannelTranslateBridge(chId), undefined);
    } finally {
      removeChannelTranslateBridge(chId);
    }

    const json = translateBridgeCommand.data.toJSON();
    assert.equal(json.name, "translate-bridge");
    assert.deepEqual(
      (json.options ?? []).map((o) => o.name),
      ["on", "off", "status"],
    );
  });
});
