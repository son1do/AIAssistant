import { generateWithRetry } from "../gemini/core.js";
import {
  getChannelMemories,
  getChannelModel,
  getGuildFaqs,
  getGuildQuotes,
} from "../state.js";

export interface KnowledgeSearchHit {
  source: "faq" | "quote" | "memory";
  title: string;
  content: string;
  score: number;
}

function tokenizeJapaneseAndWords(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, " ")
    .trim();
  const tokens = new Set<string>();
  for (const part of normalized.split(" ")) {
    if (!part) continue;
    if (part.length >= 2) tokens.add(part);
    // 日本語等の連続文字列は 2-gram を展開して部分一致を拾う
    if (part.length >= 3 && /[^\x00-\x7f]/.test(part)) {
      for (let i = 0; i < part.length - 1; i++) {
        tokens.add(part.slice(i, i + 2));
      }
    }
  }
  return [...tokens];
}

function scoreTextMatch(
  queryTokens: string[],
  rawQueryLower: string,
  title: string,
  content: string,
  tags: string[] = [],
): number {
  const tLower = title.toLowerCase();
  const cLower = content.toLowerCase();
  const tagLower = tags.join(" ").toLowerCase();
  let score = 0;
  if (rawQueryLower.length >= 2) {
    if (tLower.includes(rawQueryLower)) score += 10;
    if (cLower.includes(rawQueryLower)) score += 6;
    if (tagLower.includes(rawQueryLower)) score += 8;
  }
  for (const tok of queryTokens) {
    if (tLower.includes(tok)) score += 3;
    if (tagLower.includes(tok)) score += 2.5;
    if (cLower.includes(tok)) score += 1.5;
  }
  return score;
}

export function searchGuildKnowledge(
  guildId: string,
  query: string,
  options?: { channelId?: string; topK?: number },
): KnowledgeSearchHit[] {
  const topK = options?.topK ?? 5;
  const rawLower = query.trim().toLowerCase();
  const tokens = tokenizeJapaneseAndWords(query);
  const hits: KnowledgeSearchHit[] = [];

  for (const faq of getGuildFaqs(guildId)) {
    const score = scoreTextMatch(
      tokens,
      rawLower,
      faq.title,
      faq.content,
      faq.tags,
    );
    if (score > 0) {
      hits.push({
        source: "faq",
        title: faq.title,
        content: faq.content,
        score: score + 1, // FAQ登録を少し優先
      });
    }
  }

  for (const q of getGuildQuotes(guildId)) {
    const score = scoreTextMatch(tokens, rawLower, q.authorName, q.content);
    if (score > 0) {
      hits.push({
        source: "quote",
        title: `名言 (${q.authorName} / ⭐${q.stars})`,
        content: q.content,
        score,
      });
    }
  }

  if (options?.channelId) {
    for (const mem of getChannelMemories(options.channelId)) {
      const score = scoreTextMatch(tokens, rawLower, "", mem.text);
      if (score > 0) {
        hits.push({
          source: "memory",
          title: "チャンネル記憶メモ",
          content: mem.text,
          score,
        });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}

export function buildFaqRagPrompt(
  question: string,
  hits: KnowledgeSearchHit[],
): string {
  const contextLines = hits.map(
    (h, idx) => `[${idx + 1}] (${h.source.toUpperCase()}) ${h.title}\n${h.content}`,
  );
  return [
    "以下はこの Discord サーバーに登録されている固有の FAQ・ルール・過去の名言・メモの検索結果です。",
    "これらの根拠をもとに、メンバーの質問へ日本語で分かりやすく簡潔に回答してください。",
    "根拠に記載がない事柄を勝手に創作せず、不明な場合は「登録情報には記載がありません」と正直に伝えてください。",
    "",
    "--- 参照ナレッジ ---",
    contextLines.join("\n\n"),
    "--- ここまで ---",
    "",
    `質問: ${question}`,
  ].join("\n");
}

export async function answerWithGuildFaqRag(params: {
  guildId: string;
  channelId: string;
  question: string;
}): Promise<{ answer: string; hits: KnowledgeSearchHit[]; usedModel?: string }> {
  const hits = searchGuildKnowledge(params.guildId, params.question, {
    channelId: params.channelId,
    topK: 5,
  });
  if (hits.length === 0) {
    return {
      answer:
        "📭 関連するサーバー内 FAQ・ルール・名言が見つかりませんでした。\n管理者が `/faq add` でルールや Wiki を登録すると、AI がサーバー固有の知識をもとに回答できるようになります！",
      hits: [],
    };
  }
  const prompt = buildFaqRagPrompt(params.question, hits);
  const { text, usedModel } = await generateWithRetry(
    [{ role: "user", parts: [{ text: prompt }] }],
    {
      model: getChannelModel(params.channelId),
      label: "FAQ RAG",
      systemInstruction:
        "あなたは Discord サーバーの案内係です。与えられたサーバー固有のナレッジに基づいて正確・簡潔に回答してください。",
    },
  );
  return {
    answer: text || "（回答を生成できませんでした）",
    hits,
    usedModel,
  };
}
