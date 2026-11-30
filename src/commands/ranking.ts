import {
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
  generateRankingItemsPack,
  generateRankingTopic,
} from "../gemini.js";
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
          ephemeral: true,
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
            ephemeral: true,
          });
          return;
        }
        parsedItems = unique;
      }

      const targetMode: RankingTargetMode = parsedItems
        ? "custom_items"
        : modeOpt === "items_ai"
          ? "ai_items"
          : "members";

      await interaction.deferReply();

      try {
        let topic: string;
        let targets: RankingTarget[] | undefined;

        if (targetMode === "custom_items" && parsedItems) {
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
          components: [buildRankingLobbyButtons(session.members.size)],
        });
        session.boardMessage = msg;
      } catch (error) {
        console.error("Gemini API error (/ranking start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelRankingSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のランキングを中止しました。"
          : "このチャンネルで進行中のランキングはありません。",
        ephemeral: true,
      });
    }
  },
};
