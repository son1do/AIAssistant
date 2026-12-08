import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  type ButtonInteraction,
} from "discord.js";
import { askGeminiStream, runMessageActionStream } from "../gemini.js";
import { splitMessage } from "../utils.js";
import { createStreamUpdater, formatErrorMessage } from "./stream.js";

export type ReplyActionType = "regen" | "sum" | "trans" | "del";

export interface ReplyActionContext {
  userId: string;
  channelId: string;
  prompt: string;
  createdAt: number;
}

const CONTEXT_TTL_MS = 6 * 60 * 60 * 1000; // 6時間
const MAX_CONTEXT_ENTRIES = 200;
const replyContextStore = new Map<string, ReplyActionContext>();

export function registerReplyActionContext(
  messageId: string,
  context: Omit<ReplyActionContext, "createdAt">,
  now = Date.now(),
): void {
  pruneExpiredReplyContexts(now);
  replyContextStore.set(messageId, { ...context, createdAt: now });

  while (replyContextStore.size > MAX_CONTEXT_ENTRIES) {
    const oldestKey = replyContextStore.keys().next().value;
    if (!oldestKey) break;
    replyContextStore.delete(oldestKey);
  }
}

export function getReplyActionContext(
  messageId: string,
  now = Date.now(),
): ReplyActionContext | undefined {
  const ctx = replyContextStore.get(messageId);
  if (!ctx) return undefined;
  if (now - ctx.createdAt > CONTEXT_TTL_MS) {
    replyContextStore.delete(messageId);
    return undefined;
  }
  return ctx;
}

export function pruneExpiredReplyContexts(now = Date.now()): number {
  let removed = 0;
  for (const [id, ctx] of replyContextStore) {
    if (now - ctx.createdAt > CONTEXT_TTL_MS) {
      replyContextStore.delete(id);
      removed++;
    }
  }
  return removed;
}

export function clearReplyActionContextsForTest(): void {
  replyContextStore.clear();
}

export function buildReplyActionComponents(
  ownerUserId: string,
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`replyact_regen_${ownerUserId}`)
      .setLabel("再生成")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`replyact_sum_${ownerUserId}`)
      .setLabel("要約")
      .setEmoji("✂️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`replyact_trans_${ownerUserId}`)
      .setLabel("翻訳")
      .setEmoji("🌐")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`replyact_del_${ownerUserId}`)
      .setLabel("削除")
      .setEmoji("🗑️")
      .setStyle(ButtonStyle.Danger),
  );
  return [row];
}

export function parseReplyActionCustomId(
  customId: string,
): { action: ReplyActionType; ownerUserId: string } | null {
  const match = /^replyact_(regen|sum|trans|del)_(\d{15,22})$/.exec(customId);
  if (!match) return null;
  return {
    action: match[1] as ReplyActionType,
    ownerUserId: match[2],
  };
}

export async function handleReplyActionButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  const parsed = parseReplyActionCustomId(interaction.customId);
  if (!parsed) return false;

  const { action, ownerUserId } = parsed;

  if (action === "del") {
    const isOwner = interaction.user.id === ownerUserId;
    const isAdmin = Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages),
    );
    if (!isOwner && !isAdmin) {
      await interaction.reply({
        content: "この返信は質問した本人（またはメッセージ管理権限者）のみ削除できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    replyContextStore.delete(interaction.message.id);
    try {
      await interaction.message.delete();
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: "🗑️ 返信を削除しました。",
          flags: MessageFlags.Ephemeral,
        });
      }
    } catch {
      await interaction.reply({
        content: "返信の削除に失敗しました（すでに削除済みの可能性があります）。",
        flags: MessageFlags.Ephemeral,
      });
    }
    return true;
  }

  if (action === "sum" || action === "trans") {
    const sourceText = interaction.message.content?.trim();
    if (!sourceText) {
      await interaction.reply({
        content: "このメッセージには処理できるテキストが含まれていません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const geminiAction = action === "sum" ? "summarize" : "translate_auto";
      const header = action === "sum" ? "✂️ **要約**" : "🌐 **翻訳**";
      const result = await runMessageActionStream(
        interaction.channelId,
        geminiAction,
        sourceText,
        (text) => updater.push(text),
      );
      await updater.stop();

      const chunks = splitMessage(`${header}\n\n${result}`);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp({ content: chunk, flags: MessageFlags.Ephemeral });
      }
    } catch (error) {
      await updater.stop();
      console.error(`Gemini API error (replyAction:${action}):`, error);
      await interaction.editReply(formatErrorMessage(error));
    }
    return true;
  }

  // action === "regen"
  if (interaction.user.id !== ownerUserId) {
    await interaction.reply({
      content: "回答の再生成は質問した本人のみ実行できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const ctx = getReplyActionContext(interaction.message.id);
  if (!ctx || !ctx.prompt) {
    await interaction.reply({
      content:
        "再起動または有効期限切れ（6時間）のため再生成できません。もう一度質問してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.deferUpdate();
  const components = buildReplyActionComponents(ownerUserId);
  const updater = createStreamUpdater((content) =>
    interaction.editReply({ content, components }),
  );

  try {
    const answer = await askGeminiStream(
      ctx.channelId,
      ctx.prompt,
      [],
      (text) => updater.push(text),
    );
    await updater.stop();

    const chunks = splitMessage(answer);
    await interaction.editReply({
      content: chunks[0],
      components: chunks.length === 1 ? components : [],
    });
    for (let i = 1; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      const sent = await interaction.followUp({
        content: chunks[i],
        components: isLast ? components : [],
      });
      if (isLast) {
        registerReplyActionContext(sent.id, {
          userId: ctx.userId,
          channelId: ctx.channelId,
          prompt: ctx.prompt,
        });
      }
    }
  } catch (error) {
    await updater.stop();
    console.error("Gemini API error (replyAction:regen):", error);
    await interaction.followUp({
      content: formatErrorMessage(error),
      flags: MessageFlags.Ephemeral,
    });
  }
  return true;
}
