import crypto from "node:crypto";
import {
  MessageFlags,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildMemorySuggestionV2Payload,
  extractMemoryCandidatesFromConversation,
  registerPendingMemorySuggestion,
} from "../discord/memorySuggest.js";
import {
  addChannelMemory,
  clearChannelMemories,
  getChannelMemories,
  removeChannelMemory,
  type MemoryEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const MAX_MEMORIES_PER_CHANNEL = 30;

export function buildMemoryChoices(
  focusedValue: string,
  memories: MemoryEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const query = focusedValue.trim().toLowerCase();
  return memories
    .filter(
      (m) =>
        !query ||
        m.id.toLowerCase().includes(query) ||
        m.text.toLowerCase().includes(query),
    )
    .slice(0, 25)
    .map((m) => {
      const cleanText = m.text.replace(/\s+/g, " ");
      const label = `[${m.id}] ${cleanText}`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: m.id,
      };
    });
}

export const memoryCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("memory")
    .setDescription(
      "このチャンネルでBotが覚えておく前提知識・共通メモを管理します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("新しいメモ・前提知識を登録します")
        .addStringOption((option) =>
          option
            .setName("text")
            .setDescription(
              "覚えさせたい内容（例: 毎週金曜21時はゲーム会 / このプロジェクトはTypeScript）",
            )
            .setMaxLength(300)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルに登録中のメモ一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("指定したIDのメモを削除します")
        .addStringOption((option) =>
          option
            .setName("id")
            .setDescription("/memory list で確認できるメモID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("suggest")
        .setDescription(
          "直近の会話から大事な決定事項・予定・ルール変更を AI が抽出し、ボタン1つで保存提案します",
        )
        .addIntegerOption((opt) =>
          opt
            .setName("count")
            .setDescription("分析する直近メッセージ数（10〜50・省略時 30）")
            .setMinValue(10)
            .setMaxValue(50)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("clear")
        .setDescription("このチャンネルのメモをすべて削除します"),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "id") {
      await interaction.respond([]);
      return;
    }
    const choices = buildMemoryChoices(
      focused.value,
      getChannelMemories(interaction.channelId),
    );
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const existing = getChannelMemories(interaction.channelId);
      if (existing.length >= MAX_MEMORIES_PER_CHANNEL) {
        await interaction.reply({
          content: `1チャンネルに登録できるメモは最大 ${MAX_MEMORIES_PER_CHANNEL} 件までです。不要なものを \`/memory remove\` で削除してください。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const text = interaction.options.getString("text", true).trim();
      const id = crypto.randomBytes(3).toString("hex");
      addChannelMemory(interaction.channelId, {
        id,
        text,
        addedBy: interaction.user.displayName || interaction.user.username,
        createdAt: Date.now(),
      });

      await interaction.reply(
        `🧠 このチャンネルのメモを記憶しました！（ID: \`${id}\`）\n> ${text}`,
      );
      return;
    }

    if (sub === "list") {
      const list = getChannelMemories(interaction.channelId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "このチャンネルに登録されているメモはありません（`/memory add` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.map((m) => `• \`${m.id}\` — ${m.text}`);
      await interaction.reply({
        content: `🧠 **このチャンネルの記憶メモ（${list.length}件）**\n${lines.join("\n")}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const removed = removeChannelMemory(interaction.channelId, id);
      if (!removed) {
        await interaction.reply({
          content: `ID \`${id}\` のメモが見つかりませんでした（\`/memory list\` で確認できます）。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.reply({
        content: `🗑️ メモ \`${removed.id}\`（「${removed.text}」）を削除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "suggest") {
      const ch = interaction.channel;
      if (!ch || !ch.isTextBased() || !("messages" in ch)) {
        await interaction.reply({
          content: "⚠️ このチャンネルのメッセージ履歴を取得できません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const limit = interaction.options.getInteger("count") ?? 30;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const fetched = await ch.messages.fetch({ limit }).catch(() => null);
      if (!fetched || fetched.size === 0) {
        await interaction.editReply("📭 分析できるメッセージが見つかりませんでした。");
        return;
      }
      const lines = [...fetched.values()]
        .reverse()
        .filter((m) => !m.author.bot && m.content.trim().length > 0)
        .map((m) => `${m.member?.displayName || m.author.username}: ${m.content.trim().slice(0, 200)}`);
      const candidates = await extractMemoryCandidatesFromConversation(
        interaction.channelId,
        lines,
      );
      if (candidates.length === 0) {
        await interaction.editReply(
          "📭 直近の会話から記憶メモとして保存すべき決定事項・予定は見つかりませんでした。",
        );
        return;
      }
      const entry = registerPendingMemorySuggestion(
        interaction.channelId,
        candidates,
      );
      const payload = buildMemorySuggestionV2Payload(entry);
      await interaction.editReply({
        flags: payload.flags,
        components: payload.components,
      });
      return;
    }

    if (sub === "clear") {
      const count = clearChannelMemories(interaction.channelId);
      await interaction.reply({
        content:
          count > 0
            ? `🗑️ このチャンネルのメモをすべて削除しました（${count}件）。`
            : "削除するメモはありませんでした。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
