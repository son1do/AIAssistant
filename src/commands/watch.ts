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
  resolveWatchTarget,
  runWatchPollCycle,
} from "../discord/watchNotifier.js";
import {
  getChannelWatchSubscriptions,
  removeWatchSubscription,
  saveWatchSubscription,
  type WatchPlatform,
  type WatchSubscription,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const MAX_WATCH_PER_CHANNEL = 20;

export function buildWatchChoices(
  focusedValue: string,
  subs: WatchSubscription[],
): ApplicationCommandOptionChoiceData<string>[] {
  const query = focusedValue.trim().toLowerCase();
  return subs
    .filter(
      (s) =>
        !query ||
        s.id.toLowerCase().includes(query) ||
        s.displayName.toLowerCase().includes(query) ||
        s.targetId.toLowerCase().includes(query),
    )
    .slice(0, 25)
    .map((s) => {
      const icon = s.platform === "youtube" ? "📺" : "🟣";
      const label = `${icon} ${s.displayName} (${s.id})`;
      return {
        name: label.length > 100 ? `${label.slice(0, 99)}…` : label,
        value: s.id,
      };
    });
}

export const watchCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("watch")
    .setDescription(
      "YouTube 新着動画・Twitch 配信開始をこのチャンネルへ自動通知します",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("監視する YouTube / Twitch チャンネルを登録します")
        .addStringOption((option) =>
          option
            .setName("platform")
            .setDescription("プラットフォーム")
            .addChoices(
              { name: "📺 YouTube（新着動画・配信）", value: "youtube" },
              { name: "🟣 Twitch（配信開始）", value: "twitch" },
            )
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("target")
            .setDescription(
              "YouTube: チャンネルURL / @ハンドル / UC...ID ｜ Twitch: URL / ユーザー名",
            )
            .setMaxLength(200)
            .setRequired(true),
        )
        .addRoleOption((option) =>
          option
            .setName("role")
            .setDescription("通知時にメンションするロール（任意）")
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("include_shorts")
            .setDescription(
              "YouTube Shorts も通知に含めるか（YouTube用・既定: 含めない）",
            )
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("include_live")
            .setDescription(
              "YouTube のライブ配信・配信アーカイブも通知に含めるか（YouTube用・既定: 含める）",
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このチャンネルで監視中のチャンネル一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("監視中のチャンネルを解除します")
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
        .setDescription("このチャンネルの監視対象を今すぐ手動チェックします"),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "id") {
      await interaction.respond([]);
      return;
    }
    const choices = buildWatchChoices(
      focused.value,
      getChannelWatchSubscriptions(interaction.channelId),
    );
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const existing = getChannelWatchSubscriptions(interaction.channelId);
      if (existing.length >= MAX_WATCH_PER_CHANNEL) {
        await interaction.reply({
          content: `1チャンネルに登録できる監視対象は最大 ${MAX_WATCH_PER_CHANNEL} 件までです。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const platform = interaction.options.getString(
        "platform",
        true,
      ) as WatchPlatform;
      const target = interaction.options.getString("target", true);
      const role = interaction.options.getRole("role");
      const includeShorts =
        platform === "youtube"
          ? (interaction.options.getBoolean("include_shorts") ?? false)
          : undefined;
      const includeLive =
        platform === "youtube"
          ? (interaction.options.getBoolean("include_live") ?? true)
          : undefined;

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const resolved = await resolveWatchTarget(platform, target);
        const dup = existing.find(
          (w) => w.platform === platform && w.targetId === resolved.targetId,
        );
        if (dup) {
          await interaction.editReply(
            `このチャンネルではすでに **${dup.displayName}** を監視中です（ID: \`${dup.id}\`）。`,
          );
          return;
        }

        const entry: WatchSubscription = {
          id: crypto.randomBytes(3).toString("hex"),
          channelId: interaction.channelId,
          platform,
          targetId: resolved.targetId,
          displayName: resolved.displayName,
          url: resolved.url,
          lastItemId: resolved.lastItemId,
          isLive: resolved.isLive,
          includeShorts,
          includeLive,
          mentionRoleId: role?.id,
          createdAt: Date.now(),
        };
        saveWatchSubscription(entry);

        const icon = platform === "youtube" ? "📺 YouTube" : "🟣 Twitch";
        const replyLines = [
          `✅ ${icon} の監視を登録しました！（ID: \`${entry.id}\`）`,
          `• **対象**: [${entry.displayName}](<${entry.url}>)`,
          `• **通知ロール**: ${role ? `<@&${role.id}>` : "なし"}`,
        ];
        if (platform === "youtube") {
          replyLines.push(
            `• **Shorts 通知**: ${includeShorts ? "あり（Shorts も通知）" : "なし（Shorts 除外）"}`,
            `• **配信通知**: ${includeLive ? "あり（配信・アーカイブも通知）" : "なし（配信除外）"}`,
          );
        }
        replyLines.push(
          `• **チェック間隔**: 3 分おき（次回の新着・配信開始から自動通知します）`,
        );
        await interaction.editReply(replyLines.join("\n"));
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : "チャンネル情報の取得に失敗しました。";
        await interaction.editReply(`❌ 登録失敗: ${msg}`);
      }
      return;
    }

    if (sub === "list") {
      const list = getChannelWatchSubscriptions(interaction.channelId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "このチャンネルに登録されている監視対象はありません（`/watch add` で登録できます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.map((w) => {
        const icon = w.platform === "youtube" ? "📺" : "🟣";
        const roleTag = w.mentionRoleId ? ` / 通知:<@&${w.mentionRoleId}>` : "";
        const statusTag =
          w.platform === "twitch"
            ? w.isLive
              ? " 🔴配信中"
              : " ⚪オフライン"
            : `${w.includeShorts === false ? " 🚫Shorts除外" : " 📱Shorts含む"}${w.includeLive === false ? " 🚫配信除外" : " 🔴配信含む"}`;
        return `• \`${w.id}\` ${icon} **[${w.displayName}](<${w.url}>)**${statusTag}${roleTag}`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x4285f4)
        .setTitle(`🔔 監視中のチャンネル一覧（${list.length}件）`)
        .setDescription(lines.join("\n").slice(0, 3900))
        .setFooter({ text: "3分おきに自動チェック｜解除は /watch remove" });

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "remove") {
      const id = interaction.options.getString("id", true).trim();
      const target = getChannelWatchSubscriptions(interaction.channelId).find(
        (w) => w.id === id,
      );
      if (!target) {
        await interaction.reply({
          content: `ID \`${id}\` の監視対象が見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      removeWatchSubscription(target.id);
      await interaction.reply({
        content: `🗑️ **${target.displayName}**（ID: \`${target.id}\`）の監視を解除しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "check"
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await runWatchPollCycle(
      interaction.client,
      interaction.channelId,
    );
    await interaction.editReply(
      `🔍 手動チェック完了: **${res.checked}件** 確認 / **${res.notified}件** 通知${res.errors > 0 ? ` / エラー ${res.errors}件` : ""}`,
    );
  },
};
