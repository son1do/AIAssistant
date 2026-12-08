import { externalApiBreaker } from "./circuitBreaker.js";
import { registerInterval } from "./schedulerRegistry.js";
import { EmbedBuilder, type Client } from "discord.js";
import {
  getAllWeatherAlerts,
  setChannelWeatherAlert,
  type WeatherAlertConfig,
} from "../state.js";
import { fetchJsonWithTimeout } from "../utils/http.js";

const CHECK_INTERVAL_MS = 15 * 60 * 1000; // 15分おき
const RAIN_ALERT_COOLDOWN_MS = 3 * 60 * 60 * 1000; // 雨雲通知は3時間クールダウン

export interface WeatherAreaSpec {
  key: string;
  name: string;
  jmaCode: string;
  lat: number;
  lon: number;
}

export const WEATHER_AREAS: readonly WeatherAreaSpec[] = [
  { key: "sapporo", name: "北海道（札幌）", jmaCode: "016000", lat: 43.0618, lon: 141.3545 },
  { key: "sendai", name: "宮城県（仙台）", jmaCode: "040000", lat: 38.2682, lon: 140.8694 },
  { key: "niigata", name: "新潟県（新潟）", jmaCode: "150000", lat: 37.9162, lon: 139.0364 },
  { key: "tokyo", name: "東京都（東京）", jmaCode: "130000", lat: 35.6762, lon: 139.6503 },
  { key: "yokohama", name: "神奈川県（横浜）", jmaCode: "140000", lat: 35.4437, lon: 139.6380 },
  { key: "saitama", name: "埼玉県（さいたま）", jmaCode: "110000", lat: 35.8617, lon: 139.6455 },
  { key: "chiba", name: "千葉県（千葉）", jmaCode: "120000", lat: 35.6074, lon: 140.1065 },
  { key: "shizuoka", name: "静岡県（静岡）", jmaCode: "220000", lat: 34.9756, lon: 138.3828 },
  { key: "nagoya", name: "愛知県（名古屋）", jmaCode: "230000", lat: 35.1815, lon: 136.9066 },
  { key: "kanazawa", name: "石川県（金沢）", jmaCode: "170000", lat: 36.5613, lon: 136.6562 },
  { key: "kyoto", name: "京都府（京都）", jmaCode: "260000", lat: 35.0116, lon: 135.7681 },
  { key: "osaka", name: "大阪府（大阪）", jmaCode: "270000", lat: 34.6937, lon: 135.5023 },
  { key: "kobe", name: "兵庫県（神戸）", jmaCode: "280000", lat: 34.6901, lon: 135.1955 },
  { key: "hiroshima", name: "広島県（広島）", jmaCode: "340000", lat: 34.3853, lon: 132.4553 },
  { key: "takamatsu", name: "香川県（高松）", jmaCode: "370000", lat: 34.3428, lon: 134.0466 },
  { key: "fukuoka", name: "福岡県（福岡）", jmaCode: "400000", lat: 33.5902, lon: 130.4017 },
  { key: "naha", name: "沖縄県（那覇）", jmaCode: "471000", lat: 26.2124, lon: 127.6809 },
];

// 気象庁 特別警報・警報コード（注意報より重大なものを通知対象にする）
const JMA_MAJOR_WARNING_CODES: Record<string, string> = {
  "02": "暴風雪警報",
  "03": "大雨警報",
  "04": "洪水警報",
  "05": "暴風警報",
  "06": "大雪警報",
  "07": "波浪警報",
  "08": "高潮警報",
  "32": "暴風雪特別警報",
  "33": "大雨特別警報",
  "35": "暴風特別警報",
  "36": "大雪特別警報",
  "37": "波浪特別警報",
  "38": "高潮特別警報",
};

export function findWeatherArea(input: string): WeatherAreaSpec | undefined {
  const q = input.trim().toLowerCase();
  if (!q) return undefined;
  return WEATHER_AREAS.find(
    (a) =>
      a.key === q ||
      a.name.toLowerCase().includes(q) ||
      a.key.includes(q),
  );
}

export function describeWeatherCode(code: number): string {
  if (code === 0) return "☀️ 快晴";
  if (code === 1 || code === 2) return "🌤️ 晴れ時々曇り";
  if (code === 3) return "☁️ 曇り";
  if (code === 45 || code === 48) return "🌫️ 霧";
  if (code >= 51 && code <= 57) return "🌦️ 霧雨";
  if (code >= 61 && code <= 67) return "🌧️ 雨";
  if (code >= 71 && code <= 77) return "❄️ 雪";
  if (code >= 80 && code <= 82) return "☔ にわか雨";
  if (code === 85 || code === 86) return "🌨️ にわか雪";
  if (code >= 95) return "⛈️ 雷雨";
  return `🌡️ 天気コード(${code})`;
}

export function extractActiveJmaWarnings(jmaJson: unknown): string[] {
  const found = new Set<string>();
  if (!jmaJson || typeof jmaJson !== "object") return [];
  const areaTypes = (jmaJson as { areaTypes?: unknown }).areaTypes;
  if (!Array.isArray(areaTypes)) return [];

  for (const areaType of areaTypes) {
    const areas = (areaType as { areas?: unknown })?.areas;
    if (!Array.isArray(areas)) continue;
    for (const area of areas) {
      const warnings = (area as { warnings?: unknown })?.warnings;
      if (!Array.isArray(warnings)) continue;
      for (const w of warnings) {
        const code = (w as { code?: string })?.code;
        const status = (w as { status?: string })?.status;
        if (
          code &&
          JMA_MAJOR_WARNING_CODES[code] &&
          status !== "解除" &&
          status !== "発表警報・注意報はなし"
        ) {
          found.add(JMA_MAJOR_WARNING_CODES[code]);
        }
      }
    }
  }

  return [...found];
}

export interface UpcomingRainSummary {
  shouldAlert: boolean;
  maxProbability: number;
  maxPrecipitationMm: number;
  firstRainHourLabel?: string;
}

export function evaluateUpcomingRain(
  hourlyTimes: string[],
  probabilities: number[],
  precipitations: number[],
  now = new Date(),
): UpcomingRainSummary {
  const nowMs = now.getTime();
  const horizonMs = nowMs + 3 * 60 * 60 * 1000;

  let maxProbability = 0;
  let maxPrecipitationMm = 0;
  let firstRainHourLabel: string | undefined;

  for (let i = 0; i < hourlyTimes.length; i++) {
    const tMs = Date.parse(hourlyTimes[i]);
    if (Number.isNaN(tMs)) continue;
    if (tMs < nowMs - 30 * 60 * 1000 || tMs > horizonMs) continue;

    const prob = probabilities[i] ?? 0;
    const prec = precipitations[i] ?? 0;
    if (prob > maxProbability) maxProbability = prob;
    if (prec > maxPrecipitationMm) maxPrecipitationMm = prec;

    if (!firstRainHourLabel && (prob >= 60 || prec >= 1.0)) {
      const hhmm = hourlyTimes[i].slice(11, 16);
      firstRainHourLabel = hhmm || hourlyTimes[i];
    }
  }

  const shouldAlert = maxProbability >= 60 || maxPrecipitationMm >= 1.0;
  return {
    shouldAlert,
    maxProbability,
    maxPrecipitationMm,
    firstRainHourLabel,
  };
}

export interface DailyRainSlot {
  label: string;
  maxProbability: number;
  maxPrecipitationMm: number;
}

export interface DailyUmbrellaForecast {
  umbrellaLevel: "needed" | "folding" | "none";
  maxProbability: number;
  maxPrecipitationMm: number;
  firstRainHourLabel?: string;
  slots: DailyRainSlot[];
}

export function evaluateDailyUmbrellaForecast(
  hourlyTimes: string[],
  probabilities: number[],
  precipitations: number[],
): DailyUmbrellaForecast {
  const slotDefs = [
    { label: "朝(6-12時)", start: 6, end: 12 },
    { label: "昼(12-18時)", start: 12, end: 18 },
    { label: "夜(18-24時)", start: 18, end: 24 },
  ];
  const slots: DailyRainSlot[] = slotDefs.map((s) => ({
    label: s.label,
    maxProbability: 0,
    maxPrecipitationMm: 0,
  }));

  let maxProbability = 0;
  let maxPrecipitationMm = 0;
  let firstRainHourLabel: string | undefined;

  for (let i = 0; i < hourlyTimes.length; i++) {
    const raw = hourlyTimes[i];
    if (!raw || raw.length < 13) continue;
    const hour = Number(raw.slice(11, 13));
    if (!Number.isFinite(hour) || hour < 6 || hour >= 24) continue;

    const prob = probabilities[i] ?? 0;
    const prec = precipitations[i] ?? 0;

    if (prob > maxProbability) maxProbability = prob;
    if (prec > maxPrecipitationMm) maxPrecipitationMm = prec;
    if (!firstRainHourLabel && (prob >= 50 || prec >= 0.5)) {
      firstRainHourLabel = raw.slice(11, 16) || `${String(hour).padStart(2, "0")}:00`;
    }

    const slotIdx = slotDefs.findIndex((s) => hour >= s.start && hour < s.end);
    if (slotIdx >= 0) {
      if (prob > slots[slotIdx].maxProbability) {
        slots[slotIdx].maxProbability = prob;
      }
      if (prec > slots[slotIdx].maxPrecipitationMm) {
        slots[slotIdx].maxPrecipitationMm = prec;
      }
    }
  }

  let umbrellaLevel: DailyUmbrellaForecast["umbrellaLevel"] = "none";
  if (maxProbability >= 60 || maxPrecipitationMm >= 1.0) {
    umbrellaLevel = "needed";
  } else if (maxProbability >= 30 || maxPrecipitationMm >= 0.2) {
    umbrellaLevel = "folding";
  }

  return {
    umbrellaLevel,
    maxProbability,
    maxPrecipitationMm,
    firstRainHourLabel,
    slots,
  };
}

export interface AreaWeatherSnapshot {
  area: WeatherAreaSpec;
  weatherCode?: number;
  temperatureC?: number;
  tempMaxC?: number;
  tempMinC?: number;
  currentPrecipitationMm?: number;
  weatherLabel: string;
  rainSummary: UpcomingRainSummary;
  dailyUmbrella: DailyUmbrellaForecast;
  activeWarnings: string[];
}

export async function fetchAreaWeatherSnapshot(
  area: WeatherAreaSpec,
): Promise<AreaWeatherSnapshot> {
  const openMeteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${area.lat}&longitude=${area.lon}&current=temperature_2m,precipitation,weather_code&hourly=precipitation_probability,precipitation&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=Asia%2FTokyo`;
  const jmaUrl = `https://www.jma.go.jp/bosai/warning/data/warning/${area.jmaCode}.json`;

  const [meteo, jma] = await Promise.all([
    fetchJsonWithTimeout<{
      current?: {
        temperature_2m?: number;
        precipitation?: number;
        weather_code?: number;
      };
      hourly?: {
        time?: string[];
        precipitation_probability?: number[];
        precipitation?: number[];
      };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
      };
    }>(openMeteoUrl),
    fetchJsonWithTimeout<unknown>(jmaUrl).catch(() => null),
  ]);

  const hourlyTimes = meteo.hourly?.time ?? [];
  const hourlyProbs = meteo.hourly?.precipitation_probability ?? [];
  const hourlyPrecs = meteo.hourly?.precipitation ?? [];

  const rainSummary = evaluateUpcomingRain(hourlyTimes, hourlyProbs, hourlyPrecs);
  const dailyUmbrella = evaluateDailyUmbrellaForecast(
    hourlyTimes,
    hourlyProbs,
    hourlyPrecs,
  );

  return {
    area,
    weatherCode: meteo.current?.weather_code,
    temperatureC: meteo.current?.temperature_2m,
    tempMaxC: meteo.daily?.temperature_2m_max?.[0],
    tempMinC: meteo.daily?.temperature_2m_min?.[0],
    currentPrecipitationMm: meteo.current?.precipitation,
    weatherLabel:
      meteo.current?.weather_code !== undefined
        ? describeWeatherCode(meteo.current.weather_code)
        : "不明",
    rainSummary,
    dailyUmbrella,
    activeWarnings: extractActiveJmaWarnings(jma),
  };
}

export function buildWeatherNowEmbed(
  snapshot: AreaWeatherSnapshot,
): EmbedBuilder {
  const {
    area,
    temperatureC,
    tempMaxC,
    tempMinC,
    weatherLabel,
    rainSummary,
    dailyUmbrella,
    activeWarnings,
  } = snapshot;
  const hasWarning = activeWarnings.length > 0;
  const color = hasWarning
    ? 0xe53935
    : rainSummary.shouldAlert || dailyUmbrella.umbrellaLevel === "needed"
      ? 0x1e88e5
      : dailyUmbrella.umbrellaLevel === "folding"
        ? 0xfbbc04
        : 0x34a853;

  const tempRange =
    tempMaxC !== undefined && tempMinC !== undefined
      ? `\n（最高 ${tempMaxC.toFixed(1)}℃ / 最低 ${tempMinC.toFixed(1)}℃）`
      : "";

  const dailyHeadline =
    dailyUmbrella.umbrellaLevel === "needed"
      ? `☔ **今日は傘が必要です！**（${dailyUmbrella.firstRainHourLabel ? `${dailyUmbrella.firstRainHourLabel}頃から雨予報 / ` : ""}最大 **${dailyUmbrella.maxProbability}%**）`
      : dailyUmbrella.umbrellaLevel === "folding"
        ? `🌂 **折りたたみ傘があると安心です**（最大降水確率 **${dailyUmbrella.maxProbability}%**）`
        : `☀️ **1日を通して傘は不要そうです**（最大降水確率 **${dailyUmbrella.maxProbability}%**）`;

  const slotLine = dailyUmbrella.slots
    .map((s) => {
      const mark =
        s.maxProbability >= 60 || s.maxPrecipitationMm >= 1.0
          ? " ☔"
          : s.maxProbability >= 30 || s.maxPrecipitationMm >= 0.2
            ? " 🌂"
            : "";
      return `${s.label} **${s.maxProbability}%**${mark}`;
    })
    .join(" ｜ ");

  const umbrellaAdvice = rainSummary.shouldAlert
    ? `☔ **まもなく雨が降りそうです**（${rainSummary.firstRainHourLabel ?? "まもなく"}頃から最大 **${rainSummary.maxProbability}%** / **${rainSummary.maxPrecipitationMm.toFixed(1)}mm/h**）`
    : `✅ 直近 3 時間は大きな雨の心配はなさそうです（最大 **${rainSummary.maxProbability}%**）`;

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`🌦️ 今日の天気・傘予報・防災情報（${area.name}）`)
    .addFields(
      { name: "現在の天気", value: weatherLabel, inline: true },
      {
        name: "気温",
        value:
          temperatureC !== undefined
            ? `**${temperatureC.toFixed(1)} ℃**${tempRange}`
            : "-",
        inline: true,
      },
      {
        name: "🚨 気象庁 発表中の警報",
        value: hasWarning
          ? activeWarnings.map((w) => `⚠️ **${w}**`).join(" / ")
          : "✅ 特別警報・警報は発表されていません",
      },
      {
        name: "📅 今日の 1 日傘予報（朝〜夜）",
        value: `${dailyHeadline}\n${slotLine}`,
      },
      {
        name: "☔ 直近 3 時間の雨雲接近",
        value: umbrellaAdvice,
      },
    )
    .setFooter({ text: "出典: 気象庁 防災情報 / Open-Meteo" })
    .setTimestamp();
}

export function formatWeatherDateKey(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shouldSendMorningWeatherReport(
  cfg: Pick<
    WeatherAlertConfig,
    "morningReportEnabled" | "morningReportHour" | "lastMorningReportDate"
  >,
  now = new Date(),
): boolean {
  if (cfg.morningReportEnabled === false) return false;
  const targetHour =
    typeof cfg.morningReportHour === "number" &&
    cfg.morningReportHour >= 0 &&
    cfg.morningReportHour <= 23
      ? cfg.morningReportHour
      : 7;
  if (now.getHours() < targetHour) return false;
  return cfg.lastMorningReportDate !== formatWeatherDateKey(now);
}

export function buildMorningUmbrellaEmbed(
  snapshot: AreaWeatherSnapshot,
): EmbedBuilder {
  const {
    area,
    temperatureC,
    tempMaxC,
    tempMinC,
    weatherLabel,
    dailyUmbrella,
    activeWarnings,
  } = snapshot;
  const hasWarning = activeWarnings.length > 0;
  const color = hasWarning
    ? 0xe53935
    : dailyUmbrella.umbrellaLevel === "needed"
      ? 0x1e88e5
      : dailyUmbrella.umbrellaLevel === "folding"
        ? 0xfbbc04
        : 0x34a853;

  const dailyHeadline =
    dailyUmbrella.umbrellaLevel === "needed"
      ? `☔ **今日は傘を持っていきましょう！**（${dailyUmbrella.firstRainHourLabel ? `${dailyUmbrella.firstRainHourLabel}頃から雨予報 / ` : ""}最大降水確率 **${dailyUmbrella.maxProbability}%**）`
      : dailyUmbrella.umbrellaLevel === "folding"
        ? `🌂 **折りたたみ傘があると安心です**（最大降水確率 **${dailyUmbrella.maxProbability}%**）`
        : `☀️ **今日は 1 日を通して傘は不要そうです**（最大降水確率 **${dailyUmbrella.maxProbability}%**）`;

  const slotLine = dailyUmbrella.slots
    .map((s) => {
      const mark =
        s.maxProbability >= 60 || s.maxPrecipitationMm >= 1.0
          ? " ☔"
          : s.maxProbability >= 30 || s.maxPrecipitationMm >= 0.2
            ? " 🌂"
            : "";
      return `${s.label} **${s.maxProbability}%**${mark}`;
    })
    .join(" ｜ ");

  const tempText =
    tempMaxC !== undefined && tempMinC !== undefined
      ? `最高 **${tempMaxC.toFixed(1)}℃** / 最低 **${tempMinC.toFixed(1)}℃**${temperatureC !== undefined ? `（現在 ${temperatureC.toFixed(1)}℃）` : ""}`
      : temperatureC !== undefined
        ? `現在 **${temperatureC.toFixed(1)}℃**`
        : "-";

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`🌅 おはよう天気・今日の傘予報（${area.name}）`)
    .setDescription(dailyHeadline)
    .addFields(
      { name: "現在の天気", value: weatherLabel, inline: true },
      { name: "今日の気温", value: tempText, inline: true },
      { name: "時間帯別の降水確率（朝〜夜）", value: slotLine },
    )
    .setFooter({ text: "出典: 気象庁 防災情報 / Open-Meteo｜設定変更は /weather alert-set" })
    .setTimestamp();

  if (hasWarning) {
    embed.addFields({
      name: "🚨 発表中の気象警報",
      value: activeWarnings.map((w) => `⚠️ **${w}**`).join(" / "),
    });
  }

  return embed;
}

async function processWeatherAlerts(client: Client): Promise<void> {
  const alerts = getAllWeatherAlerts();
  if (alerts.length === 0) return;
  if (!externalApiBreaker.canAttempt("weather-alert")) return;
  const now = new Date();
  const nowMs = now.getTime();
  const todayKey = formatWeatherDateKey(now);

  for (const cfg of alerts) {
    const area = findWeatherArea(cfg.areaKey);
    if (!area) continue;

    try {
      const snapshot = await fetchAreaWeatherSnapshot(area);
      externalApiBreaker.recordSuccess("weather-alert");
      const updatedCfg: WeatherAlertConfig = { ...cfg };
      let cfgChanged = false;

      const shouldNotifyMorning = shouldSendMorningWeatherReport(cfg, now);
      if (shouldNotifyMorning) {
        updatedCfg.lastMorningReportDate = todayKey;
        cfgChanged = true;
      }

      const warningSig = [...snapshot.activeWarnings].sort().join(",");
      const shouldNotifyWarning =
        snapshot.activeWarnings.length > 0 &&
        warningSig !== (cfg.lastWarningSignature ?? "");

      if (warningSig !== (cfg.lastWarningSignature ?? "")) {
        updatedCfg.lastWarningSignature = warningSig;
        cfgChanged = true;
      }

      const canNotifyRain =
        snapshot.rainSummary.shouldAlert &&
        (!cfg.lastRainAlertAt ||
          nowMs - cfg.lastRainAlertAt >= RAIN_ALERT_COOLDOWN_MS);

      if (canNotifyRain) {
        updatedCfg.lastRainAlertAt = nowMs;
        cfgChanged = true;
      }

      if (cfgChanged) {
        setChannelWeatherAlert(updatedCfg);
      }

      if (!shouldNotifyMorning && !shouldNotifyWarning && !canNotifyRain) {
        continue;
      }

      const channel = await client.channels.fetch(cfg.channelId);
      if (!channel || !channel.isTextBased() || !("send" in channel)) continue;

      const mention = cfg.mentionRoleId ? `<@&${cfg.mentionRoleId}> ` : "";

      if (shouldNotifyMorning) {
        const morningLead =
          snapshot.dailyUmbrella.umbrellaLevel === "needed"
            ? `☔ **${area.name}** は今日、雨の予報です。傘をお忘れなく！`
            : snapshot.dailyUmbrella.umbrellaLevel === "folding"
              ? `🌂 **${area.name}** は今日、折りたたみ傘があると安心です。`
              : `☀️ おはようございます！今日の **${area.name}** の天気・傘予報です。`;
        await channel.send({
          content: `${mention}${morningLead}`,
          embeds: [buildMorningUmbrellaEmbed(snapshot)],
        });
      }

      if (shouldNotifyWarning) {
        const embed = new EmbedBuilder()
          .setColor(0xe53935)
          .setTitle(`🚨 防災・気象警報アラート（${area.name}）`)
          .setDescription(
            snapshot.activeWarnings.map((w) => `⚠️ **${w}**`).join("\n"),
          )
          .setFooter({ text: "出典: 気象庁 防災情報｜解除は /weather alert-off" })
          .setTimestamp();

        await channel.send({
          content: `${mention}🚨 **${area.name}** に気象警報が発表されました！安全に気をつけてください。`,
          embeds: [embed],
        });
      }

      if (canNotifyRain) {
        const r = snapshot.rainSummary;
        const embed = new EmbedBuilder()
          .setColor(0x1e88e5)
          .setTitle(`☔ 雨雲接近・傘アラート（${area.name}）`)
          .setDescription(
            [
              `**${r.firstRainHourLabel ?? "まもなく"}** 頃から雨が降る予報です。お出かけの際は傘をお持ちください！`,
              `• 最大降水確率: **${r.maxProbability}%**`,
              `• 予想最大降水量: **${r.maxPrecipitationMm.toFixed(1)} mm/h**`,
            ].join("\n"),
          )
          .setFooter({ text: "出典: Open-Meteo｜解除は /weather alert-off" })
          .setTimestamp();

        await channel.send({
          content: `${mention}☔ **${area.name}** でまもなく雨の予報です！`,
          embeds: [embed],
        });
      }
    } catch (error) {
      const fb = externalApiBreaker.recordFailure("weather-alert", error);
      if (!fb.opened) {
        console.error(
          `[WeatherAlert] チェックエラー (ch=${cfg.channelId}, area=${cfg.areaKey}):`,
          error,
        );
      }
    }
  }
}

export function startWeatherAlertScheduler(client: Client): void {
  registerInterval("weather-alert", CHECK_INTERVAL_MS, () => {
    void processWeatherAlerts(client);
  });
}
