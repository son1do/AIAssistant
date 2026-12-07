import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import {
  getStateFilePath,
  isRunningUnderNodeTest,
  resolveStateDataDir,
} from "../src/state.js";

describe("state data directory isolation", () => {
  it("テスト実行中は本番 data/state.json ではなくプロセス固有の一時ディレクトリを使う", () => {
    const prodPath = path.resolve(process.cwd(), "data", "state.json");
    const activePath = getStateFilePath();
    assert.notEqual(activePath, prodPath);
    assert.match(activePath, /discord-gemini-bot-test-state/);
    assert.equal(isRunningUnderNodeTest(), true);
  });

  it("STATE_DATA_DIR・テスト実行・通常実行で保存先を正しく切り替えられる", () => {
    const custom = resolveStateDataDir({
      env: { STATE_DATA_DIR: "./custom-data" },
      execArgv: [],
      argv: [],
      cwd: "/app",
    });
    assert.equal(custom.dataDir, path.resolve("/app", "./custom-data"));
    assert.equal(custom.isTempTestDir, false);

    const underTest = resolveStateDataDir({
      env: { NODE_TEST_CONTEXT: "child-v8" },
      execArgv: [],
      argv: [],
      cwd: "/app",
      tmpDir: "/tmp",
      pid: 12345,
    });
    assert.equal(
      underTest.dataDir,
      path.join("/tmp", "discord-gemini-bot-test-state", "12345"),
    );
    assert.equal(underTest.isTempTestDir, true);

    const prod = resolveStateDataDir({
      env: {},
      execArgv: [],
      argv: ["node", "dist/index.js"],
      cwd: "/app",
    });
    assert.equal(prod.dataDir, path.resolve("/app", "data"));
    assert.equal(prod.isTempTestDir, false);
  });
});
