import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LAUNCHER_BTN_ASK,
  LAUNCHER_BTN_GAMES,
  LAUNCHER_BTN_HELP,
  LAUNCHER_BTN_SETTINGS,
  buildQuickLauncherGamesEmbed,
  buildQuickLauncherHelpEmbed,
  buildQuickLauncherPayload,
  buildQuickLauncherSettingsEmbed,
} from "../src/discord/quickLauncher.js";

describe("quickLauncher", () => {
  it("空メンション用のクイックランチャーEmbedと4つのショートカットボタンを構築できる", () => {
    const payload = buildQuickLauncherPayload("test-channel-123");
    assert.equal(payload.embeds.length, 1);
    assert.match(payload.embeds[0].toJSON().title ?? "", /クイックランチャー/);

    assert.equal(payload.components.length, 1);
    const buttons = payload.components[0].toJSON().components as Array<{
      custom_id?: string;
    }>;
    assert.deepEqual(
      buttons.map((b) => b.custom_id),
      [
        LAUNCHER_BTN_ASK,
        LAUNCHER_BTN_GAMES,
        LAUNCHER_BTN_SETTINGS,
        LAUNCHER_BTN_HELP,
      ],
    );
  });

  it("ゲーム一覧・現在設定・主要コマンドのサブEmbedを正しく生成できる", () => {
    const games = buildQuickLauncherGamesEmbed().toJSON();
    assert.match(games.title ?? "", /ゲーム一覧/);
    assert.ok((games.fields?.length ?? 0) >= 2);

    const settings = buildQuickLauncherSettingsEmbed("test-channel-123").toJSON();
    assert.match(settings.title ?? "", /現在設定/);
    assert.ok((settings.fields?.length ?? 0) >= 4);

    const help = buildQuickLauncherHelpEmbed().toJSON();
    assert.match(help.title ?? "", /主要コマンド/);
    assert.ok((help.fields?.length ?? 0) >= 2);
  });
});
