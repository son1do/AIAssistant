import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  getChannelPersona,
  setChannelCustomPersona,
  setChannelPersonaPreset,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const personaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("persona")
    .setDescription(
      "このチャンネルでのBotのキャラ・役割を切り替えます（未指定で現在の設定を表示）",
    )
    .addStringOption((option) =>
      option
        .setName("preset")
        .setDescription("プリセットから選ぶ")
        .addChoices(
          { name: "標準アシスタント", value: "default" },
          { name: "コードレビュアー", value: "reviewer" },
          { name: "英語の先生", value: "english" },
          { name: "関西弁の友達", value: "kansai" },
          { name: "やさしい先生", value: "teacher" },
          { name: "厳しめフィードバック", value: "strict" },
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("custom")
        .setDescription("自由入力でキャラや口調を設定（指定するとpresetより優先）")
        .setMaxLength(1000)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const preset = interaction.options.getString("preset");
    const custom = interaction.options.getString("custom")?.trim();

    if (custom) {
      const updated = setChannelCustomPersona(interaction.channelId, custom);
      await interaction.reply(
        `🎭 このチャンネルのキャラを **${updated.label}** に変更しました。\n> ${updated.instruction}\n\n（※前の会話の口調が残る場合は \`/reset\` で履歴をリセットしてください）`,
      );
      return;
    }

    if (preset) {
      const updated = setChannelPersonaPreset(interaction.channelId, preset);
      await interaction.reply(
        `🎭 このチャンネルのキャラを **${updated.label}** に変更しました。\n（※前の会話の口調が残る場合は \`/reset\` で履歴をリセットしてください）`,
      );
      return;
    }

    const current = getChannelPersona(interaction.channelId);
    await interaction.reply({
      content: `🎭 現在のこのチャンネルのキャラ: **${current.label}**\n> ${current.instruction}`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
