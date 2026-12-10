import {
  type APIActionRowComponent,
  type APIButtonComponent,
  type APIComponentInMessageActionRow,
  type APIContainerComponent,
  type APIEmbed,
  type APIMessageTopLevelComponent,
  ButtonStyle,
  ComponentType,
  type Guild,
  MessageFlags,
  SeparatorSpacingSize,
} from "discord.js";
import {
  type CustomEmojiObject,
  type GuildCustomEmojiOverrides,
  resolveGuildCustomEmojiOverrides,
} from "./uiHelpers.js";

const ATTACHED_V2_SYMBOL = Symbol("componentsV2AutoUpgradeAttached");
const DEFAULT_ACCENT_COLOR = 0x5865f2;
const MAX_V2_COMPONENTS = 40;
const MAX_V2_TEXT_LENGTH = 3900;

interface InteractionLike {
  [ATTACHED_V2_SYMBOL]?: boolean;
  guild?: Pick<Guild, "emojis"> | null;
  message?: {
    flags?: { has?: (bit: number) => boolean } | number | bigint;
  } | null;
  reply?: (...args: unknown[]) => Promise<unknown>;
  deferReply?: (...args: unknown[]) => Promise<unknown>;
  editReply?: (...args: unknown[]) => Promise<unknown>;
  followUp?: (...args: unknown[]) => Promise<unknown>;
  update?: (...args: unknown[]) => Promise<unknown>;
}

interface PayloadRecord extends Record<string, unknown> {
  content?: string | null;
  embeds?: unknown[];
  components?: unknown[];
  flags?: unknown;
  ephemeral?: boolean;
  poll?: unknown;
}

export function hasComponentsV2Flag(flags: unknown): boolean {
  if (typeof flags === "number") {
    return (flags & MessageFlags.IsComponentsV2) !== 0;
  }
  if (typeof flags === "bigint") {
    return (flags & BigInt(MessageFlags.IsComponentsV2)) !== 0n;
  }
  if (Array.isArray(flags)) {
    return flags.some(
      (f) =>
        f === MessageFlags.IsComponentsV2 ||
        f === "IsComponentsV2" ||
        (typeof f === "number" && (f & MessageFlags.IsComponentsV2) !== 0),
    );
  }
  if (flags && typeof flags === "object" && "has" in flags) {
    try {
      const bitfield = flags as { has: (bit: number) => boolean };
      return bitfield.has(MessageFlags.IsComponentsV2);
    } catch {
      return false;
    }
  }
  return false;
}

function mergeV2Flags(flags: unknown, ephemeral?: boolean): number {
  let merged = MessageFlags.IsComponentsV2;
  if (ephemeral === true) {
    merged |= MessageFlags.Ephemeral;
  }
  if (typeof flags === "number") {
    merged |= flags;
  } else if (typeof flags === "bigint") {
    merged |= Number(flags);
  } else if (Array.isArray(flags)) {
    for (const f of flags) {
      if (typeof f === "number") {
        merged |= f;
      } else if (f === "Ephemeral") {
        merged |= MessageFlags.Ephemeral;
      } else if (f === "SuppressNotifications") {
        merged |= MessageFlags.SuppressNotifications;
      }
    }
  } else if (flags && typeof flags === "object" && "bitfield" in flags) {
    const bf = (flags as { bitfield: unknown }).bitfield;
    if (typeof bf === "number") merged |= bf;
    else if (typeof bf === "bigint") merged |= Number(bf);
  }
  return merged;
}

function isValidMediaUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.trim().length === 0) return false;
  return (
    url.startsWith("https://") ||
    url.startsWith("http://") ||
    url.startsWith("attachment://")
  );
}

function toJsonObject<T>(item: unknown): T | null {
  if (!item || typeof item !== "object") return null;
  if (
    "toJSON" in item &&
    typeof (item as { toJSON: unknown }).toJSON === "function"
  ) {
    return (item as { toJSON: () => T }).toJSON();
  }
  return item as T;
}

function matchCustomEmojiForButton(
  button: APIButtonComponent,
  custom: GuildCustomEmojiOverrides,
): CustomEmojiObject | undefined {
  if (button.style === ButtonStyle.Premium) return undefined;
  // すでにカスタム絵文字（id 付き）が設定されている場合は変更しない
  if (button.emoji?.id) return undefined;

  const emojiName = button.emoji?.name ?? "";
  const label =
    "label" in button && typeof button.label === "string" ? button.label : "";

  if (
    custom.lock &&
    (["🔒", "🔐", "🛑", "🗑️"].includes(emojiName) ||
      /^(〆切|締切|終了|閉じる|クローズ|ロック|削除)/.test(label))
  ) {
    return custom.lock;
  }
  if (
    custom.cancel &&
    (["✖️", "❌", "✖", "🚪", "↩️"].includes(emojiName) ||
      /^(キャンセル|取消|退出|やめる|いいえ|不参加|辞退)/.test(label))
  ) {
    return custom.cancel;
  }
  if (
    custom.wait &&
    (["🕒", "⏳", "⏰", "🤔"].includes(emojiName) ||
      /^(補欠|待機|保留|未定|考え中)/.test(label))
  ) {
    return custom.wait;
  }
  if (
    custom.quick &&
    (["⚡", "🔥", "🎮", "🚀", "🎯"].includes(emojiName) ||
      ((button.style === ButtonStyle.Success ||
        button.style === ButtonStyle.Primary) &&
        /(今すぐ|参加|開始|スタート|応募|開く)/.test(label)))
  ) {
    return custom.quick;
  }
  if (
    custom.ok &&
    (["✅", "👍", "⭕", "🙆", "✔️"].includes(emojiName) ||
      /^(確定|同意|承認|OK|はい|完了|保存|決定)/.test(label))
  ) {
    return custom.ok;
  }
  return undefined;
}

function upgradeActionRowWithGuildEmojis(
  row: APIActionRowComponent<APIComponentInMessageActionRow>,
  custom: GuildCustomEmojiOverrides,
): APIActionRowComponent<APIComponentInMessageActionRow> {
  if (Object.keys(custom).length === 0) return row;
  if (row.type !== ComponentType.ActionRow || !Array.isArray(row.components)) {
    return row;
  }

  let changed = false;
  const nextComponents = row.components.map((comp) => {
    if (comp.type !== ComponentType.Button) return comp;
    const matched = matchCustomEmojiForButton(comp, custom);
    if (!matched) return comp;
    changed = true;
    return {
      ...comp,
      emoji: {
        id: matched.id,
        name: matched.name,
        animated: matched.animated,
      },
    };
  });

  return changed ? { ...row, components: nextComponents } : row;
}

function buildFieldChunks(fields: NonNullable<APIEmbed["fields"]>): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const field of fields) {
    const name = field.name?.trim();
    const value = field.value?.trim();
    if (!name && !value) continue;
    const block = name && value ? `**${name}**\n${value}` : name || value;
    if (!current) {
      current = block;
    } else if (current.length + 2 + block.length <= 1600) {
      current += `\n\n${block}`;
    } else {
      chunks.push(current);
      current = block;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function buildFooterText(embed: APIEmbed): string | null {
  const parts: string[] = [];
  if (embed.footer?.text?.trim()) {
    parts.push(embed.footer.text.trim());
  }
  if (embed.timestamp) {
    const ms = Date.parse(embed.timestamp);
    if (Number.isFinite(ms)) {
      parts.push(`<t:${Math.floor(ms / 1000)}:R>`);
    }
  }
  return parts.length > 0 ? `-# ${parts.join(" • ")}` : null;
}

function convertEmbedToContainer(
  embed: APIEmbed,
  actionRows: APIActionRowComponent<APIComponentInMessageActionRow>[],
): APIContainerComponent | null {
  const children: APIContainerComponent["components"] = [];

  const headerLines: string[] = [];
  if (embed.author?.name?.trim()) {
    const authorName = embed.author.name.trim();
    headerLines.push(
      isValidMediaUrl(embed.author.url)
        ? `-# [**${authorName}**](${embed.author.url})`
        : `-# **${authorName}**`,
    );
  }
  if (embed.title?.trim()) {
    const title = embed.title.trim();
    headerLines.push(
      isValidMediaUrl(embed.url)
        ? `### [${title}](${embed.url})`
        : `### ${title}`,
    );
  }
  const headerText = headerLines.join("\n");
  const descText = embed.description?.trim() ?? "";

  const hasThumbnail = isValidMediaUrl(embed.thumbnail?.url);
  if (hasThumbnail && (headerText || descText)) {
    const sectionTexts: { type: ComponentType.TextDisplay; content: string }[] =
      [];
    if (headerText) {
      sectionTexts.push({
        type: ComponentType.TextDisplay,
        content: headerText,
      });
    }
    if (descText) {
      sectionTexts.push({
        type: ComponentType.TextDisplay,
        content: descText,
      });
    }
    children.push({
      type: ComponentType.Section,
      components: sectionTexts,
      accessory: {
        type: ComponentType.Thumbnail,
        media: { url: embed.thumbnail!.url },
      },
    });
  } else {
    const topBlock = [headerText, descText].filter(Boolean).join("\n\n");
    if (topBlock) {
      children.push({
        type: ComponentType.TextDisplay,
        content: topBlock,
      });
    }
  }

  if (Array.isArray(embed.fields) && embed.fields.length > 0) {
    const fieldChunks = buildFieldChunks(embed.fields);
    if (fieldChunks.length > 0) {
      if (children.length > 0) {
        children.push({
          type: ComponentType.Separator,
          divider: true,
          spacing: SeparatorSpacingSize.Small,
        });
      }
      for (const chunk of fieldChunks) {
        children.push({
          type: ComponentType.TextDisplay,
          content: chunk,
        });
      }
    }
  }

  if (isValidMediaUrl(embed.image?.url)) {
    children.push({
      type: ComponentType.MediaGallery,
      items: [{ media: { url: embed.image.url } }],
    });
  }

  if (actionRows.length > 0) {
    if (children.length > 0) {
      children.push({
        type: ComponentType.Separator,
        divider: true,
        spacing: SeparatorSpacingSize.Small,
      });
    }
    for (const row of actionRows) {
      children.push(row);
    }
  }

  const footerText = buildFooterText(embed);
  if (footerText) {
    children.push({
      type: ComponentType.TextDisplay,
      content: footerText,
    });
  }

  if (children.length === 0) return null;

  return {
    type: ComponentType.Container,
    accent_color:
      typeof embed.color === "number" ? embed.color : DEFAULT_ACCENT_COLOR,
    components: children,
  };
}

function measureV2Components(components: unknown[]): {
  count: number;
  textLength: number;
} {
  let count = 0;
  let textLength = 0;

  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if (typeof obj.type === "number") {
      count += 1;
      if (
        obj.type === ComponentType.TextDisplay &&
        typeof obj.content === "string"
      ) {
        textLength += obj.content.length;
      }
    }
    if (Array.isArray(obj.components)) {
      for (const child of obj.components) walk(child);
    }
    if (obj.accessory && typeof obj.accessory === "object") {
      walk(obj.accessory);
    }
    if (Array.isArray(obj.items)) {
      count += obj.items.length;
    }
  };

  for (const comp of components) walk(comp);
  return { count, textLength };
}

/**
 * 従来の Embed + ActionRow ペイロードを Components V2 コンテナ形式へ自動変換する。
 * すでに V2 の場合、Embed がない場合、または上限を超える場合は安全に元のペイロードを返す。
 */
export function upgradePayloadToV2(
  payload: unknown,
  guild?: Pick<Guild, "emojis"> | null,
  options?: { forceV2FromPlainText?: boolean },
): { payload: unknown; upgraded: boolean } {
  try {
    if (typeof payload === "string") {
      if (!options?.forceV2FromPlainText) {
        return { payload, upgraded: false };
      }
      const trimmed = payload.trim();
      if (!trimmed || trimmed.length > MAX_V2_TEXT_LENGTH) {
        return { payload, upgraded: false };
      }
      return {
        payload: {
          flags: MessageFlags.IsComponentsV2,
          components: [
            {
              type: ComponentType.TextDisplay,
              content: trimmed,
            },
          ],
        },
        upgraded: true,
      };
    }

    if (!payload || typeof payload !== "object") {
      return { payload, upgraded: false };
    }

    const record = payload as PayloadRecord;
    if (hasComponentsV2Flag(record.flags)) {
      return { payload, upgraded: true };
    }
    if (record.poll !== undefined) {
      return { payload, upgraded: false };
    }

    const rawEmbeds = Array.isArray(record.embeds) ? record.embeds : [];
    const customEmojis = resolveGuildCustomEmojiOverrides(guild);
    const rawRows = Array.isArray(record.components) ? record.components : [];
    const normalizedRows: APIActionRowComponent<APIComponentInMessageActionRow>[] =
      [];

    for (const r of rawRows) {
      const json =
        toJsonObject<APIActionRowComponent<APIComponentInMessageActionRow>>(r);
      if (!json || json.type !== ComponentType.ActionRow) {
        // すでに非 ActionRow コンポーネントが混在している場合は安全のため変換しない
        return { payload, upgraded: false };
      }
      normalizedRows.push(upgradeActionRowWithGuildEmojis(json, customEmojis));
    }

    // すでに V2 化されたメッセージに対して content のみの更新が来た場合
    if (rawEmbeds.length === 0) {
      if (!options?.forceV2FromPlainText) {
        return { payload, upgraded: false };
      }
      const contentText =
        typeof record.content === "string" ? record.content.trim() : "";
      const topComponents: APIMessageTopLevelComponent[] = [];
      if (contentText) {
        topComponents.push({
          type: ComponentType.TextDisplay,
          content: contentText,
        });
      }
      for (const row of normalizedRows) {
        topComponents.push(row);
      }
      if (topComponents.length === 0) {
        return { payload, upgraded: false };
      }
      const metrics = measureV2Components(topComponents);
      if (
        metrics.count > MAX_V2_COMPONENTS ||
        metrics.textLength > MAX_V2_TEXT_LENGTH
      ) {
        return { payload, upgraded: false };
      }

      const next: PayloadRecord = { ...record };
      delete next.content;
      delete next.embeds;
      delete next.ephemeral;
      next.components = topComponents;
      next.flags = mergeV2Flags(record.flags, record.ephemeral);
      return { payload: next, upgraded: true };
    }

    const embeds: APIEmbed[] = [];
    for (const e of rawEmbeds) {
      const json = toJsonObject<APIEmbed>(e);
      if (json) embeds.push(json);
    }
    if (embeds.length === 0) {
      return { payload, upgraded: false };
    }

    const topComponents: APIMessageTopLevelComponent[] = [];
    const contentText =
      typeof record.content === "string" ? record.content.trim() : "";
    if (contentText) {
      topComponents.push({
        type: ComponentType.TextDisplay,
        content: contentText,
      });
    }

    for (let i = 0; i < embeds.length; i += 1) {
      const isLast = i === embeds.length - 1;
      const container = convertEmbedToContainer(
        embeds[i],
        isLast ? normalizedRows : [],
      );
      if (!container) {
        return { payload, upgraded: false };
      }
      topComponents.push(container);
    }

    const metrics = measureV2Components(topComponents);
    if (
      metrics.count > MAX_V2_COMPONENTS ||
      metrics.textLength > MAX_V2_TEXT_LENGTH
    ) {
      return { payload, upgraded: false };
    }

    const next: PayloadRecord = { ...record };
    delete next.content;
    delete next.embeds;
    delete next.ephemeral;
    next.components = topComponents;
    next.flags = mergeV2Flags(record.flags, record.ephemeral);
    return { payload: next, upgraded: true };
  } catch {
    return { payload, upgraded: false };
  }
}

/**
 * Repliable な Interaction に全コマンド共通の Components V2 自動アップグレードフックを取り付ける。
 * - reply / followUp / deferReply 後の初回 editReply の Embed 応答を自動で Components V2 コンテナ化
 * - サーバー登録済みカスタム絵文字を既存ボタンへ重複なしで自動反映
 * - すでに非 V2 として送信済みメッセージへの update / editReply は壊れないよう従来通り維持
 */
export function attachComponentsV2AutoUpgrade(interaction: unknown): void {
  if (!interaction || typeof interaction !== "object") return;
  const target = interaction as InteractionLike;
  if (target[ATTACHED_V2_SYMBOL]) return;
  target[ATTACHED_V2_SYMBOL] = true;

  let mainMessageSent = false;
  let mainMessageIsV2 = false;

  if (typeof target.deferReply === "function") {
    const origDeferReply = target.deferReply.bind(target);
    target.deferReply = async (...args: unknown[]) => {
      return origDeferReply(...args);
    };
  }

  if (typeof target.reply === "function") {
    const origReply = target.reply.bind(target);
    target.reply = async (...args: unknown[]) => {
      const converted = upgradePayloadToV2(args[0], target.guild);
      mainMessageSent = true;
      mainMessageIsV2 = converted.upgraded;
      const nextArgs = [...args];
      nextArgs[0] = converted.payload;
      return origReply(...nextArgs);
    };
  }

  if (typeof target.editReply === "function") {
    const origEditReply = target.editReply.bind(target);
    target.editReply = async (...args: unknown[]) => {
      // 初回表示（deferReply 後）またはすでに V2 化済みの応答のみ V2 変換する
      if (!mainMessageSent || mainMessageIsV2) {
        const converted = upgradePayloadToV2(args[0], target.guild, {
          forceV2FromPlainText: mainMessageIsV2,
        });
        mainMessageSent = true;
        mainMessageIsV2 = converted.upgraded;
        const nextArgs = [...args];
        nextArgs[0] = converted.payload;
        return origEditReply(...nextArgs);
      }
      return origEditReply(...args);
    };
  }

  if (typeof target.followUp === "function") {
    const origFollowUp = target.followUp.bind(target);
    target.followUp = async (...args: unknown[]) => {
      const converted = upgradePayloadToV2(args[0], target.guild);
      const nextArgs = [...args];
      nextArgs[0] = converted.payload;
      return origFollowUp(...nextArgs);
    };
  }

  if (typeof target.update === "function") {
    const origUpdate = target.update.bind(target);
    target.update = async (...args: unknown[]) => {
      // 既存メッセージが V2 の場合のみ V2 変換を維持（古い通常 Embed メッセージの更新エラーを防止）
      const sourceIsV2 = hasComponentsV2Flag(target.message?.flags);
      if (sourceIsV2) {
        const converted = upgradePayloadToV2(args[0], target.guild, {
          forceV2FromPlainText: true,
        });
        const nextArgs = [...args];
        nextArgs[0] = converted.payload;
        return origUpdate(...nextArgs);
      }
      return origUpdate(...args);
    };
  }
}
