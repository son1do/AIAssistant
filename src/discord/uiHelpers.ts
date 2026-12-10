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
 * カスタム絵文字の自動上書きは行わず、常に空オブジェクトを返す（標準 Unicode 絵文字を維持）。
 */
export function resolveGuildCustomEmojiOverrides(
  _guild?: Pick<Guild, "emojis"> | null,
): GuildCustomEmojiOverrides {
  return {};
}

/**
 * ボタン UI に使用する標準 Unicode 絵文字セットを返す（サーバーカスタム絵文字は使用しない）。
 */
export function resolveGuildUiEmojis(
  _guild?: Pick<Guild, "emojis"> | null,
): GuildUiEmojis {
  return { ...DEFAULT_GUILD_UI_EMOJIS };
}
