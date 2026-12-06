import { AsyncLocalStorage } from "node:async_hooks";

export interface UsageUserContext {
  userId: string;
  userName: string;
  feature?: string;
  guildId?: string;
  guildName?: string;
}

const usageUserStorage = new AsyncLocalStorage<UsageUserContext>();

export function runWithUsageUser<T>(
  user: UsageUserContext,
  fn: () => Promise<T>,
): Promise<T> {
  return usageUserStorage.run(user, fn);
}

export function getCurrentUsageUser(): UsageUserContext | undefined {
  return usageUserStorage.getStore();
}
