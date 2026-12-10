import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import {
  AMBIENT_BUTTON_PREFIX,
  buildAmbientPanelV2Payload,
} from "../src/discord/ambientManager.js";
import {
  AMBIENT_PRESETS,
  isAmbientPresetId,
  scalePcmVolume,
  synthesizeAmbientLoopPcm,
} from "../src/discord/ambientSynth.js";
import { buttonRouter } from "../src/discord/interactionRouter.js";

describe("VC 作業用 BGM / 環境音プレイヤー (/ambient)", () => {
  it("全 5 種の環境音がシームレスループ用 48kHz Stereo PCM を生成し音量スケールできる", () => {
    assert.equal(AMBIENT_PRESETS.length, 5);
    for (const preset of AMBIENT_PRESETS) {
      assert.equal(isAmbientPresetId(preset.id), true);
      const buf = synthesizeAmbientLoopPcm(preset.id);
      // 少なくとも 6 秒以上のループ波形
      assert.ok(buf.length >= 48_000 * 4 * 6, `${preset.id} loop too short`);
      assert.equal(buf.length % 4, 0);
      // キャッシュヒット確認
      assert.equal(synthesizeAmbientLoopPcm(preset.id), buf);
    }
    assert.equal(isAmbientPresetId("unknown"), false);

    // 音量スケーリング検証
    const sample = Buffer.alloc(8);
    sample.writeInt16LE(10000, 0);
    sample.writeInt16LE(-10000, 2);
    sample.writeInt16LE(4000, 4);
    sample.writeInt16LE(-4000, 6);
    const half = scalePcmVolume(sample, 50);
    assert.equal(half.readInt16LE(0), 5000);
    assert.equal(half.readInt16LE(2), -5000);
    assert.equal(half.readInt16LE(4), 2000);
    assert.equal(half.readInt16LE(6), -2000);
  });

  it("buildAmbientPanelV2Payload が V2 パネルと全プリセット＆音量ボタンを構築しルーターに登録されている", () => {
    const payload = buildAmbientPanelV2Payload("g-amb-1");
    assert.equal(payload.flags, MessageFlags.IsComponentsV2);
    const json = JSON.stringify(payload.components[0].toJSON());
    for (const preset of AMBIENT_PRESETS) {
      assert.ok(json.includes(`${AMBIENT_BUTTON_PREFIX}play:${preset.id}`));
    }
    assert.ok(json.includes(`${AMBIENT_BUTTON_PREFIX}vol:-10`));
    assert.ok(json.includes(`${AMBIENT_BUTTON_PREFIX}vol:+10`));
    assert.ok(json.includes(`${AMBIENT_BUTTON_PREFIX}stop`));
    assert.ok(json.includes(`${AMBIENT_BUTTON_PREFIX}leave`));
    assert.ok(buttonRouter.resolve(`${AMBIENT_BUTTON_PREFIX}play:lofi`));
  });
});
