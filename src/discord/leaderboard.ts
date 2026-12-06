import { EmbedBuilder } from "discord.js";
import type {
  OgiriUserCareerStats,
  RankingUserCareerStats,
  SynchroServerStats,
  SynchroUserStats,
} from "../state.js";

export interface LeaderboardEntry {
  userId: string;
  name: string;
  totalScore: number;
  ogiriScore: number;
  rankingScore: number;
  synchroScore: number;
  multiGameBonus: number;
  gamesPlayedKinds: number;
  totalWins: number;
  ogiri?: OgiriUserCareerStats;
  ranking?: RankingUserCareerStats;
  synchro?: SynchroUserStats;
}

export interface LeaderboardSourceData {
  ogiri: OgiriUserCareerStats[];
  ranking: RankingUserCareerStats[];
  synchro?: SynchroServerStats;
}

export function calcOgiriScore(s: OgiriUserCareerStats): number {
  const avg = s.roundsPlayed > 0 ? s.totalScore / s.roundsPlayed : 0;
  return (
    s.wins * 30 +
    s.mvpCount * 15 +
    s.roundsPlayed * 3 +
    Math.round(avg * 0.2)
  );
}

export function calcRankingScore(s: RankingUserCareerStats): number {
  return (
    s.wins * 30 +
    s.gamesPlayed * 5 +
    s.perfectCount * 20 +
    s.exactMatches * 4
  );
}

export function calcSynchroScore(s: SynchroUserStats): number {
  return (
    s.majorityHits * 5 +
    s.rounds * 3 +
    Math.round(s.matchScoreSum / 20)
  );
}

export function buildLeaderboardEntries(
  source: LeaderboardSourceData,
): LeaderboardEntry[] {
  const map = new Map<
    string,
    {
      userId: string;
      name: string;
      ogiri?: OgiriUserCareerStats;
      ranking?: RankingUserCareerStats;
      synchro?: SynchroUserStats;
    }
  >();

  const ensure = (userId: string, name: string) => {
    let item = map.get(userId);
    if (!item) {
      item = { userId, name };
      map.set(userId, item);
    } else if (name) {
      item.name = name;
    }
    return item;
  };

  for (const o of source.ogiri) {
    ensure(o.userId, o.name).ogiri = o;
  }
  for (const r of source.ranking) {
    ensure(r.userId, r.name).ranking = r;
  }
  if (source.synchro) {
    for (const s of Object.values(source.synchro.users)) {
      ensure(s.userId, s.name).synchro = s;
    }
  }

  const entries: LeaderboardEntry[] = [];
  for (const item of map.values()) {
    const ogiriScore = item.ogiri ? calcOgiriScore(item.ogiri) : 0;
    const rankingScore = item.ranking ? calcRankingScore(item.ranking) : 0;
    const synchroScore = item.synchro ? calcSynchroScore(item.synchro) : 0;

    const gamesPlayedKinds =
      (item.ogiri ? 1 : 0) + (item.ranking ? 1 : 0) + (item.synchro ? 1 : 0);
    const multiGameBonus =
      gamesPlayedKinds >= 3 ? 40 : gamesPlayedKinds === 2 ? 15 : 0;

    const totalScore =
      ogiriScore + rankingScore + synchroScore + multiGameBonus;
    const totalWins = (item.ogiri?.wins ?? 0) + (item.ranking?.wins ?? 0);

    entries.push({
      userId: item.userId,
      name: item.name,
      totalScore,
      ogiriScore,
      rankingScore,
      synchroScore,
      multiGameBonus,
      gamesPlayedKinds,
      totalWins,
      ogiri: item.ogiri,
      ranking: item.ranking,
      synchro: item.synchro,
    });
  }

  return entries.sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      b.totalWins - a.totalWins ||
      b.gamesPlayedKinds - a.gamesPlayedKinds,
  );
}

export function buildLeaderboardEmbed(
  scopeName: string,
  entries: LeaderboardEntry[],
  limit = 10,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0xfbbc04)
    .setTitle(`🏆 総合ゲームランキング（${scopeName}）`)
    .setDescription(
      "大喜利（`/ogiri`）・みんなでランキング（`/ranking`）・以心伝心（`/synchro`）の通算戦績を横断集計した総合番付です。",
    )
    .setTimestamp();

  if (entries.length === 0) {
    embed.addFields({
      name: "📊 戦績データなし",
      value:
        "まだこのサーバーにゲーム戦績がありません。`/ogiri start`・`/ranking start`・`/synchro start` で遊んでランキングを作ろう！",
    });
    return embed;
  }

  const medals = ["👑", "🥈", "🥉"];
  const rankLines = entries.slice(0, limit).map((e, idx) => {
    const badge = medals[idx] ?? `${idx + 1}位`;
    const parts: string[] = [];
    if (e.ogiriScore > 0) parts.push(`大喜利 ${e.ogiriScore}`);
    if (e.rankingScore > 0) parts.push(`ランキング ${e.rankingScore}`);
    if (e.synchroScore > 0) parts.push(`シンクロ ${e.synchroScore}`);
    if (e.multiGameBonus > 0) parts.push(`制覇+${e.multiGameBonus}`);
    return `${badge} **${e.name}** — **${e.totalScore.toLocaleString("ja-JP")} pt**（${parts.join(" / ")}）`;
  });

  embed.addFields({
    name: `🏅 総合トップ ${Math.min(limit, entries.length)}`,
    value: rankLines.join("\n").slice(0, 1020),
  });

  const ogiriKing = [...entries]
    .filter((e) => e.ogiriScore > 0)
    .sort((a, b) => b.ogiriScore - a.ogiriScore)[0];
  const rankingKing = [...entries]
    .filter((e) => e.rankingScore > 0)
    .sort((a, b) => b.rankingScore - a.rankingScore)[0];
  const synchroKing = [...entries]
    .filter((e) => e.synchroScore > 0)
    .sort((a, b) => b.synchroScore - a.synchroScore)[0];

  const champLines: string[] = [];
  if (ogiriKing) {
    champLines.push(
      `🎤 **大喜利王**: **${ogiriKing.name}**（${ogiriKing.ogiriScore} pt / 優勝 ${ogiriKing.ogiri?.wins ?? 0}回・MVP ${ogiriKing.ogiri?.mvpCount ?? 0}回）`,
    );
  }
  if (rankingKing) {
    champLines.push(
      `📊 **ランキング王**: **${rankingKing.name}**（${rankingKing.rankingScore} pt / 優勝 ${rankingKing.ranking?.wins ?? 0}回・ピタリ ${rankingKing.ranking?.exactMatches ?? 0}回）`,
    );
  }
  if (synchroKing) {
    champLines.push(
      `🧠 **シンクロ王**: **${synchroKing.name}**（${synchroKing.synchroScore} pt / 多数派一致 ${synchroKing.synchro?.majorityHits ?? 0}回）`,
    );
  }

  if (champLines.length > 0) {
    embed.addFields({
      name: "🌟 部門別チャンピオン",
      value: champLines.join("\n"),
    });
  }

  embed.setFooter({
    text: `集計プレイヤー数: ${entries.length}人｜個人詳細は /leaderboard user:@ユーザー`,
  });

  return embed;
}

export function buildPlayerLeaderboardDetailEmbed(
  scopeName: string,
  entries: LeaderboardEntry[],
  userId: string,
  fallbackName: string,
): EmbedBuilder {
  const rankIdx = entries.findIndex((e) => e.userId === userId);
  const entry = rankIdx >= 0 ? entries[rankIdx] : undefined;

  const embed = new EmbedBuilder()
    .setColor(0x4285f4)
    .setTitle(`🎖️ 総合ゲーム戦績カード（${entry?.name ?? fallbackName}）`)
    .setDescription(`対象サーバー: **${scopeName}**`)
    .setTimestamp();

  if (!entry) {
    embed.addFields({
      name: "戦績なし",
      value: "まだこのサーバーでのゲーム記録がありません。",
    });
    return embed;
  }

  embed.addFields(
    { name: "🏆 総合順位", value: `**${rankIdx + 1} 位** / ${entries.length}人`, inline: true },
    {
      name: "✨ 総合スコア",
      value: `**${entry.totalScore.toLocaleString("ja-JP")} pt**`,
      inline: true,
    },
    {
      name: "🎯 制覇ジャンル",
      value: `**${entry.gamesPlayedKinds} / 3 種類**（ボーナス +${entry.multiGameBonus}pt）`,
      inline: true,
    },
  );

  const detailLines: string[] = [];
  if (entry.ogiri) {
    const avg =
      entry.ogiri.roundsPlayed > 0
        ? (entry.ogiri.totalScore / entry.ogiri.roundsPlayed).toFixed(1)
        : "0.0";
    detailLines.push(
      `🎤 **大喜利**: **${entry.ogiriScore} pt**（優勝 ${entry.ogiri.wins}回 / MVP ${entry.ogiri.mvpCount}回 / 平均 ${avg}点 / 最高 ${entry.ogiri.bestScore}点）`,
    );
  }
  if (entry.ranking) {
    detailLines.push(
      `📊 **ランキング**: **${entry.rankingScore} pt**（優勝 ${entry.ranking.wins}回 / パーフェクト ${entry.ranking.perfectCount}回 / ピタリ ${entry.ranking.exactMatches}回）`,
    );
  }
  if (entry.synchro) {
    const avgSync =
      entry.synchro.rounds > 0
        ? Math.round(entry.synchro.matchScoreSum / entry.synchro.rounds)
        : 0;
    detailLines.push(
      `🧠 **シンクロ**: **${entry.synchroScore} pt**（参加 ${entry.synchro.rounds}回 / 多数派一致 ${entry.synchro.majorityHits}回 / 平均シンクロ率 ${avgSync}%）`,
    );
  }

  embed.addFields({
    name: "📋 ゲーム別内訳",
    value: detailLines.join("\n") || "記録なし",
  });

  return embed;
}
