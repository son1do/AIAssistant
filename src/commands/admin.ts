import fs from "node:fs";
import path from "node:path";
import {
  MessageFlags,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  Team,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import { config } from "../config.js";
import { resolveBotOwnerIdSync } from "../discord/adminGuard.js";
import {
  externalApiBreaker,
  formatCircuitBreakerSummary,
} from "../discord/circuitBreaker.js";
import { checkAllGuildPermissions } from "../discord/permissionCheck.js";
import {
  applyBotPresence,
  buildAutoPresenceCandidates,
  PRESENCE_KIND_LABELS,
} from "../discord/presenceManager.js";
import { getRegisteredSchedulers } from "../discord/schedulerRegistry.js";
import {
  listLogFiles,
  readRecentLogLines,
  type LogFilterLevel,
} from "../logger.js";
import {
  EPHEMERAL_AUTO_DELETE_MAX_SEC,
  EPHEMERAL_AUTO_DELETE_MIN_SEC,
  getAllDigests,
  getAllReminders,
  getAllUsageNotifies,
  getBotPresenceConfig,
  getEphemeralAutoDeleteSeconds,
  getMutedChannels,
  setBotPresenceConfig,
  setEphemeralAutoDeleteSeconds,
} from "../state.js";
import type { PresenceActivityKind } from "../state/types.js";
import { listStateBackups } from "../statePersistence.js";
import type { SlashCommand } from "./index.js";

async function resolveOwnerId(
  interaction: ChatInputCommandInteraction,
): Promise<string | undefined> {
  const cached = resolveBotOwnerIdSync(interaction.client);
  if (cached) return cached;
  try {
    const app = await interaction.client.application?.fetch();
    if (!app?.owner) return undefined;
    if (app.owner instanceof Team) {
      return app.owner.ownerId ?? undefined;
    }
    return app.owner.id;
  } catch {
    return undefined;
  }
}

function formatUptime(seconds: number): string {
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}日`);
  if (h > 0 || d > 0) parts.push(`${h}時間`);
  if (m > 0 || h > 0 || d > 0) parts.push(`${m}分`);
  parts.push(`${rem}秒`);
  return parts.join(" ");
}

function fitLinesInCodeBlock(lines: string[], maxChars = 1750): string {
  const kept: string[] = [];
  let totalLen = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].replace(/```/g, "'''");
    const addLen = line.length + 1;
    if (kept.length > 0 && totalLen + addLen > maxChars) break;
    kept.unshift(line);
    totalLen += addLen;
  }
  const body = kept.join("\n").slice(-maxChars);
  return `\`\`\`text\n${body}\n\`\`\``;
}

export const adminCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("admin")
    .setDescription("Bot オーナー専用の診断・ログ確認コマンド")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("logs")
        .setDescription("logs/YYYY-MM-DD.log の最新ログ・エラー行を確認します（自分のみ表示）")
        .addStringOption((option) =>
          option
            .setName("level")
            .setDescription("表示するログレベル（省略時は ERROR のみ）")
            .addChoices(
              { name: "ERROR のみ（デフォルト）", value: "ERROR" },
              { name: "WARN 以上（ERROR + WARN）", value: "WARN" },
              { name: "すべて（INFO 含む）", value: "ALL" },
            )
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("lines")
            .setDescription("表示する行数（5〜50・省略時は 20）")
            .setMinValue(5)
            .setMaxValue(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("date")
            .setDescription("確認する日付（YYYY-MM-DD・省略時は最新ログ）")
            .setMaxLength(10)
            .setAutocomplete(true)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("diag")
        .setDescription("稼働状態・メモリ・ロック・バックアップ・エラー件数を診断します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("presence")
        .setDescription("Bot のステータス表示（プレイ中など）を手動固定／自動ローテーション切替します")
        .addStringOption((option) =>
          option
            .setName("mode")
            .setDescription("操作モード")
            .addChoices(
              { name: "set — 好きな文言に手動固定", value: "set" },
              { name: "auto — 5分おきの自動ローテーションへ戻す", value: "auto" },
              { name: "status — 現在の設定を確認", value: "status" },
            )
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("type")
            .setDescription("表示の種類（set 時・省略時は「プレイ中」）")
            .addChoices(
              { name: "プレイ中 (Playing)", value: "playing" },
              { name: "視聴中 (Watching)", value: "watching" },
              { name: "再生中 (Listening)", value: "listening" },
              { name: "参戦中 (Competing)", value: "competing" },
              { name: "カスタム (Custom)", value: "custom" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("text")
            .setDescription("表示する文言（set 時に必須・最大 100 文字）")
            .setMaxLength(100)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("ephemeral")
        .setDescription(
          "「あなただけに表示されています」応答の一律自動削除（秒数）を設定します",
        )
        .addStringOption((option) =>
          option
            .setName("mode")
            .setDescription("操作モード")
            .addChoices(
              { name: "set — 指定秒数後に自動削除を有効化", value: "set" },
              { name: "off — 自動削除を無効化（OFF）", value: "off" },
              { name: "status — 現在の設定を確認", value: "status" },
            )
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName("seconds")
            .setDescription(
              `自動削除までの秒数（set 時に必須・${EPHEMERAL_AUTO_DELETE_MIN_SEC}〜${EPHEMERAL_AUTO_DELETE_MAX_SEC}秒・おすすめ: 15〜60秒）`,
            )
            .setMinValue(EPHEMERAL_AUTO_DELETE_MIN_SEC)
            .setMaxValue(EPHEMERAL_AUTO_DELETE_MAX_SEC)
            .setRequired(false),
        ),
    ),

  async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "date") {
      await interaction.respond([]);
      return;
    }
    const query = focused.value.trim().toLowerCase();
    const choices = listLogFiles()
      .map((fileName) => fileName.replace(/\.log$/, ""))
      .filter((dateKey) => !query || dateKey.includes(query))
      .slice(0, 25)
      .map((dateKey) => ({ name: `${dateKey}.log`, value: dateKey }));
    await interaction.respond(choices);
  },

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const ownerId = await resolveOwnerId(interaction);
    if (!ownerId || interaction.user.id !== ownerId) {
      await interaction.reply({
        content: "🔐 `/admin` は Bot オーナーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "ephemeral") {
      const mode = interaction.options.getString("mode", true);
      if (mode === "set") {
        const seconds = interaction.options.getInteger("seconds");
        if (seconds === null) {
          await interaction.reply({
            content: `⚠️ \`mode: set\` の場合は \`seconds\` に削除までの秒数（${EPHEMERAL_AUTO_DELETE_MIN_SEC}〜${EPHEMERAL_AUTO_DELETE_MAX_SEC}秒）を指定してください。`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const saved = setEphemeralAutoDeleteSeconds(seconds);
        await interaction.reply({
          content: [
            `✅ すべての Ephemeral 応答（「あなただけに表示されています」）を **${saved} 秒後** に自動削除するよう設定しました。`,
            "• 対象: 全スラッシュコマンド・ボタン・モーダル・セレクトメニューの Ephemeral 応答",
            "• 長文の応答も指定秒数で自動削除されます。無効化するには `/admin ephemeral mode:off` を実行してください。",
            `（このメッセージも約 ${saved} 秒後に自動で消えます）`,
          ].join("\n"),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (mode === "off") {
        setEphemeralAutoDeleteSeconds(0);
        await interaction.reply({
          content:
            "🛑 Ephemeral 応答の自動削除を **OFF（無効）** にしました。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const current = getEphemeralAutoDeleteSeconds();
      await interaction.reply({
        content:
          current > 0
            ? `⏱️ 現在の Ephemeral 自動削除設定: **ON（${current} 秒後に自動削除）**\n（変更: \`/admin ephemeral mode:set seconds:30\` / 無効化: \`/admin ephemeral mode:off\`）`
            : "⏱️ 現在の Ephemeral 自動削除設定: **OFF（無効）**\n（有効化するには `/admin ephemeral mode:set seconds:30` のように秒数を指定してください）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "presence") {
      const mode = interaction.options.getString("mode", true);
      if (mode === "set") {
        const rawText = interaction.options.getString("text")?.trim() ?? "";
        if (!rawText) {
          await interaction.reply({
            content:
              "⚠️ `mode: set` の場合は `text` に表示したい文言を指定してください。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const kind = (interaction.options.getString("type") ??
          "playing") as PresenceActivityKind;
        setBotPresenceConfig({
          mode: "manual",
          kind,
          text: rawText,
          updatedAt: Date.now(),
        });
        applyBotPresence(interaction.client);
        await interaction.reply({
          content: `✅ Bot ステータスを固定しました。\n• 種類: **${PRESENCE_KIND_LABELS[kind]}**\n• 文言: \`${rawText}\`\n（再起動後も維持されます。自動切替へ戻すには \`/admin presence mode:auto\`）`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (mode === "auto") {
        setBotPresenceConfig({
          mode: "auto",
          updatedAt: Date.now(),
        });
        const applied = applyBotPresence(interaction.client, 0);
        const nowText = applied
          ? `\n• 現在の表示: **${PRESENCE_KIND_LABELS[applied.kind]}** \`${applied.text}\``
          : "";
        await interaction.reply({
          content: `🔄 Bot ステータスを **5 分おきの自動ローテーション** に戻しました。${nowText}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const cfg = getBotPresenceConfig();
      const liveActivity = interaction.client.user?.presence.activities[0];
      const liveText = liveActivity
        ? `\`${liveActivity.state ?? liveActivity.name}\``
        : "未設定";
      const modeSummary =
        cfg.mode === "manual" && cfg.text
          ? `🔒 **手動固定**（${PRESENCE_KIND_LABELS[cfg.kind ?? "playing"]} / \`${cfg.text}\`）`
          : `🔄 **自動ローテーション**（5 分おきに ${buildAutoPresenceCandidates(0).length} パターン切替）`;
      await interaction.reply({
        content: `📌 **Bot ステータス設定**\n• モード: ${modeSummary}\n• 現在の表示: ${liveText}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "logs") {
      const level =
        (interaction.options.getString("level") as LogFilterLevel | null) ??
        "ERROR";
      const limit = interaction.options.getInteger("lines") ?? 20;
      const dateInput = interaction.options.getString("date")?.trim() || undefined;

      if (dateInput && !/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        await interaction.reply({
          content:
            "日付の形式が正しくありません。`YYYY-MM-DD`（例: `2026-12-06`）で指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const result = readRecentLogLines({
        dateKey: dateInput,
        level,
        limit,
      });

      if (!result.fileName) {
        await interaction.reply({
          content: dateInput
            ? `ログファイル \`logs/${dateInput}.log\` は見つかりませんでした。`
            : "まだログファイルが作成されていません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const header = `🪵 **ログ確認**: \`logs/${result.fileName}\`（レベル: **${level}** / 該当 **${result.totalMatched}件**｜当日 ERROR **${result.errorCount}**・WARN **${result.warnCount}**）`;
      if (result.lines.length === 0) {
        await interaction.reply({
          content: `${header}\n✅ 該当するログ行はありません。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const block = fitLinesInCodeBlock(result.lines);
      await interaction.reply({
        content: `${header}\n${block}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "diag"
    const mem = process.memoryUsage();
    const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
    const heapMb = (mem.heapUsed / 1024 / 1024).toFixed(1);
    const dataDir = path.resolve(process.cwd(), "data");
    const statePath = path.join(dataDir, "state.json");
    const lockPath = path.join(dataDir, "bot.lock");
    const backupDir = path.join(dataDir, "backups");

    const stateSizeKb = fs.existsSync(statePath)
      ? `${(fs.statSync(statePath).size / 1024).toFixed(1)} KB`
      : "未作成";
    const lockExists = fs.existsSync(lockPath);
    const backups = listStateBackups(backupDir);
    const latestBackup = backups[0] ? path.basename(backups[0]) : "なし";
    const logFiles = listLogFiles();
    const latestLog = readRecentLogLines({ level: "ERROR", limit: 1 });
    const permResults = checkAllGuildPermissions(interaction.client);
    const permWarnings = permResults.filter((r) => r.missing.length > 0);
    const permSummary =
      permResults.length === 0
        ? "参加サーバーなし"
        : permWarnings.length === 0
          ? `✅ 全 ${permResults.length} サーバーで必要権限 OK`
          : permWarnings
              .slice(0, 5)
              .map(
                (r) =>
                  `⚠️ **${r.guildName}**: ${r.missing.map((m) => m.label).join("・")}`,
              )
              .join("\n");

    const cbStatuses = externalApiBreaker.getAllStatuses();
    const cbSummary = formatCircuitBreakerSummary(cbStatuses);

    const embed = new EmbedBuilder()
      .setColor(
        latestLog.errorCount > 0 ||
          permWarnings.length > 0 ||
          cbSummary.hasOpen
          ? 0xfbbc04
          : 0x34a853,
      )
      .setTitle("🩺 Bot オーナー診断レポート")
      .addFields(
        {
          name: "🖥️ プロセス・環境",
          value: [
            `• **PID**: \`${process.pid}\` / **Node.js**: \`${process.version}\``,
            `• **稼働時間**: ${formatUptime(process.uptime())}`,
            `• **メモリ**: RSS ${rssMb} MB / Heap ${heapMb} MB`,
            `• **Discord Ping**: ${interaction.client.ws.ping} ms / **参加サーバー**: ${interaction.client.guilds.cache.size}`,
          ].join("\n"),
        },
        {
          name: "💾 永続化・バックアップ・ロック",
          value: [
            `• **state.json**: ${stateSizeKb}`,
            `• **日次バックアップ**: ${backups.length} 世代（最新: \`${latestBackup}\`）`,
            `• **二重起動ロック**: ${lockExists ? "✅ 有効 (`data/bot.lock`)" : "⚠️ なし"}`,
            `• **モデル設定**: \`${config.geminiModel}\`（予備: \`${config.geminiFallbackModels.join(", ") || "なし"}\`）`,
          ].join("\n"),
        },
        {
          name: "🪵 ログ・エラー状況",
          value: [
            `• **ログファイル数**: ${logFiles.length} 日分（最新: \`${latestLog.fileName ?? "なし"}\`）`,
            `• **最新ログの件数**: ERROR **${latestLog.errorCount}件** / WARN **${latestLog.warnCount}件**`,
          ].join("\n"),
        },
        {
          name: "🔍 サーバー権限セルフチェック",
          value: permSummary.slice(0, 1020),
        },
        {
          name: "📋 アクティブ登録数",
          value: [
            `• リマインダー: **${getAllReminders().length}件**`,
            `• デイリーダイジェスト: **${getAllDigests().length}件**`,
            `• 使用量定期通知: **${getAllUsageNotifies().length}件**`,
            `• ミュート中チャンネル: **${getMutedChannels().length}件**`,
          ].join(" / "),
        },
        {
          name: `🔌 外部 API サーキットブレーカー（${cbStatuses.length}件）`,
          value: cbSummary.text,
        },
        {
          name: `⏱️ 稼働中スケジューラ（${getRegisteredSchedulers().length}件）`,
          value:
            getRegisteredSchedulers().length > 0
              ? getRegisteredSchedulers()
                  .map((s) => {
                    const sec = Math.round(s.intervalMs / 1000);
                    const label =
                      sec >= 60 ? `${Math.round(sec / 60)}分` : `${sec}秒`;
                    return `\`${s.name}\`(${label})`;
                  })
                  .join(" / ")
                  .slice(0, 1020)
              : "なし",
        },
      )
      .setFooter({ text: "詳細ログは /admin logs で確認できます" })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
