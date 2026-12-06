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
  isTrackedTempVc,
  removeTrackedTempVc,
} from "../state.js";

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

    addTrackedTempVc(created.id);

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

export async function cleanupEmptyTempVcsOnStartup(
  client: Client,
): Promise<void> {
  const trackedIds = getAllTrackedTempVcs();
  if (trackedIds.length === 0) return;

  for (const channelId of trackedIds) {
    try {
      const ch = await client.channels.fetch(channelId).catch(() => null);
      if (!ch || !ch.isVoiceBased()) {
        removeTrackedTempVc(channelId);
        continue;
      }
      if (hasNoHumanMembers(ch)) {
        await deleteTempVcIfEmpty(ch);
      }
    } catch (error) {
      console.error(`[TempVC] 起動時クリーンアップエラー (${channelId}):`, error);
    }
  }
}
