import { MessageFlags } from "discord.js";
import { getEphemeralAutoDeleteSeconds } from "../state.js";

const ATTACHED_SYMBOL = Symbol("ephemeralAutoDeleteAttached");

interface RepliableLike {
  [ATTACHED_SYMBOL]?: boolean;
  reply?: (...args: unknown[]) => Promise<unknown>;
  deferReply?: (...args: unknown[]) => Promise<unknown>;
  editReply?: (...args: unknown[]) => Promise<unknown>;
  followUp?: (...args: unknown[]) => Promise<unknown>;
  deleteReply?: (message?: string) => Promise<unknown>;
}

/**
 * discord.js の reply / deferReply / followUp オプションが Ephemeral かどうかを判定する。
 */
export function isEphemeralOptions(options: unknown): boolean {
  if (!options || typeof options !== "object") return false;
  const opt = options as {
    ephemeral?: unknown;
    flags?: unknown;
  };
  if (opt.ephemeral === true) return true;
  const { flags } = opt;
  if (typeof flags === "number") {
    return (flags & MessageFlags.Ephemeral) !== 0;
  }
  if (typeof flags === "bigint") {
    return (flags & BigInt(MessageFlags.Ephemeral)) !== 0n;
  }
  if (Array.isArray(flags)) {
    return flags.some(
      (f) =>
        f === MessageFlags.Ephemeral ||
        f === "Ephemeral" ||
        (typeof f === "number" && (f & MessageFlags.Ephemeral) !== 0),
    );
  }
  if (flags && typeof flags === "object" && "has" in flags) {
    try {
      const bitfield = flags as { has: (bit: number) => boolean };
      return bitfield.has(MessageFlags.Ephemeral);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Repliable な Interaction に Ephemeral 応答の自動削除フックを取り付ける。
 * 設定秒数が 0（無効）の場合は何もしない。
 */
export function attachEphemeralAutoDelete(
  interaction: unknown,
  getDelayMs: () => number = () => getEphemeralAutoDeleteSeconds() * 1000,
): void {
  if (!interaction || typeof interaction !== "object") return;
  const target = interaction as RepliableLike;
  if (target[ATTACHED_SYMBOL]) return;
  if (typeof target.deleteReply !== "function") return;
  target[ATTACHED_SYMBOL] = true;

  let mainReplyTimer: ReturnType<typeof setTimeout> | null = null;
  let mainReplyIsEphemeral = false;

  const scheduleMainDelete = () => {
    const delayMs = getDelayMs();
    if (!Number.isFinite(delayMs) || delayMs <= 0) return;
    if (mainReplyTimer) {
      clearTimeout(mainReplyTimer);
      mainReplyTimer = null;
    }
    mainReplyTimer = setTimeout(() => {
      mainReplyTimer = null;
      void target.deleteReply?.().catch(() => {});
    }, delayMs);
    mainReplyTimer.unref?.();
  };

  if (typeof target.reply === "function") {
    const origReply = target.reply.bind(target);
    target.reply = async (...args: unknown[]) => {
      const result = await origReply(...args);
      if (isEphemeralOptions(args[0])) {
        mainReplyIsEphemeral = true;
        scheduleMainDelete();
      }
      return result;
    };
  }

  if (typeof target.deferReply === "function") {
    const origDeferReply = target.deferReply.bind(target);
    target.deferReply = async (...args: unknown[]) => {
      const result = await origDeferReply(...args);
      if (isEphemeralOptions(args[0])) {
        mainReplyIsEphemeral = true;
        scheduleMainDelete();
      }
      return result;
    };
  }

  if (typeof target.editReply === "function") {
    const origEditReply = target.editReply.bind(target);
    target.editReply = async (...args: unknown[]) => {
      const result = await origEditReply(...args);
      if (mainReplyIsEphemeral) {
        // 最終応答を表示してからカウントし直す
        scheduleMainDelete();
      }
      return result;
    };
  }

  if (typeof target.followUp === "function") {
    const origFollowUp = target.followUp.bind(target);
    target.followUp = async (...args: unknown[]) => {
      const result = await origFollowUp(...args);
      if (isEphemeralOptions(args[0])) {
        const delayMs = getDelayMs();
        if (Number.isFinite(delayMs) && delayMs > 0) {
          const msgId =
            result &&
            typeof result === "object" &&
            "id" in result &&
            typeof (result as { id?: unknown }).id === "string"
              ? (result as { id: string }).id
              : undefined;
          if (msgId) {
            const timer = setTimeout(() => {
              void target.deleteReply?.(msgId).catch(() => {});
            }, delayMs);
            timer.unref?.();
          }
        }
      }
      return result;
    };
  }
}
