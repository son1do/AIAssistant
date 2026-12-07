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
  buildSteamGameEmbed,
  createSteamWatchId,
  resolveSteamGameQuery,
  runSteamPollCycle,
} from "../discord/steamWatcher.js";
import {
  getChannelSteamWatches,
  removeSteamWatch,
  saveSteamWatch,
  type SteamWatchEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export function buildSteamWatchChoices(
  focusedValue: string,
  entries: SteamWatchEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return entries
    .filter(
      (w) =>
        !q ||
        w.id.toLowerCase().includes(q) ||
        w.name.toLowerCase().includes(q) ||
        w.appId.includes(q),
    )
    .slice(0, 25)
    .map((w) => {
      const label = `${w.name} (AppID:${w.appId} / ${w.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: w.id,
      };
    });
}

export const steamCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("steam")
    .setDescription(
      "Steam ゲームの現在価格・割引確認と、セール開始・最安値更新・無料配布の自動通知を行います",
    )
    .addSubcommand((sub) =>
      sub
        .setName("check")
        .setDescription("Steam ゲームの現在価格・割引率を今すぐ確認します")
        .addStringOption((opt) =>
          opt
            .setName("query")
            .setDescription("ゲーム名 / Steam ストア URL / AppID（例: Elden Ring / 1245620）")
            .setMaxLength(200)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("watch")
        .setDescription("Steam ゲームをセール・最安値・無料配布の自動監視リストに登録します")
        .addStringOption((opt) =>
          opt
            .setName("query")
            .setDescription("ゲーム名 / Steam ストア URL / AppID")
            .setMaxLength(200)
            .setRequired(true),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("セール検知時にメンションするロール（任意・省略時は登録者へメンション）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルで監視中の Steam ゲーム一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("監視中の Steam ゲームを解除します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("解除する監視 ID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("poll")
        .setDescription("このチャンネルの監視リストを今すぐ手動チェックします"),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "id") {
      await interaction.respond([]);
      return;
    }
    const choices = buildSteamWatchChoices(
      focused.value,
      getChannelSteamWatches(interaction.channelId),
    );
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "check") {
      const query = interaction.options.getString("query", true);
      await interaction.deferReply();
      try {
        const snap = await resolveSteamGameQuery(query);
        await interaction.editReply({ embeds: [buildSteamGameEmbed(snap)] });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        await interaction.editReply(`⚠️ ${msg}`);
      }
      return;
    }

    if (sub === "list") {
      const list = getChannelSteamWatches(interaction.channelId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "このチャンネルで監視中の Steam ゲームはありません（`/steam watch` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.map((w) => {
        const priceStr =
          w.lastPriceJpy !== undefined
            ? `¥${w.lastPriceJpy.toLocaleString()}`
            : "-";
        const discStr =
          w.lastDiscountPercent && w.lastDiscountPercent > 0
            ? ` (**-${w.lastDiscountPercent}%**)`
            : "";
        const lowStr =
          w.lowestPriceJpy !== undefined
            ? ` / 監視最安: ¥${w.lowestPriceJpy.toLocaleString()}`
            : "";
        return `• **${w.name}**（ID: \`${w.id}\` / AppID: \`${w.appId}\`）\n  現在: ${priceStr}${discStr}${lowStr}`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x1b2838)
        .setTitle(`🎮 Steam 監視リスト（${list.length}件）`)
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({
          text: "30分おきに割引開始・最安値更新・無料配布を自動チェックします",
        });

      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "poll") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await runSteamPollCycle(interaction.client, interaction.channelId);
      await interaction.editReply(
        `🔍 Steam チェック完了: 対象 **${res.checked}件** / セール通知 **${res.notified}件**${res.errors > 0 ? ` / エラー **${res.errors}件**` : ""}`,
      );
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const target = getChannelSteamWatches(interaction.channelId).find(
        (w) => w.id === id,
      );
      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` の監視対象がこのチャンネルに見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const isAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
      if (target.userId !== interaction.user.id && !isAdmin) {
        await interaction.reply({
          content: "解除できるのは登録者本人またはチャンネル管理者のみです。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      removeSteamWatch(target.id);
      await interaction.reply({
        content: `🗑️ **${target.name}**（ID: \`${target.id}\`）の Steam 監視を解除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "watch"
    const query = interaction.options.getString("query", true);
    const role = interaction.options.getRole("role");
    await interaction.deferReply();

    try {
      const snap = await resolveSteamGameQuery(query);
      const existing = getChannelSteamWatches(interaction.channelId).find(
        (w) => w.appId === snap.appId,
      );
      if (existing) {
        await interaction.editReply(
          `⚠️ **${existing.name}** はすでにこのチャンネルで監視中です（ID: \`${existing.id}\`）。`,
        );
        return;
      }

      const id = createSteamWatchId();
      saveSteamWatch({
        id,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        appId: snap.appId,
        name: snap.name,
        lastPriceJpy: snap.finalPriceJpy,
        lastDiscountPercent: snap.discountPercent,
        lowestPriceJpy: snap.finalPriceJpy,
        mentionRoleId: role?.id,
        createdAt: Date.now(),
      });

      await interaction.editReply({
        content: [
          `🎮 **Steam ウォッチリストに登録しました！**`,
          `• **監視 ID**: \`${id}\`（30 分おきに割引開始・最安値更新・無料配布をチェックします）`,
          `• **通知先**: ${role ? `<@&${role.id}>` : `<@${interaction.user.id}>`}`,
        ].join("\n"),
        embeds: [buildSteamGameEmbed(snap)],
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await interaction.editReply(`⚠️ 登録に失敗しました: ${msg}`);
    }
  },
};
