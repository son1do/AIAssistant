import { auditCommand } from "./audit.js";
import { automodCommand } from "./automod.js";
import { createGroupedSlashCommand } from "./groupedCommand.js";
import { guardCommand } from "./guard.js";
import { muteCommand } from "./mute.js";
import { purgeCommand } from "./purge.js";

/**
 * サーバーモデレーション・管理コマンド統合 (/mod)
 * audit / automod / purge / mute / guard を 1 コマンドへ集約。
 */
export const modCommand = createGroupedSlashCommand({
  name: "mod",
  description: "監査ログ・AutoMod・一括削除・ミュート・管理者ガードを管理",
  children: [
    auditCommand,
    automodCommand,
    purgeCommand,
    muteCommand,
    guardCommand,
  ],
});
