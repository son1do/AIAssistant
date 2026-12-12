import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";
import crypto from "node:crypto";
import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllSteamWatches,
  saveSteamWatch,
  type SteamWatchEntry,
} from "../state.js";
import { fetchJsonWithTimeout as fetchJsonShared } from "../utils/http.js";
import {
  buildBriefingEmbedFields,
  generateEnglishUpdateBriefing,
  isLikelyEnglishText,
} from "./patchNotesBriefing.js";

export interface SteamNewsItem {
  gid: string;
  title: string;
  url: string;
  contents: string;
  feedLabel: string;
  dateSec: number;
}

export async function fetchLatestSteamOfficialNews(
  appId: string,
): Promise<SteamNewsItem | null> {
  try {
    const data = await fetchJsonShared<{
      appnews?: {
        newsitems?: Array<{
          gid?: string;
          title?: string;
          url?: string;
          contents?: string;
          feedlabel?: string;
          feed_type?: number;
          date?: number;
        }>;
      };
    }>(
      `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=3&maxlength=3000&format=json`,
      { timeoutMs: 8_000 },
    );
    const items = data?.appnews?.newsitems ?? [];
    // 公式コミュニティ発表（feed_type === 1）を優先
    const chosen = items.find((i) => i.feed_type === 1) ?? items[0];
    if (!chosen?.gid || !chosen.title) return null;
    return {
      gid: String(chosen.gid),
      title: String(chosen.title),
      url: String(chosen.url || `https://store.steampowered.com/app/${appId}/`),
      contents: String(chosen.contents || ""),
      feedLabel: String(chosen.feedlabel || "Steam News"),
      dateSec: Number(chosen.date || 0),
    };
  } catch {
    return null;
  }
}

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30分おき

export interface SteamAppSnapshot {
  appId: string;
  name: string;
  storeUrl: string;
  headerImage?: string;
  isFree: boolean;
  initialPriceJpy?: number;
  finalPriceJpy?: number;
  discountPercent: number;
  formattedInitial?: string;
  formattedFinal?: string;
}

export type SteamAlertKind = "free_giveaway" | "new_lowest" | "sale_started";

export function parseSteamAppId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (/^\d{2,10}$/.test(trimmed)) return trimmed;

  const urlMatch = /store\.steampowered\.com\/app\/(\d{2,10})/i.exec(trimmed);
  if (urlMatch?.[1]) return urlMatch[1];

  return null;
}

export function parseSteamAppDetailsJson(
  appId: string,
  raw: unknown,
): SteamAppSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const root = (raw as Record<string, unknown>)[appId] as
    | Record<string, unknown>
    | undefined;
  if (!root || root.success !== true || !root.data || typeof root.data !== "object") {
    return null;
  }

  const data = root.data as Record<string, unknown>;
  const name = typeof data.name === "string" ? data.name : `App ${appId}`;
  const isFree = Boolean(data.is_free);
  const headerImage =
    typeof data.header_image === "string" ? data.header_image : undefined;

  const price = data.price_overview as Record<string, unknown> | undefined;
  const initialRaw =
    price && typeof price.initial === "number" ? price.initial : undefined;
  const finalRaw =
    price && typeof price.final === "number" ? price.final : undefined;
  const discountPercent =
    price && typeof price.discount_percent === "number"
      ? price.discount_percent
      : 0;

  const initialPriceJpy =
    initialRaw !== undefined ? Math.round(initialRaw / 100) : undefined;
  const finalPriceJpy =
    finalRaw !== undefined
      ? Math.round(finalRaw / 100)
      : isFree
        ? 0
        : undefined;

  return {
    appId,
    name,
    storeUrl: `https://store.steampowered.com/app/${appId}/`,
    headerImage,
    isFree,
    initialPriceJpy,
    finalPriceJpy,
    discountPercent,
    formattedInitial:
      price && typeof price.initial_formatted === "string"
        ? price.initial_formatted
        : undefined,
    formattedFinal:
      price && typeof price.final_formatted === "string"
        ? price.final_formatted
        : isFree
          ? "無料"
          : undefined,
  };
}

export function evaluateSteamPriceChange(
  prev: Pick<
    SteamWatchEntry,
    "lastPriceJpy" | "lastDiscountPercent" | "lowestPriceJpy"
  >,
  current: Pick<SteamAppSnapshot, "finalPriceJpy" | "discountPercent" | "isFree">,
): SteamAlertKind | null {
  const prevDiscount = prev.lastDiscountPercent ?? 0;
  const currDiscount = current.discountPercent;
  const currPrice = current.finalPriceJpy;

  // 1. 100% OFF 無料配布開始！
  if (currDiscount === 100 && prevDiscount < 100) {
    return "free_giveaway";
  }

  // 2. 監視開始以降の最安値更新（かつ割引中または値下げ）
  if (
    currPrice !== undefined &&
    prev.lowestPriceJpy !== undefined &&
    currPrice < prev.lowestPriceJpy &&
    (currDiscount > 0 || (prev.lastPriceJpy !== undefined && currPrice < prev.lastPriceJpy))
  ) {
    return "new_lowest";
  }

  // 3. セール開始（0% -> >0%）または割引率のさらなる拡大
  if (currDiscount > 0 && currDiscount > prevDiscount) {
    return "sale_started";
  }

  return null;
}

export function buildSteamGameEmbed(
  snapshot: SteamAppSnapshot,
  alertKind?: SteamAlertKind,
): EmbedBuilder {
  const color =
    alertKind === "free_giveaway" || snapshot.discountPercent === 100
      ? 0x00c853
      : alertKind === "new_lowest"
        ? 0xe53935
        : snapshot.discountPercent > 0
          ? 0x1e88e5
          : 0x1b2838;

  const titlePrefix =
    alertKind === "free_giveaway"
      ? "🆓 無料配布開始！"
      : alertKind === "new_lowest"
        ? "🔥 最安値更新！"
        : alertKind === "sale_started"
          ? "🏷️ セール開始！"
          : "🎮 Steam 価格チェック";

  const priceDisplay =
    snapshot.discountPercent === 100
      ? `**¥0（🆓 100% OFF 無料配布中！）**${snapshot.formattedInitial ? ` ~~${snapshot.formattedInitial}~~` : ""}`
      : snapshot.isFree && snapshot.finalPriceJpy === 0
        ? "**無料プレイ**"
        : snapshot.finalPriceJpy !== undefined
          ? snapshot.discountPercent > 0
            ? `**${snapshot.formattedFinal || `¥${snapshot.finalPriceJpy.toLocaleString()}`}**（**-${snapshot.discountPercent}%** / 定価 ~~${snapshot.formattedInitial || `¥${(snapshot.initialPriceJpy ?? snapshot.finalPriceJpy).toLocaleString()}`}~~）`
            : `**${snapshot.formattedFinal || `¥${snapshot.finalPriceJpy.toLocaleString()}`}**（定価）`
          : "価格情報なし（未発売または地域制限）";

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${titlePrefix} ${snapshot.name}`)
    .setURL(snapshot.storeUrl)
    .addFields(
      { name: "💰 現在価格", value: priceDisplay },
      { name: "🆔 AppID", value: `\`${snapshot.appId}\``, inline: true },
      {
        name: "🏷️ 割引率",
        value: snapshot.discountPercent > 0 ? `**-${snapshot.discountPercent}%**` : "0%",
        inline: true,
      },
    )
    .setFooter({ text: "Steam Store (日本円 / JP)｜/steam" })
    .setTimestamp();

  if (snapshot.headerImage) {
    embed.setImage(snapshot.headerImage);
  }
  return embed;
}

function fetchJsonWithTimeout<T>(url: string): Promise<T> {
  return fetchJsonShared<T>(url, {
    headers: { "Accept-Language": "ja,en;q=0.8" },
  });
}

export async function fetchSteamAppSnapshot(
  appId: string,
): Promise<SteamAppSnapshot | null> {
  const url = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&cc=jp&l=japanese`;
  const data = await fetchJsonWithTimeout<unknown>(url);
  return parseSteamAppDetailsJson(appId, data);
}

export async function resolveSteamGameQuery(
  rawQuery: string,
): Promise<SteamAppSnapshot> {
  const directId = parseSteamAppId(rawQuery);
  if (directId) {
    const snap = await fetchSteamAppSnapshot(directId);
    if (!snap) {
      throw new Error(`AppID \`${directId}\` の Steam ストア情報を取得できませんでした。`);
    }
    return snap;
  }

  const searchUrl = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(rawQuery.trim())}&l=japanese&cc=jp`;
  const searchData = await fetchJsonWithTimeout<{
    items?: Array<{ id?: number; name?: string }>;
  }>(searchUrl);

  const first = searchData.items?.find((i) => typeof i.id === "number");
  if (!first?.id) {
    throw new Error(
      `「${rawQuery}」に一致する Steam ゲームが見つかりませんでした。英語タイトルや Steam ストア URL でお試しください。`,
    );
  }

  const snap = await fetchSteamAppSnapshot(String(first.id));
  if (!snap) {
    throw new Error(`「${first.name ?? rawQuery}」の詳細価格情報を取得できませんでした。`);
  }
  return snap;
}

export function createSteamWatchId(): string {
  return crypto.randomBytes(4).toString("hex");
}

let isPollingSteam = false;

export async function runSteamPollCycle(
  client: Client,
  channelIdFilter?: string,
): Promise<{ checked: number; notified: number; errors: number }> {
  if (isPollingSteam) return { checked: 0, notified: 0, errors: 0 };
  const list = getAllSteamWatches().filter(
    (w) => !channelIdFilter || w.channelId === channelIdFilter,
  );
  if (list.length === 0) return { checked: 0, notified: 0, errors: 0 };

  isPollingSteam = true;
  let checked = 0;
  let notified = 0;
  let errors = 0;
  const cache = new Map<string, SteamAppSnapshot | null>();

  try {
    if (!channelIdFilter && !externalApiBreaker.canAttempt("steam-watcher")) {
      return { checked: 0, notified: 0, errors: 0 };
    }
    for (const entry of list) {
      checked += 1;
      try {
        let snap = cache.get(entry.appId);
        if (snap === undefined) {
          snap = await fetchSteamAppSnapshot(entry.appId);
          cache.set(entry.appId, snap);
        }
        if (!snap) continue;

        const alertKind = evaluateSteamPriceChange(entry, snap);
        const currPrice = snap.finalPriceJpy;
        const nextLowest =
          currPrice !== undefined
            ? entry.lowestPriceJpy !== undefined
              ? Math.min(entry.lowestPriceJpy, currPrice)
              : currPrice
            : entry.lowestPriceJpy;

        let nextNewsGid = entry.lastNewsGid;
        let latestNews: SteamNewsItem | null = null;
        try {
          const news = await fetchLatestSteamOfficialNews(entry.appId);
          if (news) {
            if (!entry.lastNewsGid) {
              // 初回はベースライン記録のみ（過去記事の誤通知防止）
              nextNewsGid = news.gid;
            } else if (entry.lastNewsGid !== news.gid) {
              nextNewsGid = news.gid;
              latestNews = news;
            }
          }
        } catch {
          // ignore news fetch failures
        }

        saveSteamWatch({
          ...entry,
          name: snap.name || entry.name,
          lastPriceJpy: currPrice ?? entry.lastPriceJpy,
          lastDiscountPercent: snap.discountPercent,
          lowestPriceJpy: nextLowest,
          lastNewsGid: nextNewsGid,
        });

        if (latestNews) {
          try {
            const channel = await client.channels.fetch(entry.channelId);
            if (channel && channel.isTextBased() && "send" in channel) {
              const briefing = isLikelyEnglishText(
                latestNews.title,
                latestNews.contents,
              )
                ? await generateEnglishUpdateBriefing({
                    sourceName: snap.name || entry.name,
                    sourceKind: "patch_notes",
                    title: latestNews.title,
                    body: latestNews.contents,
                  })
                : null;
              const newsEmbed = new EmbedBuilder()
                .setColor(0x1b2838)
                .setAuthor({
                  name: `🎮 Steam 公式アップデート — ${snap.name || entry.name}`,
                })
                .setTitle(
                  (briefing ? briefing.translatedTitle : latestNews.title).slice(
                    0,
                    250,
                  ),
                )
                .setURL(latestNews.url)
                .setDescription(
                  briefing
                    ? `原文タイトル: ${latestNews.title.slice(0, 220)}`
                    : latestNews.contents
                      ? latestNews.contents.slice(0, 400)
                      : "公式ニュースが公開されました。",
                )
                .setFooter({
                  text: briefing
                    ? `${latestNews.feedLabel}｜英語自動翻訳＆5行まとめ (/steam)`
                    : `${latestNews.feedLabel} (/steam)`,
                })
                .setTimestamp(
                  latestNews.dateSec > 0
                    ? new Date(latestNews.dateSec * 1000)
                    : new Date(),
                );
              if (briefing) {
                newsEmbed.addFields(buildBriefingEmbedFields(briefing));
              }
              const mention = entry.mentionRoleId
                ? `<@&${entry.mentionRoleId}> `
                : "";
              await channel.send({
                content: `${mention}🎮 **${snap.name || entry.name}** の公式パッチノート／更新が公開されました！\n<${latestNews.url}>`,
                embeds: [newsEmbed],
              });
              notified += 1;
            }
          } catch (newsErr) {
            console.warn(
              `[Steam] 公式ニュース通知エラー (${entry.appId}):`,
              newsErr,
            );
          }
        }

        if (!alertKind) continue;

        const channel = await client.channels.fetch(entry.channelId);
        if (!channel || !channel.isTextBased() || !("send" in channel)) {
          continue;
        }
        const mention = entry.mentionRoleId
          ? `<@&${entry.mentionRoleId}> `
          : `<@${entry.userId}> `;
        const headline =
          alertKind === "free_giveaway"
            ? `🆓 **${snap.name}** が **100% OFF 無料配布中** です！`
            : alertKind === "new_lowest"
              ? `🔥 **${snap.name}** が監視開始以降の **最安値** を更新しました！`
              : `🏷️ **${snap.name}** の Steam セール（**-${snap.discountPercent}%**）が始まりました！`;

        await channel.send({
          content: `${mention}${headline}\n${snap.storeUrl}`,
          embeds: [buildSteamGameEmbed(snap, alertKind)],
        });
        notified += 1;
      } catch (error) {
        errors += 1;
        const fb = externalApiBreaker.recordFailure("steam-watcher", error);
        if (!fb.opened) {
          console.error(`[Steam] チェックエラー (${entry.appId}):`, error);
        }
      }
    }
    if (errors === 0 && checked > 0) {
      externalApiBreaker.recordSuccess("steam-watcher");
    }
  } finally {
    isPollingSteam = false;
  }

  return { checked, notified, errors };
}

export function startSteamWatchScheduler(client: Client): void {
  registerInterval("steam-watcher", CHECK_INTERVAL_MS, () => {
    void runSteamPollCycle(client);
  });
}
