import { registerInterval } from "./schedulerRegistry.js";
import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllPriceAlerts,
  removePriceAlert,
  savePriceAlert,
  type PriceAlertDirection,
} from "../state.js";

export function calculatePriceAlertProgress(
  currentPrice: number,
  targetPrice: number,
  direction: PriceAlertDirection,
): {
  remainingPercent: number;
  progressPercent: number;
  reached: boolean;
} {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0 || targetPrice <= 0) {
    return { remainingPercent: 0, progressPercent: 0, reached: false };
  }
  if (direction === "above") {
    if (currentPrice >= targetPrice) {
      return { remainingPercent: 0, progressPercent: 100, reached: true };
    }
    const remaining = ((targetPrice - currentPrice) / currentPrice) * 100;
    const progress = Math.max(
      0,
      Math.min(99, Math.round((currentPrice / targetPrice) * 100)),
    );
    return {
      remainingPercent: Math.round(remaining * 100) / 100,
      progressPercent: progress,
      reached: false,
    };
  }
  if (currentPrice <= targetPrice) {
    return { remainingPercent: 0, progressPercent: 100, reached: true };
  }
  const remaining = ((currentPrice - targetPrice) / currentPrice) * 100;
  const progress = Math.max(
    0,
    Math.min(99, Math.round((targetPrice / currentPrice) * 100)),
  );
  return {
    remainingPercent: Math.round(remaining * 100) / 100,
    progressPercent: progress,
    reached: false,
  };
}
import { fetchJsonWithTimeout } from "../utils/http.js";

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5分おき

export interface PricePreset {
  symbol: string;
  label: string;
  aliases: string[];
}

export const PRICE_PRESETS: readonly PricePreset[] = [
  { symbol: "USDJPY=X", label: "💱 ドル円 (USD/JPY)", aliases: ["ドル円", "usdjpy", "usd/jpy", "ドル"] },
  { symbol: "EURJPY=X", label: "💱 ユーロ円 (EUR/JPY)", aliases: ["ユーロ円", "eurjpy", "eur/jpy"] },
  { symbol: "^N225", label: "📈 日経平均株価 (Nikkei 225)", aliases: ["日経", "日経平均", "n225", "nikkei"] },
  { symbol: "^GSPC", label: "📈 S&P 500", aliases: ["sp500", "s&p500", "s&p"] },
  { symbol: "BTC-JPY", label: "🪙 ビットコイン (BTC/JPY)", aliases: ["btc", "ビットコイン", "btcjpy"] },
  { symbol: "BTC-USD", label: "🪙 ビットコイン (BTC/USD)", aliases: ["btcusd", "btc/usd"] },
  { symbol: "ETH-JPY", label: "🪙 イーサリアム (ETH/JPY)", aliases: ["eth", "イーサリアム", "ethjpy"] },
  { symbol: "SOL-USD", label: "🪙 ソラナ (SOL/USD)", aliases: ["sol", "ソラナ", "solusd"] },
  { symbol: "7203.T", label: "🏢 トヨタ自動車 (7203.T)", aliases: ["トヨタ", "toyota", "7203"] },
  { symbol: "6758.T", label: "🏢 ソニーグループ (6758.T)", aliases: ["ソニー", "sony", "6758"] },
  { symbol: "7974.T", label: "🎮 任天堂 (7974.T)", aliases: ["任天堂", "nintendo", "7974"] },
  { symbol: "AAPL", label: "🍎 Apple (AAPL)", aliases: ["アップル", "apple", "aapl"] },
  { symbol: "NVDA", label: "💚 NVIDIA (NVDA)", aliases: ["エヌビディア", "nvidia", "nvda"] },
  { symbol: "GOOGL", label: "🔍 Alphabet / Google (GOOGL)", aliases: ["グーグル", "google", "googl"] },
  { symbol: "MSFT", label: "🪟 Microsoft (MSFT)", aliases: ["マイクロソフト", "msft"] },
  { symbol: "TSLA", label: "🚗 Tesla (TSLA)", aliases: ["テスラ", "tesla", "tsla"] },
];

export function resolvePriceSymbol(
  rawInput: string,
): { symbol: string; label?: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  for (const preset of PRICE_PRESETS) {
    if (
      preset.symbol.toLowerCase() === lower ||
      preset.aliases.some((a) => a.toLowerCase() === lower)
    ) {
      return { symbol: preset.symbol, label: preset.label };
    }
  }

  // 日本株の4桁数字だけなら自動で .T を補完
  if (/^\d{4}$/.test(trimmed)) {
    return { symbol: `${trimmed}.T` };
  }

  // 一般的なティッカー形式（英数字・ドット・ハイフン・=・^）
  const upper = trimmed.toUpperCase();
  if (/^[A-Z0-9.^=-]{1,18}$/.test(upper)) {
    return { symbol: upper };
  }

  return null;
}

export function isPriceAlertTriggered(
  currentPrice: number,
  direction: PriceAlertDirection,
  targetPrice: number,
): boolean {
  return direction === "above"
    ? currentPrice >= targetPrice
    : currentPrice <= targetPrice;
}

export function formatPriceValue(price: number, currency: string): string {
  const cur = currency.toUpperCase();
  const abs = Math.abs(price);
  const fractionDigits = abs >= 1000 ? 0 : abs >= 10 ? 2 : 4;
  const formatted = price.toLocaleString("ja-JP", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  if (cur === "JPY") return `¥${formatted}`;
  if (cur === "USD") return `$${formatted}`;
  return cur ? `${formatted} ${cur}` : formatted;
}

export interface MarketQuote {
  symbol: string;
  name: string;
  price: number;
  previousClose?: number;
  change?: number;
  changePercent?: number;
  currency: string;
  marketTime?: Date;
}

export async function fetchMarketQuote(symbol: string): Promise<MarketQuote> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`;
  const json = await fetchJsonWithTimeout<{
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          shortName?: string;
          longName?: string;
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
          currency?: string;
          regularMarketTime?: number;
        };
      }>;
    };
  }>(url, { timeoutMs: 10_000 });

  const meta = json.chart?.result?.[0]?.meta;
  if (!meta || typeof meta.regularMarketPrice !== "number") {
    throw new Error(`銘柄 \`${symbol}\` の価格情報を取得できませんでした。`);
  }

  const price = meta.regularMarketPrice;
  const prev = meta.previousClose ?? meta.chartPreviousClose;
  const change = typeof prev === "number" ? price - prev : undefined;
  const changePercent =
    typeof prev === "number" && prev !== 0
      ? ((price - prev) / prev) * 100
      : undefined;

  const preset = PRICE_PRESETS.find(
    (p) => p.symbol.toLowerCase() === symbol.toLowerCase(),
  );

  return {
    symbol: meta.symbol || symbol,
    name: preset?.label || meta.shortName || meta.longName || symbol,
    price,
    previousClose: prev,
    change,
    changePercent,
    currency: meta.currency || "",
    marketTime: meta.regularMarketTime
      ? new Date(meta.regularMarketTime * 1000)
      : undefined,
  };
}

export function buildQuoteEmbed(quote: MarketQuote): EmbedBuilder {
  const isUp = (quote.change ?? 0) >= 0;
  const color =
    quote.change === undefined ? 0x4285f4 : isUp ? 0x34a853 : 0xe53935;
  const sign = isUp ? "+" : "";
  const changeLine =
    quote.change !== undefined && quote.changePercent !== undefined
      ? `${isUp ? "📈" : "📉"} **${sign}${formatPriceValue(quote.change, quote.currency)}**（**${sign}${quote.changePercent.toFixed(2)}%**）`
      : "-";

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`${quote.name}`)
    .addFields(
      {
        name: "現在価格",
        value: `**${formatPriceValue(quote.price, quote.currency)}**`,
        inline: true,
      },
      { name: "前日比", value: changeLine, inline: true },
      { name: "シンボル", value: `\`${quote.symbol}\``, inline: true },
    )
    .setFooter({ text: "出典: Yahoo Finance｜アラート設定は /price alert-add" })
    .setTimestamp(quote.marketTime ?? new Date());
}

async function processPriceAlerts(client: Client): Promise<void> {
  const alerts = getAllPriceAlerts();
  if (alerts.length === 0) return;

  // 同一銘柄をまとめて1回だけ取得
  const uniqueSymbols = [...new Set(alerts.map((a) => a.symbol))];
  const quotes = new Map<string, MarketQuote>();

  for (const sym of uniqueSymbols) {
    try {
      quotes.set(sym, await fetchMarketQuote(sym));
    } catch (error) {
      console.error(`[PriceAlert] 価格取得エラー (${sym}):`, error);
    }
  }

  for (const alert of alerts) {
    const quote = quotes.get(alert.symbol);
    if (!quote) continue;
    if (!isPriceAlertTriggered(quote.price, alert.direction, alert.targetPrice)) {
      savePriceAlert({
        ...alert,
        lastPrice: quote.price,
        lastCheckedAt: Date.now(),
      });
      continue;
    }

    // 二重通知防止のため先に削除（ワンショット通知）
    removePriceAlert(alert.id);

    try {
      const channel = await client.channels.fetch(alert.channelId);
      if (channel && channel.isTextBased() && "send" in channel) {
        const dirText = alert.direction === "above" ? "以上" : "以下";
        const embed = new EmbedBuilder()
          .setColor(alert.direction === "above" ? 0x34a853 : 0xe53935)
          .setTitle(`🔔 価格アラート到達！（${alert.displayName}）`)
          .addFields(
            {
              name: "現在価格",
              value: `**${formatPriceValue(quote.price, quote.currency)}**`,
              inline: true,
            },
            {
              name: "設定条件",
              value: `**${formatPriceValue(alert.targetPrice, alert.currency)} ${dirText}**`,
              inline: true,
            },
          )
          .setFooter({ text: "このアラートは通知完了のため自動解除されました" })
          .setTimestamp();

        await channel.send({
          content: `🔔 <@${alert.userId}> **${alert.displayName}** が目標価格に到達しました！`,
          embeds: [embed],
        });
      }
    } catch (error) {
      console.error(`[PriceAlert] 通知送信エラー (id=${alert.id}):`, error);
    }
  }
}

export function startPriceAlertScheduler(client: Client): void {
  registerInterval("price-alert", CHECK_INTERVAL_MS, () => {
    void processPriceAlerts(client);
  });
}
