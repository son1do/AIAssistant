import assert from "node:assert/strict";
import test from "node:test";
import {
  getGamerCard,
  parseFavoriteGames,
  removeGamerCard,
  resetGamerCardsForTests,
  searchGamerCards,
  upsertGamerCard,
} from "../src/discord/gamerCard.js";

test("gamerCard: 登録・部分更新・ゲーム/ロール検索・削除が動作する", () => {
  resetGamerCardsForTests();

  assert.deepEqual(parseFavoriteGames("Apex, FF14、マイクラ"), [
    "Apex",
    "FF14",
    "マイクラ",
  ]);

  const saved = upsertGamerCard({
    userId: "u-card-1",
    displayName: "ソニド",
    steamId: "123456789",
    riotId: "Sonido#JP1",
    favoriteGamesRaw: "FF14, Apex Legends",
    mainRole: "タンク / サポート",
    playTime: "21:00-24:00",
  });
  assert.equal(saved.steamId, "123456789");
  assert.equal(saved.favoriteGames.length, 2);

  // 部分更新しても既存フィールドが維持される
  const updated = upsertGamerCard({
    userId: "u-card-1",
    displayName: "ソニド",
    switchCode: "SW-1111-2222-3333",
  });
  assert.equal(updated.steamId, "123456789");
  assert.equal(updated.switchCode, "SW-1111-2222-3333");

  assert.equal(searchGamerCards("ff14").length, 1);
  assert.equal(searchGamerCards("タンク").length, 1);
  assert.equal(searchGamerCards("存在しないゲーム").length, 0);

  assert.equal(removeGamerCard("u-card-1"), true);
  assert.equal(getGamerCard("u-card-1"), null);
  resetGamerCardsForTests();
});
