import {
  GuildMember,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildMusicPanelV2Payload,
  buildMusicQueueText,
  enqueueMusicTrack,
  ensureVcJoinedForMusic,
  formatLoopModeLabel,
  formatTrackDuration,
  resolveMusicTrack,
  setMusicLoopMode,
  setMusicVolume,
  skipMusicTrack,
  stopMusicPlayer,
  toggleMusicPause,
  type MusicLoopMode,
} from "../discord/musicManager.js";
import type { SlashCommand } from "./index.js";

export const musicCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("music")
    .setDescription(
      "VCに接続されたBotから音楽を再生します（曲名検索・音楽ファイル添付・音声URL・YouTube対応）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("join")
        .setDescription("自分のいるボイスチャンネルに Web DJ ブース（音楽Bot）を接続します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("play")
        .setDescription("音楽を再生またはキューへ追加します（未接続時はVCへ自動接続）")
        .addStringOption((opt) =>
          opt
            .setName("query")
            .setDescription("曲名・アーティスト名、音声ファイルの直接URL、またはYouTube URL")
            .setMaxLength(300),
        )
        .addAttachmentOption((opt) =>
          opt
            .setName("file")
            .setDescription("再生したい音楽ファイル（.mp3 / .m4a / .wav / .ogg / .flac）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("panel")
        .setDescription("現在再生中の曲と操作ボタン（再生/スキップ/ループ/音量）パネルを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("queue")
        .setDescription("再生中および待機キューの曲一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("skip")
        .setDescription("現在再生中の曲をスキップして次の曲を再生します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("pause")
        .setDescription("再生中の一時停止／再開を切り替えます"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("loop")
        .setDescription("ループモードを切り替えます")
        .addStringOption((opt) =>
          opt
            .setName("mode")
            .setDescription("ループモード")
            .addChoices(
              { name: "➡️ ループ OFF", value: "off" },
              { name: "🔂 1曲ループ", value: "track" },
              { name: "🔁 キュー全体ループ", value: "queue" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("volume")
        .setDescription("音楽の再生音量を変更します（1〜100%）")
        .addIntegerOption((opt) =>
          opt
            .setName("percent")
            .setDescription("音量（1〜100%）")
            .setMinValue(1)
            .setMaxValue(100)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("stop")
        .setDescription("音楽の再生を停止してキューを空にします")
        .addBooleanOption((opt) =>
          opt
            .setName("leave")
            .setDescription("あわせて VC からも切断する（既定: false）"),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ利用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const gid = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "join") {
      const member =
        interaction.member instanceof GuildMember
          ? interaction.member
          : await interaction.guild.members
              .fetch(interaction.user.id)
              .catch(() => null);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const vcJoin = await ensureVcJoinedForMusic({
        guild: interaction.guild,
        member,
        textChannelId: interaction.channelId,
        moveIfDifferent: true,
      });
      if (!vcJoin.ok) {
        await interaction.editReply(`⚠️ ${vcJoin.error}`);
        return;
      }
      if (vcJoin.alreadyJoined) {
        await interaction.editReply(
          `🎵 すでに <#${vcJoin.vcId}> に接続済みです。Web DJ ブースからそのまま操作できます。`,
        );
      } else if (vcJoin.moved) {
        await interaction.editReply(
          `🎵 <#${vcJoin.vcId}> へ移動して Web DJ ブースを接続しました！`,
        );
      } else {
        await interaction.editReply(
          `🎵 <#${vcJoin.vcId}> に Web DJ ブースを接続しました！Web DJ ブースから曲の再生・キュー操作ができます。`,
        );
      }
      return;
    }

    if (sub === "panel") {
      await interaction.reply(buildMusicPanelV2Payload(gid));
      return;
    }

    if (sub === "queue") {
      await interaction.reply({
        content: buildMusicQueueText(gid),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "skip") {
      const skipped = skipMusicTrack(gid);
      await interaction.reply({
        content: skipped
          ? `⏭️ **${skipped.title}** をスキップしました。`
          : "現在再生中の曲はありません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "pause") {
      const paused = toggleMusicPause(gid);
      if (paused === null) {
        await interaction.reply({
          content: "現在再生中の曲はありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: paused ? "⏸️ 音楽を一時停止しました。" : "▶️ 音楽を再開しました。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "loop") {
      const mode = interaction.options.getString("mode", true) as MusicLoopMode;
      const applied = setMusicLoopMode(gid, mode);
      await interaction.reply({
        content: `ループ設定を **${formatLoopModeLabel(applied)}** に変更しました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "volume") {
      const pct = interaction.options.getInteger("percent", true);
      const applied = setMusicVolume(gid, pct);
      await interaction.reply({
        content: `🔊 音楽の音量を **${applied}%** に設定しました（次の曲から反映されます）。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "stop") {
      const leave = interaction.options.getBoolean("leave") ?? false;
      stopMusicPlayer(gid, leave);
      await interaction.reply({
        content: leave
          ? "⏹️ 音楽再生を停止し、VC から切断しました。"
          : "⏹️ 音楽再生を停止し、キューをクリアしました。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "play"
    const query = interaction.options.getString("query")?.trim() || undefined;
    const file = interaction.options.getAttachment("file");
    if (!query && !file) {
      await interaction.reply({
        content:
          "⚠️ `query`（曲名・音声 URL・YouTube URL）または `file`（音楽ファイル添付）のいずれかを指定してください。",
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

    await interaction.deferReply();

    const vcJoin = await ensureVcJoinedForMusic({
      guild: interaction.guild,
      member,
      textChannelId: interaction.channelId,
    });
    if (!vcJoin.ok) {
      await interaction.editReply(`⚠️ ${vcJoin.error}`);
      return;
    }

    const requester = interaction.user.displayName || interaction.user.username;
    const resolved = await resolveMusicTrack({
      query,
      attachment: file,
      requestedBy: requester,
    });
    if (!resolved.ok || !resolved.track) {
      await interaction.editReply(
        `⚠️ ${resolved.error ?? "楽曲の読み込みに失敗しました。"}`,
      );
      return;
    }

    const enq = enqueueMusicTrack(gid, resolved.track);
    if (enq.error) {
      await interaction.editReply(`⚠️ ${enq.error}`);
      return;
    }

    if (enq.startedImmediately) {
      await interaction.editReply(buildMusicPanelV2Payload(gid));
    } else {
      await interaction.editReply(
        `🎵 キュー #${enq.position} に追加しました: **${resolved.track.title}** — ${resolved.track.artist}（${formatTrackDuration(resolved.track.durationSec)} / ${resolved.track.sourceLabel}）`,
      );
    }
  },
};
