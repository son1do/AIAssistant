import {
  MessageFlags,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { rollDiceExpression } from "../discord/partyTools.js";
import type { SlashCommand } from "./index.js";

export const diceCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("dice")
    .setDescription(
      "高機能ダイスロール（2d6+3 / 1d100<=60 / 2d20kh1 等に対応）",
    )
    .addStringOption((option) =>
      option
        .setName("expression")
        .setDescription(
          "ダイス式（省略時は 1d100。例: 2d6+3 / 1d20 / 2d20kh1 / 1d100<=60）",
        )
        .setMaxLength(40)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("判定内容メモ（例: 目星 / 先攻決め、任意）")
        .setMaxLength(60)
        .setRequired(false),
    )
    .addBooleanOption((option) =>
      option
        .setName("secret")
        .setDescription("自分だけに結果を表示するシークレットダイス（省略時は公開）")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const rawExpr =
      interaction.options.getString("expression")?.trim() || "1d100";
    const reason = interaction.options.getString("reason")?.trim();
    const isSecret = interaction.options.getBoolean("secret") ?? false;

    const result = rollDiceExpression(rawExpr);
    if (!result) {
      await interaction.reply({
        content:
          "ダイス式を認識できませんでした。\n例: `1d100` / `2d6+3` / `1d20` / `4d6kh3` / `1d100<=60`（個数 1〜100・面数 2〜1000）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const color =
      result.special === "critical"
        ? 0xffd700
        : result.special === "fumble"
          ? 0xe53935
          : result.comparison
            ? result.comparison.success
              ? 0x34a853
              : 0xef6c00
            : 0x4285f4;

    const badge =
      result.special === "critical"
        ? " ✨ **クリティカル！**"
        : result.special === "fumble"
          ? " 💥 **ファンブル！**"
          : "";

    const compText = result.comparison
      ? result.comparison.success
        ? ` → ✅ **成功**（目標 \`${result.comparison.operator}${result.comparison.target}\`）`
        : ` → ❌ **失敗**（目標 \`${result.comparison.operator}${result.comparison.target}\`）`
      : "";

    const rollsDetail =
      result.droppedRolls.length > 0
        ? `採用: \`[${result.keptRolls.join(", ")}]\` / 除外: \`[${result.droppedRolls.join(", ")}]\``
        : `出目: \`[${result.rolls.join(", ")}]\``;

    const modText =
      result.modifier !== 0
        ? ` ${result.modifier > 0 ? `+ ${result.modifier}` : `- ${Math.abs(result.modifier)}`}`
        : "";

    const userName = interaction.user.displayName || interaction.user.username;
    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(
        `🎲 ${userName} のダイスロール${reason ? `（${reason}）` : ""}`,
      )
      .setDescription(
        `### \`${result.normalizedExpr}\` → **${result.total}**${badge}${compText}\n${rollsDetail}${modText}`,
      )
      .setTimestamp();

    await interaction.reply({ embeds: [embed], flags: isSecret ? MessageFlags.Ephemeral : undefined });
  },
};
