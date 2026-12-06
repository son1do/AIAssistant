import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllQuakeAlerts,
  setChannelQuakeAlert,
  type QuakeAlertConfig,
} from "../state.js";

const P2P_QUAKE_API_URL =
  "https://api.p2pquake.net/v2/history?codes=551&limit=5";
const CHECK_INTERVAL_MS = 30_000; // 30秒おき（登録チャンネル0件なら通信しない）
const FETCH_TIMEOUT_MS = 10_000;

export interface QuakePoint {
  pref: string;
  addr: string;
  scale: number;
}

export interface QuakeInfo {
  id: string;
  time: string;
  hypocenterName: string;
  magnitude: number;
  depthKm: number;
  maxScale: number;
  domesticTsunami: string;
  points: QuakePoint[];
}

export function formatQuakeScale(scale: number): string {
  switch (scale) {
    case 10:
      return "震度1";
    case 20:
      return "震度2";
    case 30:
      return "震度3";
    case 40:
      return "震度4";
    case 45:
      return "震度5弱";
    case 50:
      return "震度5強";
    case 55:
      return "震度6弱";
    case 60:
      return "震度6強";
    case 70:
      return "震度7";
    default:
      return scale > 0 ? `震度不明(${scale})` : "震度不明";
  }
}

export function formatTsunamiStatus(code?: string): string {
  switch (code) {
    case "None":
      return "✅ この地震による津波の心配はありません";
    case "NonEffective":
      return "ℹ️ 若干の海面変動があるかもしれませんが、被害の心配はありません";
    case "Checking":
      return "⚠️ 津波の有無を調査中です";
    case "Watch":
      return "🌊 **津波注意報**が発表されています！海岸から離れてください";
    case "Warning":
      return "🚨 **津波警報**が発表されています！直ちに高台へ避難してください";
    default:
      return "ℹ️ 津波情報: 不明（最新情報をご確認ください）";
  }
}

export function parseP2PQuakeRecords(raw: unknown): QuakeInfo[] {
  if (!Array.isArray(raw)) return [];
  const results: QuakeInfo[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (rec.code !== 551) continue;

    const id = typeof rec.id === "string" ? rec.id : "";
    const eq = rec.earthquake as Record<string, unknown> | undefined;
    if (!id || !eq || typeof eq !== "object") continue;

    const hypo = (eq.hypocenter as Record<string, unknown> | undefined) ?? {};
    const time = typeof eq.time === "string" ? eq.time : String(rec.time ?? "");
    const hypocenterName =
      typeof hypo.name === "string" && hypo.name.trim()
        ? hypo.name.trim()
        : "調査中";
    const magnitude =
      typeof hypo.magnitude === "number" ? hypo.magnitude : -1;
    const depthKm = typeof hypo.depth === "number" ? hypo.depth : -1;
    const maxScale = typeof eq.maxScale === "number" ? eq.maxScale : -1;
    const domesticTsunami =
      typeof eq.domesticTsunami === "string" ? eq.domesticTsunami : "Unknown";

    const rawPoints = Array.isArray(rec.points) ? rec.points : [];
    const points: QuakePoint[] = [];
    for (const p of rawPoints) {
      if (!p || typeof p !== "object") continue;
      const po = p as Record<string, unknown>;
      if (
        typeof po.pref === "string" &&
        typeof po.addr === "string" &&
        typeof po.scale === "number"
      ) {
        points.push({ pref: po.pref, addr: po.addr, scale: po.scale });
      }
    }

    results.push({
      id,
      time,
      hypocenterName,
      magnitude,
      depthKm,
      maxScale,
      domesticTsunami,
      points,
    });
  }

  return results;
}

export function matchesQuakeAlert(
  quake: QuakeInfo,
  cfg: Pick<QuakeAlertConfig, "minScale" | "prefectureFilter">,
): boolean {
  if (quake.maxScale < cfg.minScale) return false;
  const filter = cfg.prefectureFilter?.trim();
  if (!filter) return true;

  // 該当都道府県でしきい値以上の揺れを観測しているかチェック
  const prefMatched = quake.points.some(
    (p) =>
      (p.pref.includes(filter) || filter.includes(p.pref)) &&
      p.scale >= cfg.minScale,
  );
  if (prefMatched) return true;

  // points が空（震源速報など）の場合は震源地名でフォールバック判定
  if (quake.points.length === 0 && quake.hypocenterName.includes(filter)) {
    return true;
  }

  return false;
}

function summarizeTopPrefectures(points: QuakePoint[]): string {
  if (points.length === 0) return "（詳細地域なし）";
  const prefMax = new Map<string, number>();
  for (const p of points) {
    const prev = prefMax.get(p.pref) ?? 0;
    if (p.scale > prev) prefMax.set(p.pref, p.scale);
  }
  const sorted = [...prefMax.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  return sorted
    .map(([pref, scale]) => `${pref}（${formatQuakeScale(scale)}）`)
    .join(" / ");
}

export function buildQuakeEmbed(
  quake: QuakeInfo,
  isLatestLookup = false,
): EmbedBuilder {
  const color =
    quake.maxScale >= 45
      ? 0xd93025
      : quake.maxScale >= 40
        ? 0xf57c00
        : quake.maxScale >= 30
          ? 0xfbbc04
          : 0x4285f4;

  const magText = quake.magnitude >= 0 ? `M${quake.magnitude.toFixed(1)}` : "調査中";
  const depthText =
    quake.depthKm === 0
      ? "ごく浅い"
      : quake.depthKm > 0
        ? `約 ${quake.depthKm} km`
        : "調査中";

  const titlePrefix = isLatestLookup ? "🌋 地震情報" : "🚨 地震速報";

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(
      `${titlePrefix}：${quake.hypocenterName}（最大 ${formatQuakeScale(quake.maxScale)}）`,
    )
    .addFields(
      { name: "発生時刻", value: quake.time || "不明", inline: true },
      { name: "最大震度", value: `**${formatQuakeScale(quake.maxScale)}**`, inline: true },
      { name: "規模 / 深さ", value: `${magText} / ${depthText}`, inline: true },
      {
        name: "🌊 津波情報",
        value: formatTsunamiStatus(quake.domesticTsunami),
      },
      {
        name: "📍 主な観測地域",
        value: summarizeTopPrefectures(quake.points),
      },
    )
    .setFooter({ text: "出典: P2P地震情報 / 気象庁 (/quake)" })
    .setTimestamp();
}

export async function fetchRecentQuakes(limit = 5): Promise<QuakeInfo[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const url = `https://api.p2pquake.net/v2/history?codes=551&limit=${Math.min(Math.max(limit, 1), 10)}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "DiscordGeminiBot/1.0" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: unknown = await res.json();
    return parseP2PQuakeRecords(data);
  } finally {
    clearTimeout(timer);
  }
}

let isPollingQuake = false;

async function pollQuakeAlerts(client: Client): Promise<void> {
  if (isPollingQuake) return;
  const alerts = getAllQuakeAlerts();
  if (alerts.length === 0) return;

  isPollingQuake = true;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let quakes: QuakeInfo[];
    try {
      const res = await fetch(P2P_QUAKE_API_URL, {
        signal: controller.signal,
        headers: { "User-Agent": "DiscordGeminiBot/1.0" },
      });
      if (!res.ok) return;
      const data: unknown = await res.json();
      quakes = parseP2PQuakeRecords(data);
    } finally {
      clearTimeout(timer);
    }

    if (quakes.length === 0) return;
    const latestId = quakes[0].id;

    for (const cfg of alerts) {
      if (!cfg.lastNotifiedId) {
        // 初回同期時は過去地震を誤爆通知せず最新 ID のみ記録
        setChannelQuakeAlert({ ...cfg, lastNotifiedId: latestId });
        continue;
      }

      if (cfg.lastNotifiedId === latestId) continue;

      const idx = quakes.findIndex((q) => q.id === cfg.lastNotifiedId);
      const newer = (idx === -1 ? quakes.slice(0, 1) : quakes.slice(0, idx)).reverse();

      setChannelQuakeAlert({ ...cfg, lastNotifiedId: latestId });

      const matched = newer.filter((q) => matchesQuakeAlert(q, cfg));
      if (matched.length === 0) continue;

      try {
        const channel = await client.channels.fetch(cfg.channelId);
        if (!channel || !channel.isTextBased() || !("send" in channel)) {
          continue;
        }
        const mention = cfg.mentionRoleId ? `<@&${cfg.mentionRoleId}> ` : "";
        for (const q of matched) {
          await channel.send({
            content: `${mention}🚨 **地震速報**: ${q.hypocenterName}で **最大${formatQuakeScale(q.maxScale)}** の地震が発生しました。`,
            embeds: [buildQuakeEmbed(q, false)],
          });
        }
      } catch (sendError) {
        console.error(`[Quake] 通知送信エラー (${cfg.channelId}):`, sendError);
      }
    }
  } catch (error) {
    console.error("[Quake] ポーリングエラー:", error);
  } finally {
    isPollingQuake = false;
  }
}

export function startQuakeAlertScheduler(client: Client): void {
  setInterval(() => {
    void pollQuakeAlerts(client);
  }, CHECK_INTERVAL_MS);
}
