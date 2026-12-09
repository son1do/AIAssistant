import type { ComponentEmojiResolvable, Guild } from "discord.js";

export interface GuildUiEmojis {
  quick: ComponentEmojiResolvable;
  ok: ComponentEmojiResolvable;
  wait: ComponentEmojiResolvable;
  cancel: ComponentEmojiResolvable;
  lock: ComponentEmojiResolvable;
}

export const DEFAULT_GUILD_UI_EMOJIS: GuildUiEmojis = {
  quick: "⚡",
  ok: "✅",
  wait: "🕒",
  cancel: "✖️",
  lock: "🔒",
};

/**
 * サーバーに登録されているカスタム絵文字／アニメーション絵文字を名前マッチでボタンアイコンへ自動解決する。
 * 未登録の場合は標準 Unicode 絵文字へフォールバックする。
 */
export function resolveGuildUiEmojis(
  guild?: Pick<Guild, "emojis"> | null,
): GuildUiEmojis {
  const cache = guild?.emojis?.cache;
  if (!cache || cache.size === 0) return { ...DEFAULT_GUILD_UI_EMOJIS };

  const list = [...cache.values()];
  const pick = (patterns: RegExp[]): ComponentEmojiResolvable | null => {
    for (const re of patterns) {
      const found = list.find((e) => e.name && re.test(e.name));
      if (found) {
        return {
          id: found.id,
          name: found.name ?? undefined,
          animated: Boolean(found.animated),
        };
      }
    }
    return null;
  };

  return {
    quick:
      pick([/^(join|go|ready|fire|party|apex|game)/i]) ??
      DEFAULT_GUILD_UI_EMOJIS.quick,
    ok: pick([/^(ok|yes|check|join|good|nice)/i]) ?? DEFAULT_GUILD_UI_EMOJIS.ok,
    wait:
      pick([/^(wait|clock|time|think|hold)/i]) ?? DEFAULT_GUILD_UI_EMOJIS.wait,
    cancel:
      pick([/^(no|cancel|leave|cross|ng|bye)/i]) ??
      DEFAULT_GUILD_UI_EMOJIS.cancel,
    lock: pick([/^(lock|close|stop|end)/i]) ?? DEFAULT_GUILD_UI_EMOJIS.lock,
  };
}
