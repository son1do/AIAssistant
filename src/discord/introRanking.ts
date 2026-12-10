import { EmbedBuilder } from "discord.js";
import {
  getGuildIntroRanking,
  recordGuildIntroCorrect,
  upsertGuildCoinUser,
  type GuildIntroStatsEntry,
} from "../state.js";
import { getOrCreateCoinProfile } from "./coinManager.js";

export interface IntroTitleMilestone {
  requiredCorrect: number;
  title: string;
}

export const INTRO_TITLE_MILESTONES: readonly IntroTitleMilestone[] = [
  { requiredCorrect: 5, title: "🎵 イントロ見習い" },
  { requiredCorrect: 20, title: "🎧 イントロマスター" },
  { requiredCorrect: 50, title: "👑 伝説の絶対音感" },
];

export function recordIntroWinAndUnlockTitles(input: {
  guildId: string;
  userId: string;
  userName: string;
  mode: "intro" | "anison";
  now?: number;
}): { stats: GuildIntroStatsEntry; unlockedTitles: string[] } {
  const now = input.now ?? Date.now();
  const stats = recordGuildIntroCorrect(
    input.guildId,
    input.userId,
    input.userName,
    input.mode,
    now,
  );

  const profile = getOrCreateCoinProfile(
    input.guildId,
    input.userId,
    input.userName,
    now,
  );
  const owned = [...profile.ownedTitles];
  const unlockedTitles: string[] = [];

  for (const ms of INTRO_TITLE_MILESTONES) {
    if (stats.totalCorrect >= ms.requiredCorrect && !owned.includes(ms.title)) {
      owned.push(ms.title);
      unlockedTitles.push(ms.title);
    }
  }

  if (unlockedTitles.length > 0) {
    upsertGuildCoinUser(input.guildId, {
      ...profile,
      userName: input.userName || profile.userName,
      ownedTitles: owned,
      equippedTitle: profile.equippedTitle || unlockedTitles[0],
      updatedAt: now,
    });
  }

  return { stats, unlockedTitles };
}

export function buildIntroRankingEmbed(
  guildName: string,
  guildId: string,
): EmbedBuilder {
  const top = getGuildIntroRanking(guildId, 10);
  const medals = ["👑", "🥈", "🥉"];
  const lines =
    top.length === 0
      ? ["まだ正解記録がありません。`/intro start` や `/anison start` で遊んでみよう！"]
      : top.map((u, idx) => {
          const rank = medals[idx] ?? `**${idx + 1}位**`;
          const badge =
            [...INTRO_TITLE_MILESTONES]
              .reverse()
              .find((m) => u.totalCorrect >= m.requiredCorrect)?.title ?? "";
          return `${rank} **${u.userName}** — 累計 **${u.totalCorrect} 問正解**（/intro: ${u.introCorrect} / /anison: ${u.anisonCorrect}）${badge ? ` ${badge}` : ""}`;
        });

  const milestoneText = INTRO_TITLE_MILESTONES.map(
    (m) => `**${m.requiredCorrect}問**: ${m.title}`,
  ).join(" ／ ");

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🏆 ${guildName} イントロドン累計正解ランキング Top 10`)
    .setDescription(lines.join("\n"))
    .addFields({
      name: "🎖️ 累計正解で解放される限定称号（/coin equip で装備）",
      value: milestoneText,
    })
    .setTimestamp();
}
