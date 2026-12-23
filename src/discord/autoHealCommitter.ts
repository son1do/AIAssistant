import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { type Client, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { generateWithRetry } from "../gemini.js";
import { subscribeLogLine } from "../logger.js";
import { isGeminiBillingEnabled } from "../state.js";
import { STATE_FILE_PATH } from "../state/persistence.js";
import { getAnomalyAlertConfig } from "./anomalyNotifier.js";
import { dispatchExternalWebhookEvent } from "./externalWebhookHub.js";

const execFileAsync = promisify(execFile);

export interface AutoHealConfig {
  enabled: boolean;
  channelId: string | null;
  notifyOwnerDm: boolean;
  maxDailyAttempts: number; // 1..10
  cooldownMinutes: number; // 10..1440
  maxDiffLines: number; // 10..300
}

export interface AutoHealEdit {
  target: string;
  replacement: string;
}

export interface AutoHealPatchPlan {
  reason: string;
  commitMessage: string;
  edits: AutoHealEdit[];
}

export interface AutoHealRunRecord {
  id: string;
  ts: number;
  ok: boolean;
  status: "committed" | "merged" | "discarded" | "failed" | "skipped";
  targetFile: string;
  errorSummary: string;
  reason: string;
  branchName?: string;
  commitSha?: string;
  commitMessage?: string;
  detail?: string;
}

const DEFAULT_CONFIG: AutoHealConfig = {
  enabled: false,
  channelId: null,
  notifyOwnerDm: true,
  maxDailyAttempts: 3,
  cooldownMinutes: 30,
  maxDiffLines: 120,
};

const FORBIDDEN_PATH_PATTERNS: RegExp[] = [
  /(^|\/)\.env/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)package(-lock)?\.json$/i,
  /(^|\/)src\/config\.ts$/i,
  /(^|\/)src\/discord\/adminGuard\.ts$/i,
  /(^|\/)src\/discord\/autoHealCommitter\.ts$/i,
  /(^|\/)src\/web\/dashboard\/accessControl\.ts$/i,
  /(^|\/)src\/web\/dashboard\/auth\.ts$/i,
];

const MAX_HISTORY = 20;
let cachedCfg: AutoHealConfig | null = null;
let cachedPath = "";
let runningHeal = false;
let history: AutoHealRunRecord[] = [];
const lastErrorFingerprintAt = new Map<string, number>();
let unsubLog: (() => void) | null = null;
let boundClient: Client | null = null;

function getStorePath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "auto-heal.json");
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function getAutoHealConfig(): AutoHealConfig {
  const fp = getStorePath();
  if (cachedCfg && cachedPath === fp) return { ...cachedCfg };
  cachedPath = fp;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(
        fs.readFileSync(fp, "utf8"),
      ) as Partial<AutoHealConfig>;
      cachedCfg = {
        ...DEFAULT_CONFIG,
        ...parsed,
        enabled: Boolean(parsed.enabled),
        notifyOwnerDm:
          typeof parsed.notifyOwnerDm === "boolean" ? parsed.notifyOwnerDm : true,
        maxDailyAttempts: clamp(
          Math.round(Number(parsed.maxDailyAttempts ?? 3)),
          1,
          10,
        ),
        cooldownMinutes: clamp(
          Math.round(Number(parsed.cooldownMinutes ?? 30)),
          10,
          1440,
        ),
        maxDiffLines: clamp(
          Math.round(Number(parsed.maxDiffLines ?? 120)),
          10,
          300,
        ),
      };
      return { ...cachedCfg };
    }
  } catch {
    // ignore
  }
  cachedCfg = { ...DEFAULT_CONFIG };
  return { ...cachedCfg };
}

export function updateAutoHealConfig(
  patch: Partial<AutoHealConfig>,
): AutoHealConfig {
  const cur = getAutoHealConfig();
  const next: AutoHealConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    channelId:
      patch.channelId === undefined
        ? cur.channelId
        : patch.channelId?.trim() || null,
    notifyOwnerDm:
      typeof patch.notifyOwnerDm === "boolean"
        ? patch.notifyOwnerDm
        : cur.notifyOwnerDm,
    maxDailyAttempts:
      typeof patch.maxDailyAttempts === "number" &&
      Number.isFinite(patch.maxDailyAttempts)
        ? clamp(Math.round(patch.maxDailyAttempts), 1, 10)
        : cur.maxDailyAttempts,
    cooldownMinutes:
      typeof patch.cooldownMinutes === "number" &&
      Number.isFinite(patch.cooldownMinutes)
        ? clamp(Math.round(patch.cooldownMinutes), 10, 1440)
        : cur.cooldownMinutes,
    maxDiffLines:
      typeof patch.maxDiffLines === "number" &&
      Number.isFinite(patch.maxDiffLines)
        ? clamp(Math.round(patch.maxDiffLines), 10, 300)
        : cur.maxDiffLines,
  };
  const fp = getStorePath();
  cachedPath = fp;
  cachedCfg = next;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // ignore
  }
  return { ...next };
}

export function isAutoHealPathAllowed(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "").trim();
  if (!norm || norm.startsWith("/") || norm.includes("..")) return false;
  if (!/^(src|tests)\/[A-Za-z0-9_./-]+\.ts$/.test(norm)) return false;
  if (FORBIDDEN_PATH_PATTERNS.some((re) => re.test(norm))) return false;
  return true;
}

export function extractTargetSourceFromStack(
  errorText: string,
): { relPath: string; line: number } | null {
  const regex =
    /(?:file:\/\/\/)?(?:[A-Za-z]:)?[^()\s"']*[\\/](dist|src)[\\/]([A-Za-z0-9_./\\-]+\.(?:js|ts)):(\d+):\d+/g;
  for (const m of errorText.matchAll(regex)) {
    const sub = (m[2] || "").replace(/\\/g, "/").replace(/\.js$/, ".ts");
    const relPath = `src/${sub}`;
    const line = Number(m[3] || "1");
    if (isAutoHealPathAllowed(relPath)) {
      return { relPath, line };
    }
  }
  return null;
}

export function parseAutoHealPatchJson(raw: string): AutoHealPatchPlan | null {
  const m = raw.trim().match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[0]) as {
      reason?: unknown;
      commitMessage?: unknown;
      edits?: unknown;
    };
    if (!Array.isArray(parsed.edits) || parsed.edits.length === 0) return null;
    const edits: AutoHealEdit[] = [];
    for (const e of parsed.edits) {
      if (!e || typeof e !== "object") continue;
      const item = e as { target?: unknown; replacement?: unknown };
      if (
        typeof item.target === "string" &&
        item.target.length > 0 &&
        typeof item.replacement === "string"
      ) {
        edits.push({ target: item.target, replacement: item.replacement });
      }
    }
    if (edits.length === 0) return null;
    const rawMsg =
      typeof parsed.commitMessage === "string" && parsed.commitMessage.trim()
        ? parsed.commitMessage.trim()
        : "fix runtime error via auto-heal";
    return {
      reason:
        typeof parsed.reason === "string" && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 240)
          : "ランタイムエラーに対する最小修正",
      commitMessage: rawMsg.replace(/[\r\n]+/g, " ").slice(0, 100),
      edits,
    };
  } catch {
    return null;
  }
}

export function applyEditsToText(
  source: string,
  edits: AutoHealEdit[],
): { ok: boolean; next: string; changedLines: number; error?: string } {
  let current = source;
  let changedLines = 0;
  for (const edit of edits) {
    if (!current.includes(edit.target)) {
      return {
        ok: false,
        next: source,
        changedLines: 0,
        error: "パッチ対象テキストがファイル内に見つかりません",
      };
    }
    const beforeLines = edit.target.split(/\r?\n/).length;
    const afterLines = edit.replacement.split(/\r?\n/).length;
    changedLines += Math.max(beforeLines, afterLines);
    current = current.replace(edit.target, edit.replacement);
  }
  return { ok: true, next: current, changedLines };
}

function recordRun(rec: AutoHealRunRecord): void {
  history.unshift(rec);
  if (history.length > MAX_HISTORY) {
    history = history.slice(0, MAX_HISTORY);
  }
}

async function execInDir(
  cwd: string,
  cmd: string,
  args: string[],
  timeoutMs = 120_000,
): Promise<string> {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...process.env,
      DISCORD_TOKEN: process.env.DISCORD_TOKEN || "autoheal-dummy-token",
      GEMINI_API_KEY: process.env.GEMINI_API_KEY || "autoheal-dummy-key",
    },
  });
  return [String(stdout ?? ""), String(stderr ?? "")].filter(Boolean).join("\n");
}

function countTodayAttempts(): number {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const ts = startOfDay.getTime();
  return history.filter((r) => r.ts >= ts && r.status !== "skipped").length;
}

export async function sendAutoHealDiscordNotification(
  client: Client | null,
  embed: EmbedBuilder,
  cfgOverride?: AutoHealConfig,
): Promise<{ sentChannel: boolean; sentDm: boolean }> {
  if (!client) return { sentChannel: false, sentDm: false };
  const cfg = cfgOverride ?? getAutoHealConfig();
  let sentChannel = false;
  let sentDm = false;

  const chId = cfg.channelId || getAnomalyAlertConfig().channelId;
  if (chId) {
    try {
      const ch = await client.channels.fetch(chId);
      if (ch?.isTextBased() && "send" in ch) {
        await ch.send({ embeds: [embed] });
        sentChannel = true;
      }
    } catch {
      // ignore channel send error
    }
  }

  if (cfg.notifyOwnerDm && config.botOwnerId) {
    try {
      const user = await client.users.fetch(config.botOwnerId);
      await user.send({ embeds: [embed] });
      sentDm = true;
    } catch {
      // ignore DM error
    }
  }

  return { sentChannel, sentDm };
}

export async function sendAutoHealTestNotification(
  client: Client,
): Promise<{ sentChannel: boolean; sentDm: boolean }> {
  const cfg = getAutoHealConfig();
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("🧪 AI 自己修復 Discord 通知テスト")
    .setDescription(
      "ダッシュボードからのテスト通知です。ランタイムエラーの自己修復ブランチ作成・検証失敗・承認マージ完了時にこの形式で Discord へ通知します。",
    )
    .addFields(
      {
        name: "自動修復状態",
        value: cfg.enabled ? "🟢 有効" : "⚪ OFF（設定で ON にできます）",
        inline: true,
      },
      {
        name: "1日上限 / クールダウン",
        value: `${cfg.maxDailyAttempts}回 / ${cfg.cooldownMinutes}分`,
        inline: true,
      },
    )
    .setFooter({ text: "Sonido Bot AI 自己修復システム" })
    .setTimestamp();
  return sendAutoHealDiscordNotification(client, embed, cfg);
}

export async function triggerAutoHealForError(
  client: Client | null,
  errorText: string,
): Promise<AutoHealRunRecord | null> {
  const cfg = getAutoHealConfig();
  if (!cfg.enabled || !isGeminiBillingEnabled() || runningHeal) return null;

  const target = extractTargetSourceFromStack(errorText);
  if (!target) return null;
  if (!isAutoHealPathAllowed(target.relPath)) return null;

  const fullSourcePath = path.resolve(process.cwd(), target.relPath);
  if (!fs.existsSync(fullSourcePath)) return null;

  const fingerprint = `${target.relPath}:${target.line}`;
  const prevAt = lastErrorFingerprintAt.get(fingerprint) ?? 0;
  if (Date.now() - prevAt < cfg.cooldownMinutes * 60 * 1000) return null;
  if (countTodayAttempts() >= cfg.maxDailyAttempts) return null;

  lastErrorFingerprintAt.set(fingerprint, Date.now());
  runningHeal = true;
  const id = `heal-${crypto.randomBytes(3).toString("hex")}`;
  const errorSummary = errorText.split(/\r?\n/)[0].slice(0, 160);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, "")
    .slice(0, 14);
  const branchName = `autofix/${stamp}-${id}`;
  const worktreeDir = path.join(os.tmpdir(), `aiassistant-${id}`);

  try {
    const sourceContent = fs.readFileSync(fullSourcePath, "utf8");
    const prompt = [
      "以下の TypeScript ランタイムエラーの根本原因を特定し、最小限かつ安全な修正パッチを JSON で返してください。",
      "必ず以下の JSON のみ出力すること（マークダウン不可）:",
      '{"reason":"原因と修正概要(日本語)","commitMessage":"imperative English 1-line commit message","edits":[{"target":"元のコード断片(完全一致)","replacement":"修正後のコード断片"}]}',
      "",
      `対象ファイル: ${target.relPath} (エラー発生付近: ${target.line}行目)`,
      `エラーログ:\n${errorText.slice(0, 1500)}`,
      "",
      `ソースコード:\n${sourceContent.slice(0, 18000)}`,
    ].join("\n");

    const { text } = await generateWithRetry(
      [{ role: "user", parts: [{ text: prompt }] }],
      {
        label: "autoHealCommitter",
        systemInstruction:
          "あなたは慎重なシニア TypeScript エンジニアです。既存仕様を壊さない最小限の根本修正のみを JSON で出力してください。",
      },
    );
    const plan = parseAutoHealPatchJson(text ?? "");
    if (!plan) {
      const rec: AutoHealRunRecord = {
        id,
        ts: Date.now(),
        ok: false,
        status: "failed",
        targetFile: target.relPath,
        errorSummary,
        reason: "AI から有効な修正パッチ JSON を取得できませんでした",
      };
      recordRun(rec);
      return rec;
    }

    const applied = applyEditsToText(sourceContent, plan.edits);
    if (!applied.ok || applied.changedLines > cfg.maxDiffLines) {
      const rec: AutoHealRunRecord = {
        id,
        ts: Date.now(),
        ok: false,
        status: "failed",
        targetFile: target.relPath,
        errorSummary,
        reason: applied.ok
          ? `変更行数が上限超過 (${applied.changedLines} > ${cfg.maxDiffLines})`
          : applied.error || "パッチ適用失敗",
      };
      recordRun(rec);
      return rec;
    }

    // 隔離 worktree を作成して本番ツリーを汚さずに検証＆コミット
    await execInDir(
      process.cwd(),
      "git",
      ["worktree", "add", "-b", branchName, worktreeDir, "HEAD"],
      30_000,
    );
    try {
      // node_modules はワークスペースからシンボリックリンク共有（高速検証）
      const srcModules = path.join(process.cwd(), "node_modules");
      const dstModules = path.join(worktreeDir, "node_modules");
      if (fs.existsSync(srcModules) && !fs.existsSync(dstModules)) {
        fs.symlinkSync(
          srcModules,
          dstModules,
          process.platform === "win32" ? "junction" : "dir",
        );
      }

      const wtTargetFile = path.join(worktreeDir, target.relPath);
      fs.writeFileSync(wtTargetFile, applied.next, {
        encoding: "utf8",
        mode: 0o600,
      });

      const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
      await execInDir(worktreeDir, npmBin, ["run", "typecheck"], 90_000);
      await execInDir(worktreeDir, npmBin, ["run", "build"], 120_000);

      await execInDir(worktreeDir, "git", ["add", target.relPath], 20_000);
      await execInDir(
        worktreeDir,
        "git",
        ["commit", "-m", plan.commitMessage],
        20_000,
      );
      const sha = (
        await execInDir(worktreeDir, "git", ["rev-parse", "--short", "HEAD"], 10_000)
      ).trim();

      const rec: AutoHealRunRecord = {
        id,
        ts: Date.now(),
        ok: true,
        status: "committed",
        targetFile: target.relPath,
        errorSummary,
        reason: plan.reason,
        branchName,
        commitSha: sha,
        commitMessage: plan.commitMessage,
      };
      recordRun(rec);

      void dispatchExternalWebhookEvent("anomaly", {
        title: `🩹 AI 自己修復ブランチ作成 (${branchName})`,
        message: `${target.relPath}: ${plan.reason} (commit ${sha})`,
        severity: "info",
        meta: { branchName, commitSha: sha, targetFile: target.relPath },
      });

      const successEmbed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle("🩹 AI 自己修復ブランチを作成＆検証通過しました")
        .setDescription(
          `ランタイムエラーを自動解析し、\`typecheck\`・\`build\` を通過した修正を隔離ブランチへコミットしました。\nダッシュボードの「アクセス・通知・監視」から内容を確認してマージ／破棄できます。`,
        )
        .addFields(
          { name: "対象ファイル", value: `\`${target.relPath}\``, inline: true },
          { name: "ブランチ / SHA", value: `\`${branchName}\` (\`${sha}\`)`, inline: true },
          { name: "修正内容", value: plan.reason },
          { name: "コミットメッセージ", value: `\`${plan.commitMessage}\`` },
        )
        .setFooter({ text: "Sonido Bot AI 自己修復システム" })
        .setTimestamp();
      await sendAutoHealDiscordNotification(client, successEmbed, cfg);

      return rec;
    } catch (verifyErr) {
      await execInDir(
        process.cwd(),
        "git",
        ["branch", "-D", branchName],
        15_000,
      ).catch(() => {});
      const errDetail =
        verifyErr instanceof Error
          ? verifyErr.message.slice(0, 400)
          : String(verifyErr);
      const rec: AutoHealRunRecord = {
        id,
        ts: Date.now(),
        ok: false,
        status: "failed",
        targetFile: target.relPath,
        errorSummary,
        reason: plan.reason,
        detail: errDetail,
      };
      recordRun(rec);

      const failEmbed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle("⚠️ AI 自己修復の検証に失敗（自動ロールバック済）")
        .setDescription(
          `\`${target.relPath}\` の自動修復を試みましたが、検証（typecheck / build）を通過できなかったため安全にロールバックしました。`,
        )
        .addFields(
          { name: "元のエラー", value: errorSummary || "(不明)" },
          { name: "試行した修正", value: plan.reason },
          { name: "検証エラー抜粋", value: `\`\`\`\n${errDetail.slice(0, 300)}\n\`\`\`` },
        )
        .setFooter({ text: "Sonido Bot AI 自己修復システム" })
        .setTimestamp();
      await sendAutoHealDiscordNotification(client, failEmbed, cfg);

      return rec;
    } finally {
      await execInDir(
        process.cwd(),
        "git",
        ["worktree", "remove", "--force", worktreeDir],
        20_000,
      ).catch(() => {});
      fs.rmSync(worktreeDir, { recursive: true, force: true });
    }
  } finally {
    runningHeal = false;
  }
}

export async function mergeAutoHealBranch(
  branchName: string,
): Promise<{ message: string }> {
  const clean = branchName.trim();
  if (!/^autofix\/[A-Za-z0-9_-]+$/.test(clean)) {
    throw new Error("不正な autofix ブランチ名です");
  }
  await execInDir(process.cwd(), "git", ["merge", "--no-ff", clean, "-m", `merge ${clean}`], 30_000);
  await execInDir(process.cwd(), "git", ["branch", "-d", clean], 15_000).catch(
    () => {},
  );
  const found = history.find((r) => r.branchName === clean);
  if (found) found.status = "merged";
  if (boundClient) {
    const embed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle("✅ AI 自己修復ブランチをマージしました")
      .setDescription(
        `ブランチ \`${clean}\` をマージしました。反映にはダッシュボードからビルド＆Bot 再起動を実行してください。`,
      )
      .setTimestamp();
    await sendAutoHealDiscordNotification(boundClient, embed);
  }
  return { message: `ブランチ ${clean} をマージしました（反映にはビルド＆再起動を実行してください）` };
}

export async function discardAutoHealBranch(
  branchName: string,
): Promise<{ message: string }> {
  const clean = branchName.trim();
  if (!/^autofix\/[A-Za-z0-9_-]+$/.test(clean)) {
    throw new Error("不正な autofix ブランチ名です");
  }
  await execInDir(process.cwd(), "git", ["branch", "-D", clean], 15_000).catch(
    () => {},
  );
  const found = history.find((r) => r.branchName === clean);
  if (found) found.status = "discarded";
  return { message: `ブランチ ${clean} を破棄しました` };
}

export function attachAutoHealListener(client: Client): void {
  boundClient = client;
  if (unsubLog) return;
  unsubLog = subscribeLogLine((entry) => {
    if (entry.level !== "ERROR") return;
    if (!getAutoHealConfig().enabled) return;
    const text = entry.line || "";
    if (!text.includes("dist/") && !text.includes("src/") && !text.includes("dist\\") && !text.includes("src\\")) {
      return;
    }
    void triggerAutoHealForError(client, text).catch(() => {});
  });
}

export function getAutoHealSnapshot(): {
  running: boolean;
  config: AutoHealConfig;
  history: AutoHealRunRecord[];
} {
  return {
    running: runningHeal,
    config: getAutoHealConfig(),
    history: history.slice(0, MAX_HISTORY),
  };
}

export function resetAutoHealForTests(): void {
  cachedCfg = null;
  cachedPath = "";
  runningHeal = false;
  history = [];
  lastErrorFingerprintAt.clear();
  if (unsubLog) {
    unsubLog();
    unsubLog = null;
  }
  boundClient = null;
}
