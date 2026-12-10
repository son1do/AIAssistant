import {
  GuildMember,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildAmbientPanelV2Payload,
  playAmbientInGuildVc,
} from "../discord/ambientManager.js";
import {
  AMBIENT_PRESETS,
  DEFAULT_AMBIENT_VOLUME,
  getAmbientPreset,
  isAmbientPresetId,
} from "../discord/ambientSynth.js";
import { stopAmbientLoop } from "../discord/ttsManager.js";
import type { SlashCommand } from "./index.js";

export const ambientCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ambient")
    .setDescription("雨音・焚き火・カフェ雑音・Lo-Fi・波の音を VC にループ再生する作業用環境音プレイヤー")
    .addSubcommand((sub) =>
      sub
        .setName("panel")
        .setDescription("ワンタップで環境音切替＆音量調整できるコントロールパネルを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("play")
        .setDescription("指定した環境音・作業用 BGM を VC でループ再生します（未接続時は自動接続）")
        .addStringOption((opt) =>
          opt
            .setName("preset")
            .setDescription("環境音・BGM プリセット")
            .addChoices(
              ...AMBIENT_PRESETS.map((p) => ({
                name: `${p.emoji} ${p.label} — ${p.description}`,
                value: p.id,
              })),
            )
            .setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("volume")
            .setDescription(`音量（10〜100% / 既定 ${DEFAULT_AMBIENT_VOLUME}%）`)
            .setMinValue(10)
            .setMaxValue(100)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("stop")
        .setDescription("再生中の環境音・BGM を停止します"),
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
      await interaction.reply(buildAmbientPanelV2Payload(interaction.guildId));
      return;
    }

    if (sub === "stop") {
      const ok = stopAmbientLoop(interaction.guildId);
      await interaction.reply({
        content: ok
          ? "⏹️ 環境音・BGM の再生を停止しました。"
          : "ℹ️ 現在環境音は再生されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // play
    const presetId = interaction.options.getString("preset", true);
    if (!isAmbientPresetId(presetId)) {
      await interaction.reply({
        content: "⚠️ 不明な環境音プリセットです。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const volume = interaction.options.getInteger("volume") ?? undefined;
    const member =
      interaction.member instanceof GuildMember
        ? interaction.member
        : await interaction.guild.members
            .fetch(interaction.user.id)
            .catch(() => null);

    await interaction.deferReply();
    const res = await playAmbientInGuildVc({
      guild: interaction.guild,
      member,
      presetId,
      volumePct: volume,
    });
    if (!res.ok) {
      await interaction.editReply({ content: `⚠️ ${res.error}` });
      return;
    }
    const preset = getAmbientPreset(presetId);
    await interaction.editReply(buildAmbientPanelV2Payload(interaction.guildId));
    await interaction
      .followUp({
        content: `🎧 <#${res.vcId}> で **${preset.emoji} ${preset.label}**（音量 ${res.volumePct}%）のループ再生を開始しました！`,
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  },
};
