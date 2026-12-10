import { randomBytes } from "node:crypto";
import {
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { matchesWatchKeywords, parseWatchKeywords } from "../discord/blueskyWatcher.js";
import {
  computeTextSha256,
  fetchWebPageNormalizedText,
  pollWebDiffWatches,
  validateMonitorWebUrl,
} from "../discord/webDiffWatcher.js";
import {
  getWebDiffWatchesByChannel,
  removeWebDiffWatch,
  upsertWebDiffWatch,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const webdiffCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("webdiff")
    .setDescription("指定 Web ページの更新・在庫復活・チケット販売開始などの差分を自動検知して通知します")
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("このチャンネルに Web ページ差分監視を追加します（10分おき自動チェック）")
        .addStringOption((opt) =>
          opt
            .setName("url")
            .setDescription("監視する Web ページの URL（https://...）")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("label")
            .setDescription("分かりやすい名前（例: ライブチケット公式・グッズ在庫）")
            .setMaxLength(80)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("keywords")
            .setDescription("出現検知するキーワード（カンマ区切り・省略時はページ変更全体）")
            .setRequired(false),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("検知時にメンションするロール（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルで監視中の Web ページ一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("登録済みの Web ページ差分監視を解除します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("監視 ID（/monitor webdiff list で確認）")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("check")
        .setDescription("このチャンネルの Web ページ差分監視を今すぐチェックします"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const rawUrl = interaction.options.getString("url", true);
      const validUrl = validateMonitorWebUrl(rawUrl);
      if (!validUrl) {
        await interaction.reply({
          content:
            "⚠️ 監視可能な公開 `http://` または `https://` URL を指定してください（ローカル／プライベート IP は指定不可）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const label = interaction.options.getString("label", true).trim();
      const keywords = parseWatchKeywords(
        interaction.options.getString("keywords"),
      );
      const role = interaction.options.getRole("role");

      await interaction.deferReply();
      try {
        const initialText = await fetchWebPageNormalizedText(validUrl.toString());
        const id = randomBytes(4).toString("hex");
        const matchedNow = matchesWatchKeywords(initialText, keywords);
        upsertWebDiffWatch({
          id,
          channelId: interaction.channelId,
          userId: interaction.user.id,
          url: validUrl.toString(),
          label,
          keywords,
          mentionRoleId: role?.id,
          lastHash: computeTextSha256(initialText),
          lastSnippet: initialText.slice(0, 4000),
          lastMatchedKeywords: matchedNow,
          lastCheckedAt: Date.now(),
          createdAt: Date.now(),
        });

        await interaction.editReply({
          content:
            `🔔 Web ページ差分監視を登録しました！（ID: \`${id}\` / 10分おき自動チェック）\n` +
            `• 対象: **${label}** (<${validUrl.toString()}>)\n` +
            `• モード: ${keywords.length > 0 ? `キーワード出現検知（${keywords.map((k) => `\`${k}\``).join(" / ")}）` : "ページ本文の変更検知"}\n` +
            (keywords.length > 0 && matchedNow.length > 0
              ? `• ※現在すでに一致中のキーワード: ${matchedNow.map((k) => `\`${k}\``).join(" / ")}（新規出現時に通知します）`
              : "• 初期スナップショットを取得しました。変化があり次第お知らせします。") +
            (role ? `\n• 通知ロール: <@&${role.id}>` : ""),
        });
      } catch (err) {
        await interaction.editReply({
          content: `❌ ページの初期取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      return;
    }

    if (sub === "list") {
      const list = getWebDiffWatchesByChannel(interaction.channelId);
      const embed = new EmbedBuilder()
        .setColor(0x34d399)
        .setTitle("🔔 このチャンネルの Web ページ差分監視一覧")
        .setDescription(
          list.length === 0
            ? "登録はありません。`/monitor webdiff add` で追加できます。"
            : list
                .map(
                  (w) =>
                    `• \`${w.id}\` **${w.label}** — <${w.url}> (${w.keywords.length > 0 ? `KW: ${w.keywords.join(", ")}` : "本文差分"})`,
                )
                .join("\n"),
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const ok = removeWebDiffWatch(id);
      await interaction.reply({
        content: ok
          ? `🗑️ Web ページ差分監視 \`${id}\` を解除しました。`
          : `⚠️ 監視 ID \`${id}\` は見つかりませんでした。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // check
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await pollWebDiffWatches(
      interaction.client,
      interaction.channelId,
    );
    await interaction.editReply({
      content: `🔔 Web 差分監視チェック完了: 確認 **${res.checked} 件** / 変更通知 **${res.notified} 件** / エラー **${res.errors} 件**`,
    });
  },
};
