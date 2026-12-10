import { randomBytes } from "node:crypto";
import {
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  fetchBlueskyAuthorFeed,
  normalizeBlueskyHandle,
  parseWatchKeywords,
  pollBlueskyWatches,
} from "../discord/blueskyWatcher.js";
import {
  getBlueskyWatchesByChannel,
  removeBlueskyWatch,
  upsertBlueskyWatch,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const blueskyCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("bluesky")
    .setDescription("Bluesky アカウントの新着投稿・キーワード一致投稿を自動監視して通知します")
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("このチャンネルに Bluesky アカウントの監視を追加します（APIキー不要）")
        .addStringOption((opt) =>
          opt
            .setName("handle")
            .setDescription("ハンドルまたはプロフィール URL（例: bsky.app / @user.bsky.social）")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("keywords")
            .setDescription("通知を絞るキーワード（カンマ区切り・省略時は全投稿通知）")
            .setRequired(false),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("exclude_reposts")
            .setDescription("リポストを通知から除外する（既定: ON）")
            .setRequired(false),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("通知時にメンションするロール（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルで監視中の Bluesky アカウント一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("登録済みの Bluesky 監視を解除します")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("監視 ID（/monitor bluesky list で確認）")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("check")
        .setDescription("このチャンネルの Bluesky 監視を今すぐチェックします"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const rawHandle = interaction.options.getString("handle", true);
      const handle = normalizeBlueskyHandle(rawHandle);
      if (!handle) {
        await interaction.reply({
          content:
            "⚠️ Bluesky ハンドルを正しく指定してください（例: `bsky.app` / `@alice.bsky.social` / `https://bsky.app/profile/...`）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const keywords = parseWatchKeywords(
        interaction.options.getString("keywords"),
      );
      const excludeReposts =
        interaction.options.getBoolean("exclude_reposts") ?? true;
      const role = interaction.options.getRole("role");

      await interaction.deferReply();
      try {
        const { displayName, posts } = await fetchBlueskyAuthorFeed(handle, 10);
        const id = randomBytes(4).toString("hex");
        upsertBlueskyWatch({
          id,
          channelId: interaction.channelId,
          userId: interaction.user.id,
          handle,
          displayName,
          keywords,
          excludeReposts,
          mentionRoleId: role?.id,
          seenPostUris: posts.map((p) => p.uri).slice(0, 20),
          createdAt: Date.now(),
        });

        await interaction.editReply({
          content:
            `🦋 Bluesky 監視を登録しました！（ID: \`${id}\` / 5分おき自動チェック）\n` +
            `• アカウント: **${displayName ?? handle}** (\`@${handle}\`)\n` +
            `• キーワード絞り込み: ${keywords.length > 0 ? keywords.map((k) => `\`${k}\``).join(" / ") : "なし（全投稿）"}\n` +
            `• リポスト除外: **${excludeReposts ? "ON" : "OFF"}**` +
            (role ? `\n• 通知ロール: <@&${role.id}>` : ""),
        });
      } catch (err) {
        await interaction.editReply({
          content: `❌ Bluesky アカウントの確認に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      return;
    }

    if (sub === "list") {
      const list = getBlueskyWatchesByChannel(interaction.channelId);
      const embed = new EmbedBuilder()
        .setColor(0x0085ff)
        .setTitle("🦋 このチャンネルの Bluesky 監視一覧")
        .setDescription(
          list.length === 0
            ? "登録はありません。`/monitor bluesky add` で追加できます。"
            : list
                .map(
                  (w) =>
                    `• \`${w.id}\` **${w.displayName ?? w.handle}** (\`@${w.handle}\`) — KW: ${w.keywords.length > 0 ? w.keywords.join(", ") : "全投稿"} / RP除外:${w.excludeReposts ? "ON" : "OFF"}`,
                )
                .join("\n"),
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const ok = removeBlueskyWatch(id);
      await interaction.reply({
        content: ok
          ? `🗑️ Bluesky 監視 \`${id}\` を解除しました。`
          : `⚠️ 監視 ID \`${id}\` は見つかりませんでした。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // check
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await pollBlueskyWatches(
      interaction.client,
      interaction.channelId,
    );
    await interaction.editReply({
      content: `🦋 Bluesky 監視チェック完了: 確認 **${res.checked} 件** / 新着通知 **${res.notified} 件** / エラー **${res.errors} 件**`,
    });
  },
};
