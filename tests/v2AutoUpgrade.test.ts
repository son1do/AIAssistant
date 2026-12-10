import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
} from "discord.js";
import {
  attachComponentsV2AutoUpgrade,
  hasComponentsV2Flag,
  upgradePayloadToV2,
} from "../src/discord/v2AutoUpgrade.js";

function createFakeGuildWithCustomEmojis() {
  const map = new Map([
    ["101", { id: "101", name: "join", animated: true }],
    ["102", { id: "102", name: "ok", animated: false }],
    ["103", { id: "103", name: "cancel", animated: false }],
    ["104", { id: "104", name: "lock", animated: false }],
  ]);
  return { emojis: { cache: map } } as unknown as Parameters<
    typeof upgradePayloadToV2
  >[1];
}

describe("v2AutoUpgrade", () => {
  it("Embed + Thumbnail + Fields + Image + ActionRow を Components V2 コンテナへ変換し標準絵文字を維持する", () => {
    const guild = createFakeGuildWithCustomEmojis();
    const embed = new EmbedBuilder()
      .setColor(0x00b894)
      .setAuthor({ name: "テストBot" })
      .setTitle("ガチャ結果")
      .setDescription("SSR が出ました！")
      .setThumbnail("https://example.com/thumb.png")
      .addFields(
        { name: "レアリティ", value: "SSR", inline: true },
        { name: "所持コイン", value: "1,200", inline: true },
      )
      .setImage("attachment://result.png")
      .setFooter({ text: "gacha" });

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("test_ok")
        .setLabel("確定する")
        .setStyle(ButtonStyle.Success)
        .setEmoji("✅"),
      new ButtonBuilder()
        .setCustomId("test_cancel")
        .setLabel("キャンセル")
        .setStyle(ButtonStyle.Secondary)
        .setEmoji("✖️"),
    );

    const { payload, upgraded } = upgradePayloadToV2(
      {
        content: "<@12345>",
        embeds: [embed],
        components: [row],
        ephemeral: true,
      },
      guild,
    );

    assert.equal(upgraded, true);
    const out = payload as {
      flags: number;
      content?: string;
      embeds?: unknown[];
      ephemeral?: boolean;
      components: unknown[];
    };
    assert.equal(hasComponentsV2Flag(out.flags), true);
    assert.ok((out.flags & MessageFlags.Ephemeral) !== 0);
    assert.equal(out.content, undefined);
    assert.equal(out.embeds, undefined);
    assert.equal(out.ephemeral, undefined);
    assert.equal(out.components.length, 2); // 先頭 TextDisplay + Container

    const json = JSON.stringify(out.components);
    assert.ok(json.includes("<@12345>"));
    assert.ok(json.includes("https://example.com/thumb.png"));
    assert.ok(json.includes("attachment://result.png"));
    assert.ok(json.includes("✅"));
    assert.ok(json.includes("✖️"));
    assert.equal(json.includes('"id":"102"'), false);
    assert.equal(json.includes('"id":"103"'), false);
    // ボタン重複が増えていないこと（元の2個のみ）
    const buttonMatches = json.match(/"custom_id":"test_/g) ?? [];
    assert.equal(buttonMatches.length, 2);
  });

  it("未登録サーバーでは元の Unicode 絵文字を維持し、Embed なしのプレーンテキストは変換しない", () => {
    const plain = upgradePayloadToV2({ content: "設定しました" }, null);
    assert.equal(plain.upgraded, false);
    assert.deepEqual(plain.payload, { content: "設定しました" });

    const embed = new EmbedBuilder().setTitle("通知").setDescription("本文");
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("a")
        .setLabel("確認")
        .setStyle(ButtonStyle.Primary)
        .setEmoji("🔔"),
    );
    const res = upgradePayloadToV2(
      { embeds: [embed], components: [row] },
      null,
    );
    assert.equal(res.upgraded, true);
    assert.ok(JSON.stringify(res.payload).includes("🔔"));
  });

  it("deferReply → editReply(Embed) → editReply(プレーンテキスト) で V2 を維持し、非 V2 メッセージへの update は変換しない", async () => {
    const sent: unknown[] = [];
    const guild = createFakeGuildWithCustomEmojis();

    const interaction = {
      guild,
      message: { flags: { has: () => false } },
      deferReply: async () => {},
      reply: async (opt: unknown) => {
        sent.push(opt);
      },
      editReply: async (opt: unknown) => {
        sent.push(opt);
      },
      followUp: async (opt: unknown) => {
        sent.push(opt);
      },
      update: async (opt: unknown) => {
        sent.push(opt);
      },
    };

    attachComponentsV2AutoUpgrade(interaction);

    await interaction.deferReply();
    await interaction.editReply({
      embeds: [new EmbedBuilder().setTitle("初回").setDescription("内容")],
    });
    await interaction.editReply("完了しました");

    // 1回目は V2 コンテナ化
    const first = sent[0] as { flags: number; components: { type: number }[] };
    assert.equal(hasComponentsV2Flag(first.flags), true);
    assert.equal(first.components[0].type, ComponentType.Container);

    // 2回目のプレーン文字列更新も V2 TextDisplay で維持
    const second = sent[1] as { flags: number; components: { type: number }[] };
    assert.equal(hasComponentsV2Flag(second.flags), true);
    assert.equal(second.components[0].type, ComponentType.TextDisplay);

    // 非 V2 メッセージに対する update は変換せずそのまま通す
    const legacyPayload = {
      embeds: [new EmbedBuilder().setTitle("旧パネル")],
    };
    await interaction.update(legacyPayload);
    assert.equal(sent[2], legacyPayload);
  });
});
