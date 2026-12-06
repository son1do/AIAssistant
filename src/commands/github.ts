import crypto from "node:crypto";
import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  GITHUB_MODE_LABELS,
  fetchLatestGitHubItem,
  parseGitHubRepoInput,
  runGitHubWatchPollCycle,
  verifyGitHubRepo,
} from "../discord/githubWatch.js";
import {
  getChannelGitHubWatches,
  removeGitHubWatch,
  saveGitHubWatch,
  type GitHubWatchEntry,
  type GitHubWatchMode,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const MAX_GITHUB_WATCH_PER_CHANNEL = 15;

export function buildGitHubWatchChoices(
  focusedValue: string,
  entries: GitHubWatchEntry[],
): ApplicationCommandOptionChoiceData<string>[] {
  const query = focusedValue.trim().toLowerCase();
  return entries
    .filter(
      (e) =>
        !query ||
        e.id.toLowerCase().includes(query) ||
        e.repo.toLowerCase().includes(query),
    )
    .slice(0, 25)
    .map((e) => {
      const tag = e.mode === "releases" ? "🏷️" : "🔀";
      const label = `${tag} ${e.repo} (${e.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: e.id,
      };
    });
}

export const githubCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("github")
    .setDescription(
      "GitHub リポジトリの最新リリース・新着 PR を自動通知します（Webhook 不要）",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("監視する GitHub リポジトリを登録します")
        .addStringOption((option) =>
          option
            .setName("repo")
            .setDescription("リポジトリ（例: discordjs/discord.js または GitHub URL）")
            .setMaxLength(150)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("mode")
            .setDescription("監視種別（省略時は最新リリース）")
            .addChoices(
              { name: "🏷️ 最新リリース（デフォルト）", value: "releases" },
              { name: "🔀 新着 Pull Request", value: "prs" },
            )
            .setRequired(false),
        )
        .addRoleOption((option) =>
          option
            .setName("role")
            .setDescription("通知時にメンションするロール（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルで監視中の GitHub リポジトリ一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("監視中の GitHub リポジトリを解除します")
        .addStringOption((option) =>
          option
            .setName("id")
            .setDescription("解除する監視 ID（候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("check")
        .setDescription("このチャンネルの GitHub 監視対象を今すぐ手動チェックします"),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "id") {
      await interaction.respond([]);
      return;
    }
    const choices = buildGitHubWatchChoices(
      focused.value,
      getChannelGitHubWatches(interaction.channelId),
    );
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const existing = getChannelGitHubWatches(interaction.channelId);
      if (existing.length >= MAX_GITHUB_WATCH_PER_CHANNEL) {
        await interaction.reply({
          content: `1チャンネルに登録できる GitHub 監視は最大 ${MAX_GITHUB_WATCH_PER_CHANNEL} 件までです。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const rawRepo = interaction.options.getString("repo", true);
      const repo = parseGitHubRepoInput(rawRepo);
      if (!repo) {
        await interaction.reply({
          content:
            "リポジトリの形式が正しくありません。`owner/repo`（例: `discordjs/discord.js`）または GitHub URL を指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const mode =
        (interaction.options.getString("mode") as GitHubWatchMode | null) ??
        "releases";
      const role = interaction.options.getRole("role");

      const dup = existing.find(
        (g) => g.repo.toLowerCase() === repo.toLowerCase() && g.mode === mode,
      );
      if (dup) {
        await interaction.reply({
          content: `このチャンネルではすでに **${dup.repo}**（${GITHUB_MODE_LABELS[mode]}）を監視中です（ID: \`${dup.id}\`）。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await verifyGitHubRepo(repo);
        const latest = await fetchLatestGitHubItem(repo, mode);

        const entry: GitHubWatchEntry = {
          id: crypto.randomBytes(3).toString("hex"),
          channelId: interaction.channelId,
          repo,
          mode,
          lastItemId: latest?.id,
          mentionRoleId: role?.id,
          createdAt: Date.now(),
        };
        saveGitHubWatch(entry);

        await interaction.editReply(
          [
            `✅ GitHub 監視を登録しました！（ID: \`${entry.id}\`）`,
            `• **リポジトリ**: [${repo}](<https://github.com/${repo}>)`,
            `• **種別**: ${GITHUB_MODE_LABELS[mode]}`,
            `• **現在の最新**: ${latest ? `[${latest.title}](<${latest.url}>)` : "まだなし"}`,
            `• **通知ロール**: ${role ? `<@&${role.id}>` : "なし"}`,
            `• **チェック間隔**: 10 分おき（次回の更新から自動通知します）`,
          ].join("\n"),
        );
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : "GitHub リポジトリの確認に失敗しました。";
        await interaction.editReply(`❌ 登録失敗: ${msg}`);
      }
      return;
    }

    if (sub === "list") {
      const list = getChannelGitHubWatches(interaction.channelId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "このチャンネルに登録されている GitHub 監視はありません（`/github add` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.map((g) => {
        const roleTag = g.mentionRoleId ? ` / 通知:<@&${g.mentionRoleId}>` : "";
        return `• \`${g.id}\` **[${g.repo}](<https://github.com/${g.repo}>)** — ${GITHUB_MODE_LABELS[g.mode]}${roleTag}`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x2da44e)
        .setTitle(`🐙 監視中の GitHub リポジトリ（${list.length}件）`)
        .setDescription(lines.join("\n").slice(0, 3900))
        .setFooter({ text: "10分おきに自動チェック｜解除は /github remove" });

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const target = getChannelGitHubWatches(interaction.channelId).find(
        (g) => g.id === id,
      );
      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` の GitHub 監視が見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      removeGitHubWatch(target.id);
      await interaction.reply({
        content: `🗑️ **${target.repo}**（ID: \`${target.id}\`）の GitHub 監視を解除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "check"
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await runGitHubWatchPollCycle(
      interaction.client,
      interaction.channelId,
    );
    await interaction.editReply(
      `🔍 手動チェック完了: **${res.checked}件** 確認 / **${res.notified}件** 通知${res.errors > 0 ? ` / エラー ${res.errors}件` : ""}`,
    );
  },
};
