import crypto from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ContainerBuilder,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import { generateWithRetry } from "../gemini/core.js";
import { addChannelMemory, getChannelModel } from "../state.js";

export const MEMSUG_BUTTON_PREFIX = "memsug:";

export interface PendingMemorySuggestionItem {
  text: string;
  saved: boolean;
  dismissed: boolean;
}

export interface PendingMemorySuggestion {
  id: string;
  channelId: string;
  items: PendingMemorySuggestionItem[];
  createdAt: number;
}

const pendingSuggestions = new Map<string, PendingMemorySuggestion>();

export function parseMemorySuggestionCandidates(raw: string): string[] {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .filter((x): x is string => typeof x === "string")
        .map((s) => s.trim().slice(0, 240))
        .filter((s) => s.length >= 4)
        .slice(0, 5);
    }
  } catch {
    // 箇条書きフォールバック
  }
  return cleaned
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((s) => s.length >= 6 && !s.startsWith("{") && !s.startsWith("["))
    .slice(0, 5);
}

export async function extractMemoryCandidatesFromConversation(
  channelId: string,
  transcriptLines: string[],
): Promise<string[]> {
  if (transcriptLines.length === 0) return [];
  const prompt = [
    "以下は Discord チャンネルの直近の会話ログです。",
    "今後の会話で Bot やメンバーが覚えておくべき「大事な決定事項・予定・ルール変更・前提情報」があれば、最大 5 件まで簡潔な 1 文ずつ抽出してください。",
    "雑談のみで見つからない場合は空配列 `[]` を返してください。",
    '出力は必ず JSON の文字列配列のみ（例: ["毎週金曜21時は定例会を行う", "次期リリースはTypeScript 5.8で統一する"]）にしてください。',
    "",
    transcriptLines.join("\n").slice(0, 6000),
  ].join("\n");

  const { text } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      model: getChannelModel(channelId),
      label: "Memory Suggest",
      systemInstruction:
        "会話ログから記憶しておくべき重要事項だけを厳密な JSON 配列で抽出してください。",
    },
  );
  return parseMemorySuggestionCandidates(text || "[]");
}

export function registerPendingMemorySuggestion(
  channelId: string,
  candidates: string[],
): PendingMemorySuggestion {
  const id = crypto.randomBytes(4).toString("hex");
  const entry: PendingMemorySuggestion = {
    id,
    channelId,
    items: candidates.slice(0, 5).map((text) => ({
      text,
      saved: false,
      dismissed: false,
    })),
    createdAt: Date.now(),
  };
  pendingSuggestions.set(id, entry);
  // 古いキャッシュを整理
  if (pendingSuggestions.size > 50) {
    const oldest = [...pendingSuggestions.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, pendingSuggestions.size - 50);
    for (const o of oldest) pendingSuggestions.delete(o.id);
  }
  return entry;
}

export function buildMemorySuggestionV2Payload(entry: PendingMemorySuggestion) {
  const lines = entry.items.map((item, idx) => {
    const status = item.saved
      ? "✅ **保存済み**"
      : item.dismissed
        ? "⏭️ *スキップ*"
        : "📝 候補";
    return `${idx + 1}. ${status}: ${item.text}`;
  });

  const saveRow =
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      ...entry.items.map((item, idx) =>
        new ButtonBuilder()
          .setCustomId(`${MEMSUG_BUTTON_PREFIX}save:${entry.id}:${idx}`)
          .setLabel(item.saved ? `#${idx + 1} 保存済` : `#${idx + 1} を保存`)
          .setEmoji(item.saved ? "✅" : "💾")
          .setStyle(item.saved ? ButtonStyle.Secondary : ButtonStyle.Success)
          .setDisabled(item.saved || item.dismissed),
      ),
    );

  const container = new ContainerBuilder()
    .setAccentColor(0x5865f2)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### 🧠 AI 記憶メモ提案（${entry.items.length}件）\n会話から覚えておくべき重要事項を抽出しました。ボタンを押すと即座に \`/memory\` へ保存されます。`,
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(lines.join("\n")),
    )
    .addActionRowComponents(saveRow);

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export async function handleMemorySuggestButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(MEMSUG_BUTTON_PREFIX)) return false;
  const parts = interaction.customId
    .slice(MEMSUG_BUTTON_PREFIX.length)
    .split(":");
  const action = parts[0];
  const sugId = parts[1];
  const idx = Number(parts[2]);

  const entry = pendingSuggestions.get(sugId);
  if (!entry || !Number.isInteger(idx) || !entry.items[idx]) {
    await interaction.reply({
      content: "⚠️ この記憶メモ提案は期限切れです。もう一度 `/memory suggest` を実行してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "save") {
    const target = entry.items[idx];
    if (!target.saved) {
      addChannelMemory(entry.channelId, {
        id: crypto.randomBytes(3).toString("hex"),
        text: target.text,
        addedBy: interaction.user.displayName || interaction.user.username,
        createdAt: Date.now(),
      });
      target.saved = true;
    }
    const updated = buildMemorySuggestionV2Payload(entry);
    await interaction.update({
      flags: updated.flags,
      components: updated.components,
    });
    await interaction.followUp({
      content: `💾 記憶メモに保存しました: **${target.text}**`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  return false;
}

export function listPendingMemorySuggestions(options?: {
  channelId?: string;
  includeResolved?: boolean;
}): PendingMemorySuggestion[] {
  const channelId = options?.channelId?.trim() || "";
  const includeResolved = options?.includeResolved !== false;
  return [...pendingSuggestions.values()]
    .filter((entry) => {
      if (channelId && entry.channelId !== channelId) return false;
      if (
        !includeResolved &&
        !entry.items.some((item) => !item.saved && !item.dismissed)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((entry) => ({
      ...entry,
      items: entry.items.map((item) => ({ ...item })),
    }));
}

export function approvePendingMemorySuggestionItem(
  sugId: string,
  idx: number,
  options?: { addedBy?: string; editedText?: string },
): {
  ok: boolean;
  alreadyResolved?: boolean;
  memoryId?: string;
  text?: string;
  channelId?: string;
} {
  const entry = pendingSuggestions.get(sugId);
  if (!entry || !Number.isInteger(idx) || !entry.items[idx]) {
    return { ok: false };
  }
  const target = entry.items[idx];
  if (target.saved || target.dismissed) {
    return {
      ok: true,
      alreadyResolved: true,
      text: target.text,
      channelId: entry.channelId,
    };
  }
  const finalText = (options?.editedText?.trim() || target.text).slice(0, 240);
  if (!finalText) {
    return { ok: false };
  }
  const memoryId = crypto.randomBytes(3).toString("hex");
  addChannelMemory(entry.channelId, {
    id: memoryId,
    text: finalText,
    addedBy: options?.addedBy?.trim() || "Dashboard",
    createdAt: Date.now(),
  });
  target.text = finalText;
  target.saved = true;
  target.dismissed = false;
  return {
    ok: true,
    memoryId,
    text: finalText,
    channelId: entry.channelId,
  };
}

export function dismissPendingMemorySuggestionItem(
  sugId: string,
  idx: number,
): { ok: boolean; alreadyResolved?: boolean; channelId?: string } {
  const entry = pendingSuggestions.get(sugId);
  if (!entry || !Number.isInteger(idx) || !entry.items[idx]) {
    return { ok: false };
  }
  const target = entry.items[idx];
  if (target.saved || target.dismissed) {
    return { ok: true, alreadyResolved: true, channelId: entry.channelId };
  }
  target.dismissed = true;
  return { ok: true, channelId: entry.channelId };
}

export function resolveAllPendingMemorySuggestionItems(
  sugId: string,
  action: "approve" | "dismiss",
  addedBy = "Dashboard",
): { ok: boolean; count: number; channelId?: string } {
  const entry = pendingSuggestions.get(sugId);
  if (!entry) return { ok: false, count: 0 };
  let count = 0;
  for (const item of entry.items) {
    if (item.saved || item.dismissed) continue;
    if (action === "approve") {
      addChannelMemory(entry.channelId, {
        id: crypto.randomBytes(3).toString("hex"),
        text: item.text,
        addedBy,
        createdAt: Date.now(),
      });
      item.saved = true;
      item.dismissed = false;
    } else {
      item.dismissed = true;
    }
    count++;
  }
  return { ok: true, count, channelId: entry.channelId };
}

export function resetPendingMemorySuggestionsForTests(): void {
  pendingSuggestions.clear();
}
