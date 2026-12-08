import {
  ChannelType,
  PermissionFlagsBits,
  type Client,
  type VoiceBasedChannel,
  type VoiceState,
} from "discord.js";
import {
  addTrackedTempVc,
  getAllTrackedTempVcs,
  getGuildTempVcConfig,
  getTrackedTempVcMeta,
  isTrackedTempVc,
  removeTrackedTempVc,
} from "../state.js";

export interface ActiveTempVcSnapshot {
  channelId: string;
  channelName: string;
  guildId: string;
  guildName: string;
  ownerId: string | null;
  ownerName: string | null;
  createdAt: number | null;
  humanCount: number;
  botCount: number;
  totalMembers: number;
  userLimit: number | null;
  isEmpty: boolean;
  exists: boolean;
}

export const DEFAULT_TEMP_VC_TEMPLATE = "{user}の部屋";

export function formatTempVcName(
  template: string,
  displayName: string,
): string {
  const safeName = displayName.trim() || "メンバー";
  const base = (template.trim() || DEFAULT_TEMP_VC_TEMPLATE).replace(
    /\{user\}/gi,
    safeName,
  );
  return base.slice(0, 100);
}

function hasNoHumanMembers(channel: VoiceBasedChannel): boolean {
  for (const member of channel.members.values()) {
    if (!member.user.bot) return false;
  }
  return true;
}

async function deleteTempVcIfEmpty(channel: VoiceBasedChannel): Promise<void> {
  if (!isTrackedTempVc(channel.id)) return;
  if (!hasNoHumanMembers(channel)) return;

  try {
    await channel.delete("Join-to-Create 一時 VC が空になったため自動削除");
  } catch (error) {
    console.error(`[TempVC] 一時 VC 削除エラー (${channel.id}):`, error);
  } finally {
    removeTrackedTempVc(channel.id);
  }
}

export async function handleTempVcVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
): Promise<void> {
  const guild = newState.guild ?? oldState.guild;
  if (!guild) return;

  // 1. 退出元が一時 VC で空になっていれば削除
  if (
    oldState.channelId &&
    oldState.channelId !== newState.channelId &&
    isTrackedTempVc(oldState.channelId) &&
    oldState.channel
  ) {
    await deleteTempVcIfEmpty(oldState.channel);
  }

  // 2. ロビー VC への入室検知 → 一時 VC を自動作成して移動
  const cfg = getGuildTempVcConfig(guild.id);
  if (!cfg) return;
  if (
    !newState.channelId ||
    newState.channelId !== cfg.lobbyChannelId ||
    oldState.channelId === newState.channelId
  ) {
    return;
  }

  const member = newState.member;
  if (!member || member.user.bot) return;

  try {
    const lobby = newState.channel;
    const parentId = cfg.categoryId ?? lobby?.parentId ?? undefined;
    const channelName = formatTempVcName(
      cfg.nameTemplate,
      member.displayName || member.user.username,
    );

    const created = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildVoice,
      parent: parentId,
      userLimit: cfg.userLimit && cfg.userLimit > 0 ? cfg.userLimit : undefined,
      permissionOverwrites: [
        ...(lobby?.permissionOverwrites.cache.map((ow) => ({
          id: ow.id,
          allow: ow.allow.bitfield,
          deny: ow.deny.bitfield,
          type: ow.type,
        })) ?? []),
        {
          id: member.id,
          allow: [
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.MoveMembers,
            PermissionFlagsBits.Connect,
          ],
        },
      ],
      reason: `Join-to-Create 一時 VC 作成 (${member.user.tag})`,
    });

    addTrackedTempVc(created.id, {
      guildId: guild.id,
      ownerId: member.id,
      ownerName: member.displayName || member.user.username,
      createdAt: Date.now(),
    });

    try {
      await newState.setChannel(created);
    } catch (moveError) {
      console.error("[TempVC] メンバー移動エラー:", moveError);
      // 移動前に退出していた場合などは即座に空部屋を片付ける
      await deleteTempVcIfEmpty(created);
    }
  } catch (error) {
    console.error("[TempVC] 一時 VC 作成エラー:", error);
  }
}

export function listActiveTempVcs(client: Client): ActiveTempVcSnapshot[] {
  const trackedIds = getAllTrackedTempVcs();
  return trackedIds.map((channelId) => {
    const meta = getTrackedTempVcMeta(channelId);
    const ch = client.channels.cache.get(channelId);
    if (!ch || !ch.isVoiceBased()) {
      const guildId = meta?.guildId ?? "";
      const guild = guildId ? client.guilds.cache.get(guildId) : undefined;
      return {
        channelId,
        channelName: `#${channelId}`,
        guildId,
        guildName: guild?.name ?? (guildId || "不明"),
        ownerId: meta?.ownerId ?? null,
        ownerName: meta?.ownerName ?? null,
        createdAt: meta?.createdAt ?? null,
        humanCount: 0,
        botCount: 0,
        totalMembers: 0,
        userLimit: null,
        isEmpty: true,
        exists: false,
      };
    }

    let humanCount = 0;
    let botCount = 0;
    for (const m of ch.members.values()) {
      if (m.user.bot) botCount += 1;
      else humanCount += 1;
    }

    return {
      channelId,
      channelName: ch.name,
      guildId: ch.guild.id,
      guildName: ch.guild.name,
      ownerId: meta?.ownerId ?? null,
      ownerName: meta?.ownerName ?? null,
      createdAt: meta?.createdAt ?? ch.createdTimestamp ?? null,
      humanCount,
      botCount,
      totalMembers: humanCount + botCount,
      userLimit: ch.userLimit > 0 ? ch.userLimit : null,
      isEmpty: humanCount === 0,
      exists: true,
    };
  });
}

export async function deleteTrackedTempVc(
  client: Client,
  channelId: string,
): Promise<{ deletedDiscord: boolean; removedTracking: boolean }> {
  let deletedDiscord = false;
  try {
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (ch && ch.isVoiceBased()) {
      await ch.delete("ダッシュボードからの手動 TempVC 削除");
      deletedDiscord = true;
    }
  } catch (error) {
    console.error(`[TempVC] 手動削除エラー (${channelId}):`, error);
  }
  const removedTracking = removeTrackedTempVc(channelId);
  return { deletedDiscord, removedTracking };
}

export async function cleanupEmptyTempVcs(client: Client): Promise<{
  checked: number;
  deleted: number;
  removedStale: number;
  skippedActive: number;
}> {
  const trackedIds = getAllTrackedTempVcs();
  let deleted = 0;
  let removedStale = 0;
  let skippedActive = 0;

  for (const channelId of trackedIds) {
    try {
      const ch = await client.channels.fetch(channelId).catch(() => null);
      if (!ch || !ch.isVoiceBased()) {
        removeTrackedTempVc(channelId);
        removedStale += 1;
        continue;
      }
      if (hasNoHumanMembers(ch)) {
        await deleteTempVcIfEmpty(ch);
        deleted += 1;
      } else {
        skippedActive += 1;
      }
    } catch (error) {
      console.error(`[TempVC] クリーンアップエラー (${channelId}):`, error);
    }
  }

  return {
    checked: trackedIds.length,
    deleted,
    removedStale,
    skippedActive,
  };
}

export async function cleanupEmptyTempVcsOnStartup(
  client: Client,
): Promise<void> {
  await cleanupEmptyTempVcs(client);
}
