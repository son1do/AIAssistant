import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Message } from "discord.js";
import {
  appraiseCommand,
  extractImageUrlFromMessage,
  parseDiscordMessageReference,
} from "../src/commands/appraise.js";
import { messageContextCommands } from "../src/commands/contextMenus.js";

describe("/appraise 過去投稿・直近画像対応", () => {
  it("コマンド定義で image が任意になり message オプションが追加されている", () => {
    const json = appraiseCommand.data.toJSON();
    const imgOpt = json.options?.find((o) => o.name === "image") as
      | { required?: boolean }
      | undefined;
    const msgOpt = json.options?.find((o) => o.name === "message") as
      | { required?: boolean }
      | undefined;
    assert.ok(imgOpt);
    assert.notEqual(imgOpt.required, true);
    assert.ok(msgOpt);
    assert.notEqual(msgOpt.required, true);
  });

  it("Discord メッセージリンク・メッセージIDを正しくパースできる", () => {
    assert.deepEqual(
      parseDiscordMessageReference(
        "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
        "999",
      ),
      { channelId: "222222222222222222", messageId: "333333333333333333" },
    );
    assert.deepEqual(
      parseDiscordMessageReference(
        "https://canary.discord.com/channels/111111111111111111/222222222222222222/333333333333333333/",
        "999",
      ),
      { channelId: "222222222222222222", messageId: "333333333333333333" },
    );
    assert.deepEqual(
      parseDiscordMessageReference("333333333333333333", "222222222222222222"),
      { channelId: "222222222222222222", messageId: "333333333333333333" },
    );
    assert.equal(parseDiscordMessageReference("not-a-link", "999"), null);
  });

  it("添付画像・拡張子判定・Embed画像から正しくURLを抽出できる", () => {
    const msgWithAtt = {
      attachments: new Map([
        [
          "1",
          {
            contentType: "image/png",
            name: "photo.png",
            url: "https://cdn.example/photo.png",
          },
        ],
      ]),
      embeds: [],
    } as unknown as Pick<Message, "attachments" | "embeds">;
    assert.equal(
      extractImageUrlFromMessage(msgWithAtt),
      "https://cdn.example/photo.png",
    );

    const msgWithEmbed = {
      attachments: new Map(),
      embeds: [{ image: { url: "https://cdn.example/embed.jpg" } }],
    } as unknown as Pick<Message, "attachments" | "embeds">;
    assert.equal(
      extractImageUrlFromMessage(msgWithEmbed),
      "https://cdn.example/embed.jpg",
    );

    const textOnly = {
      attachments: new Map(),
      embeds: [],
    } as unknown as Pick<Message, "attachments" | "embeds">;
    assert.equal(extractImageUrlFromMessage(textOnly), null);
  });

  it("右クリックメニューに「🏺 画像を鑑定する」が登録され「音声を文字起こし＆要約」が削除されている", () => {
    assert.ok(messageContextCommands.length <= 5);
    assert.ok(
      messageContextCommands.some((c) => c.data.name === "🏺 画像を鑑定する"),
    );
    assert.equal(
      messageContextCommands.some((c) => c.data.name === "音声を文字起こし＆要約"),
      false,
    );
  });
});
