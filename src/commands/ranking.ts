import {
  MessageFlags,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildRankingLobbyButtons,
  buildRankingLobbyEmbed,
  cancelRankingSession,
  createRankingTargets,
  getRankingSession,
  startRankingSession,
  type RankingRuleMode,
  type RankingSession,
  type RankingTarget,
  type RankingTargetMode,
} from "../discord/rankingGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  generateItemRankingTopic,
  generatePotluckRankingTopic,
  generateRankingItemsPack,
  generateRankingTopic,
} from "../gemini.js";
import { getRankingCareerStats } from "../state.js";
import type { SlashCommand } from "./index.js";

const MIN_CUSTOM_ITEMS = 2;
const MAX_CUSTOM_ITEMS = 10;

export const rankingCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ranking")
    .setDescription(
      "みんなでランキング！各自がメンバーや項目をこっそり順位付けして一斉開示",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("ランキングの参加者募集を開始します")
        .addStringOption((option) =>
          option
            .setName("theme")
            .setDescription("お題のジャンル（任意・例: FF14, グルメ, 恋愛, 異世界）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("topic")
            .setDescription("お題を直接指定したい場合に入力（任意）")
            .setMaxLength(150)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("mode")
            .setDescription("順位付けの対象（省略時は参加メンバー）")
            .addChoices(
              { name: "参加メンバーを順位付け（標準）", value: "members" },
              { name: "項目リストをAIが自動生成（5択）", value: "items_ai" },
              { name: "みんなで持ち寄り（各自が項目を追加）", value: "items_potluck" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("rule")
            .setDescription("採点ルール（省略時は総合順位合わせ）")
            .addChoices(
              { name: "総合順位合わせ（標準・みんなに合わせる）", value: "consensus" },
              { name: "親のランキング当て（1人の順位をみんなで予想）", value: "parent" },
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("items")
            .setDescription(
              "順位付けする項目をカンマ区切りで指定（2〜10個・例: ラーメン, 寿司, カレー, 焼肉）",
            )
            .setMaxLength(300)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("stats")
        .setDescription("このサーバーの /ranking 歴代ランキング・通算戦績を表示します")
        .addUserOption((option) =>
          option
            .setName("user")
            .setDescription("特定のメンバーの詳細戦績を見る場合に指定（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のランキングを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      if (getRankingSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにランキングが進行中です！中止するには `/ranking cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const theme = interaction.options.getString("theme")?.trim() || undefined;
      const customTopic =
        interaction.options.getString("topic")?.trim() || undefined;
      const modeOpt = interaction.options.getString("mode");
      const ruleMode: RankingRuleMode =
        interaction.options.getString("rule") === "parent"
          ? "parent"
          : "consensus";
      const itemsRaw = interaction.options.getString("items")?.trim();

      let parsedItems: string[] | undefined;
      if (itemsRaw) {
        const split = itemsRaw
          .split(/[,、，\n]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        const unique = [...new Set(split)];
        if (unique.length < MIN_CUSTOM_ITEMS || unique.length > MAX_CUSTOM_ITEMS) {
          await interaction.reply({
            content: `項目（\`items\`）は重複なしで **${MIN_CUSTOM_ITEMS}〜${MAX_CUSTOM_ITEMS} 個** 指定してください（例: \`ラーメン, 寿司, カレー, 焼肉, ピザ\`）。`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        parsedItems = unique;
      }

      const targetMode: RankingTargetMode =
        modeOpt === "items_potluck"
          ? "potluck_items"
          : parsedItems
            ? "custom_items"
            : modeOpt === "items_ai"
              ? "ai_items"
              : "members";

      await interaction.deferReply();

      try {
        let topic: string;
        let targets: RankingTarget[] | undefined;

        if (targetMode === "potluck_items") {
          targets = parsedItems ? createRankingTargets(parsedItems) : [];
          topic =
            customTopic ?? (await generatePotluckRankingTopic(theme));
        } else if (targetMode === "custom_items" && parsedItems) {
          targets = createRankingTargets(parsedItems);
          topic =
            customTopic ?? (await generateItemRankingTopic(parsedItems, theme));
        } else if (targetMode === "ai_items") {
          const pack = await generateRankingItemsPack(theme, customTopic);
          topic = pack.topic;
          targets = createRankingTargets(pack.items);
        } else {
          topic = customTopic ?? (await generateRankingTopic(theme));
        }

        const hostName =
          interaction.user.displayName || interaction.user.username;

        const session: RankingSession = {
          channelId: interaction.channelId,
          hostId: interaction.user.id,
          theme,
          targetMode,
          ruleMode,
          parentHistory: [],
          targets,
          round: 1,
          previousTopics: [topic],
          totalScores: new Map(),
          topic,
          phase: "lobby",
          members: new Map([
            [interaction.user.id, { userId: interaction.user.id, name: hostName }],
          ]),
          drafts: new Map(),
          draftComments: new Map(),
          submissions: new Map(),
          finalizing: false,
        };

        startRankingSession(session);
        const msg = await interaction.editReply({
          embeds: [buildRankingLobbyEmbed(session)],
          components: buildRankingLobbyButtons(session),
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/ranking start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "stats") {
      const scopeId = interaction.guildId ?? interaction.channelId;
      const allStats = getRankingCareerStats(scopeId);
      const targetUser = interaction.options.getUser("user");

      if (allStats.length === 0) {
        await interaction.reply({
          content:
            "まだ戦績データがありません！`/ranking start` で遊んで「🏁 ゲーム終了」すると記録されます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (targetUser) {
        const idx = allStats.findIndex((s) => s.userId === targetUser.id);
        if (idx === -1) {
          await interaction.reply({
            content: `**${targetUser.displayName || targetUser.username}** さんの戦績はまだありません。`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const s = allStats[idx];
        const matchPct =
          s.totalSlots > 0
            ? `${Math.round((s.exactMatches / s.totalSlots) * 100)}%（${s.exactMatches}/${s.totalSlots}）`
            : "-";
        const embed = new EmbedBuilder()
          .setColor(0xf1c40f)
          .setTitle(`🏆 ${s.name} さんの /ranking 通算戦績`)
          .setDescription(
            [
              `📊 **サーバー順位**: **${idx + 1}位** / ${allStats.length}人`,
              `✨ **累計ポイント**: **${s.totalPoints}pt**`,
              `👑 **通算優勝回数**: **${s.wins}回**（参加 ${s.gamesPlayed}戦）`,
              `🎯 **通算一致率**: **${matchPct}**`,
              `💯 **パーフェクト達成**: **${s.perfectCount}回**`,
            ].join("\n"),
          )
          .addFields({
            name: "🏅 獲得称号コレクション",
            value: [
              `👑 世論マスター: **${s.titles.master}回**`,
              `😈 孤高の逆張り王: **${s.titles.contrarian}回**`,
              `🎯 完全一致スナイパー: **${s.titles.sniper}回**`,
            ].join("\n"),
          });

        await interaction.reply({ embeds: [embed] });
        return;
      }

      const medals = ["👑", "🥈", "🥉"];
      const top = allStats.slice(0, 10);
      const lines = top.map((s, idx) => {
        const badge = medals[idx] ?? `${idx + 1}位`;
        const pct =
          s.totalSlots > 0
            ? `${Math.round((s.exactMatches / s.totalSlots) * 100)}%`
            : "-";
        const titleBadges: string[] = [];
        if (s.titles.master > 0) titleBadges.push(`👑×${s.titles.master}`);
        if (s.titles.contrarian > 0)
          titleBadges.push(`😈×${s.titles.contrarian}`);
        if (s.titles.sniper > 0) titleBadges.push(`🎯×${s.titles.sniper}`);
        const titleSuffix =
          titleBadges.length > 0 ? `\n　└ 🏅 ${titleBadges.join(" / ")}` : "";
        return `${badge} **${s.name}** — **${s.totalPoints}pt**｜優勝 ${s.wins}回｜一致率 ${pct}｜${s.gamesPlayed}戦${titleSuffix}`;
      });

      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle("🏆 /ranking サーバー歴代ランキング（Top 10）")
        .setDescription(lines.join("\n"))
        .setFooter({
          text: `集計プレイヤー数: ${allStats.length}人｜個人詳細は /ranking stats user:@名前`,
        });

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "cancel") {
      const ended = cancelRankingSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のランキングを中止しました。"
          : "このチャンネルで進行中のランキングはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
