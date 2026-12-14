import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const FORBIDDEN_PATTERNS = [
  /(^|\/)\.env/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)\.github(\/|$)/i,
  /(^|\/)package-lock\.json$/i,
  /(^|\/)src\/config\.ts$/i,
  /(^|\/)src\/discord\/adminGuard\.ts$/i,
  /(^|\/)src\/web\/dashboard\/accessControl\.ts$/i,
  /(^|\/)src\/web\/dashboard\/auth\.ts$/i,
];

export function isAllowedPath(relPath, options = {}) {
  const norm = String(relPath || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .trim();
  if (!norm || norm.startsWith("/") || norm.includes("..")) return false;
  if (options.allowPackageJson && norm === "package.json") return true;
  if (norm === "package.json") return false;
  if (!/^(src|tests)\/[A-Za-z0-9_./-]+\.ts$/.test(norm)) return false;
  return !FORBIDDEN_PATTERNS.some((re) => re.test(norm));
}

export function isSafePackageJsonChange(beforeText, afterText) {
  try {
    const before = JSON.parse(beforeText);
    const after = JSON.parse(afterText);
    // scripts の改変（任意コマンド注入）を厳格に禁止
    if (JSON.stringify(before.scripts ?? {}) !== JSON.stringify(after.scripts ?? {})) {
      return false;
    }
    if (before.name !== after.name || before.type !== after.type) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function runCheck(cmd, args) {
  try {
    const out = execFileSync(cmd, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        DISCORD_TOKEN: process.env.DISCORD_TOKEN || "ci-dummy-discord-token",
        GEMINI_API_KEY: process.env.GEMINI_API_KEY || "ci-dummy-gemini-api-key",
      },
    });
    return { ok: true, output: String(out || "") };
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout) : "";
    const stderr = err?.stderr ? String(err.stderr) : "";
    return { ok: false, output: `${stdout}\n${stderr}`.trim() };
  }
}

function runAllVerificationSteps({ verifyStrictNpmCi = false } = {}) {
  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  const steps = [];
  if (verifyStrictNpmCi) {
    steps.push({ name: "npm ci", args: ["ci"] });
  }
  steps.push(
    { name: "typecheck", args: ["run", "typecheck"] },
    { name: "lint", args: ["run", "lint"] },
    { name: "test", args: ["run", "test"] },
    { name: "build", args: ["run", "build"] },
  );
  for (const step of steps) {
    const res = runCheck(npmBin, step.args);
    if (!res.ok) {
      return { ok: false, failedStep: step.name, output: res.output };
    }
  }
  return { ok: true, failedStep: null, output: "" };
}

export function extractCandidateFiles(errorOutput) {
  const found = new Set();
  const re = /\b((?:src|tests)[\\/][A-Za-z0-9_./\\-]+\.ts)\b/g;
  for (const m of String(errorOutput || "").matchAll(re)) {
    const norm = m[1].replace(/\\/g, "/");
    if (isAllowedPath(norm) && fs.existsSync(path.resolve(process.cwd(), norm))) {
      found.add(norm);
    }
  }
  return [...found].slice(0, 4);
}

function setGitHubOutput(key, value) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const clean = String(value || "").replace(/[\r\n]+/g, " ");
  fs.appendFileSync(outFile, `${key}=${clean}\n`, "utf8");
}

async function askGeminiForPlan(apiKey, prompt) {
  const ai = new GoogleGenAI({ apiKey });
  const candidateModels = [
    ...new Set(
      [
        process.env.GEMINI_MODEL?.trim(),
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
      ].filter(Boolean),
    ),
  ];
  let res = null;
  let lastErr = null;
  for (const model of candidateModels) {
    try {
      res = await ai.models.generateContent({
        model,
        contents: prompt,
      });
      console.log(`Gemini モデル ${model} で修正案を生成しました。`);
      break;
    } catch (err) {
      lastErr = err;
      console.warn(
        `モデル ${model} 呼び出し失敗のためフォールバック試行: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  if (!res) {
    throw lastErr || new Error("利用可能な Gemini モデルがありません");
  }
  const raw = res.text ?? "";
  const m = raw.trim().match(/\{[\s\S]*\}/);
  if (!m) {
    throw new Error("Gemini から有効な JSON 修正案を取得できませんでした。");
  }
  return JSON.parse(m[0]);
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "ci-dummy-gemini-api-key") {
    console.log("GEMINI_API_KEY が未設定のため CI 自動修復をスキップします。");
    setGitHubOutput("fixed", "false");
    return;
  }

  const npmCiFailed = process.env.NPM_CI_FAILED === "true";
  const npmCiErrorLogPath = process.env.NPM_CI_ERROR_LOG?.trim() || "";
  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";

  let failedStep = "";
  let failureOutput = "";
  let fileBlocks = [];

  if (npmCiFailed) {
    failedStep = "npm ci";
    failureOutput =
      npmCiErrorLogPath && fs.existsSync(npmCiErrorLogPath)
        ? fs.readFileSync(npmCiErrorLogPath, "utf8")
        : "npm ci failed with ERESOLVE or lockfile mismatch";
    console.log("失敗ステップ検出: npm ci（依存関係衝突 / lockfile 不整合モード）");
    const pkgContent = fs.readFileSync(
      path.resolve(process.cwd(), "package.json"),
      "utf8",
    );
    fileBlocks = [`=== FILE: package.json ===\n${pkgContent}`];
  } else {
    const initial = runAllVerificationSteps();
    if (initial.ok) {
      console.log("全チェックがすでに成功しているため修正不要です。");
      setGitHubOutput("fixed", "false");
      return;
    }
    failedStep = initial.failedStep || "unknown";
    failureOutput = initial.output;
    console.log(`失敗ステップ検出: ${failedStep}`);
    const candidates = extractCandidateFiles(failureOutput);
    if (candidates.length === 0) {
      console.error(
        "エラー出力から修正対象ファイル (src/ または tests/) を特定できませんでした。",
      );
      setGitHubOutput("fixed", "false");
      process.exit(1);
    }
    fileBlocks = candidates.map((rel) => {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      return `=== FILE: ${rel} ===\n${content.slice(0, 14000)}`;
    });
  }

  const prompt = [
    `CI ステップ「${failedStep}」が失敗しました。根本原因を特定し、最小限かつ安全な修正を JSON のみで返してください。`,
    npmCiFailed
      ? "注意: npm ci の依存関係衝突 (ERESOLVE) を解消するため、package.json の dependencies / devDependencies のバージョン指定のみを最小限修正してください（scripts は絶対に変更禁止、package-lock.json は後段で自動再生成します）。"
      : "注意: src/ または tests/ 配下の .ts ファイルのみを最小限修正してください。",
    "出力形式 (JSON のみ、マークダウン不可):",
    '{"reason":"原因と修正内容の要約(日本語)","commitMessage":"imperative English 1-line commit message","fileEdits":[{"path":"対象相対パス","target":"元のコード断片(完全一致)","replacement":"修正後のコード断片"}]}',
    "",
    `失敗ログ:\n${failureOutput.slice(-6000)}`,
    "",
    fileBlocks.join("\n\n"),
  ].join("\n");

  const plan = await askGeminiForPlan(apiKey, prompt);
  if (!Array.isArray(plan.fileEdits) || plan.fileEdits.length === 0) {
    console.error("fileEdits が空です。");
    setGitHubOutput("fixed", "false");
    process.exit(1);
  }

  const touched = [];
  for (const edit of plan.fileEdits) {
    if (
      !edit?.path ||
      !isAllowedPath(edit.path, { allowPackageJson: npmCiFailed })
    ) {
      console.error(`禁止または不正なパスが指定されました: ${edit?.path}`);
      execFileSync("git", ["checkout", "--", "."], { stdio: "inherit" });
      process.exit(1);
    }
    const abs = path.resolve(process.cwd(), edit.path);
    const cur = fs.readFileSync(abs, "utf8");
    if (!edit.target || !cur.includes(edit.target)) {
      console.error(`target がファイル内に見つかりません: ${edit.path}`);
      execFileSync("git", ["checkout", "--", "."], { stdio: "inherit" });
      process.exit(1);
    }
    const nextText = cur.replace(edit.target, String(edit.replacement ?? ""));
    if (edit.path === "package.json" && !isSafePackageJsonChange(cur, nextText)) {
      console.error("package.json の scripts 等への不正変更を検出したため中断します。");
      execFileSync("git", ["checkout", "--", "."], { stdio: "inherit" });
      process.exit(1);
    }
    fs.writeFileSync(abs, nextText, "utf8");
    touched.push(edit.path);
  }

  if (npmCiFailed) {
    console.log("package-lock.json を再生成しています...");
    const regen = runCheck(npmBin, ["install", "--package-lock-only"]);
    if (!regen.ok) {
      console.error("package-lock.json 再生成に失敗したためロールバックします:\n", regen.output);
      execFileSync("git", ["checkout", "--", "."], { stdio: "inherit" });
      setGitHubOutput("fixed", "false");
      process.exit(1);
    }
  }

  console.log(
    `パッチ適用完了 (${touched.join(", ")})。${npmCiFailed ? "厳格な npm ci を含む" : ""}全検証を再実行します...`,
  );
  const verified = runAllVerificationSteps({ verifyStrictNpmCi: npmCiFailed });
  if (!verified.ok) {
    console.error(
      `修正後の検証 (${verified.failedStep}) に失敗したためロールバックします。\n${verified.output.slice(-2000)}`,
    );
    execFileSync("git", ["checkout", "--", "."], { stdio: "inherit" });
    setGitHubOutput("fixed", "false");
    process.exit(1);
  }

  const commitMsg = String(plan.commitMessage || "fix CI failure automatically")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 100);
  const reason = String(plan.reason || "CI エラーを自動修復しました")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 300);

  console.log(`全検証通過！ commitMessage="${commitMsg}"`);
  setGitHubOutput("fixed", "true");
  setGitHubOutput("commit_message", commitMsg);
  setGitHubOutput("reason", reason);
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  main().catch((err) => {
    console.error("CI auto-fix error:", err);
    try {
      execFileSync("git", ["checkout", "--", "."], { stdio: "ignore" });
    } catch {
      // ignore
    }
    process.exit(1);
  });
}
