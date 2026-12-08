import { pruneAutoModTrackers } from "./autoMod.js";
import { pruneCoinCooldowns } from "./coinManager.js";
import { prunePetCooldowns } from "./petManager.js";
import { pruneRankCooldowns } from "./rankSystem.js";
import { pruneExpiredReplyContexts } from "./replyActions.js";
import { registerInterval } from "./schedulerRegistry.js";

const DEFAULT_MEMORY_CLEANUP_INTERVAL_MS = 30 * 60 * 1000; // 30分おき

export interface MemoryCleanupSummary {
  petCooldowns: number;
  coinCooldowns: number;
  rankCooldowns: number;
  autoModTrackers: number;
  replyContexts: number;
  totalRemoved: number;
}

/**
 * 各種インメモリクールダウン Map・一時キャッシュから期限切れエントリを一括削除する。
 */
export function runInMemoryCleanup(
  now = Date.now(),
): MemoryCleanupSummary {
  const petCooldowns = prunePetCooldowns(now);
  const coinCooldowns = pruneCoinCooldowns(now);
  const rankCooldowns = pruneRankCooldowns(now);
  const autoModTrackers = pruneAutoModTrackers(now);
  const replyContexts = pruneExpiredReplyContexts(now);
  const totalRemoved =
    petCooldowns +
    coinCooldowns +
    rankCooldowns +
    autoModTrackers +
    replyContexts;
  return {
    petCooldowns,
    coinCooldowns,
    rankCooldowns,
    autoModTrackers,
    replyContexts,
    totalRemoved,
  };
}

export function startMemoryCleanupScheduler(
  intervalMs = DEFAULT_MEMORY_CLEANUP_INTERVAL_MS,
): ReturnType<typeof setInterval> {
  return registerInterval("memory-cleanup", intervalMs, () => {
    const summary = runInMemoryCleanup();
    if (summary.totalRemoved > 0) {
      console.log(
        `[MemoryCleanup] 期限切れエントリ ${summary.totalRemoved} 件を削除しました (pet=${summary.petCooldowns}, coin=${summary.coinCooldowns}, rank=${summary.rankCooldowns}, automod=${summary.autoModTrackers}, reply=${summary.replyContexts})`,
      );
    }
  });
}
