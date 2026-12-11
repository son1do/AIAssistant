import {
  ChannelType,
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

export interface ChannelPermissionCheckEntry {
  guildId: string;
  guildName: string;
  channelId: string;
  channelName: string;
  channelKind: "text" | "voice";
  checks: {
    view: boolean;
    send: boolean;
    embed: boolean | null;
    attach: boolean | null;
    thread: boolean | null;
    connect: boolean | null;
    speak: boolean | null;
    move: boolean | null;
  };
  missing: string[];
  affectedFeatures: string[];
}

export function evaluateChannelPermissions(
  channelKind: "text" | "voice",
  permissions: Pick<Readonly<PermissionsBitField>, "has">,
): Pick<ChannelPermissionCheckEntry, "checks" | "missing" | "affectedFeatures"> {
  const view = permissions.has(PermissionFlagsBits.ViewChannel);
  const send = permissions.has(PermissionFlagsBits.SendMessages);

  if (channelKind === "text") {
    const embed = permissions.has(PermissionFlagsBits.EmbedLinks);
    const attach = permissions.has(PermissionFlagsBits.AttachFiles);
    const thread =
      permissions.has(PermissionFlagsBits.CreatePublicThreads) &&
      permissions.has(PermissionFlagsBits.SendMessagesInThreads);
    const missing: string[] = [];
    const affectedFeatures: string[] = [];
    if (!view) {
      missing.push("閲覧");
      affectedFeatures.push("チャンネル認識・全機能");
    }
    if (!send) {
      missing.push("送信");
      affectedFeatures.push("返信・通知・コマンド出力");
    }
    if (!embed) {
      missing.push("Embed");
      affectedFeatures.push("レポート・ゲーム盤面・通知カード");
    }
    if (!attach) {
      missing.push("ファイル添付");
      affectedFeatures.push("写真大喜利・PNG新聞・音声添付");
    }
    if (!thread) {
      missing.push("スレッド作成");
      affectedFeatures.push("/thread・TRPG・自動スレッド");
    }
    return {
      checks: {
        view,
        send,
        embed,
        attach,
        thread,
        connect: null,
        speak: null,
        move: null,
      },
      missing,
      affectedFeatures,
    };
  }

  const connect = permissions.has(PermissionFlagsBits.Connect);
  const speak = permissions.has(PermissionFlagsBits.Speak);
  const move = permissions.has(PermissionFlagsBits.MoveMembers);
  const missing: string[] = [];
  const affectedFeatures: string[] = [];
  if (!view) {
    missing.push("閲覧");
    affectedFeatures.push("VC 認識・通話統計");
  }
  if (!connect) {
    missing.push("VC接続");
    affectedFeatures.push("/tts・/music・/sfx・/ambient・/pomodoro");
  }
  if (!speak) {
    missing.push("発言");
    affectedFeatures.push("VC 音声再生（TTS/音楽/効果音）");
  }
  if (!move) {
    missing.push("メンバー移動");
    affectedFeatures.push("TempVC・チーム自動移動");
  }
  if (!send) {
    missing.push("送信");
    affectedFeatures.push("VC 内チャット通知");
  }
  return {
    checks: {
      view,
      send,
      embed: null,
      attach: null,
      thread: null,
      connect,
      speak,
      move,
    },
    missing,
    affectedFeatures,
  };
}

export function checkAllChannelPermissions(
  client: Client,
): ChannelPermissionCheckEntry[] {
  const entries: ChannelPermissionCheckEntry[] = [];
  for (const guild of client.guilds.cache.values()) {
    const me = guild.members.me;
    if (!me) continue;
    for (const ch of guild.channels.cache.values()) {
      const isText =
        ch.type === ChannelType.GuildText ||
        ch.type === ChannelType.GuildAnnouncement ||
        ch.type === ChannelType.GuildForum;
      const isVoice =
        ch.type === ChannelType.GuildVoice ||
        ch.type === ChannelType.GuildStageVoice;
      if (!isText && !isVoice) continue;
      if (!("permissionsFor" in ch) || typeof ch.permissionsFor !== "function") {
        continue;
      }
      const perms = ch.permissionsFor(me);
      if (!perms) continue;
      const channelKind: "text" | "voice" = isVoice ? "voice" : "text";
      const evaluated = evaluateChannelPermissions(channelKind, perms);
      entries.push({
        guildId: guild.id,
        guildName: guild.name,
        channelId: ch.id,
        channelName: ch.name,
        channelKind,
        ...evaluated,
      });
    }
  }
  return entries.sort((a, b) => {
    if (b.missing.length !== a.missing.length) {
      return b.missing.length - a.missing.length;
    }
    return `${a.guildName}/${a.channelKind}/${a.channelName}`.localeCompare(
      `${b.guildName}/${b.channelKind}/${b.channelName}`,
    );
  });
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
