import { generateWithRetry } from "../gemini.js";
import { isGeminiBillingEnabled } from "../state.js";

export type EnglishUpdateSourceKind =
  | "patch_notes"
  | "github_release"
  | "tech_article";

export type BriefingImpactLevel = "high" | "medium" | "low";

export interface EnglishUpdateBriefing {
  translatedTitle: string;
  summaryLines: string[];
  impactPoints: string[];
  impactLevel: BriefingImpactLevel;
}

/**
 * タイトル＋本文が主に英語（日本語文字がほとんどなく、ASCII 英字が十分に含まれる）かを判定する。
 */
export function isLikelyEnglishText(title: string, body = ""): boolean {
  const combined = `${title || ""} ${body || ""}`
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/`[^`]*`/g, " ")
    .trim();
  if (combined.length < 12) return false;

  const jpMatches = combined.match(/[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/g);
  const enMatches = combined.match(/[A-Za-z]/g);
  const jpCount = jpMatches ? jpMatches.length : 0;
  const enCount = enMatches ? enMatches.length : 0;

  if (enCount < 20) return false;
  // 日本語文字が全体の 10% 以上あれば既に日本語記事とみなす
  const ratioJp = jpCount / Math.max(1, jpCount + enCount);
  return ratioJp < 0.1;
}

export function parseBriefingJson(
  rawText: string,
  fallbackTitle: string,
): EnglishUpdateBriefing | null {
  const jsonMatch = rawText.trim().match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]) as {
      translatedTitle?: unknown;
      summaryLines?: unknown;
      impactPoints?: unknown;
      impactLevel?: unknown;
    };
    const summaryLines = Array.isArray(parsed.summaryLines)
      ? parsed.summaryLines
          .map((s) => String(s).replace(/^[•・\-*\d.)\s]+/, "").trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];
    const impactPoints = Array.isArray(parsed.impactPoints)
      ? parsed.impactPoints
          .map((s) => String(s).replace(/^[•・\-*\d.)\s]+/, "").trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];
    if (summaryLines.length === 0) return null;

    const rawLevel = String(parsed.impactLevel ?? "medium").toLowerCase();
    const impactLevel: BriefingImpactLevel =
      rawLevel === "high" || rawLevel === "low" ? rawLevel : "medium";
    const translatedTitle =
      typeof parsed.translatedTitle === "string" && parsed.translatedTitle.trim()
        ? parsed.translatedTitle.trim().slice(0, 120)
        : fallbackTitle.slice(0, 120);

    return {
      translatedTitle,
      summaryLines,
      impactPoints,
      impactLevel,
    };
  } catch {
    return null;
  }
}

/**
 * 英語のゲームパッチノート・GitHub リリース・技術記事を
 * 「日本語 5 行まとめ ＋ 影響ポイント」に自動翻訳＆要約する。
 */
export async function generateEnglishUpdateBriefing(input: {
  sourceName: string;
  sourceKind: EnglishUpdateSourceKind;
  title: string;
  body: string;
}): Promise<EnglishUpdateBriefing | null> {
  if (!isGeminiBillingEnabled()) return null;
  if (!isLikelyEnglishText(input.title, input.body)) return null;

  const kindLabel =
    input.sourceKind === "patch_notes"
      ? "海外ゲームの公式パッチノート／アップデート情報"
      : input.sourceKind === "github_release"
        ? "海外 OSS / 開発ツールの GitHub リリースノート"
        : "海外の技術記事／公式ブログ更新";

  const impactHint =
    input.sourceKind === "patch_notes"
      ? "プレイヤーへの影響（バフ・ナーフ・環境変化・新コンテンツ・不具合修正・注意点）"
      : input.sourceKind === "github_release"
        ? "開発者・運用者への影響（破壊的変更・セキュリティ修正・新機能・移行手順）"
        : "実務・開発への影響（新機能・性能改善・非推奨化・注目ポイント）";

  const prompt = [
    `以下は「${kindLabel}」（出典: ${input.sourceName}）の英語原文です。`,
    "日本の読者向けに自動翻訳し、必ず次の JSON のみ出力してください（コードブロック不要）:",
    '{"translatedTitle":"日本語訳タイトル","summaryLines":["1行目","2行目","3行目","4行目","5行目"],"impactPoints":["影響ポイント1","影響ポイント2","影響ポイント3"],"impactLevel":"high|medium|low"}',
    "ルール:",
    "- summaryLines は必ず日本語で 5 行以内（基本 5 行、内容が少ない場合は 3〜5 行）。各行 65 文字以内で要点を端的にまとめる。",
    `- impactPoints は「${impactHint}」を 2〜3 点、各 65 文字以内で具体的に挙げる。`,
    "- impactLevel は破壊的変更・大型アプデ・重要セキュリティ修正なら high、通常アプデなら medium、軽微な修正なら low。",
    "",
    `Title: ${input.title.slice(0, 250)}`,
    `Body:\n${(input.body || "").slice(0, 3500)}`,
  ].join("\n");

  try {
    const res = await generateWithRetry(
      [{ role: "user", parts: [{ text: prompt }] }],
      { label: "EnglishUpdateBriefing" },
    );
    return parseBriefingJson(res.text, input.title);
  } catch (err) {
    console.warn(
      `[UpdateBriefing] 自動翻訳・要点生成失敗 (${input.sourceName}):`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export function buildBriefingEmbedFields(
  briefing: EnglishUpdateBriefing,
): Array<{ name: string; value: string; inline: boolean }> {
  const levelBadge =
    briefing.impactLevel === "high"
      ? "🔴 影響度: 大"
      : briefing.impactLevel === "low"
        ? "🟢 影響度: 小"
        : "🟡 影響度: 中";

  const summaryValue = briefing.summaryLines
    .map((line, i) => `${i + 1}. ${line}`)
    .join("\n")
    .slice(0, 1000);

  const fields: Array<{ name: string; value: string; inline: boolean }> = [
    {
      name: "🌐 日本語 5 行まとめ",
      value: summaryValue || "要点なし",
      inline: false,
    },
  ];

  if (briefing.impactPoints.length > 0) {
    const impactValue = briefing.impactPoints
      .map((p) => `• ${p}`)
      .join("\n")
      .slice(0, 1000);
    fields.push({
      name: `⚡ 影響ポイント（${levelBadge}）`,
      value: impactValue,
      inline: false,
    });
  }

  return fields;
}
