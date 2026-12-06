import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLeaderboardEmbed,
  buildLeaderboardEntries,
  buildPlayerLeaderboardDetailEmbed,
} from "../src/discord/leaderboard.js";

describe("leaderboard", () => {
  it("大喜利・ランキング・シンクロの戦績を横断集計し、マルチゲームボーナス込みで順位付けできる", () => {
    const entries = buildLeaderboardEntries({
      ogiri: [
        {
          userId: "u1",
          name: "太郎",
          gamesPlayed: 2,
          wins: 1,
          mvpCount: 2,
          roundsPlayed: 5,
          totalScore: 400,
          bestScore: 95,
        },
        {
          userId: "u2",
          name: "花子",
          gamesPlayed: 1,
          wins: 0,
          mvpCount: 0,
          roundsPlayed: 2,
          totalScore: 140,
          bestScore: 75,
        },
      ],
      ranking: [
        {
          userId: "u1",
          name: "太郎",
          gamesPlayed: 1,
          wins: 1,
          totalPoints: 100,
          exactMatches: 3,
          totalSlots: 5,
          perfectCount: 1,
          titles: { master: 1, contrarian: 0, sniper: 0 },
        },
      ],
      synchro: {
        gamesPlayed: 1,
        totalRounds: 4,
        totalSuccesses: 2,
        bestStreak: 2,
        users: {
          u1: {
            userId: "u1",
            name: "太郎",
            rounds: 4,
            matchScoreSum: 300,
            majorityHits: 3,
          },
          u3: {
            userId: "u3",
            name: "次郎",
            rounds: 4,
            matchScoreSum: 360,
            majorityHits: 4,
          },
        },
        pairs: {},
      },
    });

    assert.equal(entries.length, 3);
    assert.equal(entries[0].userId, "u1");
    assert.equal(entries[0].gamesPlayedKinds, 3);
    assert.equal(entries[0].multiGameBonus, 40);
    assert.ok(entries[0].totalScore > entries[1].totalScore);

    const embed = buildLeaderboardEmbed("テスト鯖", entries).toJSON();
    assert.match(embed.title ?? "", /総合ゲームランキング/);
    const champField = embed.fields?.find((f) =>
      f.name.includes("部門別チャンピオン"),
    );
    assert.ok(champField);
    assert.match(champField.value, /大喜利王.*太郎/);
    assert.match(champField.value, /ランキング王.*太郎/);
    assert.match(champField.value, /シンクロ王.*次郎/);

    const detail = buildPlayerLeaderboardDetailEmbed(
      "テスト鯖",
      entries,
      "u1",
      "太郎",
    ).toJSON();
    assert.match(detail.title ?? "", /太郎/);
    assert.ok(detail.fields?.some((f) => f.value.includes("1 位")));
  });
});
