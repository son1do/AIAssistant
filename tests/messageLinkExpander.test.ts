import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMessageLinkPreviewEmbed,
  extractDiscordMessageLinks,
} from "../src/discord/messageLinkExpander.js";

describe("messageLinkExpander", () => {
  it("通常・canary/ptb のメッセージリンクを抽出し、重複・山括弧・スポイラー・上限超過を除外できる", () => {
    const text = [
      "これ見て！ https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      "重複: https://canary.discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      "抑止: <https://discord.com/channels/111111111111111111/222222222222222222/444444444444444444>",
      "スポイラー: ||https://discord.com/channels/111111111111111111/222222222222222222/555555555555555555||",
      "2件目: https://ptb.discord.com/channels/111111111111111111/222222222222222222/666666666666666666",
      "3件目: https://discord.com/channels/111111111111111111/222222222222222222/777777777777777777",
      "4件目(上限超): https://discord.com/channels/111111111111111111/222222222222222222/888888888888888888",
    ].join("\n");

    const links = extractDiscordMessageLinks(text);
    assert.equal(links.length, 3);
    assert.equal(links[0].messageId, "333333333333333333");
    assert.equal(links[1].messageId, "666666666666666666");
    assert.equal(links[2].messageId, "777777777777777777");
  });

  it("プレビュー Embed に本文・画像・添付ファイル・ジャンプURLを正しく構築できる", () => {
    const embed = buildMessageLinkPreviewEmbed({
      url: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      content: "明日の集合時間は 19:00 です！",
      createdTimestamp: 1_700_000_000_000,
      authorName: "Alice",
      channelName: "連絡事項",
      imageUrl: "https://example.com/map.png",
      otherAttachments: [{ name: "guide.pdf", url: "https://example.com/guide.pdf" }],
    }).toJSON();

    assert.equal(embed.author?.name, "Alice");
    assert.equal(embed.description, "明日の集合時間は 19:00 です！");
    assert.equal(embed.image?.url, "https://example.com/map.png");
    assert.equal(embed.fields?.length, 2);
    assert.ok(embed.fields?.[0].value.includes("#連絡事項"));
    assert.ok(embed.fields?.[1].value.includes("guide.pdf"));
  });
});
