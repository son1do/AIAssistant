import { registerInterval } from "./schedulerRegistry.js";
import type { Client } from "discord.js";
import { searchWithGeminiStream } from "../gemini.js";
import {
  getAllDigests,
  markDigestSent,
  type DigestConfig,
} from "../state.js";
import { splitMessage } from "../utils.js";
import {
  formatLocalDateKey,
  formatLocalTimeHHMM,
} from "./digestTime.js";

const CHECK_INTERVAL_MS = 30_000;
const MAX_DISPLAY_SOURCES = 5;

export async function generateDigestMessage(
  digest: DigestConfig,
  now = new Date(),
): Promise<string> {
  const dateLabel = `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}`;
  const query = `今日（${dateLabel}）の最新情報として、以下の内容を読みやすい日本語の箇条書きダイジェストにまとめてください。\n内容: ${digest.topic}`;

  const { answer, sources } = await searchWithGeminiStream(
    digest.channelId,
    query,
  );

  let fullOutput = `📰 **デイリーダイジェスト（${dateLabel}）**\nテーマ: ${digest.topic}\n\n${answer}`;
  if (sources.length > 0) {
    const sourceLines = sources
      .slice(0, MAX_DISPLAY_SOURCES)
      .map((s) => `• [${s.title}](<${s.uri}>)`);
    fullOutput += `\n\n**📚 出典・参考リンク**\n${sourceLines.join("\n")}`;
  }

  return fullOutput;
}

async function processDueDigests(client: Client): Promise<void> {
  const now = new Date();
  const todayKey = formatLocalDateKey(now);
  const currentHHMM = formatLocalTimeHHMM(now);

  for (const digest of getAllDigests()) {
    if (digest.time !== currentHHMM) continue;
    if (digest.lastSentDate === todayKey) continue;

    // 二重送信を防ぐため先に記録
    markDigestSent(digest.channelId, todayKey);
    console.log(
      `[Digest] 定期配信を開始: channel=${digest.channelId} time=${digest.time}`,
    );

    try {
      const channel = await client.channels.fetch(digest.channelId);
      if (!channel || !channel.isTextBased() || !("send" in channel)) {
        continue;
      }

      const content = await generateDigestMessage(digest, now);
      const chunks = splitMessage(content);
      for (const chunk of chunks) {
        await channel.send(chunk);
      }
      console.log(`[Digest] 定期配信完了: channel=${digest.channelId}`);
    } catch (error) {
      console.error(
        `[Digest] 定期配信エラー (channel=${digest.channelId}):`,
        error,
      );
    }
  }
}

export function startDigestScheduler(client: Client): void {
  void processDueDigests(client);
  registerInterval("daily-digest", CHECK_INTERVAL_MS, () => {
    void processDueDigests(client);
  });
}
