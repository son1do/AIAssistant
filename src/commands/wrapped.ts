import {
  AttachmentBuilder,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import {
  collectMemberWrappedData,
  generateMemberWrappedAsset,
} from "../discord/memberWrapped.js";
import type { SlashCommand } from "./index.js";

export const wrappedCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("wrapped")
    .setDescription(
      "メンバー別の年間活動まとめカード（Wrapped PNG：レベル・発言数・コイン・ガチャ・Web DJ）を生成します",
    )
    .addUserOption((opt) =>
      opt.setName("user").setDescription("対象メンバー（省略時は自分）"),
    )
    .addIntegerOption((opt) =>
      opt
        .setName("year")
        .setDescription("対象年（省略時は今年）")
        .setMinValue(2024)
        .setMaxValue(2035),
    ),

  async execute(interaction) {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ利用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();
    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    const year = interaction.options.getInteger("year") ?? new Date().getFullYear();
    const member = await interaction.guild.members
      .fetch(targetUser.id)
      .catch(() => null);
    const displayName =
      member?.displayName || targetUser.displayName || targetUser.username;

    const data = collectMemberWrappedData({
      guildId: interaction.guildId,
      guildName: interaction.guild.name,
      userId: targetUser.id,
      displayName,
      year,
    });

    const asset = await generateMemberWrappedAsset(data);
    const file = new AttachmentBuilder(asset.buffer, { name: asset.fileName });
    const embed = new EmbedBuilder()
      .setColor(0xa78bfa)
      .setTitle(`✨ ${data.displayName} の ${data.year} Wrapped`)
      .setDescription(
        `${data.rankBadge}\n` +
          `🏆 **Lv.${data.level}** (${data.xp.toLocaleString()} XP) / 💬 **${data.messageCount.toLocaleString()} 件** / 🪙 **${data.coinBalance.toLocaleString()} C** / 🎰 **${data.gachaCollected}/${data.gachaTotal}**`,
      )
      .setTimestamp();

    if (asset.isPng) {
      embed.setImage(`attachment://${asset.fileName}`);
    }

    await interaction.editReply({ embeds: [embed], files: [file] });
  },
};
