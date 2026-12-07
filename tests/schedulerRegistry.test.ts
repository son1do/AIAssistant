import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getRegisteredSchedulers,
  registerInterval,
  stopAllSchedulers,
} from "../src/discord/schedulerRegistry.js";

describe("schedulerRegistry", () => {
  it("スケジューラの登録・同名上書き防止・一覧取得・一括停止が正しく動く", () => {
    stopAllSchedulers();
    assert.equal(getRegisteredSchedulers().length, 0);

    registerInterval("job-a", 10_000, () => {});
    registerInterval("job-b", 60_000, () => {});
    assert.equal(getRegisteredSchedulers().length, 2);

    // 同名で再登録すると上書きされ重複しない
    registerInterval("job-a", 30_000, () => {});
    const list = getRegisteredSchedulers();
    assert.equal(list.length, 2);
    assert.equal(list.find((j) => j.name === "job-a")?.intervalMs, 30_000);

    const stopped = stopAllSchedulers();
    assert.equal(stopped, 2);
    assert.equal(getRegisteredSchedulers().length, 0);
  });
});
