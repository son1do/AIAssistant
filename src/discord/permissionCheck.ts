import {
  PermissionFlagsBits,
  type Client,
  type Guild,
  type PermissionsBitField,
} from "discord.js";

export interface RequiredPermissionSpec {
  flag: bigint;
  name: string;
  label: string;
  featureHint: string;
}

export const REQUIRED_BOT_PERMISSIONS: readonly RequiredPermissionSpec[] = [
  {
    flag: PermissionFlagsBits.ViewChannel,
    name: "ViewChannel",
    label: "チャンネルを見る",
    featureHint: "基本動作",
  },
  {
    flag: PermissionFlagsBits.SendMessages,
    name: "SendMessages",
    label: "メッセージを送信",
    featureHint: "会話・コマンド返信",
  },
  {
    flag: PermissionFlagsBits.SendMessagesInThreads,
    name: "SendMessagesInThreads",
    label: "スレッドでメッセージを送信",
    featureHint: "/thread・TRPG・推理ゲーム",
  },
  {
    flag: PermissionFlagsBits.CreatePublicThreads,
    name: "CreatePublicThreads",
    label: "公開スレッドを作成",
    featureHint: "/thread・/rpg・/akinator 等",
  },
  {
    flag: PermissionFlagsBits.EmbedLinks,
    name: "EmbedLinks",
    label: "埋め込みリンク",
    featureHint: "Embed レポート・ゲーム盤面",
  },
  {
    flag: PermissionFlagsBits.AttachFiles,
    name: "AttachFiles",
    label: "ファイルを添付",
    featureHint: "CSV出力・写真大喜利・試聴音源",
  },
  {
    flag: PermissionFlagsBits.ReadMessageHistory,
    name: "ReadMessageHistory",
    label: "メッセージ履歴を読む",
    featureHint: "/summarize・/profile・リアクション機能",
  },
  {
    flag: PermissionFlagsBits.AddReactions,
    name: "AddReactions",
    label: "リアクションの追加",
    featureHint: "リアクション演出",
  },
];

export interface GuildPermissionCheckResult {
  guildId: string;
  guildName: string;
  missing: RequiredPermissionSpec[];
}

export function findMissingPermissions(
  permissions: Readonly<PermissionsBitField>,
): RequiredPermissionSpec[] {
  return REQUIRED_BOT_PERMISSIONS.filter(
    (spec) => !permissions.has(spec.flag),
  );
}

export function checkSingleGuildPermissions(
  guild: Guild,
): GuildPermissionCheckResult | null {
  const me = guild.members.me;
  if (!me) return null;
  const missing = findMissingPermissions(me.permissions);
  return {
    guildId: guild.id,
    guildName: guild.name,
    missing,
  };
}

export function checkAllGuildPermissions(
  client: Client,
): GuildPermissionCheckResult[] {
  const results: GuildPermissionCheckResult[] = [];
  for (const guild of client.guilds.cache.values()) {
    const res = checkSingleGuildPermissions(guild);
    if (res) results.push(res);
  }
  return results;
}

export function logGuildPermissionSelfCheck(
  client: Client,
): GuildPermissionCheckResult[] {
  const results = checkAllGuildPermissions(client);
  const withMissing = results.filter((r) => r.missing.length > 0);

  if (results.length === 0) {
    console.log("[PermCheck] 参加中のサーバーはありません。");
    return results;
  }

  if (withMissing.length === 0) {
    console.log(
      `[PermCheck] ✅ 参加中の全 ${results.length} サーバーで必要権限が揃っています。`,
    );
    return results;
  }

  for (const r of withMissing) {
    const missingText = r.missing
      .map((m) => `${m.label}(${m.name})`)
      .join(", ");
    console.warn(
      `[PermCheck] ⚠️ サーバー「${r.guildName}」(${r.guildId}) で以下の権限が不足しています: ${missingText}`,
    );
  }
  return results;
}

export function logSingleGuildPermissionCheck(guild: Guild): void {
  const res = checkSingleGuildPermissions(guild);
  if (!res) return;
  if (res.missing.length === 0) {
    console.log(
      `[PermCheck] ✅ 新規参加サーバー「${res.guildName}」(${res.guildId}) の必要権限を確認しました。`,
    );
  } else {
    const missingText = res.missing
      .map((m) => `${m.label}(${m.name})`)
      .join(", ");
    console.warn(
      `[PermCheck] ⚠️ 新規参加サーバー「${res.guildName}」(${res.guildId}) で権限が不足しています: ${missingText}`,
    );
  }
}
