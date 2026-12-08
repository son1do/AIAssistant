import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";
import crypto from "node:crypto";
import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllTrainAlerts,
  saveTrainAlert,
  type TrainAlertEntry,
} from "../state.js";
import { fetchJsonWithTimeout } from "../utils/http.js";

const TETSUDO_DELAY_JSON_URL = "https://tetsudo.rti-giken.jp/free/delay.json";
const CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10分おき
const ALERT_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 同一路線の再通知は2時間クールダウン

export const POPULAR_TRAIN_LINES = [
  "山手線",
  "中央線",
  "中央・総武線",
  "京浜東北線",
  "埼京線",
  "湘南新宿ライン",
  "東海道線",
  "横須賀線",
  "宇都宮線",
  "高崎線",
  "常磐線",
  "京葉線",
  "武蔵野線",
  "東京メトロ丸ノ内線",
  "東京メトロ銀座線",
  "東京メトロ日比谷線",
  "東京メトロ東西線",
  "東京メトロ千代田線",
  "東京メトロ半蔵門線",
  "東京メトロ副都心線",
  "東急東横線",
  "東急田園都市線",
  "小田急線",
  "京王線",
  "西武池袋線",
  "西武新宿線",
  "東武東上線",
  "京急本線",
  "相鉄線",
  "大阪環状線",
  "JR京都線",
  "JR神戸線",
  "御堂筋線",
  "阪急神戸線",
  "阪急京都線",
  "阪神本線",
  "近鉄大阪線",
  "名鉄名古屋本線",
  "東海道新幹線",
  "東北新幹線",
];

export interface DelayedTrainItem {
  name: string;
  company: string;
  lastUpdateGmt?: number;
}

function normalizeLineKey(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/^jr/, "");
}

export function parseTetsudoDelayJson(raw: unknown): DelayedTrainItem[] {
  if (!Array.isArray(raw)) return [];
  const items: DelayedTrainItem[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    const company = typeof obj.company === "string" ? obj.company.trim() : "";
    if (!name) continue;
    items.push({
      name,
      company: company || "鉄道各社",
      lastUpdateGmt:
        typeof obj.lastupdate_gmt === "number" ? obj.lastupdate_gmt : undefined,
    });
  }
  return items;
}

export function matchDelayedLines(
  items: DelayedTrainItem[],
  query: string,
): DelayedTrainItem[] {
  const q = normalizeLineKey(query);
  if (!q) return [];
  return items.filter((item) => {
    const n = normalizeLineKey(item.name);
    const full = normalizeLineKey(`${item.company}${item.name}`);
    return n.includes(q) || q.includes(n) || full.includes(q);
  });
}

export function isWithinCommuteWindow(now: Date): boolean {
  const h = now.getHours();
  return h >= 6 && h < 10; // 朝 6:00〜9:59
}

export function shouldNotifyTrainDelay(
  entry: Pick<TrainAlertEntry, "commuteOnly" | "wasDelayed" | "lastNotifiedAt">,
  isDelayedNow: boolean,
  now = new Date(),
): boolean {
  if (!isDelayedNow) return false;
  if (entry.commuteOnly && !isWithinCommuteWindow(now)) return false;

  // 正常 → 遅延に変わったタイミングなら即通知
  if (!entry.wasDelayed) return true;

  // 遅延継続中はクールダウン（2時間）経過後のみ再通知
  const last = entry.lastNotifiedAt ?? 0;
  return now.getTime() - last >= ALERT_COOLDOWN_MS;
}

export function buildYahooTransitSearchUrl(lineName?: string): string {
  if (!lineName) return "https://transit.yahoo.co.jp/diainfo/top";
  return `https://transit.yahoo.co.jp/diainfo/search?q=${encodeURIComponent(lineName)}`;
}

export function buildTrainStatusEmbed(
  query: string | undefined,
  matched: DelayedTrainItem[],
  allDelayedCount: number,
  isAlert = false,
): EmbedBuilder {
  if (!query) {
    const lines =
      matched.length > 0
        ? matched
            .slice(0, 25)
            .map((i) => `⚠️ **${i.name}**（${i.company}）`)
            .join("\n")
        : "✅ 現在、主要な遅延・運転見合わせ情報は報告されていません。";
    return new EmbedBuilder()
      .setColor(matched.length > 0 ? 0xf57c00 : 0x34a853)
      .setTitle(`🚃 全国の遅延・運行情報（現在 ${allDelayedCount} 路線）`)
      .setDescription(
        `${lines}${matched.length > 25 ? `\n…ほか ${matched.length - 25} 路線` : ""}\n\n🔗 [Yahoo!路線情報で詳細を見る](${buildYahooTransitSearchUrl()})`,
      )
      .setFooter({ text: "出典: 鉄道遅延情報のjson (tetsudo.com 準拠)｜/train" })
      .setTimestamp();
  }

  const isDelayed = matched.length > 0;
  const color = isDelayed ? 0xe53935 : 0x34a853;
  const title = isAlert
    ? `🚨 電車遅延・運行異常アラート：${query}`
    : `🚃 運行情報チェック：${query}`;

  const desc = isDelayed
    ? [
        "⚠️ **遅延・運転見合わせが発生しています！**",
        ...matched.map((i) => `• **${i.name}**（${i.company}）`),
        "",
        `🔗 [最新の詳細・振替輸送を確認（Yahoo!路線情報）](${buildYahooTransitSearchUrl(query)})`,
      ].join("\n")
    : [
        `✅ **${query}** に関する遅延・運転見合わせ情報は現在報告されていません（平常運転）。`,
        "",
        `🔗 [Yahoo!路線情報で確認](${buildYahooTransitSearchUrl(query)})`,
      ].join("\n");

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(desc)
    .setFooter({ text: "出典: 鉄道遅延情報のjson (tetsudo.com 準拠)｜/train" })
    .setTimestamp();
}

export async function fetchDelayedTrains(): Promise<DelayedTrainItem[]> {
  const data = await fetchJsonWithTimeout<unknown>(TETSUDO_DELAY_JSON_URL, {
    timeoutMs: 10_000,
  });
  return parseTetsudoDelayJson(data);
}

export function createTrainAlertId(): string {
  return crypto.randomBytes(4).toString("hex");
}

let isPollingTrains = false;

async function pollTrainAlerts(client: Client): Promise<void> {
  if (isPollingTrains) return;
  const alerts = getAllTrainAlerts();
  if (alerts.length === 0) return;
  if (!externalApiBreaker.canAttempt("train-alert")) return;

  isPollingTrains = true;
  try {
    const delayedItems = await fetchDelayedTrains();
    externalApiBreaker.recordSuccess("train-alert");
    const now = new Date();
    const nowMs = now.getTime();

    for (const entry of alerts) {
      const matched = matchDelayedLines(delayedItems, entry.lineName);
      const isDelayedNow = matched.length > 0;
      const shouldNotify = shouldNotifyTrainDelay(entry, isDelayedNow, now);

      if (shouldNotify || Boolean(entry.wasDelayed) !== isDelayedNow) {
        saveTrainAlert({
          ...entry,
          wasDelayed: isDelayedNow,
          lastNotifiedAt: shouldNotify ? nowMs : entry.lastNotifiedAt,
        });
      }

      if (!shouldNotify) continue;

      try {
        const channel = await client.channels.fetch(entry.channelId);
        if (!channel || !channel.isTextBased() || !("send" in channel)) {
          continue;
        }
        const mention = entry.mentionRoleId
          ? `<@&${entry.mentionRoleId}> `
          : `<@${entry.userId}> `;

        await channel.send({
          content: `${mention}🚨 **${entry.lineName}** で遅延・運転見合わせが発生しています！`,
          embeds: [
            buildTrainStatusEmbed(
              entry.lineName,
              matched,
              delayedItems.length,
              true,
            ),
          ],
        });
      } catch (sendErr) {
        console.error(`[Train] 通知送信エラー (${entry.id}):`, sendErr);
      }
    }
  } catch (error) {
    const fb = externalApiBreaker.recordFailure("train-alert", error);
    if (!fb.opened) {
      console.error("[Train] ポーリングエラー:", error);
    }
  } finally {
    isPollingTrains = false;
  }
}

export function startTrainAlertScheduler(client: Client): void {
  registerInterval("train-alert", CHECK_INTERVAL_MS, () => {
    void pollTrainAlerts(client);
  });
}
