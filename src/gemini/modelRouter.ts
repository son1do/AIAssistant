import { config } from "../config.js";

export type ModelRoutingTier = "light" | "standard" | "heavy";

export interface ModelRoutingDecision {
  model: string;
  tier: ModelRoutingTier;
  reason: string;
}

const COMPLEX_PATTERN =
  /```|設計|アーキテクチャ|リファクタ|デバッグ|バグ|エラー|比較|分析|考察|詳しく|丁寧に|ステップ|アルゴリズム|コードレビュー|SQL|TypeScript|Python|数学|証明/i;

export function selectOptimalGeminiModel(input: {
  prompt: string;
  attachmentsCount?: number;
  baseModel: string;
  lightModel?: string;
}): ModelRoutingDecision {
  const prompt = input.prompt.trim();
  const attachments = input.attachmentsCount ?? 0;
  const lightModel =
    input.lightModel ||
    config.geminiFallbackModels[0] ||
    "gemini-3.8-flash";

  if (attachments > 0) {
    return {
      model: input.baseModel,
      tier: "heavy",
      reason: "ファイル・メディア添付あり",
    };
  }

  if (prompt.length >= 350 || COMPLEX_PATTERN.test(prompt)) {
    return {
      model: input.baseModel,
      tier: "heavy",
      reason: "長文または高度な推論・技術相談",
    };
  }

  if (prompt.length <= 100 && !prompt.includes("\n")) {
    return {
      model: lightModel,
      tier: "light",
      reason: "短文・シンプルな質問（軽量モデルでコスト最適化）",
    };
  }

  return {
    model: input.baseModel,
    tier: "standard",
    reason: "標準的な質問",
  };
}
