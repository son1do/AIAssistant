import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildQuakeEmbed,
  fetchRecentQuakes,
  formatQuakeScale,
} from "../discord/quakeAlert.js";
import {
  getChannelQuakeAlert,
  removeChannelQuakeAlert,
  setChannelQuakeAlert,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const SCALE_CHOICES = [
  { name: "震度 1 以上", value: 10 },
  { name: "震度 2 以上", value: 20 },
  { name: "震度 3 以上（おすすめ）", value: 30 },
  { name: "震度 4 以上", value: 40 },
  { name: "震度 5弱 以上", value: 45 },
  { name: "震度 5強 以上", value: 50 },
  { name: "震度 6弱 以上", value: 55 },
];

export const quakeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("quake")
    .setDescription(
      "気象庁・P2P地震情報から最新の地震情報確認とリアルタイム地震速報アラートを設定します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("latest")
        .setDescription("最新の地震情報を今すぐ表示します")
        .addIntegerOption((opt) =>
          opt
            .setName("count")
            .setDescription("表示件数（1〜3件、既定: 1）")
            .setMinValue(1)
            .setMaxValue(3),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-set")
        .setDescription("このチャンネルにリアルタイム地震速報アラートを設定します")
        .addIntegerOption((opt) =>
          opt
            .setName("min_scale")
            .setDescription("通知する最小震度（既定: 震度3以上）")
            .addChoices(...SCALE_CHOICES),
        )
        .addStringOption((opt) =>
          opt
            .setName("prefecture")
            .setDescription("特定の都道府県のみ通知したい場合に指定（例: 東京都, 大阪府 / 省略で全国）")
            .setMaxLength(20),
        )
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("速報時にメンションするロール（任意）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-status")
        .setDescription("このチャンネルの地震速報アラート設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-off")
        .setDescription("このチャンネルの地震速報アラートを解除します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "latest") {
      const count = interaction.options.getInteger("count") ?? 1;
      await interaction.deferReply();
      try {
        const quakes = await fetchRecentQuakes(count);
        if (quakes.length === 0) {
          await interaction.editReply("直近の地震情報を取得できませんでした。");
          return;
        }
        await interaction.editReply({
          embeds: quakes.slice(0, count).map((q) => buildQuakeEmbed(q, true)),
        });
      } catch (error) {
        console.error("[Quake] 最新地震情報取得エラー:", error);
        await interaction.editReply(
          "地震情報の取得に失敗しました。少し時間をおいて再度お試しください。",
        );
      }
      return;
    }

    if (sub === "alert-status") {
      const cfg = getChannelQuakeAlert(interaction.channelId);
      await interaction.reply({
        content: cfg
          ? [
              "🌋 **リアルタイム地震速報アラート**: **ON**",
              `• **通知しきい値**: **${formatQuakeScale(cfg.minScale)} 以上**`,
              `• **対象エリア**: ${cfg.prefectureFilter ?? "全国"}`,
              `• **通知ロール**: ${cfg.mentionRoleId ? `<@&${cfg.mentionRoleId}>` : "なし"}`,
              "• **チェック間隔**: 30 秒おき（P2P地震情報 / 気象庁）",
            ].join("\n")
          : "🌋 **リアルタイム地震速報アラート**: **OFF**（`/quake alert-set` で設定できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (
      interaction.guild &&
      !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
    ) {
      await interaction.reply({
        content:
          "地震速報アラートの設定・解除は **チャンネルの管理（Manage Channels）** 権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "alert-off") {
      const removed = removeChannelQuakeAlert(interaction.channelId);
      await interaction.reply({
        content: removed
          ? "🌋 このチャンネルの地震速報アラートを解除しました。"
          : "このチャンネルには地震速報アラートが設定されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "alert-set"
    const minScale = interaction.options.getInteger("min_scale") ?? 30;
    const prefectureFilter =
      interaction.options.getString("prefecture")?.trim() || undefined;
    const role = interaction.options.getRole("role");

    let latestId: string | undefined;
    try {
      const recent = await fetchRecentQuakes(1);
      latestId = recent[0]?.id;
    } catch {
      // 取得失敗時は次回ポーリングで初期同期
    }

    setChannelQuakeAlert({
      channelId: interaction.channelId,
      minScale,
      prefectureFilter,
      mentionRoleId: role?.id,
      lastNotifiedId: latestId,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "🌋 **このチャンネルにリアルタイム地震速報アラートを設定しました！**",
        `• **通知しきい値**: **${formatQuakeScale(minScale)} 以上**`,
        `• **対象エリア**: ${prefectureFilter ?? "全国"}`,
        `• **通知ロール**: ${role ? `<@&${role.id}>` : "なし"}`,
        "• **チェック間隔**: 30 秒おき（API キー不要）",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
