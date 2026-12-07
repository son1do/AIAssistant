import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  WEATHER_AREAS,
  buildWeatherNowEmbed,
  fetchAreaWeatherSnapshot,
  findWeatherArea,
  formatWeatherDateKey,
} from "../discord/weatherAlert.js";
import {
  getChannelWeatherAlert,
  removeChannelWeatherAlert,
  setChannelWeatherAlert,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export function buildWeatherAreaChoices(
  focusedValue: string,
): ApplicationCommandOptionChoiceData<string>[] {
  const q = focusedValue.trim().toLowerCase();
  return WEATHER_AREAS.filter(
    (a) => !q || a.name.toLowerCase().includes(q) || a.key.includes(q),
  )
    .slice(0, 25)
    .map((a) => ({ name: a.name, value: a.key }));
}

export const weatherCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("weather")
    .setDescription(
      "現在天気・傘予報の確認と、雨雲接近・気象庁警報の自動アラートを管理します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("now")
        .setDescription("指定地域の現在天気・直近3時間の傘予報・発表中の警報を確認します")
        .addStringOption((option) =>
          option
            .setName("area")
            .setDescription("地域名（例: 東京 / 大阪 / 福岡・候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-set")
        .setDescription(
          "このチャンネルに毎朝の1日傘予報＆雨雲接近・気象庁警報の自動通知を設定します",
        )
        .addStringOption((option) =>
          option
            .setName("area")
            .setDescription("監視する地域（例: 東京 / 大阪・候補から選択可）")
            .setAutocomplete(true)
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName("morning_hour")
            .setDescription("毎朝の1日傘予報を送る時刻（0〜23時、既定: 7時）")
            .setMinValue(0)
            .setMaxValue(23)
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("morning_report")
            .setDescription("毎朝の1日傘予報を自動送信するか（既定: ON）")
            .setRequired(false),
        )
        .addRoleOption((option) =>
          option
            .setName("role")
            .setDescription("アラート時にメンションするロール（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-status")
        .setDescription("このチャンネルの天気・防災アラート設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("alert-off")
        .setDescription("このチャンネルの天気・防災アラートを解除します"),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "area") {
      await interaction.respond([]);
      return;
    }
    await interaction.respond(buildWeatherAreaChoices(focused.value));
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "now") {
      const rawArea = interaction.options.getString("area", true);
      const area = findWeatherArea(rawArea);
      if (!area) {
        await interaction.reply({
          content:
            "対応する地域が見つかりませんでした。候補一覧から選択してください（例: 東京・大阪・名古屋・福岡・札幌・仙台・那覇 など）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();
      try {
        const snapshot = await fetchAreaWeatherSnapshot(area);
        await interaction.editReply({
          embeds: [buildWeatherNowEmbed(snapshot)],
        });
      } catch (error) {
        console.error("[Weather] 取得エラー:", error);
        await interaction.editReply(
          "天気情報の取得に失敗しました。少し時間をおいて再度お試しください。",
        );
      }
      return;
    }

    if (sub === "alert-set") {
      if (
        interaction.guild &&
        !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
      ) {
        await interaction.reply({
          content: "自動アラートの設定はチャンネル管理権限者のみ実行できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const rawArea = interaction.options.getString("area", true);
      const area = findWeatherArea(rawArea);
      if (!area) {
        await interaction.reply({
          content: "対応する地域が見つかりませんでした。候補一覧から選択してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const role = interaction.options.getRole("role");
      const morningHour = interaction.options.getInteger("morning_hour") ?? 7;
      const morningReportEnabled =
        interaction.options.getBoolean("morning_report") ?? true;

      const now = new Date();
      // すでに当日の通知時刻を過ぎている場合は翌朝から開始する
      const lastMorningReportDate =
        morningReportEnabled && now.getHours() >= morningHour
          ? formatWeatherDateKey(now)
          : undefined;

      setChannelWeatherAlert({
        channelId: interaction.channelId,
        areaKey: area.key,
        areaName: area.name,
        mentionRoleId: role?.id,
        morningReportEnabled,
        morningReportHour: morningHour,
        lastMorningReportDate,
      });

      await interaction.reply({
        content: [
          `☔ このチャンネルに天気・傘予報＆防災アラートを設定しました！`,
          `• **対象地域**: ${area.name}`,
          `• **毎朝の 1 日傘予報**: ${morningReportEnabled ? `ON（毎日 **${morningHour}:00 頃**にその日の雨予報・傘判定・気温を自動投稿）` : "OFF"}`,
          `• **リアルタイム通知**: 気象庁の警報／特別警報、直近 3 時間以内の雨雲接近（15 分おき監視）`,
          `• **通知ロール**: ${role ? `<@&${role.id}>` : "なし"}`,
        ].join("\n"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "alert-status") {
      const cfg = getChannelWeatherAlert(interaction.channelId);
      const morningEnabled = cfg?.morningReportEnabled !== false;
      const morningHour = cfg?.morningReportHour ?? 7;
      await interaction.reply({
        content: cfg
          ? [
              `☔ **天気・防災アラート**: **ON**`,
              `• **対象地域**: **${cfg.areaName}**`,
              `• **毎朝の 1 日傘予報**: ${morningEnabled ? `ON（毎日 **${morningHour}:00 頃**）` : "OFF"}`,
              `• **通知ロール**: ${cfg.mentionRoleId ? `<@&${cfg.mentionRoleId}>` : "なし"}`,
            ].join("\n")
          : "☔ **天気・防災アラート**: **OFF**（`/weather alert-set` で設定できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "alert-off"
    if (
      interaction.guild &&
      !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
    ) {
      await interaction.reply({
        content: "自動アラートの解除はチャンネル管理権限者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const removed = removeChannelWeatherAlert(interaction.channelId);
    await interaction.reply({
      content: removed
        ? "🛑 このチャンネルの天気・防災アラートを解除しました。"
        : "このチャンネルには天気・防災アラートは設定されていません。",
      flags: MessageFlags.Ephemeral,
    });
  },
};
