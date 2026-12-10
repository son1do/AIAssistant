import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildIntroBoardEmbed,
  buildIntroSettingsPanel,
  cancelIntroSession,
  formatIntroSettingsSummary,
  startIntroSession,
  updateIntroSessionSettings,
  type IntroSession,
} from "../src/discord/introGame.js";
import {
  buttonRouter,
  modalRouter,
  selectMenuRouter,
} from "../src/discord/interactionRouter.js";

describe("/intro 途中の難易度・テーマ変更", () => {
  it("進行中セッションの難易度・ジャンル・年代・アーティスト縛りをスコア維持のまま変更できる", () => {
    const chId = "ch-intro-cfg-1";
    cancelIntroSession(chId);

    const session: IntroSession = {
      channelId: chId,
      hostId: "u-host",
      genre: "jpop",
      difficulty: "normal",
      era: "all",
      durationSec: 45,
      round: 2,
      previousSongs: ["Lemon (米津玄師)"],
      totalScores: new Map([["u-1", { name: "Alice", score: 2 }]]),
      question: {
        candidate: {
          songTitle: "Lemon",
          artist: "米津玄師",
          year: "2018年",
          distractors: [
            { songTitle: "Pretender", artist: "Official髭男dism" },
            { songTitle: "白日", artist: "King Gnu" },
            { songTitle: "夜に駆ける", artist: "YOASOBI" },
          ],
          trivia: "テスト",
        },
        audioBuffer: Buffer.alloc(16),
      },
      choices: [
        { songTitle: "Lemon", artist: "米津玄師" },
        { songTitle: "Pretender", artist: "Official髭男dism" },
        { songTitle: "白日", artist: "King Gnu" },
        { songTitle: "夜に駆ける", artist: "YOASOBI" },
      ],
      correctIndex: 0,
      answers: new Map(),
      endUnix: Math.floor(Date.now() / 1000) + 45,
      phase: "revealed",
      busy: false,
    };
    startIntroSession(session);

    // 難易度・ジャンル・年代変更
    const updated1 = updateIntroSessionSettings(chId, {
      difficulty: "hard",
      genre: "vocaloid",
      era: "2010s",
    });
    assert.ok(updated1);
    assert.equal(updated1.difficulty, "hard");
    assert.equal(updated1.genre, "vocaloid");
    assert.equal(updated1.era, "2010s");
    assert.equal(updated1.totalScores.get("u-1")?.score, 2);

    // アーティスト縛りを設定
    const updated2 = updateIntroSessionSettings(chId, {
      artistFilter: "YOASOBI",
    });
    assert.equal(updated2?.artistFilter, "YOASOBI");
    assert.ok(formatIntroSettingsSummary(updated2!).includes("YOASOBI"));
    assert.ok(formatIntroSettingsSummary(updated2!).includes("上級"));

    // ジャンルを切り替えるとアーティスト縛りが自動解除される
    const updated3 = updateIntroSessionSettings(chId, {
      genre: "jrock",
      difficulty: "easy",
    });
    assert.equal(updated3?.artistFilter, undefined);
    assert.equal(updated3?.genre, "jrock");
    assert.equal(updated3?.difficulty, "easy");

    // パネルとボードEmbedが正常構築される
    const panel = buildIntroSettingsPanel(updated3!);
    assert.equal(panel.components.length, 4);
    const embed = buildIntroBoardEmbed(updated3!);
    assert.ok((embed.data.description ?? "").includes("初級"));

    // ルーターに新規プレフィックスが登録されている
    assert.ok(buttonRouter.resolve("intro_settings"));
    assert.ok(buttonRouter.resolve("intro_cfg_artist"));
    assert.ok(selectMenuRouter.resolve("intro_cfg_diff"));
    assert.ok(selectMenuRouter.resolve("intro_cfg_genre"));
    assert.ok(modalRouter.resolve("intro_modal_artist"));

    cancelIntroSession(chId);
  });
});
