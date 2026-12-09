import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type TextChannel,
} from "discord.js";
import {
  buildSuggestionV2Payload,
  SUGGEST_STATUS_META,
} from "../discord/suggestManager.js";
import {
  getGuildSuggestConfig,
  getGuildSuggestionsByGuild,
  nextGuildSuggestionNumber,
  removeGuildSuggestConfig,
  setGuildSuggestConfig,
  upsertGuildSuggestion,
} from "../state.js";
import type {
  GuildSuggestionEntry,
  GuildSuggestStatus,
} from "../state/types.js";
import type { SlashCommand } from "./index.js";

export const suggestCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("suggest")
    .setDescription(
      "意見箱・匿名目安箱（👍/👎投票＆管理者による採用・検討中・見送りワンクリック更新）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("post")
        .setDescription("要望やアイデアを意見箱へ投稿します（匿名可）")
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("提案のタイトル（最大 100 文字）")
            .setMaxLength(100)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("body")
            .setDescription("提案の詳細内容（最大 1500 文字）")
            .setMaxLength(1500)
            .setRequired(true),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("anonymous")
            .setDescription("匿名で投稿する（既定: OFF・ONにすると投稿者名を完全非表示）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("setup")
        .setDescription("意見箱の専用投稿先チャンネルを設定します（要管理権限）")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("投稿先チャンネル（省略時はこのチャンネル）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーの提案一覧（最新 10 件）を表示します")
        .addStringOption((opt) =>
          opt
            .setName("status")
            .setDescription("ステータスで絞り込み（省略時はすべて）")
            .addChoices(
              { name: "💡 募集中", value: "open" },
              { name: "🔎 検討中", value: "reviewing" },
              { name: "✅ 採用", value: "accepted" },
              { name: "❌ 見送り", value: "declined" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("意見箱の設定状況を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("意見箱の専用チャンネル設定を解除します（要管理権限）"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const cfg = getGuildSuggestConfig(interaction.guildId);
      const total = getGuildSuggestionsByGuild(interaction.guildId).length;
      await interaction.reply({
        content: cfg
          ? `💡 **意見箱設定**: 専用チャンネル <#${cfg.channelId}>（累計提案 **${total} 件**）`
          : `💡 **意見箱設定**: 専用チャンネル未設定（\`/suggest post\` を実行したチャンネルへ投稿されます／累計 **${total} 件**）`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "setup" || sub === "off") {
      const hasAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (!hasAdmin) {
        await interaction.reply({
          content: "🔐 この操作にはサーバー管理権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === "off") {
        removeGuildSuggestConfig(interaction.guildId);
        await interaction.reply({
          content: "💡 意見箱の専用チャンネル設定を解除しました。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const targetChannel =
        interaction.options.getChannel("channel") ?? interaction.channel;
      if (!targetChannel || !("send" in targetChannel)) {
        await interaction.reply({
          content: "⚠️ テキストチャンネルを指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const prev = getGuildSuggestConfig(interaction.guildId);
      setGuildSuggestConfig({
        guildId: interaction.guildId,
        channelId: targetChannel.id,
        counter: prev?.counter ?? 0,
        updatedAt: Date.now(),
      });

      await interaction.reply({
        content: `✅ 意見箱の投稿先を <#${targetChannel.id}> に設定しました！メンバーはどのチャンネルからでも \`/suggest post\` で投稿できます（匿名対応）。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "list") {
      const filter = (interaction.options.getString("status") ??
        undefined) as GuildSuggestStatus | undefined;
      const all = getGuildSuggestionsByGuild(interaction.guildId);
      const filtered = filter ? all.filter((s) => s.status === filter) : all;
      const top10 = filtered.slice(0, 10);

      const lines =
        top10.length > 0
          ? top10.map((s) => {
              const meta = SUGGEST_STATUS_META[s.status];
              const link = s.messageId
                ? ` [開く](https://discord.com/channels/${s.guildId}/${s.channelId}/${s.messageId})`
                : "";
              return `${meta.emoji} **#${s.number} ${s.title}** — 👍${s.upvotes.length} / 👎${s.downvotes.length}${link}`;
            })
          : ["該当する提案はまだありません。`/suggest post` で投稿できます！"];

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(
          `💡 意見箱一覧${filter ? `（${SUGGEST_STATUS_META[filter].label}）` : ""}（全 ${filtered.length} 件）`,
        )
        .setDescription(lines.join("\n").slice(0, 4000))
        .setTimestamp();

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // post
    const title = interaction.options.getString("title", true).trim();
    const body = interaction.options.getString("body", true).trim();
    const anonymous = interaction.options.getBoolean("anonymous") ?? false;

    const cfg = getGuildSuggestConfig(interaction.guildId);
    let targetChannel: TextChannel | null = null;
    if (cfg) {
      const fetched = await interaction.guild.channels
        .fetch(cfg.channelId)
        .catch(() => null);
      if (fetched && "send" in fetched) {
        targetChannel = fetched as TextChannel;
      }
    }
    if (!targetChannel && interaction.channel && "send" in interaction.channel) {
      targetChannel = interaction.channel as TextChannel;
    }
    if (!targetChannel) {
      await interaction.reply({
        content: "⚠️ 投稿先チャンネルへ送信できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const num = nextGuildSuggestionNumber(interaction.guildId, targetChannel.id);
    const id = `${interaction.guildId}-${num}-${Date.now().toString(36)}`;
    const authorName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;

    const entry: GuildSuggestionEntry = {
      id,
      number: num,
      guildId: interaction.guildId,
      channelId: targetChannel.id,
      authorId: interaction.user.id,
      authorName,
      anonymous,
      title,
      body,
      status: "open",
      upvotes: [],
      downvotes: [],
      createdAt: Date.now(),
    };

    const payload = buildSuggestionV2Payload(entry, interaction.guild);
    const sent = await targetChannel.send({
      flags: payload.flags,
      components: payload.components,
    });
    entry.messageId = sent.id;
    upsertGuildSuggestion(entry);

    await interaction.reply({
      content: `✅ 提案 **#${num}** を <#${targetChannel.id}> に${anonymous ? "**匿名で**" : ""}投稿しました！\n🔗 ${sent.url}`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
