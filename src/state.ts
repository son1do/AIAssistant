import { getAlertStateCounts } from "./state/alerts.js";
import { getChatStateCounts } from "./state/chat.js";
import { loadAllStateSlices } from "./state/persistence.js";
// サイドエフェクト（スライス登録）を確実に実行するため全スライスを import
import "./state/games.js";
import "./state/usage.js";
import "./state/guild.js";
import "./state/communityExtras.js";
import "./state/aiExtras.js";
import "./state/imageGallery.js";
import "./state/smartHome.js";
import "./state/shortLinks.js";

export * from "./state/types.js";
export {
  createDebouncedPersister,
  flushPersistStateAsync,
  flushPersistStateSync,
  getGuildsDataDir,
  getStateFilePath,
  hasPendingPersistState,
  isGuildSplitPersistenceEnabled,
  isRunningUnderNodeTest,
  resolveStateDataDir,
} from "./state/persistence.js";
export * from "./state/guildStorage.js";
export * from "./state/chat.js";
export * from "./state/games.js";
export * from "./state/usage.js";
export * from "./state/alerts.js";
export * from "./state/guild.js";
export * from "./state/communityExtras.js";
export * from "./state/aiExtras.js";
export * from "./state/imageGallery.js";
export * from "./state/smartHome.js";
export * from "./state/shortLinks.js";

export function getStateStats() {
  const chat = getChatStateCounts();
  const alerts = getAlertStateCounts();
  return {
    activeHistories: chat.activeHistories,
    personas: chat.personas,
    thinkingLevels: chat.thinkingLevels,
    models: chat.models,
    chatThreads: chat.chatThreads,
    reminders: alerts.reminders,
    digests: alerts.digests,
    memories: chat.memories,
  };
}

loadAllStateSlices(() => {
  const stats = getStateStats();
  console.log(
    `[State] 保存済み設定を読み込みました (persona: ${stats.personas}件, thinking: ${stats.thinkingLevels}件, model: ${stats.models}件, thread: ${stats.chatThreads}件, reminder: ${stats.reminders}件, digest: ${stats.digests}件, memory: ${stats.memories}件)`,
  );
});
