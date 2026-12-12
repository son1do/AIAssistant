import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";

const FORBIDDEN_PATTERNS = [
  /(^|\/)\.env/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)\.github(\/|$)/i,
  /(^|\/)package(-lock)?\.json$/i,
  /(^|\/)src\/config\.ts$/i,
  /(^|\/)src\/discord\/adminGuard\.ts$/i,
  /(^|\/)src\/web\/dashboard\/accessControl\.ts$/i,
  /(^|\/)src\/web\/dashboard\/auth\.ts$/i,
];

function isAllowedPath(relPath) {
  const norm = String(relPath || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .trim();
  if (!norm || norm.startsWith("/") || norm.includes("..")) return false;
  if (!/^(src|tests)\/[A-Za-z0-9_./-]+\.ts$/.test(norm)) return false;
  return !FORBIDDEN_PATTERNS.some((re) => re.test(norm));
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

function runAllVerificationSteps() {
  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  const steps = [
    { name: "typecheck", args: ["run", "typecheck"] },
    { name: "lint", args: ["run", "lint"] },
    { name: "test", args: ["run", "test"] },
    { name: "build", args: ["run", "build"] },
  ];
  for (const step of steps) {
    const res = runCheck(npmBin, step.args);
    if (!res.ok) {
      return { ok: false, failedStep: step.name, output: res.output };
    }
  }
  return { ok: true, failedStep: null, output: "" };
}

function extractCandidateFiles(errorOutput) {
  const found = new Set();
  const re = /\b((?:src|tests)[\\/][A-Za-z0-9_./\\-]+\.ts)\b/g;
  for (const m of errorOutput.matchAll(re)) {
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

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "ci-dummy-gemini-api-key") {
    console.log("GEMINI_API_KEY が未設定のため CI 自動修復をスキップします。");
    setGitHubOutput("fixed", "false");
    return;
  }

  const initial = runAllVerificationSteps();
  if (initial.ok) {
    console.log("全チェックがすでに成功しているため修正不要です。");
    setGitHubOutput("fixed", "false");
    return;
  }

  console.log(`失敗ステップ検出: ${initial.failedStep}`);
  const candidates = extractCandidateFiles(initial.output);
  if (candidates.length === 0) {
    console.error("エラー出力から修正対象ファイル (src/ または tests/) を特定できませんでした。");
    setGitHubOutput("fixed", "false");
    process.exit(1);
  }

  const fileBlocks = candidates.map((rel) => {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
    return `=== FILE: ${rel} ===\n${content.slice(0, 14000)}`;
  });

  const prompt = [
    `CI ステップ「${initial.failedStep}」が失敗しました。根本原因を特定し、最小限かつ安全な修正を JSON のみで返してください。`,
    "出力形式 (JSON のみ、マークダウン不可):",
    '{"reason":"原因と修正内容の要約(日本語)","commitMessage":"imperative English 1-line commit message","fileEdits":[{"path":"src/...またはtests/...","target":"元のコード断片(完全一致)","replacement":"修正後のコード断片"}]}',
    "",
    `失敗ログ:\n${initial.output.slice(-6000)}`,
    "",
    fileBlocks.join("\n\n"),
  ].join("\n");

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
    console.error("Gemini から有効な JSON 修正案を取得できませんでした。");
    setGitHubOutput("fixed", "false");
    process.exit(1);
  }

  const plan = JSON.parse(m[0]);
  if (!Array.isArray(plan.fileEdits) || plan.fileEdits.length === 0) {
    console.error("fileEdits が空です。");
    setGitHubOutput("fixed", "false");
    process.exit(1);
  }

  const touched = [];
  for (const edit of plan.fileEdits) {
    if (!edit?.path || !isAllowedPath(edit.path)) {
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
    fs.writeFileSync(abs, cur.replace(edit.target, String(edit.replacement ?? "")), "utf8");
    touched.push(edit.path);
  }

  console.log(`パッチ適用完了 (${touched.join(", ")})。全検証を再実行します...`);
  const verified = runAllVerificationSteps();
  if (!verified.ok) {
    console.error(`修正後の検証 (${verified.failedStep}) に失敗したためロールバックします。`);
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

main().catch((err) => {
  console.error("CI auto-fix error:", err);
  try {
    execFileSync("git", ["checkout", "--", "."], { stdio: "ignore" });
  } catch {
    // ignore
  }
  process.exit(1);
});
