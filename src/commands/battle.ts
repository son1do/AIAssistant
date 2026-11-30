import {
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import {
  generateBattle,
  type BattleFighterStats,
  type BattleStyle,
} from "../gemini.js";
import type { SlashCommand } from "./index.js";

function formatStatBar(value: number): string {
  const filled = Math.max(1, Math.min(5, Math.round(value / 20)));
  return `${"█".repeat(filled)}${"░".repeat(5 - filled)} ${value}`;
}

function formatFighterCard(f: BattleFighterStats): string {
  return [
    `⚔️ 攻撃: \`${formatStatBar(f.power)}\``,
    `⚡ 速度: \`${formatStatBar(f.speed)}\``,
    `🧠 知略: \`${formatStatBar(f.wit)}\``,
    `💥 必殺: **${f.specialMove}**`,
  ].join("\n");
}

export const battleCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("battle")
    .setDescription("好きな2体をAIが能力評価＆実況解説つきで戦わせます")
    .addStringOption((option) =>
      option
        .setName("fighter1")
        .setDescription("1体目のファイター（例: 最強のゴリラ）")
        .setMaxLength(60)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("fighter2")
        .setDescription("2体目のファイター（例: 全盛期の織田信長）")
        .setMaxLength(60)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("stage")
        .setDescription("戦場の舞台（任意・例: 渋谷スクランブル交差点, 月面）")
        .setMaxLength(60)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("style")
        .setDescription("実況スタイル（省略時は「熱い実況」）")
        .addChoices(
          { name: "熱い実況（デフォルト）", value: "serious" },
          { name: "お笑い・ツッコミ風", value: "comedy" },
          { name: "プロレス・格闘技実況風", value: "prowrestling" },
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const fighter1 = interaction.options.getString("fighter1", true).trim();
    const fighter2 = interaction.options.getString("fighter2", true).trim();
    const stage = interaction.options.getString("stage")?.trim() || undefined;
    const style =
      (interaction.options.getString("style") as BattleStyle | null) ??
      "serious";

    console.log(
      `[/battle] 受信: ${interaction.user.tag} -> "${fighter1}" vs "${fighter2}" (${style})`,
    );
    await interaction.deferReply();

    try {
      const result = await generateBattle(fighter1, fighter2, stage, style);

      const winnerText =
        result.winner === "A"
          ? `🏆 **勝者: ${result.fighterA.name}！**`
          : result.winner === "B"
            ? `🏆 **勝者: ${result.fighterB.name}！**`
            : "🤝 **引き分け！（両者譲らぬ名勝負）**";

      const embed = new EmbedBuilder()
        .setColor(
          result.winner === "A"
            ? 0xe74c3c
            : result.winner === "B"
              ? 0x3498db
              : 0x95a5a6,
        )
        .setTitle(`⚔️ ${result.fighterA.name}  VS  ${result.fighterB.name}`)
        .setDescription(`🏟️ **舞台**: ${result.stage}`)
        .addFields(
          {
            name: `🔴 ${result.fighterA.name}`,
            value: formatFighterCard(result.fighterA),
            inline: true,
          },
          {
            name: `🔵 ${result.fighterB.name}`,
            value: formatFighterCard(result.fighterB),
            inline: true,
          },
          {
            name: "🎙️ Round 1：開幕",
            value: result.playByPlay[0],
          },
          {
            name: "🔥 Round 2：激闘",
            value: result.playByPlay[1],
          },
          {
            name: "⚡ Round 3：決着",
            value: result.playByPlay[2],
          },
          {
            name: "結果発表",
            value: `${winnerText}\n💬 ${result.winnerComment}`,
          },
        );

      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Gemini API error (/battle):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
