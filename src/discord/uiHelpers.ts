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

export interface CustomEmojiObject {
  id: string;
  name?: string;
  animated: boolean;
}

export interface GuildCustomEmojiOverrides {
  quick?: CustomEmojiObject;
  ok?: CustomEmojiObject;
  wait?: CustomEmojiObject;
  cancel?: CustomEmojiObject;
  lock?: CustomEmojiObject;
}

/**
 * サーバーに実際に登録されているカスタム絵文字だけを返す（未登録カテゴリは undefined）。
 */
export function resolveGuildCustomEmojiOverrides(
  guild?: Pick<Guild, "emojis"> | null,
): GuildCustomEmojiOverrides {
  const cache = guild?.emojis?.cache;
  if (!cache || cache.size === 0) return {};

  const list = [...cache.values()];
  const pick = (patterns: RegExp[]): CustomEmojiObject | undefined => {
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
    return undefined;
  };

  return {
    quick: pick([/^(join|go|ready|fire|party|apex|game)/i]),
    ok: pick([/^(ok|yes|check|good|nice)/i]),
    wait: pick([/^(wait|clock|time|think|hold)/i]),
    cancel: pick([/^(no|cancel|leave|cross|ng|bye)/i]),
    lock: pick([/^(lock|close|stop|end)/i]),
  };
}

/**
 * サーバーに登録されているカスタム絵文字／アニメーション絵文字を名前マッチでボタンアイコンへ自動解決する。
 * 未登録の場合は標準 Unicode 絵文字へフォールバックする。
 */
export function resolveGuildUiEmojis(
  guild?: Pick<Guild, "emojis"> | null,
): GuildUiEmojis {
  const custom = resolveGuildCustomEmojiOverrides(guild);
  return {
    quick: custom.quick ?? DEFAULT_GUILD_UI_EMOJIS.quick,
    ok: custom.ok ?? DEFAULT_GUILD_UI_EMOJIS.ok,
    wait: custom.wait ?? DEFAULT_GUILD_UI_EMOJIS.wait,
    cancel: custom.cancel ?? DEFAULT_GUILD_UI_EMOJIS.cancel,
    lock: custom.lock ?? DEFAULT_GUILD_UI_EMOJIS.lock,
  };
}
