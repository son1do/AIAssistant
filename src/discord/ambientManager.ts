import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  type ButtonInteraction,
  type Guild,
} from "discord.js";
import {
  AMBIENT_PRESETS,
  DEFAULT_AMBIENT_VOLUME,
  getAmbientPreset,
  isAmbientPresetId,
  type AmbientPresetId,
} from "./ambientSynth.js";
import {
  getAmbientState,
  getTtsSessionInfo,
  isTtsActiveInGuild,
  joinTtsChannel,
  leaveTtsChannel,
  setAmbientVolume,
  startAmbientLoop,
  stopAmbientLoop,
} from "./ttsManager.js";

export const AMBIENT_BUTTON_PREFIX = "ambient:";

export function buildAmbientPanelV2Payload(guildId?: string) {
  const session = guildId ? getTtsSessionInfo(guildId) : null;
  const ambient = guildId ? getAmbientState(guildId) : null;

  const statusLine = ambient && session
    ? `🟢 再生中: **${getAmbientPreset(ambient.presetId).emoji} ${getAmbientPreset(ambient.presetId).label}**（音量 **${ambient.volumePct}%** / <#${session.voiceChannelId}>）`
    : session
      ? `⏸️ 停止中（VC 接続中: <#${session.voiceChannelId}>）— 下のボタンから環境音を選んで再生`
      : "⚪ VC 未接続 — VC に参加した状態で環境音ボタンを押すと自動接続して再生します";

  const presetRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    AMBIENT_PRESETS.map((p) =>
      new ButtonBuilder()
        .setCustomId(`${AMBIENT_BUTTON_PREFIX}play:${p.id}`)
        .setLabel(`${p.emoji} ${p.label}`)
        .setStyle(ambient?.presetId === p.id ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ),
  );

  const ctrlRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${AMBIENT_BUTTON_PREFIX}vol:-10`)
      .setLabel("🔉 音量 -10%")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!ambient),
    new ButtonBuilder()
      .setCustomId(`${AMBIENT_BUTTON_PREFIX}vol:+10`)
      .setLabel("🔊 音量 +10%")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!ambient),
    new ButtonBuilder()
      .setCustomId(`${AMBIENT_BUTTON_PREFIX}stop`)
      .setLabel("⏹️ BGM 停止")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!ambient),
    new ButtonBuilder()
      .setCustomId(`${AMBIENT_BUTTON_PREFIX}leave`)
      .setLabel("👋 VC から切断")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!session),
  );

  const container = new ContainerBuilder()
    .setAccentColor(ambient ? 0x34d399 : 0x60a5fa)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### 🎧 VC 作業用 BGM / 環境音プレイヤー\n${statusLine}`,
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(presetRow)
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(ctrlRow)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# シームレスループ再生 ・ /tts 読み上げや /sfx 効果音が入ると一時停止し終了後に自動再開",
      ),
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
  };
}

export async function playAmbientInGuildVc(input: {
  guild: Guild;
  member: GuildMember | null;
  presetId: AmbientPresetId;
  volumePct?: number;
}): Promise<{ ok: boolean; error?: string; volumePct: number; vcId?: string }> {
  const { guild, member, presetId } = input;
  const curAmb = getAmbientState(guild.id);
  const vol = Math.max(
    10,
    Math.min(100, Math.round(input.volumePct ?? curAmb?.volumePct ?? DEFAULT_AMBIENT_VOLUME)),
  );

  let vcId = getTtsSessionInfo(guild.id)?.voiceChannelId;

  if (!isTtsActiveInGuild(guild.id)) {
    const vc = member?.voice.channel;
    if (!vc) {
      return {
        ok: false,
        error: "先にボイスチャンネルに参加してから実行してください。",
        volumePct: vol,
      };
    }
    const me = guild.members.me;
    const perms = me ? vc.permissionsFor(me) : null;
    if (
      perms &&
      (!perms.has(PermissionFlagsBits.Connect) ||
        !perms.has(PermissionFlagsBits.Speak))
    ) {
      return {
        ok: false,
        error: "Bot に VC の「接続」または「発言」権限がありません。",
        volumePct: vol,
      };
    }
    try {
      await joinTtsChannel({
        voiceChannel: vc,
        announceGreeting: false,
      });
      vcId = vc.id;
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        volumePct: vol,
      };
    }
  }

  startAmbientLoop(guild.id, presetId, vol);
  return { ok: true, volumePct: vol, vcId };
}

export async function handleAmbientButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(AMBIENT_BUTTON_PREFIX)) return false;
  if (!interaction.guildId || !interaction.guild) {
    await interaction.reply({
      content: "サーバー内でのみ利用できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const parts = interaction.customId.slice(AMBIENT_BUTTON_PREFIX.length).split(":");
  const action = parts[0];

  if (action === "stop") {
    stopAmbientLoop(interaction.guildId);
    await interaction.update(buildAmbientPanelV2Payload(interaction.guildId));
    return true;
  }

  if (action === "leave") {
    leaveTtsChannel(interaction.guildId);
    await interaction.update(buildAmbientPanelV2Payload(interaction.guildId));
    return true;
  }

  if (action === "vol") {
    const delta = Number(parts[1] ?? 0);
    const cur = getAmbientState(interaction.guildId);
    if (!cur) {
      await interaction.reply({
        content: "ℹ️ 現在環境音は再生されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    setAmbientVolume(interaction.guildId, cur.volumePct + delta);
    await interaction.update(buildAmbientPanelV2Payload(interaction.guildId));
    return true;
  }

  if (action === "play") {
    const rawId = parts[1] ?? "";
    if (!isAmbientPresetId(rawId)) {
      await interaction.reply({
        content: "⚠️ 不明な環境音プリセットです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const member =
      interaction.member instanceof GuildMember
        ? interaction.member
        : await interaction.guild.members
            .fetch(interaction.user.id)
            .catch(() => null);

    await interaction.deferUpdate();
    const res = await playAmbientInGuildVc({
      guild: interaction.guild,
      member,
      presetId: rawId,
    });
    if (!res.ok) {
      await interaction.followUp({
        content: `⚠️ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.editReply(buildAmbientPanelV2Payload(interaction.guildId));
    return true;
  }

  return false;
}
