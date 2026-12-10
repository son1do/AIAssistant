import {
  GuildMember,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildSfxPanelV2Payload,
  playSfxInGuildVc,
} from "../discord/sfxManager.js";
import {
  getSfxPreset,
  isSfxId,
  SFX_PRESETS,
} from "../discord/sfxSynth.js";
import { enqueueTtsPcm, isTtsActiveInGuild } from "../discord/ttsManager.js";
import {
  buildVcJinglePcm,
  disableUserVcJingle,
  equipUserVcJingle,
  formatJinglePresetTag,
  FREE_JINGLE_SFX_IDS,
  PREMIUM_JINGLE_PRICE,
} from "../discord/vcJingleManager.js";
import { getGuildUserVcJingle } from "../state.js";
import type { SlashCommand } from "./index.js";

export const sfxCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("sfx")
    .setDescription("拍手・ドラムロール・ファンファーレ・クイズ正解/不正解音などの効果音を VC で再生します")
    .addSubcommand((sub) =>
      sub
        .setName("panel")
        .setDescription("ワンタップで効果音を鳴らせるサウンドボードパネルを設置します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("play")
        .setDescription("指定した効果音を VC で今すぐ再生します（未接続時は自動接続）")
        .addStringOption((opt) =>
          opt
            .setName("sound")
            .setDescription("再生する効果音")
            .addChoices(
              ...SFX_PRESETS.map((p) => ({
                name: `${p.emoji} ${p.label} — ${p.description}`,
                value: p.id,
              })),
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("jingle")
        .setDescription(
          "VC入室時に鳴る自分専用の1秒入室ジングルを設定・解放（無料3種 / プレミアム300C）",
        )
        .addStringOption((opt) =>
          opt
            .setName("action")
            .setDescription("操作（set: 設定・解放 / preview: 試聴 / status: 確認 / off: 無効化）")
            .addChoices(
              { name: "🎵 設定・コイン解放 (set)", value: "set" },
              { name: "🔊 今のVCで試聴 (preview)", value: "preview" },
              { name: "📋 設定と解放済み確認 (status)", value: "status" },
              { name: "🔇 入室ジングル OFF (off)", value: "off" },
            )
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("sound")
            .setDescription("設定・試聴する効果音（set時に指定）")
            .addChoices(
              ...SFX_PRESETS.map((p) => ({
                name: formatJinglePresetTag(p.id),
                value: p.id,
              })),
            ),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ利用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "panel") {
      await interaction.reply(buildSfxPanelV2Payload(interaction.guildId));
      return;
    }

    if (sub === "jingle") {
      const action = interaction.options.getString("action", true);
      const soundOpt = interaction.options.getString("sound");

      if (action === "status") {
        const cur = getGuildUserVcJingle(interaction.guildId, interaction.user.id);
        const unlockedSet = new Set<string>([
          ...FREE_JINGLE_SFX_IDS,
          ...(cur?.unlockedSfxIds ?? []),
        ]);
        const curText =
          cur?.enabled && isSfxId(cur.sfxId)
            ? `**ON**（${getSfxPreset(cur.sfxId).emoji} ${getSfxPreset(cur.sfxId).label}）`
            : "**OFF**";
        const unlockedText = SFX_PRESETS.filter((p) => unlockedSet.has(p.id))
          .map((p) => `${p.emoji}${p.label}`)
          .join(" / ");
        await interaction.reply({
          content: [
            `🎵 **あなたの個人専用 VC 入室ジングル**: ${curText}`,
            `🔓 **解放済み**: ${unlockedText}`,
            `💡 無料 3 種以外は初回設定時に **${PREMIUM_JINGLE_PRICE} C** で永久解放されます。`,
          ].join("\n"),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (action === "off") {
        const disabled = disableUserVcJingle(
          interaction.guildId,
          interaction.user.id,
        );
        await interaction.reply({
          content: disabled
            ? "🔇 個人専用 VC 入室ジングルを **OFF** にしました。"
            : "入室ジングルはすでに OFF です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (action === "preview") {
        const cur = getGuildUserVcJingle(interaction.guildId, interaction.user.id);
        const targetId = soundOpt || cur?.sfxId || "bell";
        if (!isSfxId(targetId)) {
          await interaction.reply({
            content: "⚠️ 不明な効果音です。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        if (!isTtsActiveInGuild(interaction.guildId)) {
          await interaction.reply({
            content:
              "⚠️ Bot が VC に接続していません。先に `/tts join` または `/sfx panel` で接続してから試聴してください。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        enqueueTtsPcm(interaction.guildId, buildVcJinglePcm(targetId));
        const p = getSfxPreset(targetId);
        await interaction.reply({
          content: `🔊 **${p.emoji} ${p.label}** の 1 秒入室ジングルを試聴再生しました！`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      // action === "set"
      if (!soundOpt || !isSfxId(soundOpt)) {
        await interaction.reply({
          content: "⚠️ 設定する効果音を `sound` オプションで指定してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const res = equipUserVcJingle({
        guildId: interaction.guildId,
        userId: interaction.user.id,
        userName: interaction.user.displayName || interaction.user.username,
        sfxId: soundOpt,
      });
      if (!res.ok) {
        await interaction.reply({
          content: `⚠️ ${res.error}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const p = getSfxPreset(soundOpt);
      await interaction.reply({
        content: res.unlockedNow
          ? `🎉 **${res.cost} C** を消費して **${p.emoji} ${p.label}** を解放し、あなたの VC 入室ジングルに設定しました！（残高: **${res.balanceAfter?.toLocaleString() ?? 0} C**）`
          : `🎵 あなたの VC 入室ジングルを **${p.emoji} ${p.label}** に設定しました！Bot がいる VC に入室すると 1 秒だけ鳴ります。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // play
    const soundId = interaction.options.getString("sound", true);
    if (!isSfxId(soundId)) {
      await interaction.reply({
        content: "⚠️ 不明な効果音です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const member =
      interaction.member instanceof GuildMember
        ? interaction.member
        : await interaction.guild.members
            .fetch(interaction.user.id)
            .catch(() => null);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await playSfxInGuildVc({
      guild: interaction.guild,
      member,
      sfxId: soundId,
    });
    if (!res.ok) {
      await interaction.editReply({ content: `⚠️ ${res.error}` });
      return;
    }
    const preset = getSfxPreset(soundId);
    await interaction.editReply({
      content: `🔊 **${preset.emoji} ${preset.label}** を VC で再生しました！`,
    });
  },
};
