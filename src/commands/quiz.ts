import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { formatErrorMessage } from "../discord/stream.js";
import { generateQuiz, type QuizDifficulty } from "../gemini.js";
import { addGuildCoins } from "../state.js";
import type { SlashCommand } from "./index.js";

const LABELS = ["A", "B", "C", "D"] as const;
const DEFAULT_SECONDS = 30;

const DIFFICULTY_LABELS: Record<QuizDifficulty, string> = {
  easy: "かんたん",
  normal: "ふつう",
  hard: "むずかしい",
};

interface ParticipantAnswer {
  displayName: string;
  choiceIndex: number;
}

function buildQuizComponents(
  disabled: boolean,
  correctIndex?: number,
): ActionRowBuilder<ButtonBuilder>[] {
  const choiceButtons = LABELS.map((label, idx) => {
    let style = ButtonStyle.Primary;
    if (disabled && correctIndex !== undefined) {
      style = idx === correctIndex ? ButtonStyle.Success : ButtonStyle.Secondary;
    }

    return new ButtonBuilder()
      .setCustomId(`quiz_choice_${idx}`)
      .setLabel(label)
      .setStyle(style)
      .setDisabled(disabled);
  });

  const choiceRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    choiceButtons,
  );

  if (disabled) {
    return [choiceRow];
  }

  const revealRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("quiz_reveal")
      .setLabel("📢 締切って結果を見る（出題者用）")
      .setStyle(ButtonStyle.Secondary),
  );

  return [choiceRow, revealRow];
}

export const quizCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("quiz")
    .setDescription("好きなテーマで複数人参加できる4択クイズを出題します")
    .addStringOption((option) =>
      option
        .setName("topic")
        .setDescription("クイズのテーマ（例: 日本の歴史, TypeScript, アニメ, 雑学）")
        .setMaxLength(100)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("difficulty")
        .setDescription("難易度（省略時は「ふつう」）")
        .addChoices(
          { name: "かんたん", value: "easy" },
          { name: "ふつう", value: "normal" },
          { name: "むずかしい", value: "hard" },
        )
        .setRequired(false),
    )
    .addIntegerOption((option) =>
      option
        .setName("seconds")
        .setDescription("回答受付時間（10〜120秒、デフォルト30秒）")
        .setMinValue(10)
        .setMaxValue(120)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const topic = interaction.options.getString("topic", true).trim();
    const difficulty =
      (interaction.options.getString("difficulty") as QuizDifficulty | null) ??
      "normal";
    const seconds = interaction.options.getInteger("seconds") ?? DEFAULT_SECONDS;
    const hostId = interaction.user.id;

    console.log(
      `[/quiz] 受信: ${interaction.user.tag} -> topic="${topic}" (${difficulty}, ${seconds}s)`,
    );
    await interaction.deferReply();

    try {
      const quiz = await generateQuiz(topic, difficulty);
      const choiceLines = quiz.choices
        .map((choice, idx) => `**${LABELS[idx]}.** ${choice}`)
        .join("\n");

      const endUnix = Math.floor((Date.now() + seconds * 1000) / 1000);
      const answers = new Map<string, ParticipantAnswer>();

      const buildQuestionEmbed = () =>
        new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle(`🎮 みんなでクイズ：${topic}（${DIFFICULTY_LABELS[difficulty]}）`)
          .setDescription(
            `**Q. ${quiz.question}**\n\n${choiceLines}\n\n⏳ 締切: <t:${endUnix}:R>（現在 **${answers.size} 人** 回答済み）`,
          )
          .setFooter({
            text: "A〜Dボタンで回答（他の人には見えません・締切まで変更OK）",
          });

      const message = await interaction.editReply({
        embeds: [buildQuestionEmbed()],
        components: buildQuizComponents(false),
      });

      const collector = message.createMessageComponentCollector({
        componentType: ComponentType.Button,
        time: seconds * 1000,
      });

      collector.on("collect", async (btnInteraction) => {
        if (btnInteraction.customId === "quiz_reveal") {
          if (btnInteraction.user.id !== hostId) {
            await btnInteraction.reply({
              content: "締切ボタンはクイズを出題した人だけが押せます。",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          await btnInteraction.deferUpdate();
          collector.stop("revealed");
          return;
        }

        const selectedIndex = Number(
          btnInteraction.customId.replace("quiz_choice_", ""),
        );
        const displayName =
          btnInteraction.user.displayName || btnInteraction.user.username;
        const alreadyAnswered = answers.has(btnInteraction.user.id);

        answers.set(btnInteraction.user.id, {
          displayName,
          choiceIndex: selectedIndex,
        });

        await btnInteraction.reply({
          content: alreadyAnswered
            ? `回答を **${LABELS[selectedIndex]}** に変更しました！（締切まで変更できます）`
            : `**${LABELS[selectedIndex]}** で回答を受け付けました！（結果発表まで他の人には見えません）`,
          flags: MessageFlags.Ephemeral,
        });

        await interaction
          .editReply({
            embeds: [buildQuestionEmbed()],
            components: buildQuizComponents(false),
          })
          .catch(() => {});
      });

      collector.on("end", async () => {
        const winners: string[] = [];
        const losers: string[] = [];
        const counts = [0, 0, 0, 0];

        for (const [uid, entry] of answers.entries()) {
          counts[entry.choiceIndex]++;
          if (entry.choiceIndex === quiz.correctIndex) {
            winners.push(entry.displayName);
            if (interaction.guildId) {
              addGuildCoins(interaction.guildId, uid, entry.displayName, 50);
            }
          } else {
            losers.push(`${entry.displayName} (${LABELS[entry.choiceIndex]})`);
          }
        }

        const voteSummary = LABELS.map(
          (label, idx) =>
            `${idx === quiz.correctIndex ? "✅ " : ""}${label}: ${counts[idx]}人`,
        ).join(" / ");

        const resultEmbed = new EmbedBuilder()
          .setColor(winners.length > 0 ? 0x57f287 : 0x99aab5)
          .setTitle(`📣 結果発表！：${topic}（${DIFFICULTY_LABELS[difficulty]}）`)
          .setDescription(`**Q. ${quiz.question}**\n\n${choiceLines}`)
          .addFields(
            {
              name: "答え",
              value: `正解: **${LABELS[quiz.correctIndex]}. ${quiz.choices[quiz.correctIndex]}**`,
            },
            {
              name: `🏆 正解者（${winners.length}人）`,
              value:
                winners.length > 0
                  ? `${winners.join("、")}${interaction.guildId ? "\n🪙 正解ボーナス: 各 **+50 コイン**" : ""}`
                  : "なし",
              inline: true,
            },
            {
              name: `❌ 不正解（${losers.length}人）`,
              value: losers.length > 0 ? losers.join("、") : "なし",
              inline: true,
            },
            {
              name: "📊 投票内訳",
              value:
                answers.size > 0
                  ? `${voteSummary}（計 ${answers.size} 人）`
                  : "回答者なし",
            },
            {
              name: "💡 解説",
              value: quiz.explanation,
            },
          );

        await interaction
          .editReply({
            embeds: [resultEmbed],
            components: buildQuizComponents(true, quiz.correctIndex),
          })
          .catch(() => {});
      });
    } catch (error) {
      console.error("Gemini API error (/quiz):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  },
};
