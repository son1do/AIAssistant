import { ChannelType, type Client, type AnyThreadChannel } from "discord.js";
import {
  getAllThreadKeeperConfigs,
  isThreadKept,
  removeKeptThread,
} from "../state.js";
import { registerInterval } from "./schedulerRegistry.js";

const SWEEP_INTERVAL_MS = 15 * 60 * 1000; // 15分おき

export async function handleThreadUpdateKeepAlive(
  _oldThread: AnyThreadChannel,
  newThread: AnyThreadChannel,
): Promise<void> {
  if (!newThread.guildId) return;
  if (!newThread.archived) return;
  if (!isThreadKept(newThread.guildId, newThread.id)) return;
  try {
    await newThread.setArchived(false, "アーカイブ防止対象スレッドのため自動復元");
  } catch (error) {
    console.error(`[ThreadKeeper] スレッド復元エラー (${newThread.id}):`, error);
  }
}

export async function runThreadKeeperSweep(
  client: Client,
  nowMs = Date.now(),
): Promise<{ unarchived: number; autoClosed: number }> {
  let unarchived = 0;
  let autoClosed = 0;
  const configs = getAllThreadKeeperConfigs();

  for (const cfg of configs) {
    // 1. 重要スレッドのアクティブ維持
    for (const threadId of cfg.keptThreadIds) {
      try {
        const ch = await client.channels.fetch(threadId).catch(() => null);
        if (!ch || !ch.isThread()) {
          removeKeptThread(cfg.guildId, threadId);
          continue;
        }
        if (ch.archived) {
          await ch.setArchived(false, "重要スレッドのアクティブ維持 (/thread keep)");
          unarchived += 1;
        }
      } catch {
        // 権限不足等は次回リトライ
      }
    }

    // 2. 非アクティブスレッドの自動整理
    const keptSet = new Set(cfg.keptThreadIds);
    for (const [parentId, hours] of Object.entries(cfg.autoCloseChannelHours)) {
      if (!Number.isFinite(hours) || hours <= 0) continue;
      const cutoffMs = nowMs - hours * 3_600_000;
      try {
        const parent = await client.channels.fetch(parentId).catch(() => null);
        if (
          !parent ||
          (parent.type !== ChannelType.GuildText &&
            parent.type !== ChannelType.GuildForum &&
            parent.type !== ChannelType.GuildAnnouncement)
        ) {
          continue;
        }
        const active = await parent.threads.fetchActive().catch(() => null);
        if (!active) continue;
        for (const thread of active.threads.values()) {
          if (thread.archived || keptSet.has(thread.id)) continue;
          const lastActivityMs =
            thread.lastMessage?.createdTimestamp ??
            thread.createdTimestamp ??
            nowMs;
          if (lastActivityMs <= cutoffMs) {
            await thread
              .setArchived(
                true,
                `${hours}時間以上非アクティブのため自動整理 (/thread autoclean)`,
              )
              .then(() => {
                autoClosed += 1;
              })
              .catch(() => {});
          }
        }
      } catch {
        // ignore channel fetch errors
      }
    }
  }

  return { unarchived, autoClosed };
}

export function startThreadKeeperScheduler(client: Client): void {
  registerInterval("thread-keeper", SWEEP_INTERVAL_MS, () => {
    void runThreadKeeperSweep(client);
  });
}
