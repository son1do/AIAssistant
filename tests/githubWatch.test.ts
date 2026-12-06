import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildGitHubWatchChoices } from "../src/commands/github.js";
import { parseGitHubRepoInput } from "../src/discord/githubWatch.js";
import {
  getChannelGitHubWatches,
  removeGitHubWatch,
  saveGitHubWatch,
  type GitHubWatchEntry,
} from "../src/state.js";

describe("githubWatch", () => {
  it("owner/repo や GitHub URL を正しく正規化できる", () => {
    assert.equal(
      parseGitHubRepoInput("discordjs/discord.js"),
      "discordjs/discord.js",
    );
    assert.equal(
      parseGitHubRepoInput("https://github.com/nodejs/node"),
      "nodejs/node",
    );
    assert.equal(
      parseGitHubRepoInput("https://github.com/nodejs/node.git"),
      "nodejs/node",
    );
    assert.equal(
      parseGitHubRepoInput("https://github.com/nodejs/node/releases"),
      "nodejs/node",
    );

    assert.equal(parseGitHubRepoInput("https://example.com/a/b"), null);
    assert.equal(parseGitHubRepoInput("only-owner"), null);
    assert.equal(parseGitHubRepoInput(""), null);
  });

  it("GitHub 監視登録の永続化・削除とオートコンプリート候補構築が正しく動く", () => {
    const entry: GitHubWatchEntry = {
      id: "__test_gh_01__",
      channelId: "__test_gh_ch__",
      repo: "discordjs/discord.js",
      mode: "releases",
      lastItemId: "rel:v14.18.0",
      createdAt: 1_700_000_000_000,
    };

    try {
      saveGitHubWatch(entry);
      const list = getChannelGitHubWatches("__test_gh_ch__");
      assert.equal(list.length, 1);

      const choices = buildGitHubWatchChoices("discord", list);
      assert.equal(choices.length, 1);
      assert.equal(choices[0].value, "__test_gh_01__");

      const removed = removeGitHubWatch("__test_gh_01__");
      assert.equal(removed?.id, "__test_gh_01__");
      assert.equal(getChannelGitHubWatches("__test_gh_ch__").length, 0);
    } finally {
      removeGitHubWatch("__test_gh_01__");
    }
  });
});
