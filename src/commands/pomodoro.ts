import {
  GuildMember,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  AMBIENT_PRESETS,
  type AmbientPresetId,
} from "../discord/ambientSynth.js";
import {
  buildPomodoroPanelV2Payload,
  getPomodoroSession,
  startPomodoroSession,
  stopPomodoroSession,
} from "../discord/pomodoroManager.js";
import type { SlashCommand } from "./index.js";

export const pomodoroCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("pomodoro")
    .setDescription(
      "VCで作業通話ポモドーロタイマー（環境音自動ループ＋休憩チャイム＆音声案内）を実行します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("ポモドーロタイマーを開始します（既定: 25分作業 / 5分休憩 × 4サイクル）")
        .addIntegerOption((opt) =>
          opt
            .setName("work")
            .setDescription("作業時間（分・5〜90・既定: 25）")
            .setMinValue(5)
            .setMaxValue(90),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("break")
            .setDescription("休憩時間（分・1〜30・既定: 5）")
            .setMinValue(1)
            .setMaxValue(30),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("cycles")
            .setDescription("サイクル数（1〜12・既定: 4）")
            .setMinValue(1)
            .setMaxValue(12),
        )
        .addStringOption((opt) =>
          opt
            .setName("ambient")
            .setDescription("作業中に流す環境音（既定: Lo-Fi Chill）")
            .addChoices(
              ...AMBIENT_PRESETS.map((p) => ({
                name: `${p.emoji} ${p.label}`,
                value: p.id,
              })),
              { name: "🔇 BGM なし", value: "none" },
            ),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("volume")
            .setDescription("環境音の音量（10〜100%・既定: 30）")
            .setMinValue(10)
            .setMaxValue(100),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("進行中のポモドーロタイマーのコントロールパネルを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("stop")
        .setDescription("進行中のポモドーロタイマーを終了します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const current = getPomodoroSession(interaction.guildId);
      if (!current) {
        await interaction.reply({
          content:
            "現在進行中のポモドーロタイマーはありません。`/pomodoro start` で開始できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply(buildPomodoroPanelV2Payload(current));
      return;
    }

    if (sub === "stop") {
      const stopped = stopPomodoroSession(interaction.guildId);
      await interaction.reply({
        content: stopped
          ? "⏹️ ポモドーロタイマーと作業用環境音を終了しました。お疲れ様でした！"
          : "現在進行中のポモドーロタイマーはありません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "start"
    const member =
      interaction.member instanceof GuildMember ? interaction.member : null;
    const workMinutes = interaction.options.getInteger("work") ?? 25;
    const breakMinutes = interaction.options.getInteger("break") ?? 5;
    const totalCycles = interaction.options.getInteger("cycles") ?? 4;
    const ambientPreset =
      (interaction.options.getString("ambient") as AmbientPresetId | "none" | null) ??
      "lofi";
    const volumePct = interaction.options.getInteger("volume") ?? 30;

    await interaction.deferReply();
    const res = await startPomodoroSession({
      guild: interaction.guild,
      member,
      textChannelId: interaction.channelId,
      hostId: interaction.user.id,
      workMinutes,
      breakMinutes,
      totalCycles,
      ambientPreset,
      volumePct,
      client: interaction.client,
    });

    if (!res.ok || !res.session) {
      await interaction.editReply(`⚠️ ${res.error ?? "開始に失敗しました"}`);
      return;
    }

    const msg = await interaction.editReply(
      buildPomodoroPanelV2Payload(res.session),
    );
    res.session.panelMessage = msg;
  },
};
