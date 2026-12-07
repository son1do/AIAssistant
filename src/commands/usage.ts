import {
  MessageFlags,
  AttachmentBuilder,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  formatLocalDateKey,
  parseDailyTime,
} from "../discord/digestTime.js";
import {
  USAGE_FREQUENCY_LABELS,
  buildUsageCsv,
  buildUsageReportComponents,
  buildUsageReportEmbed,
  estimateUsageCostUsd,
  formatBudgetBar,
  formatForecastAndComparison,
  formatLast7DaysChart,
  formatMonthKey,
  generateUsageAiComment,
  getPreviousMonthKeyFromStr,
  sendUsageNotifyReport,
  type UsageExportType,
} from "../discord/usage.js";
import {
  clearUsageBudgetConfig,
  getAllDailyUsage,
  getAllMonthlyUsage,
  getDailyUsage,
  getMonthlyUsage,
  getUsageBudgetConfig,
  getUsageNotify,
  removeUsageNotify,
  setUsageBudgetConfig,
  setUsageNotify,
  type UsageBucket,
  type UsageNotifyFrequency,
  type UsageNotifyTargetType,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_NOTIFY_TIME = "09:00";

function getNotifyId(
  targetType: UsageNotifyTargetType,
  channelId: string,
  userId: string,
): string {
  return targetType === "dm" ? `dm:${userId}` : channelId;
}

export function buildUsageMonthChoices(
  focusedValue: string,
  monthlyEntries: Array<[string, UsageBucket]>,
  now = new Date(),
): ApplicationCommandOptionChoiceData<string>[] {
  const currentMonth = formatMonthKey(now);
  const map = new Map<string, UsageBucket>(monthlyEntries);
  if (!map.has(currentMonth)) {
    map.set(currentMonth, {
      requests: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
    });
  }

  const query = focusedValue.trim().toLowerCase();
  return [...map.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .filter(([monthKey]) => !query || monthKey.toLowerCase().includes(query))
    .slice(0, 25)
    .map(([monthKey, bucket]) => {
      const currentTag = monthKey === currentMonth ? "今月 / " : "";
      const name = `${monthKey}（${currentTag}${bucket.requests.toLocaleString("ja-JP")}回・${bucket.totalTokens.toLocaleString("ja-JP")} tokens）`.slice(
        0,
        100,
      );
      return { name, value: monthKey };
    });
}

export const usageCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("usage")
    .setDescription("Gemini API の使用量（リクエスト数・トークン数・概算コスト）と定期通知を管理します")
    .addSubcommand((sub) =>
      sub
        .setName("now")
        .setDescription("今月（または指定月）の Gemini API 使用量レポートを表示します")
        .addStringOption((option) =>
          option
            .setName("month")
            .setDescription("確認したい月（YYYY-MM形式・省略時は今月）")
            .setMaxLength(7)
            .setAutocomplete(true)
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("public")
            .setDescription("チャンネル全員に公開表示する（省略時は自分のみ表示）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("export")
        .setDescription("使用量データを CSV ファイルで出力します（Excel 対応 UTF-8 BOM）")
        .addStringOption((option) =>
          option
            .setName("type")
            .setDescription("出力するデータ種別（省略時は日別推移）")
            .addChoices(
              { name: "日別推移（直近90日）", value: "daily" },
              { name: "月別推移", value: "monthly" },
              { name: "機能別内訳（今月または指定月）", value: "feature" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("month")
            .setDescription("対象月で絞り込む場合（YYYY-MM形式・任意）")
            .setMaxLength(7)
            .setAutocomplete(true)
            .setRequired(false),
        )
        .addBooleanOption((option) =>
          option
            .setName("public")
            .setDescription("チャンネル全員に公開する（省略時は自分のみ表示）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("budget")
        .setDescription("月間予算（日本円）を設定・確認します（80%/100%到達時にオーナーへDMアラート）")
        .addIntegerOption((option) =>
          option
            .setName("amount")
            .setDescription("月間予算（円・0で解除・省略時は現在の予算状況を表示）")
            .setMinValue(0)
            .setMaxValue(1_000_000)
            .setRequired(false),
        ),
    )
    .addSubcommandGroup((group) =>
      group
        .setName("notify")
        .setDescription("使用量レポートの定期自動通知を設定・解除します")
        .addSubcommand((sub) =>
          sub
            .setName("set")
            .setDescription("使用量レポートの定期通知を設定します")
            .addStringOption((option) =>
              option
                .setName("frequency")
                .setDescription("通知頻度（省略時は毎月1日・先月レポート）")
                .addChoices(
                  { name: "毎月 1 日（先月レポート）", value: "monthly" },
                  { name: "毎週 月曜日（今月累計）", value: "weekly" },
                  { name: "毎日（今日＋今月累計）", value: "daily" },
                )
                .setRequired(false),
            )
            .addStringOption((option) =>
              option
                .setName("time")
                .setDescription("通知時刻（HH:MM 形式・省略時は 09:00）")
                .setMaxLength(5)
                .setRequired(false),
            )
            .addStringOption((option) =>
              option
                .setName("target")
                .setDescription("通知先（省略時はこのチャンネル）")
                .addChoices(
                  { name: "このチャンネルに通知", value: "channel" },
                  { name: "自分のDMに通知（非公開）", value: "dm" },
                )
                .setRequired(false),
            )
            .addBooleanOption((option) =>
              option
                .setName("skip_if_empty")
                .setDescription(
                  "利用が 0 回のときは通知をスキップする（省略時はオフ）",
                )
                .setRequired(false),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName("test")
            .setDescription(
              "設定済みの通知先へ本番と同じ形式でテスト通知を 1 通送信します",
            )
            .addStringOption((option) =>
              option
                .setName("target")
                .setDescription("テスト送信する通知先（省略時はこのチャンネル）")
                .addChoices(
                  { name: "このチャンネルへテスト送信", value: "channel" },
                  { name: "自分のDMへテスト送信", value: "dm" },
                )
                .setRequired(false),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName("status")
            .setDescription("このチャンネルおよび自分のDMの定期通知設定を確認します"),
        )
        .addSubcommand((sub) =>
          sub
            .setName("off")
            .setDescription("使用量レポートの定期通知を解除します")
            .addStringOption((option) =>
              option
                .setName("target")
                .setDescription("解除する通知先（省略時はこのチャンネル）")
                .addChoices(
                  { name: "このチャンネルの通知を解除", value: "channel" },
                  { name: "自分のDM通知を解除", value: "dm" },
                )
                .setRequired(false),
            ),
        ),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "month") {
      await interaction.respond([]);
      return;
    }
    const choices = buildUsageMonthChoices(
      focused.value,
      getAllMonthlyUsage(),
      new Date(),
    );
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (!group && sub === "now") {
      const now = new Date();
      const currentMonth = formatMonthKey(now);
      const monthInput = interaction.options.getString("month")?.trim();
      const isPublic = interaction.options.getBoolean("public") ?? false;

      if (monthInput && !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthInput)) {
        await interaction.reply({
          content: "月の形式が正しくありません。`YYYY-MM`（例: `2026-12`）で指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const monthKey = monthInput || currentMonth;
      const isCurrentMonth = monthKey === currentMonth;
      const bucket = getMonthlyUsage(monthKey);
      const prevMonthKey = getPreviousMonthKeyFromStr(monthKey);
      const forecastText = formatForecastAndComparison({
        bucket,
        previousMonthBucket: getMonthlyUsage(prevMonthKey),
        previousMonthKey: prevMonthKey,
        isCurrentMonth,
        now,
      });
      const todayKey = formatLocalDateKey(now);
      const todayBucket = isCurrentMonth ? getDailyUsage(todayKey) : undefined;
      const recentDailyChart = isCurrentMonth
        ? formatLast7DaysChart(now)
        : undefined;
      const periodLabel = isCurrentMonth ? `${monthKey}（今月累計）` : monthKey;
      const components = buildUsageReportComponents(monthKey, now);

      if (bucket.requests > 0) {
        await interaction.deferReply({ flags: isPublic ? undefined : MessageFlags.Ephemeral });
        const aiComment = await generateUsageAiComment(periodLabel, bucket);
        const embed = buildUsageReportEmbed({
          title: `📊 Gemini API 使用量レポート（${monthKey}）`,
          periodLabel,
          bucket,
          todayBucket,
          todayLabel: todayKey,
          forecastText,
          recentDailyChart,
          aiComment,
          footer: "定期通知の設定は /usage notify set で行えます",
        });
        await interaction.editReply({ embeds: [embed], components });
      } else {
        const embed = buildUsageReportEmbed({
          title: `📊 Gemini API 使用量レポート（${monthKey}）`,
          periodLabel,
          bucket,
          todayBucket,
          todayLabel: todayKey,
          forecastText,
          recentDailyChart,
          footer: "定期通知の設定は /usage notify set で行えます",
        });
        await interaction.reply({
          embeds: [embed],
          components,
          flags: isPublic ? undefined : MessageFlags.Ephemeral,
        });
      }
      return;
    }

    if (!group && sub === "budget") {
      const amount = interaction.options.getInteger("amount");
      const monthKey = formatMonthKey(new Date());
      const bucket = getMonthlyUsage(monthKey);
      const costUsd = estimateUsageCostUsd(bucket);

      if (amount === null) {
        const current = getUsageBudgetConfig();
        if (!current) {
          await interaction.reply({
            content:
              "💴 現在、月間予算は未設定です。`/usage budget amount:1000` のように設定すると、予算バー表示＆ 80% / 100% 到達時のオーナー DM アラートが有効になります。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const bar = formatBudgetBar(costUsd, current) ?? "";
        await interaction.reply({
          content: `${bar}\n（予算変更: \`/usage budget amount:<円>\` ／ 解除: \`/usage budget amount:0\`）`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (amount === 0) {
        clearUsageBudgetConfig();
        await interaction.reply({
          content: "🗑️ 月間予算と自動アラートを解除しました。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const saved = setUsageBudgetConfig(amount);
      const bar = formatBudgetBar(costUsd, saved) ?? "";
      await interaction.reply({
        content: [
          `✅ 月間予算を **¥${saved.monthlyBudgetJpy.toLocaleString("ja-JP")}** に設定しました！`,
          bar,
          "• 80% / 100% 到達時に Bot オーナーへ DM で自動アラートを送信します。",
        ].join("\n"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!group && sub === "export") {
      const now = new Date();
      const currentMonth = formatMonthKey(now);
      const exportType =
        (interaction.options.getString("type") as UsageExportType | null) ??
        "daily";
      const monthInput = interaction.options.getString("month")?.trim();
      const isPublic = interaction.options.getBoolean("public") ?? false;

      if (monthInput && !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthInput)) {
        await interaction.reply({
          content:
            "月の形式が正しくありません。`YYYY-MM`（例: `2026-12`）で指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const targetMonth = monthInput || currentMonth;
      const result = buildUsageCsv(exportType, {
        daily: exportType === "daily" ? getAllDailyUsage() : undefined,
        monthly: exportType === "monthly" ? getAllMonthlyUsage() : undefined,
        monthKey:
          exportType === "feature" ? targetMonth : monthInput || undefined,
        monthBucket:
          exportType === "feature" ? getMonthlyUsage(targetMonth) : undefined,
      });

      if (result.rowCount === 0) {
        await interaction.reply({
          content: "出力対象の使用量データがまだありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const file = new AttachmentBuilder(Buffer.from(result.csv, "utf-8"), {
        name: result.filename,
      });
      await interaction.reply({
        content: `📁 使用量データ（**${result.rowCount} 行**）を CSV で出力しました（Excel でそのまま開けます）。`,
        files: [file],
        flags: isPublic ? undefined : MessageFlags.Ephemeral,
      });
      return;
    }

    if (group === "notify") {
      if (sub === "set") {
        const frequency =
          (interaction.options.getString("frequency") as UsageNotifyFrequency | null) ??
          "monthly";
        const timeInput =
          interaction.options.getString("time")?.trim() || DEFAULT_NOTIFY_TIME;
        const normalizedTime = parseDailyTime(timeInput);
        if (!normalizedTime) {
          await interaction.reply({
            content:
              "時刻の形式が正しくありません。`HH:MM`（例: `09:00` や `21:30`）で指定してください。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const targetType: UsageNotifyTargetType =
          interaction.options.getString("target") === "dm" ? "dm" : "channel";
        const skipIfEmpty =
          interaction.options.getBoolean("skip_if_empty") ?? false;
        const targetId =
          targetType === "dm" ? interaction.user.id : interaction.channelId;
        const id = getNotifyId(
          targetType,
          interaction.channelId,
          interaction.user.id,
        );

        setUsageNotify({
          id,
          targetType,
          targetId,
          frequency,
          time: normalizedTime,
          skipIfEmpty,
        });

        const destLabel =
          targetType === "dm" ? "あなたの DM" : "このチャンネル";
        await interaction.reply({
          content: [
            `✅ Gemini API 使用量の定期通知を設定しました！`,
            `• **通知先**: ${destLabel}`,
            `• **頻度**: ${USAGE_FREQUENCY_LABELS[frequency]}`,
            `• **時刻**: 毎日/指定日の **${normalizedTime}**`,
            `• **利用 0 件スキップ**: ${skipIfEmpty ? "ON（利用なしなら通知しない）" : "OFF"}`,
            `💡 見た目の確認は \`/usage notify test\` で今すぐ試せます。`,
          ].join("\n"),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === "test") {
        const targetType: UsageNotifyTargetType =
          interaction.options.getString("target") === "dm" ? "dm" : "channel";
        const id = getNotifyId(
          targetType,
          interaction.channelId,
          interaction.user.id,
        );
        const destLabel =
          targetType === "dm" ? "あなたの DM" : "このチャンネル";
        const cfg = getUsageNotify(id);

        if (!cfg) {
          await interaction.reply({
            content: `${destLabel} には定期通知が設定されていません。先に \`/usage notify set\` で設定してください。`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          await sendUsageNotifyReport(interaction.client, cfg, {
            isTest: true,
          });
          await interaction.editReply({
            content: `🧪 ${destLabel} へ本番と同じ形式でテスト通知を送信しました！（頻度設定: ${USAGE_FREQUENCY_LABELS[cfg.frequency]}）`,
          });
        } catch (error) {
          console.error(`[UsageNotify] テスト送信エラー (id=${id}):`, error);
          const hint =
            targetType === "dm"
              ? "DM の受信許可設定（プライバシー設定）を確認してください。"
              : "Bot にこのチャンネルへの送信権限があるか確認してください。";
          await interaction.editReply({
            content: `❌ ${destLabel} へのテスト送信に失敗しました。${hint}`,
          });
        }
        return;
      }

      if (sub === "status") {
        const chCfg = getUsageNotify(interaction.channelId);
        const dmCfg = getUsageNotify(`dm:${interaction.user.id}`);

        const lines: string[] = [];
        if (chCfg) {
          lines.push(
            `• **このチャンネル**: ${USAGE_FREQUENCY_LABELS[chCfg.frequency]} / **${chCfg.time}** / 0件スキップ: **${chCfg.skipIfEmpty ? "ON" : "OFF"}**（最終送信: ${chCfg.lastSentDate ?? "まだなし"}）`,
          );
        } else {
          lines.push("• **このチャンネル**: 未設定");
        }
        if (dmCfg) {
          lines.push(
            `• **あなたの DM**: ${USAGE_FREQUENCY_LABELS[dmCfg.frequency]} / **${dmCfg.time}** / 0件スキップ: **${dmCfg.skipIfEmpty ? "ON" : "OFF"}**（最終送信: ${dmCfg.lastSentDate ?? "まだなし"}）`,
          );
        } else {
          lines.push("• **あなたの DM**: 未設定");
        }

        await interaction.reply({
          content: `📊 **使用量レポート定期通知の設定状況**\n${lines.join("\n")}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === "off") {
        const targetType: UsageNotifyTargetType =
          interaction.options.getString("target") === "dm" ? "dm" : "channel";
        const id = getNotifyId(
          targetType,
          interaction.channelId,
          interaction.user.id,
        );
        const removed = removeUsageNotify(id);
        const destLabel =
          targetType === "dm" ? "あなたの DM" : "このチャンネル";

        await interaction.reply({
          content: removed
            ? `🛑 ${destLabel} の使用量レポート定期通知を解除しました。`
            : `${destLabel} には使用量レポートの定期通知は設定されていません。`,
          flags: MessageFlags.Ephemeral,
        });
      }
    }
  },
};
