import crypto from "node:crypto";
import {
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  PRICE_PRESETS,
  buildQuoteEmbed,
  fetchMarketQuote,
  formatPriceValue,
  resolvePriceSymbol,
} from "../discord/priceAlert.js";
import {
  getUserPriceAlerts,
  removePriceAlert,
  savePriceAlert,
  type PriceAlertDirection,
  type PriceAlertEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const MAX_ALERTS_PER_USER = 10;

export function buildPriceSymbolChoices(
  focusedValue: string,
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return PRICE_PRESETS.filter(
    (p) =>
      !q ||
      p.symbol.toLowerCase().includes(q) ||
      p.label.toLowerCase().includes(q) ||
      p.aliases.some((a) => a.toLowerCase().includes(q)),
  )
    .slice(0, 25)
    .map((p) => ({ name: p.label, value: p.symbol }));
}

export function buildPriceAlertChoices(
  focusedValue: string,
  alerts: PriceAlertEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return alerts
    .filter(
      (a) =>
        !q ||
        a.id.toLowerCase().includes(q) ||
        a.symbol.toLowerCase().includes(q) ||
        a.displayName.toLowerCase().includes(q),
    )
    .slice(0, 25)
    .map((a) => {
      const dir = a.direction === "above" ? "以上" : "以下";
      const label = `[${a.id}] ${a.symbol} ${formatPriceValue(a.targetPrice, a.currency)} ${dir}`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: a.id,
      };
    });
}

export const priceCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("price")
    .setDescription(
      "為替（ドル円等）・日本株・米国株・仮想通貨の価格確認＆到達アラートを管理します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("now")
        .setDescription("指定銘柄の現在価格と前日比を確認します")
        .addStringOption((option) =>
          option
            .setName("symbol")
            .setDescription(
              "銘柄（例: ドル円 / 日経 / BTC / AAPL / 7203 / 候補から選択可）",
            )
            .setAutocomplete(true)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-add")
        .setDescription("指定価格に到達したらメンション通知するアラートを登録します")
        .addStringOption((option) =>
          option
            .setName("symbol")
            .setDescription("監視する銘柄（例: ドル円 / BTC / NVDA / 7203）")
            .setAutocomplete(true)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("condition")
            .setDescription("通知条件")
            .addChoices(
              { name: "📈 指定価格 以上になったら通知", value: "above" },
              { name: "📉 指定価格 以下になったら通知", value: "below" },
            )
            .setRequired(true),
        )
        .addNumberOption((option) =>
          option
            .setName("target")
            .setDescription("目標価格（数値）")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-list")
        .setDescription("自分が登録中の価格アラート一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-remove")
        .setDescription("登録中の価格アラートを解除します")
        .addStringOption((option) =>
          option
            .setName("id")
            .setDescription("解除するアラート ID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name === "symbol") {
      await interaction.respond(buildPriceSymbolChoices(focused.value));
      return;
    }
    if (focused.name === "id") {
      await interaction.respond(
        buildPriceAlertChoices(
          focused.value,
          getUserPriceAlerts(interaction.user.id),
        ),
      );
      return;
    }
    await interaction.respond([]);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "now") {
      const raw = interaction.options.getString("symbol", true);
      const resolved = resolvePriceSymbol(raw);
      if (!resolved) {
        await interaction.reply({
          content:
            "銘柄を認識できませんでした（例: `ドル円`, `日経`, `BTC`, `AAPL`, `7203`）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();
      try {
        const quote = await fetchMarketQuote(resolved.symbol);
        await interaction.editReply({ embeds: [buildQuoteEmbed(quote)] });
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "価格情報の取得に失敗しました。";
        await interaction.editReply(`❌ ${msg}`);
      }
      return;
    }

    if (sub === "alert-add") {
      const existing = getUserPriceAlerts(interaction.user.id);
      if (existing.length >= MAX_ALERTS_PER_USER) {
        await interaction.reply({
          content: `登録できる価格アラートは 1 人あたり最大 ${MAX_ALERTS_PER_USER} 件までです。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const raw = interaction.options.getString("symbol", true);
      const resolved = resolvePriceSymbol(raw);
      const direction = interaction.options.getString(
        "condition",
        true,
      ) as PriceAlertDirection;
      const targetPrice = interaction.options.getNumber("target", true);

      if (!resolved || targetPrice <= 0) {
        await interaction.reply({
          content: "有効な銘柄と正の目標価格を指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const quote = await fetchMarketQuote(resolved.symbol);
        const entry: PriceAlertEntry = {
          id: crypto.randomBytes(3).toString("hex"),
          channelId: interaction.channelId,
          userId: interaction.user.id,
          symbol: quote.symbol,
          displayName: quote.name,
          direction,
          targetPrice,
          currency: quote.currency,
          createdAt: Date.now(),
        };
        savePriceAlert(entry);

        const dirText = direction === "above" ? "以上" : "以下";
        await interaction.editReply(
          [
            `✅ 価格アラートを登録しました！（ID: \`${entry.id}\`）`,
            `• **銘柄**: ${entry.displayName} (\`${entry.symbol}\`)`,
            `• **現在価格**: ${formatPriceValue(quote.price, quote.currency)}`,
            `• **通知条件**: **${formatPriceValue(targetPrice, quote.currency)} ${dirText}**`,
            `• **チェック間隔**: 5 分おき（到達時にこのチャンネルへメンション通知）`,
          ].join("\n"),
        );
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "銘柄の確認に失敗しました。";
        await interaction.editReply(`❌ 登録失敗: ${msg}`);
      }
      return;
    }

    if (sub === "alert-list") {
      const list = getUserPriceAlerts(interaction.user.id);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "登録中の価格アラートはありません（`/price alert-add` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.map((a) => {
        const dir = a.direction === "above" ? "📈 以上" : "📉 以下";
        return `• \`${a.id}\` **${a.displayName}** (\`${a.symbol}\`): **${formatPriceValue(a.targetPrice, a.currency)}** ${dir}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0x4285f4)
        .setTitle(`🔔 登録中の価格アラート（${list.length}件）`)
        .setDescription(lines.join("\n").slice(0, 3900))
        .setFooter({ text: "解除は /price alert-remove" });

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "alert-remove"
    const id = interaction.options.getString("id", true).trim();
    const target = getUserPriceAlerts(interaction.user.id).find(
      (a) => a.id === id,
    );
    if (!target) {
      await interaction.reply({
        content: `ID \`${id}\` の価格アラートが見つかりませんでした。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    removePriceAlert(target.id);
    await interaction.reply({
      content: `🗑️ 価格アラート \`${target.id}\`（**${target.displayName}**）を解除しました。`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
