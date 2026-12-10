import type { VoiceState } from "discord.js";
import {
  getGuildCoinUser,
  getGuildUserVcJingle,
  setGuildUserVcJingle,
  upsertGuildCoinUser,
} from "../state.js";
import { trimAndFadePcm } from "./audioDecoder.js";
import {
  getSfxPreset,
  isSfxId,
  synthesizeSfxPcm,
  type SfxId,
} from "./sfxSynth.js";
import { enqueueTtsPcm, getTtsSessionInfo } from "./ttsManager.js";

/** 無料ですぐ設定できる基本ジングル */
export const FREE_JINGLE_SFX_IDS: readonly SfxId[] = ["bell", "coin", "applause"];
/** プレミアム入室ジングルの解放価格（サーバーコイン） */
export const PREMIUM_JINGLE_PRICE = 300;
/** 入室ジングルの最大再生時間（秒） */
export const JINGLE_MAX_SECONDS = 1.2;
/** 入り直し連打防止クールダウン（ms） */
export const JINGLE_COOLDOWN_MS = 15_000;

const jingleCooldowns = new Map<string, number>();

export function resetVcJingleCooldownsForTests(): void {
  jingleCooldowns.clear();
}

export function isFreeJingleSfx(sfxId: SfxId): boolean {
  return FREE_JINGLE_SFX_IDS.includes(sfxId);
}

export function buildVcJinglePcm(sfxId: SfxId): Buffer {
  return trimAndFadePcm(synthesizeSfxPcm(sfxId), JINGLE_MAX_SECONDS, 80);
}

export function equipUserVcJingle(input: {
  guildId: string;
  userId: string;
  userName: string;
  sfxId: SfxId;
  now?: number;
}): {
  ok: boolean;
  unlockedNow: boolean;
  cost: number;
  balanceAfter?: number;
  error?: string;
} {
  const { guildId, userId, userName, sfxId } = input;
  const now = input.now ?? Date.now();
  const existing = getGuildUserVcJingle(guildId, userId);
  const unlocked = new Set<string>(existing?.unlockedSfxIds ?? []);
  for (const freeId of FREE_JINGLE_SFX_IDS) unlocked.add(freeId);

  let unlockedNow = false;
  let cost = 0;
  let balanceAfter: number | undefined;

  if (!unlocked.has(sfxId)) {
    const coinUser = getGuildCoinUser(guildId, userId);
    const currentBalance = coinUser?.balance ?? 0;
    if (!coinUser || currentBalance < PREMIUM_JINGLE_PRICE) {
      return {
        ok: false,
        unlockedNow: false,
        cost: PREMIUM_JINGLE_PRICE,
        error: `コインが不足しています（必要: **${PREMIUM_JINGLE_PRICE} C** / 現在: **${currentBalance} C**）。無料ジングル（🔔 ベル / 🪙 コイン / 👏 拍手）はすぐ設定できます！`,
      };
    }
    balanceAfter = currentBalance - PREMIUM_JINGLE_PRICE;
    upsertGuildCoinUser(guildId, {
      ...coinUser,
      userName: coinUser.userName || userName,
      balance: balanceAfter,
      updatedAt: now,
    });
    unlocked.add(sfxId);
    unlockedNow = true;
    cost = PREMIUM_JINGLE_PRICE;
  }

  setGuildUserVcJingle({
    guildId,
    userId,
    sfxId,
    enabled: true,
    unlockedSfxIds: [...unlocked],
    updatedAt: now,
  });

  return { ok: true, unlockedNow, cost, balanceAfter };
}

export function disableUserVcJingle(guildId: string, userId: string): boolean {
  const existing = getGuildUserVcJingle(guildId, userId);
  if (!existing?.enabled) return false;
  setGuildUserVcJingle({
    ...existing,
    enabled: false,
    updatedAt: Date.now(),
  });
  return true;
}

/**
 * Events.VoiceStateUpdate: Bot が接続中の VC へメンバーが入室した瞬間に、
 * 本人の個人専用入室ジングル（約 1 秒）を再生する。
 */
export function handleVcJingleVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
  now = Date.now(),
): boolean {
  const guildId = newState.guild?.id ?? oldState.guild?.id;
  if (!guildId) return false;
  if (newState.member?.user?.bot) return false;

  const joinedChannelId = newState.channelId;
  if (!joinedChannelId || joinedChannelId === oldState.channelId) return false;

  const session = getTtsSessionInfo(guildId);
  if (!session || session.voiceChannelId !== joinedChannelId) return false;

  const entry = getGuildUserVcJingle(guildId, newState.id);
  if (!entry?.enabled || !isSfxId(entry.sfxId)) return false;

  const cdKey = `${guildId}:${newState.id}`;
  const lastAt = jingleCooldowns.get(cdKey) ?? 0;
  if (now - lastAt < JINGLE_COOLDOWN_MS) return false;
  jingleCooldowns.set(cdKey, now);

  const pcm = buildVcJinglePcm(entry.sfxId);
  return enqueueTtsPcm(guildId, pcm);
}

export function formatJinglePresetTag(sfxId: SfxId): string {
  const p = getSfxPreset(sfxId);
  return isFreeJingleSfx(sfxId)
    ? `${p.emoji} ${p.label}（無料）`
    : `${p.emoji} ${p.label}（${PREMIUM_JINGLE_PRICE}C）`;
}
