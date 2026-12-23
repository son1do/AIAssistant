import fs from "node:fs";
import path from "node:path";
import { type Client, EmbedBuilder } from "discord.js";
import {
  getAllCountdowns,
  getAllGuildEvents,
  getGuildBirthdays,
} from "../state.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { registerInterval } from "./schedulerRegistry.js";

export interface MorningBriefingConfig {
  enabled: boolean;
  channelId: string | null;
  guildId: string | null;
  hourJst: number; // 0..23
  minuteJst: number; // 0..59
  cityName: string;
  latitude: number;
  longitude: number;
  includeCalendar: boolean;
  includePollenLaundry: boolean;
  lastSentDateKey?: string;
  lastSentAt?: number;
}

export interface MorningWeatherSummary {
  weatherCode: number;
  weatherLabel: string;
  tempMaxC: number;
  tempMinC: number;
  precipProbPct: number;
  uvIndexMax: number;
  windMaxKmh: number;
}

export interface LifeIndices {
  umbrella: string;
  laundry: string;
  pollen: string;
  clothing: string;
}

export const BRIEFING_CITY_PRESETS: Record<
  string,
  { name: string; lat: number; lon: number }
> = {
  tokyo: { name: "東京", lat: 35.6762, lon: 139.6503 },
  osaka: { name: "大阪", lat: 34.6937, lon: 135.5023 },
  nagoya: { name: "名古屋", lat: 35.1815, lon: 136.9066 },
  sapporo: { name: "札幌", lat: 43.0618, lon: 141.3545 },
  sendai: { name: "仙台", lat: 38.2682, lon: 140.8694 },
  hiroshima: { name: "広島", lat: 34.3853, lon: 132.4553 },
  fukuoka: { name: "福岡", lat: 33.5902, lon: 130.4017 },
  naha: { name: "那覇", lat: 26.2124, lon: 127.6809 },
};

const DEFAULT_CONFIG: MorningBriefingConfig = {
  enabled: false,
  channelId: null,
  guildId: null,
  hourJst: 7,
  minuteJst: 30,
  cityName: "東京",
  latitude: 35.6762,
  longitude: 139.6503,
  includeCalendar: true,
  includePollenLaundry: true,
};

let cachedCfg: MorningBriefingConfig | null = null;
let cachedPath = "";

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "morning-briefing.json");
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function getMorningBriefingConfig(): MorningBriefingConfig {
  const fp = getStorePath();
  if (cachedCfg && cachedPath === fp) return { ...cachedCfg };
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(
        fs.readFileSync(fp, "utf8"),
      ) as Partial<MorningBriefingConfig>;
      cachedCfg = {
        ...DEFAULT_CONFIG,
        ...parsed,
        hourJst: clamp(Math.round(Number(parsed.hourJst ?? 7)), 0, 23),
        minuteJst: clamp(Math.round(Number(parsed.minuteJst ?? 30)), 0, 59),
      };
      return { ...cachedCfg };
    }
  } catch {
    // ignore
  }
  cachedCfg = { ...DEFAULT_CONFIG };
  return { ...cachedCfg };
}

export function updateMorningBriefingConfig(
  patch: Partial<MorningBriefingConfig> & { cityPreset?: string },
): MorningBriefingConfig {
  const cur = getMorningBriefingConfig();
  const preset = patch.cityPreset
    ? BRIEFING_CITY_PRESETS[patch.cityPreset.toLowerCase()]
    : undefined;

  const next: MorningBriefingConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    channelId:
      patch.channelId === undefined
        ? cur.channelId
        : patch.channelId?.trim() || null,
    guildId:
      patch.guildId === undefined
        ? cur.guildId
        : patch.guildId?.trim() || null,
    hourJst:
      typeof patch.hourJst === "number" && Number.isFinite(patch.hourJst)
        ? clamp(Math.round(patch.hourJst), 0, 23)
        : cur.hourJst,
    minuteJst:
      typeof patch.minuteJst === "number" && Number.isFinite(patch.minuteJst)
        ? clamp(Math.round(patch.minuteJst), 0, 59)
        : cur.minuteJst,
    cityName:
      preset?.name ??
      (typeof patch.cityName === "string" && patch.cityName.trim()
        ? patch.cityName.trim().slice(0, 40)
        : cur.cityName),
    latitude:
      preset?.lat ??
      (typeof patch.latitude === "number" && Number.isFinite(patch.latitude)
        ? clamp(patch.latitude, -90, 90)
        : cur.latitude),
    longitude:
      preset?.lon ??
      (typeof patch.longitude === "number" && Number.isFinite(patch.longitude)
        ? clamp(patch.longitude, -180, 180)
        : cur.longitude),
    includeCalendar:
      typeof patch.includeCalendar === "boolean"
        ? patch.includeCalendar
        : cur.includeCalendar,
    includePollenLaundry:
      typeof patch.includePollenLaundry === "boolean"
        ? patch.includePollenLaundry
        : cur.includePollenLaundry,
    lastSentDateKey: patch.lastSentDateKey ?? cur.lastSentDateKey,
    lastSentAt: patch.lastSentAt ?? cur.lastSentAt,
  };
  const fp = getStorePath();
  cachedPath = fp;
  cachedCfg = next;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
  return { ...next };
}

export function describeWmoWeatherCode(code: number): string {
  if (code === 0) return "☀️ 快晴";
  if (code <= 2) return "🌤️ 晴れ時々くもり";
  if (code === 3) return "☁️ くもり";
  if (code === 45 || code === 48) return "🌫️ 霧";
  if (code >= 51 && code <= 57) return "🌦️ 霧雨";
  if (code >= 61 && code <= 67) return "🌧️ 雨";
  if (code >= 71 && code <= 77) return "❄️ 雪";
  if (code >= 80 && code <= 82) return "☔ にわか雨";
  if (code >= 95) return "⛈️ 雷雨";
  return "🌤️ 穏やか";
}

export function computeLifeIndices(
  weather: MorningWeatherSummary,
  monthJst: number,
): LifeIndices {
  const umbrella =
    weather.precipProbPct >= 70
      ? "☔ 傘必須（しっかり雨対策）"
      : weather.precipProbPct >= 40
        ? "🌂 折りたたみ傘を携帯推奨"
        : weather.precipProbPct >= 20
          ? "☁️ 念のため傘があると安心"
          : "☀️ 傘は不要";

  const laundry =
    weather.precipProbPct >= 50
      ? "🏠 部屋干し推奨"
      : weather.precipProbPct <= 20 && weather.tempMaxC >= 18
        ? "👕 絶好の外干し日和"
        : weather.precipProbPct <= 30
          ? "🌤️ 外干しOK（早めに取り込み）"
          : "🧺 乾きにくいため様子見";

  const isSpringPollen = monthJst >= 2 && monthJst <= 5;
  const isAutumnPollen = monthJst >= 8 && monthJst <= 10;
  let pollen = "🟢 飛散少ない（シーズン外）";
  if (isSpringPollen) {
    if (weather.precipProbPct >= 60) {
      pollen = "🟡 やや少ない（雨で抑制）";
    } else if (weather.windMaxKmh >= 18 || weather.tempMaxC >= 15) {
      pollen = "🔴 非常に多い（マスク・目薬推奨）";
    } else {
      pollen = "🟠 やや多い（スギ/ヒノキ飛散期）";
    }
  } else if (isAutumnPollen) {
    pollen =
      weather.precipProbPct >= 60
        ? "🟢 少ない（雨で抑制）"
        : "🟡 やや注意（秋花粉・ブタクサ等）";
  }

  let clothing = "🧥 過ごしやすい長袖・ライトアウター";
  if (weather.tempMaxC >= 28) {
    clothing = "👕 半袖・通気性の良い夏服（水分補給）";
  } else if (weather.tempMaxC >= 22) {
    clothing = "👔 薄手の長袖・半袖＋羽織り";
  } else if (weather.tempMaxC <= 11) {
    clothing = "🧣 冬コート・マフラーでしっかり防寒";
  } else if (weather.tempMaxC - weather.tempMinC >= 10) {
    clothing = "🧥 寒暖差が大きい日（重ね着推奨）";
  }

  return { umbrella, laundry, pollen, clothing };
}

export async function fetchMorningWeather(
  latitude: number,
  longitude: number,
): Promise<MorningWeatherSummary> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,wind_speed_10m_max" +
    "&timezone=Asia%2FTokyo&forecast_days=1";
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    throw new Error(`天気データの取得に失敗しました (HTTP ${res.status})`);
  }
  const data = (await res.json()) as {
    daily?: {
      weather_code?: number[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
      uv_index_max?: number[];
      wind_speed_10m_max?: number[];
    };
  };
  const d = data.daily;
  const code = Number(d?.weather_code?.[0] ?? 0);
  return {
    weatherCode: code,
    weatherLabel: describeWmoWeatherCode(code),
    tempMaxC: Math.round(Number(d?.temperature_2m_max?.[0] ?? 20) * 10) / 10,
    tempMinC: Math.round(Number(d?.temperature_2m_min?.[0] ?? 12) * 10) / 10,
    precipProbPct: Math.round(
      Number(d?.precipitation_probability_max?.[0] ?? 0),
    ),
    uvIndexMax: Math.round(Number(d?.uv_index_max?.[0] ?? 3) * 10) / 10,
    windMaxKmh: Math.round(Number(d?.wind_speed_10m_max?.[0] ?? 10) * 10) / 10,
  };
}

export function getJstDateParts(now = new Date()): {
  dateKey: string;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekdayLabel: string;
} {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();
  const hour = jst.getUTCHours();
  const minute = jst.getUTCMinutes();
  const dow = ["日", "月", "火", "水", "木", "金", "土"][jst.getUTCDay()];
  const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { dateKey, month, day, hour, minute, weekdayLabel: dow };
}

export function isMorningBriefingDue(
  cfg: MorningBriefingConfig,
  now = new Date(),
): { due: boolean; dateKey: string } {
  if (!cfg.enabled || !cfg.channelId) return { due: false, dateKey: "" };
  const jst = getJstDateParts(now);
  const nowTotalMin = jst.hour * 60 + jst.minute;
  const targetMin = cfg.hourJst * 60 + cfg.minuteJst;
  if (nowTotalMin < targetMin) return { due: false, dateKey: jst.dateKey };
  if (cfg.lastSentDateKey === jst.dateKey) {
    return { due: false, dateKey: jst.dateKey };
  }
  return { due: true, dateKey: jst.dateKey };
}

function collectTodayScheduleLines(
  guildId: string | null,
  dateKey: string,
  month: number,
  day: number,
): string[] {
  const lines: string[] = [];
  const events = getAllGuildEvents().filter(
    (e) =>
      (!guildId || e.guildId === guildId) &&
      getJstDateParts(new Date(e.eventAt)).dateKey === dateKey,
  );
  for (const e of events.slice(0, 5)) {
    const t = getJstDateParts(new Date(e.eventAt));
    lines.push(
      `📅 ${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")} **${e.title}**`,
    );
  }

  const countdowns = getAllCountdowns().filter(
    (c) => c.targetDate === dateKey,
  );
  for (const c of countdowns.slice(0, 3)) {
    lines.push(`⏳ 本日が当日: **${c.title}**`);
  }

  if (guildId) {
    const bdays = getGuildBirthdays(guildId).filter(
      (b) => b.month === month && b.day === day,
    );
    for (const b of bdays.slice(0, 3)) {
      lines.push(`🎂 お誕生日: **${b.userName}** さん`);
    }
  }
  return lines;
}

export async function buildMorningBriefingEmbed(
  cfg: MorningBriefingConfig,
  now = new Date(),
): Promise<EmbedBuilder> {
  const jst = getJstDateParts(now);
  const weather = await fetchMorningWeather(cfg.latitude, cfg.longitude);
  const indices = computeLifeIndices(weather, jst.month);

  const embed = new EmbedBuilder()
    .setColor(0x38bdf8)
    .setTitle(
      `☀️ おはようございます！ ${jst.month}/${jst.day} (${jst.weekdayLabel}) 朝刊ブリーフィング`,
    )
    .setDescription(
      `**${cfg.cityName}** の天気: **${weather.weatherLabel}**\n` +
        `🌡️ 最高 **${weather.tempMaxC}℃** / 最低 **${weather.tempMinC}℃** ・ 💧 降水確率 **${weather.precipProbPct}%** ・ ☀️ UV **${weather.uvIndexMax}**`,
    )
    .setFooter({ text: "Sonido Bot 毎朝ブリーフィング (Open-Meteo)" })
    .setTimestamp(now);

  if (cfg.includePollenLaundry) {
    embed.addFields(
      { name: "☂️ 傘指数", value: indices.umbrella, inline: true },
      { name: "🧺 洗濯指数", value: indices.laundry, inline: true },
      { name: "🌲 花粉目安", value: indices.pollen, inline: true },
      { name: "👔 服装アドバイス", value: indices.clothing, inline: false },
    );
  }

  if (cfg.includeCalendar) {
    const scheduleLines = collectTodayScheduleLines(
      cfg.guildId,
      jst.dateKey,
      jst.month,
      jst.day,
    );
    embed.addFields({
      name: "🗓️ 本日の予定・記念日",
      value:
        scheduleLines.length > 0
          ? scheduleLines.join("\n")
          : "本日登録されている予定・誕生日はありません。",
    });
  }

  return embed;
}

export async function sendMorningBriefingNow(
  client: Client,
  channelIdOverride?: string,
): Promise<{ channelId: string; cityName: string }> {
  const cfg = getMorningBriefingConfig();
  const channelId = channelIdOverride?.trim() || cfg.channelId || "";
  if (!channelId) {
    throw new Error("配信先チャンネルが設定されていません");
  }
  const ch = await client.channels.fetch(channelId);
  if (!ch?.isTextBased() || !("send" in ch)) {
    throw new Error("送信可能なテキストチャンネルが見つかりません");
  }
  const embed = await buildMorningBriefingEmbed(cfg);
  await ch.send({ embeds: [embed] });
  return { channelId, cityName: cfg.cityName };
}

export function startMorningBriefingScheduler(client: Client): void {
  registerInterval("morning-briefing", 5 * 60 * 1000, async () => {
    const cfg = getMorningBriefingConfig();
    const check = isMorningBriefingDue(cfg);
    if (!check.due || !cfg.channelId) return;
    try {
      await sendMorningBriefingNow(client, cfg.channelId);
      updateMorningBriefingConfig({
        lastSentDateKey: check.dateKey,
        lastSentAt: Date.now(),
      });
    } catch (err) {
      console.error("[MorningBriefing] 朝刊配信エラー:", err);
    }
  });
}

export function resetMorningBriefingForTests(): void {
  cachedCfg = null;
  cachedPath = "";
}
