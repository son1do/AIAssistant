import {
  getChannelPersonaSchedules,
  type PersonaScheduleRule,
  setChannelPersonaSchedules,
} from "../state.js";

export function getJstHourAndDay(now = new Date()): {
  hour: number;
  dayOfWeek: number;
} {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return {
    hour: jst.getUTCHours(),
    dayOfWeek: jst.getUTCDay(), // 0(日)..6(土)
  };
}

export function isRuleActiveAt(
  rule: PersonaScheduleRule,
  hour: number,
  dayOfWeek: number,
): boolean {
  if (
    Array.isArray(rule.daysOfWeek) &&
    rule.daysOfWeek.length > 0 &&
    !rule.daysOfWeek.includes(dayOfWeek)
  ) {
    return false;
  }
  if (rule.startHour <= rule.endHour) {
    return hour >= rule.startHour && hour < rule.endHour;
  }
  // 日またぎ（例: 23時〜5時）
  return hour >= rule.startHour || hour < rule.endHour;
}

export function resolveScheduledPersona(
  channelId: string,
  now = new Date(),
): PersonaScheduleRule | null {
  const rules = getChannelPersonaSchedules(channelId);
  if (rules.length === 0) return null;
  const { hour, dayOfWeek } = getJstHourAndDay(now);
  // 曜日指定があるルールを優先して評価
  const sorted = [...rules].sort((a, b) => {
    const aHasDays = a.daysOfWeek && a.daysOfWeek.length > 0 ? 1 : 0;
    const bHasDays = b.daysOfWeek && b.daysOfWeek.length > 0 ? 1 : 0;
    return bHasDays - aHasDays;
  });
  for (const rule of sorted) {
    if (isRuleActiveAt(rule, hour, dayOfWeek)) {
      return rule;
    }
  }
  return null;
}

export function applyDefaultDailyPersonaSchedule(
  channelId: string,
): PersonaScheduleRule[] {
  const rules: PersonaScheduleRule[] = [
    {
      id: "sched-weekend",
      channelId,
      label: "週末テンション高め",
      instruction:
        "週末・休日の開放的なテンションで、明るくノリ良く楽しく会話してください。絵文字も適度に使ってください。",
      startHour: 10,
      endHour: 23,
      daysOfWeek: [0, 6],
    },
    {
      id: "sched-morning",
      channelId,
      label: "朝の爽やかモード",
      instruction:
        "朝の爽やかで前向きな挨拶やトーンを心がけ、スッキリ分かりやすく丁寧に回答してください。",
      startHour: 5,
      endHour: 11,
    },
    {
      id: "sched-late-night",
      channelId,
      label: "深夜のゆるめモード",
      instruction:
        "深夜の落ち着いたリラックスした雰囲気で、少しゆるめで優しく寄り添うトーンで会話してください。",
      startHour: 23,
      endHour: 5,
    },
  ];
  setChannelPersonaSchedules(channelId, rules);
  return rules;
}
