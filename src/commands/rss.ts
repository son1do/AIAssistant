import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  createRssSubscriptionId,
  resolveRssFeed,
  runRssPollCycle,
} from "../discord/rssNotifier.js";
import {
  getChannelRssSubscriptions,
  removeRssSubscription,
  saveRssSubscription,
  type RssSubscriptionEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export function buildRssChoices(
  focusedValue: string,
  subs: RssSubscriptionEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return subs
    .filter(
      (s) =>
        !q ||
        s.id.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.feedUrl.toLowerCase().includes(q),
    )
    .slice(0, 25)
    .map((s) => {
      const label = `${s.title} (${s.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: s.id,
      };
    });
}

export const rssCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("rss")
    .setDescription(
      "ブログ・Zenn・Qiita・note・パッチノート等の RSS フィードを登録し、新着記事を AI 3行要約付きで自動通知します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("RSS / Atom フィード（またはブログURL）をこのチャンネルに登録します")
        .addStringOption((opt) =>
          opt
            .setName("url")
            .setDescription("RSS/Atom URL またはブログのトップURL（自動検出対応）")
            .setMaxLength(300)
            .setRequired(true),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("summarize")
            .setDescription("新着記事に AI 3行要約を付けるか（既定: ON）"),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("通知時にメンションするロール（任意）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルで購読中の RSS フィード一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("購読中の RSS フィードを解除します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("解除するフィード ID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("check")
        .setDescription("このチャンネルの購読フィードを今すぐ手動チェックします"),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "id") {
      await interaction.respond([]);
      return;
    }
    const choices = buildRssChoices(
      focused.value,
      getChannelRssSubscriptions(interaction.channelId),
    );
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "list") {
      const list = getChannelRssSubscriptions(interaction.channelId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "このチャンネルで購読中の RSS フィードはありません（`/rss add` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const lines = list.map(
        (s) =>
          `• **${s.title}**（ID: \`${s.id}\` / AI要約: ${s.summarize ? "ON" : "OFF"}${s.mentionRoleId ? ` / 通知:<@&${s.mentionRoleId}>` : ""}）\n  ${s.feedUrl}`,
      );
      const embed = new EmbedBuilder()
        .setColor(0x0f9d58)
        .setTitle(`📰 購読中の RSS フィード一覧（${list.length}件）`)
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({ text: "10分おきに新着記事を自動チェックします" });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "check") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await runRssPollCycle(interaction.client, interaction.channelId);
      await interaction.editReply(
        `🔍 RSS チェック完了: 対象 **${res.checked}件** / 新着通知 **${res.notified}件**${res.errors > 0 ? ` / エラー **${res.errors}件**` : ""}`,
      );
      return;
    }

    if (
      interaction.guild &&
      !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
    ) {
      await interaction.reply({
        content:
          "RSS フィードの登録・解除は **チャンネルの管理（Manage Channels）** 権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const target = getChannelRssSubscriptions(interaction.channelId).find(
        (s) => s.id === id,
      );
      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` の RSS フィードがこのチャンネルに見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      removeRssSubscription(target.id);
      await interaction.reply({
        content: `🗑️ RSS フィード **${target.title}**（\`${target.id}\`）の購読を解除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "add"
    const rawUrl = interaction.options.getString("url", true);
    const summarize = interaction.options.getBoolean("summarize") ?? true;
    const role = interaction.options.getRole("role");

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const resolved = await resolveRssFeed(rawUrl);
      const existing = getChannelRssSubscriptions(interaction.channelId).find(
        (s) => s.feedUrl === resolved.feedUrl,
      );
      if (existing) {
        await interaction.editReply(
          `⚠️ **${existing.title}** はすでにこのチャンネルに登録されています（ID: \`${existing.id}\`）。`,
        );
        return;
      }

      const id = createRssSubscriptionId();
      saveRssSubscription({
        id,
        channelId: interaction.channelId,
        feedUrl: resolved.feedUrl,
        title: resolved.title,
        summarize,
        mentionRoleId: role?.id,
        lastItemId: resolved.latestItemId,
        createdAt: Date.now(),
      });

      await interaction.editReply(
        [
          `📰 **RSS フィードを登録しました！**`,
          `• **サイト名**: ${resolved.title}`,
          `• **フィード URL**: ${resolved.feedUrl}`,
          `• **AI 3行要約**: ${summarize ? "ON" : "OFF"}`,
          `• **通知ロール**: ${role ? `<@&${role.id}>` : "なし"}`,
          `• **監視 ID**: \`${id}\`（10 分おきに自動チェックします）`,
        ].join("\n"),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await interaction.editReply(`⚠️ 登録に失敗しました: ${msg}`);
    }
  },
};
