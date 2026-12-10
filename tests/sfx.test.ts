import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import { buttonRouter } from "../src/discord/interactionRouter.js";
import {
  buildSfxPanelV2Payload,
  SFX_BUTTON_PREFIX,
} from "../src/discord/sfxManager.js";
import {
  isSfxId,
  SFX_PRESETS,
  synthesizeSfxPcm,
} from "../src/discord/sfxSynth.js";

describe("VC 効果音・サウンドボード (/sfx)", () => {
  it("全 10 種の効果音が有効な 48kHz Stereo 16-bit PCM を生成しキャッシュされる", () => {
    assert.equal(SFX_PRESETS.length, 10);
    for (const preset of SFX_PRESETS) {
      assert.equal(isSfxId(preset.id), true);
      const buf = synthesizeSfxPcm(preset.id);
      // 48kHz * 2ch * 2bytes = 192,000 bytes/sec、少なくとも 0.4秒以上
      assert.ok(buf.length >= 48_000 * 4 * 0.4, `${preset.id} is too short`);
      assert.equal(buf.length % 4, 0);
      // 無音ではないこと
      let maxAbs = 0;
      for (let i = 0; i < buf.length; i += 400) {
        const v = Math.abs(buf.readInt16LE(i));
        if (v > maxAbs) maxAbs = v;
      }
      assert.ok(maxAbs > 500, `${preset.id} should not be silent`);
      // 2回目はキャッシュヒットで同一インスタンス
      assert.equal(synthesizeSfxPcm(preset.id), buf);
    }
    assert.equal(isSfxId("nonexistent"), false);
  });

  it("buildSfxPanelV2Payload が Components V2 パネルと全効果音ボタンを構築しルーターに登録されている", () => {
    const payload = buildSfxPanelV2Payload("g-sfx-1");
    assert.equal(payload.flags, MessageFlags.IsComponentsV2);
    const json = JSON.stringify(payload.components[0].toJSON());
    for (const preset of SFX_PRESETS) {
      assert.ok(json.includes(`${SFX_BUTTON_PREFIX}play:${preset.id}`));
    }
    assert.ok(json.includes(`${SFX_BUTTON_PREFIX}skip`));
    assert.ok(json.includes(`${SFX_BUTTON_PREFIX}leave`));
    assert.ok(buttonRouter.resolve(`${SFX_BUTTON_PREFIX}play:fanfare`));
  });
});
