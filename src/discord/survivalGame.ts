import crypto from "node:crypto";
import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import {
  simulateSurvival,
  type SurvivalRank,
  type SurvivalSituation,
} from "../gemini.js";
import { formatErrorMessage } from "./stream.js";

const MAX_STORED_SITUATIONS = 50;
const situationStore = new Map<string, SurvivalSituation>();

const RANK_COLORS: Record<SurvivalRank, number> = {
  S: 0xf1c40f,
  A: 0x57f287,
  B: 0x3498db,
  C: 0x9b59b6,
  D: 0xe67e22,
  F: 0xed4245,
};

export function registerSurvivalSituation(
  situation: SurvivalSituation,
): string {
  const id = crypto.randomBytes(4).toString("hex");
  situationStore.set(id, situation);
  if (situationStore.size > MAX_STORED_SITUATIONS) {
    const oldest = situationStore.keys().next().value;
    if (oldest) situationStore.delete(oldest);
  }
  return id;
}

export function buildSurvivalSituationEmbed(
  situation: SurvivalSituation,
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x00a8ff)
    .setTitle(`🏝️ 極限サバイバル：${situation.title}`)
    .setDescription(
      [
        situation.description,
        "",
        `⚠️ **危険度**: ${situation.dangerLevel}`,
      ].join("\n"),
    )
    .setFooter({
      text: "下のボタンから好きな持ち物を 3 つ入力して挑戦！（何人でも挑戦できます）",
    });
}

export function buildSurvivalEnterButton(
  situationId: string,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`survival_enter_${situationId}`)
      .setLabel("🎒 持ち物 3 つで挑戦する！")
      .setStyle(ButtonStyle.Primary),
  );
}

export async function handleSurvivalButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("survival_enter_")) return false;

  const situationId = interaction.customId.replace("survival_enter_", "");
  const situation = situationStore.get(situationId);
  if (!situation) {
    await interaction.reply({
      content:
        "このサバイバルお題の有効期限が切れました（`/survival` で新しいお題を出してください）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const modal = new ModalBuilder()
    .setCustomId(`survival_modal_${situationId}`)
    .setTitle("🎒 持ち物 3 つを入力！");

  const inputs = [
    new TextInputBuilder()
      .setCustomId("survival_item1")
      .setLabel("持ち物 1 つ目")
      .setPlaceholder("例: サバイバルナイフ")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(40)
      .setRequired(true),
    new TextInputBuilder()
      .setCustomId("survival_item2")
      .setLabel("持ち物 2 つ目")
      .setPlaceholder("例: ライター")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(40)
      .setRequired(true),
    new TextInputBuilder()
      .setCustomId("survival_item3")
      .setLabel("持ち物 3 つ目")
      .setPlaceholder("例: カップ麺")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(40)
      .setRequired(true),
  ];

  modal.addComponents(
    inputs.map((input) =>
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    ),
  );

  await interaction.showModal(modal);
  return true;
}

export async function handleSurvivalModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("survival_modal_")) return false;

  const situationId = interaction.customId.replace("survival_modal_", "");
  const situation = situationStore.get(situationId);
  if (!situation) {
    await interaction.reply({
      content:
        "このサバイバルお題の有効期限が切れました（`/survival` で新しいお題を出してください）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const item1 = interaction.fields.getTextInputValue("survival_item1").trim();
  const item2 = interaction.fields.getTextInputValue("survival_item2").trim();
  const item3 = interaction.fields.getTextInputValue("survival_item3").trim();
  const playerName =
    interaction.user.displayName || interaction.user.username;

  console.log(
    `[/survival] 挑戦: ${interaction.user.tag} -> [${item1}, ${item2}, ${item3}] (${situation.title})`,
  );
  await interaction.deferReply();

  try {
    const situationText = `${situation.title}（${situation.description}）`;
    const result = await simulateSurvival(
      [item1, item2, item3],
      situationText,
      playerName,
    );

    const outcomeBadge = result.survived
      ? `🎉 **見事生還！（${result.daysSurvived}日間）**`
      : `💀 **${result.daysSurvived}日目で脱落…**`;

    const itemLines = [item1, item2, item3]
      .map((item, idx) => `• **${item}** — ${result.itemRatings[idx]}`)
      .join("\n");

    const embed = new EmbedBuilder()
      .setColor(RANK_COLORS[result.rank])
      .setTitle(`🏝️ サバイバル審査：ランク ${result.rank}（${playerName}）`)
      .setDescription(
        `📍 **状況**: ${situation.title}\n📊 **結果**: ${outcomeBadge}`,
      )
      .addFields(
        {
          name: "🎒 持ち物 3 点の評価",
          value: itemLines,
        },
        {
          name: "🌅 序盤",
          value: result.story[0],
        },
        {
          name: "⚡ ピンチと活躍",
          value: result.story[1],
        },
        {
          name: "🎬 結末",
          value: result.story[2],
        },
        {
          name: "💬 審査員の総評",
          value: result.verdict,
        },
      );

    await interaction.editReply({ embeds: [embed] });
  } catch (error) {
    console.error("Gemini API error (/survival modal):", error);
    await interaction.editReply(formatErrorMessage(error));
  }

  return true;
}
