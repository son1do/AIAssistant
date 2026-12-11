import {
  ChannelType,
  EmbedBuilder,
  GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  GEMINI_TTS_VOICES,
  LOCAL_TTS_VOICES,
  VOICEVOX_TTS_VOICES,
} from "../discord/ttsEngine.js";
import {
  getTtsSessionInfo,
  joinTtsChannel,
  leaveTtsChannel,
  setTtsReadingEnabled,
  skipTtsCurrent,
} from "../discord/ttsManager.js";
import {
  getGuildTtsConfig,
  removeGuildTtsDictionaryWord,
  setGuildTtsDictionaryWord,
  updateGuildTtsConfig,
  type TtsEngineType,
} from "../state.js";
import type { SlashCommand } from "./index.js";

function engineLabel(engine: TtsEngineType): string {
  if (engine === "gemini") return "✨ Gemini AI 音声 (TTS)";
  if (engine === "voicevox") return "🎙️ VOICEVOX (ローカル)";
  return "💻 Windows 標準音声 (無料・低遅延)";
}

export const ttsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("tts")
    .setDescription("VC に参加して VC 内チャットや指定チャンネルの文字を音声読み上げします")
    .addSubcommand((sub) =>
      sub
        .setName("join")
        .setDescription("現在参加中の VC に Bot を接続し、VC 内チャットの読み上げを開始します")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("VC 内チャットに加えて読み上げるテキストチャンネル（任意）")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildVoice,
              ChannelType.PublicThread,
              ChannelType.PrivateThread,
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("leave")
        .setDescription("VC から切断して読み上げを終了します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("skip")
        .setDescription("現在読み上げ中の音声をスキップします")
        .addBooleanOption((opt) =>
          opt
            .setName("clear_queue")
            .setDescription("待機中の読み上げキューもすべてクリアする")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("voice")
        .setDescription("読み上げエンジン・話者・速度を変更します")
        .addStringOption((opt) =>
          opt
            .setName("engine")
            .setDescription("音声合成エンジン")
            .addChoices(
              { name: "💻 Windows 標準音声（無料・低遅延・おすすめ）", value: "local" },
              { name: "✨ Gemini AI 音声（自然な AI 音声・API 課金対象）", value: "gemini" },
              { name: "🎙️ VOICEVOX（ローカル起動時・無料）", value: "voicevox" },
            )
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("voice")
            .setDescription("話者プリセット（例: Kore / Puck / Haruka / 3 など）")
            .setAutocomplete(true)
            .setRequired(false),
        )
        .addNumberOption((opt) =>
          opt
            .setName("speed")
            .setDescription("読み上げ速度（0.5〜2.0 / 既定 1.0）")
            .setMinValue(0.5)
            .setMaxValue(2.0)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("on")
        .setDescription("接続中の VC でテキスト自動読み上げ（TTS）を有効にします"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("接続中の VC でテキスト自動読み上げ（TTS）を無効にします"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("config")
        .setDescription("入退出読み上げ・発言者名・文字数上限を設定します")
        .addBooleanOption((opt) =>
          opt
            .setName("join_leave")
            .setDescription("メンバーの VC 入退出を読み上げる")
            .setRequired(false),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("author_name")
            .setDescription("メッセージの前に発言者名を読み上げる")
            .setRequired(false),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("max_length")
            .setDescription("1 メッセージの最大読み上げ文字数（20〜300 / 既定 120）")
            .setMinValue(20)
            .setMaxValue(300)
            .setRequired(false),
        ),
    )
    .addSubcommandGroup((group) =>
      group
        .setName("dict")
        .setDescription("サーバー別の読み方辞書を管理します")
        .addSubcommand((sub) =>
          sub
            .setName("add")
            .setDescription("単語の読み方を登録・更新します")
            .addStringOption((opt) =>
              opt
                .setName("word")
                .setDescription("変換前の単語（例: 草、GG、w）")
                .setMaxLength(50)
                .setRequired(true),
            )
            .addStringOption((opt) =>
              opt
                .setName("reading")
                .setDescription("読み方（例: わら、グッドゲーム）")
                .setMaxLength(80)
                .setRequired(true),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName("list")
            .setDescription("登録されている読み方辞書を一覧表示します"),
        )
        .addSubcommand((sub) =>
          sub
            .setName("remove")
            .setDescription("登録済みの単語を辞書から削除します")
            .addStringOption((opt) =>
              opt
                .setName("word")
                .setDescription("削除する単語")
                .setAutocomplete(true)
                .setRequired(true),
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在の VC 接続状態と読み上げ設定を表示します"),
    ),

  async autocomplete(interaction) {
    if (!interaction.guildId) return;
    const focused = interaction.options.getFocused(true);
    const cfg = getGuildTtsConfig(interaction.guildId);

    if (focused.name === "voice") {
      const selectedEngine =
        (interaction.options.getString("engine") as TtsEngineType | null) ??
        cfg.engine;
      const presets =
        selectedEngine === "gemini"
          ? GEMINI_TTS_VOICES
          : selectedEngine === "voicevox"
            ? VOICEVOX_TTS_VOICES
            : LOCAL_TTS_VOICES;
      const q = focused.value.toLowerCase();
      const matched = presets
        .filter(
          (p) =>
            p.id.toLowerCase().includes(q) ||
            p.label.toLowerCase().includes(q),
        )
        .slice(0, 25)
        .map((p) => ({ name: p.label, value: p.id }));
      await interaction.respond(matched);
      return;
    }

    if (focused.name === "word") {
      const q = focused.value.toLowerCase();
      const matched = Object.entries(cfg.dictionary)
        .filter(
          ([w, r]) =>
            w.toLowerCase().includes(q) || r.toLowerCase().includes(q),
        )
        .slice(0, 25)
        .map(([w, r]) => ({ name: `${w} → ${r}`.slice(0, 100), value: w }));
      await interaction.respond(matched);
    }
  },

  async execute(interaction) {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ利用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    if (group === "dict") {
      if (sub === "add") {
        const word = interaction.options.getString("word", true).trim();
        const reading = interaction.options.getString("reading", true).trim();
        if (!word || !reading) {
          await interaction.reply({
            content: "単語と読み方をどちらも入力してください。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const next = setGuildTtsDictionaryWord(guildId, word, reading);
        await interaction.reply({
          content: `📖 読み上げ辞書に登録しました: \`${word}\` → **${reading}**（登録数: ${Object.keys(next.dictionary).length}件）`,
        });
        return;
      }

      if (sub === "remove") {
        const word = interaction.options.getString("word", true).trim();
        const removed = removeGuildTtsDictionaryWord(guildId, word);
        await interaction.reply({
          content: removed
            ? `🗑️ 読み上げ辞書から \`${word}\` を削除しました。`
            : `⚠️ \`${word}\` は辞書に登録されていません。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const cfg = getGuildTtsConfig(guildId);
      const entries = Object.entries(cfg.dictionary);
      const embed = new EmbedBuilder()
        .setTitle("📖 読み上げ辞書一覧")
        .setColor(0x5865f2)
        .setDescription(
          entries.length === 0
            ? "まだ単語は登録されていません。`/tts dict add` で登録できます。"
            : entries
                .slice(0, 40)
                .map(([w, r]) => `• \`${w}\` → **${r}**`)
                .join("\n"),
        )
        .setFooter({ text: `登録件数: ${entries.length} 件` });
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "join") {
      const member =
        interaction.member instanceof GuildMember
          ? interaction.member
          : await interaction.guild.members
              .fetch(interaction.user.id)
              .catch(() => null);
      const voiceChannel = member?.voice.channel;
      if (!voiceChannel) {
        await interaction.reply({
          content: "⚠️ 先にボイスチャンネルに参加してから `/tts join` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const me = interaction.guild.members.me;
      const perms = me ? voiceChannel.permissionsFor(me) : null;
      if (
        perms &&
        (!perms.has(PermissionFlagsBits.Connect) ||
          !perms.has(PermissionFlagsBits.Speak))
      ) {
        await interaction.reply({
          content:
            "⚠️ Bot にボイスチャンネルへの「接続 (Connect)」または「発言 (Speak)」権限がありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const extraCh = interaction.options.getChannel("channel");
      await interaction.deferReply();
      try {
        const session = await joinTtsChannel({
          voiceChannel,
          extraTextChannelId:
            extraCh && extraCh.id !== voiceChannel.id ? extraCh.id : undefined,
        });
        const cfg = getGuildTtsConfig(guildId);
        const targetMentions = session.textChannelIds
          .map((id) => `<#${id}>`)
          .join(" / ");
        const embed = new EmbedBuilder()
          .setTitle("🎙️ VC に接続しました（自動読み上げ: OFF）")
          .setColor(0x60a5fa)
          .addFields(
            { name: "接続先 VC", value: `<#${session.voiceChannelId}>`, inline: true },
            { name: "読み上げ対象チャット", value: targetMentions, inline: true },
            { name: "音声エンジン", value: engineLabel(cfg.engine), inline: false },
            {
              name: "設定",
              value: `話者: \`${cfg.voice}\` / 速度: \`${cfg.speed.toFixed(1)}x\` / 入退出: ${cfg.readJoinLeave ? "ON" : "OFF"}`,
              inline: false,
            },
          )
          .setFooter({
            text: "自動読み上げはデフォルト OFF です • 有効にするには /tts on を実行してください",
          });
        await interaction.editReply({ embeds: [embed] });
      } catch (err) {
        await interaction.editReply({
          content: `❌ VC への接続に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      return;
    }

    if (sub === "on" || sub === "off") {
      const next = setTtsReadingEnabled(guildId, sub === "on");
      if (next === null) {
        await interaction.reply({
          content: "⚠️ Bot は現在 VC に接続していません。先に `/tts join` または `/music join` で接続してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: next
          ? "🔊 自動読み上げ（TTS）を **ON** にしました。"
          : "🔇 自動読み上げ（TTS）を **OFF** にしました。",
      });
      return;
    }

    if (sub === "leave") {
      const ok = leaveTtsChannel(guildId);
      await interaction.reply({
        content: ok
          ? "👋 VC から切断し、読み上げを終了しました。"
          : "ℹ️ 現在 VC に接続していません。",
        flags: ok ? undefined : MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "skip") {
      const clearQueue = interaction.options.getBoolean("clear_queue") ?? false;
      const ok = skipTtsCurrent(guildId, clearQueue);
      await interaction.reply({
        content: ok
          ? clearQueue
            ? "⏭️ 現在の読み上げをスキップし、待機キューもクリアしました。"
            : "⏭️ 現在の読み上げをスキップしました。"
          : "ℹ️ 現在 VC に接続していません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "voice") {
      const engine = interaction.options.getString("engine") as TtsEngineType | null;
      const voice = interaction.options.getString("voice");
      const speed = interaction.options.getNumber("speed");

      const patch: Partial<{ engine: TtsEngineType; voice: string; speed: number }> = {};
      if (engine) {
        patch.engine = engine;
        if (!voice) {
          patch.voice =
            engine === "gemini"
              ? "Kore"
              : engine === "voicevox"
                ? "3"
                : "default";
        }
      }
      if (voice) patch.voice = voice.trim();
      if (speed !== null) patch.speed = speed;

      const updated = updateGuildTtsConfig(guildId, patch);
      await interaction.reply({
        content:
          `🎙️ 読み上げ音声を更新しました。\n` +
          `• エンジン: ${engineLabel(updated.engine)}\n` +
          `• 話者: \`${updated.voice}\`\n` +
          `• 速度: \`${updated.speed.toFixed(1)}x\``,
      });
      return;
    }

    if (sub === "config") {
      const joinLeave = interaction.options.getBoolean("join_leave");
      const authorName = interaction.options.getBoolean("author_name");
      const maxLength = interaction.options.getInteger("max_length");
      const patch: Partial<{
        readJoinLeave: boolean;
        readAuthorName: boolean;
        maxLength: number;
      }> = {};
      if (joinLeave !== null) patch.readJoinLeave = joinLeave;
      if (authorName !== null) patch.readAuthorName = authorName;
      if (maxLength !== null) patch.maxLength = maxLength;

      const updated = updateGuildTtsConfig(guildId, patch);
      await interaction.reply({
        content:
          `⚙️ 読み上げ設定を更新しました。\n` +
          `• 入退出読み上げ: **${updated.readJoinLeave ? "ON" : "OFF"}**\n` +
          `• 発言者名読み上げ: **${updated.readAuthorName ? "ON" : "OFF"}**\n` +
          `• 最大文字数上限: **${updated.maxLength} 文字**`,
      });
      return;
    }

    // status
    const session = getTtsSessionInfo(guildId);
    const cfg = getGuildTtsConfig(guildId);
    const embed = new EmbedBuilder()
      .setTitle("🔊 VC 音声読み上げステータス")
      .setColor(session ? 0x34d399 : 0x64748b)
      .addFields(
        {
          name: "接続状態",
          value: session
            ? `🟢 接続中 (<#${session.voiceChannelId}>)`
            : "⚪ 未接続",
          inline: true,
        },
        {
          name: "読み上げ対象",
          value: session
            ? session.textChannelIds.map((id) => `<#${id}>`).join(" / ")
            : "なし",
          inline: true,
        },
        {
          name: "音声エンジン",
          value: engineLabel(cfg.engine),
          inline: false,
        },
        {
          name: "話者 / 速度",
          value: `\`${cfg.voice}\` / \`${cfg.speed.toFixed(1)}x\``,
          inline: true,
        },
        {
          name: "入退出 / 発言者名",
          value: `入退出: ${cfg.readJoinLeave ? "ON" : "OFF"} / 発言者名: ${cfg.readAuthorName ? "ON" : "OFF"}`,
          inline: true,
        },
        {
          name: "文字数上限 / 辞書",
          value: `${cfg.maxLength}文字 / ${Object.keys(cfg.dictionary).length}件`,
          inline: true,
        },
      );
    await interaction.reply({ embeds: [embed] });
  },
};
