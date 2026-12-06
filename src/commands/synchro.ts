import {
  MessageFlags,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  buildSynchroCollectButtons,
  buildSynchroCollectEmbed,
  cancelSynchroSession,
  getSynchroSession,
  startSynchroSession,
  type SynchroSession,
} from "../discord/synchroGame.js";
import {
  generateSynchroTopic,
  type SynchroDifficulty,
  type SynchroMode,
} from "../gemini.js";
import { getSynchroServerStats } from "../state.js";
import type { SlashCommand } from "./index.js";

export const synchroCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("synchro")
    .setDescription("以心伝心・全員一致チャレンジ！お題の答えを全員で揃えよう")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("全員一致チャレンジを開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, 食べ物, アニメ, 日常）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("1問目のお題を直接指定したい場合に入力（任意）")
            .setMaxLength(100)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("mode")
            .setDescription("ルール（省略時は全員一致）")
            .addChoices(
              { name: "🔮 全員一致（みんな同じ答えに揃える）", value: "match" },
              {
                name: "⚡ 全員バラバラ（誰とも被らなければクリア）",
                value: "unique",
              },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("difficulty")
            .setDescription("お題の難易度（省略時はふつう）")
            .addChoices(
              { name: "かんたん（定番・クリアしやすい）", value: "easy" },
              { name: "ふつう（ちょうどよく割れる）", value: "normal" },
              { name: "激ムズ（クリアできたら奇跡！）", value: "hard" },
            )
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("goal")
            .setDescription(
              "目標の全員一致回数（1〜10・指定すると「N回一致するまで終われまテン！」モード）",
            )
            .setMinValue(1)
            .setMaxValue(10)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("stats")
        .setDescription(
          "このサーバーの /synchro 通算記録・歴代ベストシンクロコンビを表示します",
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中の全員一致チャレンジを終了します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getSynchroSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでに全員一致チャレンジが進行中です！終了するには `/synchro cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;
      const mode: SynchroMode =
        interaction.options.getString("mode") === "unique" ? "unique" : "match";
      const difficulty =
        (interaction.options.getString("difficulty") as SynchroDifficulty | null) ??
        "normal";
      const goalCount = interaction.options.getInteger("goal") ?? undefined;

      await interaction.deferReply();

      try {
        const topic =
          customTopic ??
          (await generateSynchroTopic(theme, [], mode, difficulty));

        const session: SynchroSession = {
          channelId: interaction.channelId,
          guildId: interaction.guildId ?? undefined,
          hostId: interaction.user.id,
          mode,
          difficulty,
          theme,
          goalCount,
          round: 1,
          successCount: 0,
          currentStreak: 0,
          bestStreak: 0,
          topic,
          previousTopics: [topic],
          phase: "collecting",
          entries: new Map(),
          playerStats: new Map(),
          pairStats: new Map(),
          busy: false,
        };

        startSynchroSession(session);
        const msg = await interaction.editReply({
          embeds: [buildSynchroCollectEmbed(session)],
          components: [buildSynchroCollectButtons(0, false)],
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/synchro start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "stats") {
      const scopeId = interaction.guildId ?? interaction.channelId;
      const stats = getSynchroServerStats(scopeId);
      if (!stats || stats.totalRounds === 0) {
        await interaction.reply({
          content:
            "まだ全員一致チャレンジの記録がありません！`/synchro start` で遊んで「🏁 ゲーム終了」すると記録されます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const successPct = Math.round(
        (stats.totalSuccesses / stats.totalRounds) * 100,
      );

      const embed = new EmbedBuilder()
        .setColor(0xa29bfe)
        .setTitle("🔮 /synchro サーバー通算記録")
        .setDescription(
          [
            `🎮 **総プレイ回数**: **${stats.gamesPlayed} 大会**（全 ${stats.totalRounds} ラウンド）`,
            `🎉 **通算シンクロ成功**: **${stats.totalSuccesses} 回**（成功率 **${successPct}%**）`,
            `🔥 **歴代最高連続シンクロ**: **${stats.bestStreak} 連続**`,
          ].join("\n"),
        );

      const pairs = Object.values(stats.pairs)
        .filter((p) => p.sharedRounds > 0 && p.matches > 0)
        .sort((a, b) => {
          const diff = b.matches / b.sharedRounds - a.matches / a.sharedRounds;
          if (Math.abs(diff) > 1e-9) return diff;
          return b.matches - a.matches;
        })
        .slice(0, 3);

      if (pairs.length > 0) {
        const medals = ["💞", "🥈", "🥉"];
        embed.addFields({
          name: "💞 歴代ベストシンクロコンビ（Top 3）",
          value: pairs
            .map((p, i) => {
              const pct = Math.round((p.matches / p.sharedRounds) * 100);
              return `${medals[i] ?? "•"} **${p.nameA}** ＆ **${p.nameB}** — **${pct}%**（${p.matches}/${p.sharedRounds}回）`;
            })
            .join("\n"),
        });
      }

      const users = Object.values(stats.users).filter((u) => u.rounds > 0);
      if (users.length > 0) {
        const byMajority = [...users].sort((a, b) => {
          const diff = b.matchScoreSum / b.rounds - a.matchScoreSum / a.rounds;
          if (Math.abs(diff) > 1e-9) return diff;
          return b.rounds - a.rounds;
        });
        const byAlien = [...users].sort((a, b) => {
          const diff = a.matchScoreSum / a.rounds - b.matchScoreSum / b.rounds;
          if (Math.abs(diff) > 1e-9) return diff;
          return b.rounds - a.rounds;
        });

        const master = byMajority[0];
        const alien = byAlien[0];
        const masterPct = Math.round(
          (master.matchScoreSum / master.rounds) * 100,
        );
        const alienPct = Math.round((alien.matchScoreSum / alien.rounds) * 100);

        const titleLines = [
          `👑 **通算・多数派マスター**: **${master.name}**（平均一致率 ${masterPct}% / ${master.rounds}回）`,
        ];
        if (alienPct < 100) {
          titleLines.push(
            `👽 **通算・孤高の異星人**: **${alien.name}**（平均一致率 ${alienPct}% / ${alien.rounds}回）`,
          );
        }

        embed.addFields({
          name: "🏅 サーバー通算称号",
          value: titleLines.join("\n"),
        });
      }

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "cancel") {
      const ended = cancelSynchroSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中の全員一致チャレンジを終了しました。"
          : "このチャンネルで進行中の全員一致チャレンジはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
