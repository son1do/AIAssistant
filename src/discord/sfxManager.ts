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
  getSfxPreset,
  isSfxId,
  SFX_PRESETS,
  synthesizeSfxPcm,
  type SfxId,
} from "./sfxSynth.js";
import {
  enqueueTtsPcm,
  getTtsSessionInfo,
  isTtsActiveInGuild,
  joinTtsChannel,
  leaveTtsChannel,
  skipTtsCurrent,
} from "./ttsManager.js";

export const SFX_BUTTON_PREFIX = "sfx:";

export function buildSfxPanelV2Payload(guildId?: string) {
  const session = guildId ? getTtsSessionInfo(guildId) : null;
  const statusLine = session
    ? `🟢 VC 接続中 (<#${session.voiceChannelId}>) — ボタンを押すと即再生されます`
    : "⚪ VC 未接続 — VC に入った状態でボタンを押すと自動接続して再生します";

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    SFX_PRESETS.slice(0, 5).map((p) =>
      new ButtonBuilder()
        .setCustomId(`${SFX_BUTTON_PREFIX}play:${p.id}`)
        .setLabel(`${p.emoji} ${p.label}`)
        .setStyle(p.id === "correct" ? ButtonStyle.Success : p.id === "wrong" ? ButtonStyle.Danger : ButtonStyle.Primary),
    ),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    SFX_PRESETS.slice(5, 10).map((p) =>
      new ButtonBuilder()
        .setCustomId(`${SFX_BUTTON_PREFIX}play:${p.id}`)
        .setLabel(`${p.emoji} ${p.label}`)
        .setStyle(ButtonStyle.Secondary),
    ),
  );

  const ctrlRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${SFX_BUTTON_PREFIX}skip`)
      .setLabel("⏭️ 再生スキップ")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${SFX_BUTTON_PREFIX}leave`)
      .setLabel("👋 VC から切断")
      .setStyle(ButtonStyle.Danger),
  );

  const container = new ContainerBuilder()
    .setAccentColor(session ? 0x34d399 : 0x60a5fa)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### 🔊 VC 効果音・サウンドボード\n${statusLine}`,
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(row1, row2)
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(ctrlRow)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# /tts の VC 接続と共有再生 ・ VC が無人になると自動退出",
      ),
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
  };
}

export async function playSfxInGuildVc(input: {
  guild: Guild;
  member: GuildMember | null;
  sfxId: SfxId;
}): Promise<{ ok: boolean; error?: string; autoJoinedVcId?: string }> {
  const { guild, member, sfxId } = input;
  let autoJoinedVcId: string | undefined;

  if (!isTtsActiveInGuild(guild.id)) {
    const vc = member?.voice.channel;
    if (!vc) {
      return {
        ok: false,
        error: "先にボイスチャンネルに参加してからボタンを押してください。",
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
      };
    }
    try {
      await joinTtsChannel({
        voiceChannel: vc,
        announceGreeting: false,
      });
      autoJoinedVcId = vc.id;
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const pcm = synthesizeSfxPcm(sfxId);
  enqueueTtsPcm(guild.id, pcm);
  return { ok: true, autoJoinedVcId };
}

export async function handleSfxButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(SFX_BUTTON_PREFIX)) return false;
  if (!interaction.guildId || !interaction.guild) {
    await interaction.reply({
      content: "サーバー内でのみ利用できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const parts = interaction.customId.slice(SFX_BUTTON_PREFIX.length).split(":");
  const action = parts[0];

  if (action === "skip") {
    const ok = skipTtsCurrent(interaction.guildId, false);
    await interaction.reply({
      content: ok ? "⏭️ 再生中の音声をスキップしました。" : "ℹ️ 現在 VC に接続していません。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "leave") {
    const ok = leaveTtsChannel(interaction.guildId);
    if (ok) {
      await interaction.update(buildSfxPanelV2Payload(interaction.guildId));
    } else {
      await interaction.reply({
        content: "ℹ️ 現在 VC に接続していません。",
        flags: MessageFlags.Ephemeral,
      });
    }
    return true;
  }

  if (action === "play") {
    const rawId = parts[1] ?? "";
    if (!isSfxId(rawId)) {
      await interaction.reply({
        content: "⚠️ 不明な効果音です。",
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

    const alreadyConnected = isTtsActiveInGuild(interaction.guildId);
    if (alreadyConnected) {
      await interaction.deferUpdate();
      const res = await playSfxInGuildVc({
        guild: interaction.guild,
        member,
        sfxId: rawId,
      });
      if (!res.ok) {
        await interaction.followUp({
          content: `⚠️ ${res.error}`,
          flags: MessageFlags.Ephemeral,
        });
      }
      return true;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await playSfxInGuildVc({
      guild: interaction.guild,
      member,
      sfxId: rawId,
    });
    if (!res.ok) {
      await interaction.editReply({ content: `⚠️ ${res.error}` });
      return true;
    }
    const preset = getSfxPreset(rawId);
    await interaction.editReply({
      content: `🔊 <#${res.autoJoinedVcId}> に接続して **${preset.emoji} ${preset.label}** を再生しました！`,
    });
    await interaction.message
      .edit(buildSfxPanelV2Payload(interaction.guildId))
      .catch(() => {});
    return true;
  }

  return false;
}
