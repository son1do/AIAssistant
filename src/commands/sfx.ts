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
