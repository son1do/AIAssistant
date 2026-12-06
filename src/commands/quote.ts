import {
  MessageFlags,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  getGuildQuoteThreshold,
  getGuildQuotes,
  removeGuildQuote,
  setGuildQuoteThreshold,
  type GuildQuoteEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export function buildQuoteChoices(
  focusedValue: string,
  quotes: GuildQuoteEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const query = focusedValue.trim().toLowerCase();
  return quotes
    .filter(
      (q) =>
        !query ||
        q.id.toLowerCase().includes(query) ||
        q.authorName.toLowerCase().includes(query) ||
        q.content.toLowerCase().includes(query),
    )
    .slice(0, 25)
    .map((q) => {
      const snippet = (q.content || "(画像のみ)").replace(/\s+/g, " ");
      const label = `[${q.id}] ${q.authorName}: ${snippet}`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: q.id,
      };
    });
}

export function buildQuoteCardEmbed(
  quote: GuildQuoteEntry,
  scopeName: string,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0xfbbc04)
    .setTitle(`🌟 サーバー名言集（${scopeName}）`)
    .setDescription(
      quote.content
        ? `> ${quote.content.replace(/\n/g, "\n> ")}`
        : "_（画像付き名言）_",
    )
    .addFields(
      { name: "🗣️ 発言者", value: `**${quote.authorName}**`, inline: true },
      { name: "⭐ スター数", value: `**${quote.stars}**`, inline: true },
      {
        name: "🔗 元メッセージ",
        value: `[ジャンプする](${quote.messageUrl})`,
        inline: true,
      },
    )
    .setFooter({ text: `ID: ${quote.id}｜⭐ リアクションで自動クリップ` })
    .setTimestamp(quote.savedAt);

  if (quote.imageUrl) {
    embed.setImage(quote.imageUrl);
  }
  return embed;
}

export const quoteCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("quote")
    .setDescription("⭐ リアクションで保存されたサーバー名言集を振り返ります")
    .addSubcommand((sub) =>
      sub
        .setName("random")
        .setDescription("サーバー名言集からランダムに 1 件ピックアップして表示します")
        .addUserOption((option) =>
          option
            .setName("author")
            .setDescription("特定メンバーの名言に絞り込む（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("保存されているサーバー名言の一覧を表示します")
        .addUserOption((option) =>
          option
            .setName("author")
            .setDescription("特定メンバーの名言で絞り込む（任意）")
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("keyword")
            .setDescription("キーワードで絞り込む（任意）")
            .setMaxLength(40)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("指定した ID の名言を削除します")
        .addStringOption((option) =>
          option
            .setName("id")
            .setDescription("削除する名言の ID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("config")
        .setDescription("自動クリップに必要な ⭐ リアクション数を設定します")
        .addIntegerOption((option) =>
          option
            .setName("threshold")
            .setDescription("自動保存に必要な ⭐ の数（1〜20・省略時は現在値を表示）")
            .setMinValue(1)
            .setMaxValue(20)
            .setRequired(false),
        ),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "id") {
      await interaction.respond([]);
      return;
    }
    const scopeId = interaction.guildId ?? interaction.channelId;
    const choices = buildQuoteChoices(focused.value, getGuildQuotes(scopeId));
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();
    const scopeId = interaction.guildId ?? interaction.channelId;
    const scopeName = interaction.guild?.name ?? "このチャンネル";

    if (sub === "random") {
      const author = interaction.options.getUser("author");
      const all = getGuildQuotes(scopeId);
      const filtered = author
        ? all.filter((q) => q.authorId === author.id)
        : all;

      if (filtered.length === 0) {
        const threshold = getGuildQuoteThreshold(scopeId);
        await interaction.reply({
          content: author
            ? `**${author.displayName || author.username}** の名言はまだクリップされていません。`
            : `まだサーバー名言が登録されていません。名言に ⭐ を **${threshold}個** 以上付けると自動保存されます！`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const picked = filtered[Math.floor(Math.random() * filtered.length)];
      await interaction.reply({
        embeds: [buildQuoteCardEmbed(picked, scopeName)],
      });
      return;
    }

    if (sub === "list") {
      const author = interaction.options.getUser("author");
      const keyword = interaction.options.getString("keyword")?.trim().toLowerCase();
      let list = getGuildQuotes(scopeId);
      if (author) list = list.filter((q) => q.authorId === author.id);
      if (keyword) {
        list = list.filter(
          (q) =>
            q.content.toLowerCase().includes(keyword) ||
            q.authorName.toLowerCase().includes(keyword),
        );
      }

      if (list.length === 0) {
        await interaction.reply({
          content: "該当する名言が見つかりませんでした。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.slice(0, 15).map((q) => {
        const text = (q.content || "(画像のみ)").replace(/\s+/g, " ");
        const short = text.length > 50 ? `${text.slice(0, 50)}…` : text;
        return `• \`${q.id}\` ⭐${q.stars} **${q.authorName}**: 「${short}」 ([元へ](${q.messageUrl}))`;
      });

      const embed = new EmbedBuilder()
        .setColor(0xfbbc04)
        .setTitle(`📚 サーバー名言集（全 ${list.length} 件）`)
        .setDescription(lines.join("\n").slice(0, 3900))
        .setFooter({
          text: `自動クリップ条件: ⭐ ${getGuildQuoteThreshold(scopeId)}件以上｜ランダム表示は /quote random`,
        });

      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const target = getGuildQuotes(scopeId).find((q) => q.id === id);
      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` の名言が見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const canDelete =
        target.authorId === interaction.user.id ||
        Boolean(
          interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages),
        );
      if (!canDelete) {
        await interaction.reply({
          content:
            "名言の削除は発言者本人またはメッセージ管理権限者のみ実行できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      removeGuildQuote(scopeId, id);
      await interaction.reply({
        content: `🗑️ 名言 \`${id}\`（**${target.authorName}**）を削除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "config"
    const threshold = interaction.options.getInteger("threshold");
    if (threshold === null) {
      const current = getGuildQuoteThreshold(scopeId);
      await interaction.reply({
        content: `⭐ 現在の自動名言クリップ条件: **⭐ ${current} 件以上**（変更は \`/quote config threshold:<数>\`）`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (
      interaction.guild &&
      !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    ) {
      await interaction.reply({
        content: "しきい値の変更はサーバー管理権限者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    setGuildQuoteThreshold(scopeId, threshold);
    await interaction.reply({
      content: `✅ 自動名言クリップの必要 ⭐ 数を **${threshold} 件以上** に設定しました！`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
