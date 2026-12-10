import { blueskyCommand } from "./bluesky.js";
import { githubCommand } from "./github.js";
import { createGroupedSlashCommand } from "./groupedCommand.js";
import { priceCommand } from "./price.js";
import { quakeCommand } from "./quake.js";
import { rssCommand } from "./rss.js";
import { steamCommand } from "./steam.js";
import { trainCommand } from "./train.js";
import { watchCommand } from "./watch.js";
import { weatherCommand } from "./weather.js";
import { webdiffCommand } from "./webdiff.js";

/**
 * 外部サービス・防災・生活監視コマンド統合 (/monitor)
 * weather / quake / train / watch / github / rss / steam / price を 1 コマンドへ集約。
 */
export const monitorCommand = createGroupedSlashCommand({
  name: "monitor",
  description:
    "天気・地震・電車・配信・GitHub・RSS・Steam・価格・Bluesky・Web差分の監視＆アラートを管理",
  children: [
    weatherCommand,
    quakeCommand,
    trainCommand,
    watchCommand,
    githubCommand,
    rssCommand,
    steamCommand,
    priceCommand,
    blueskyCommand,
    webdiffCommand,
  ],
});
