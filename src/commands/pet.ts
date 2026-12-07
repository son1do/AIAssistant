import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  applyPetDecay,
  buildPetComponents,
  buildPetEmbed,
  createInitialGuildPet,
  PET_SPECIES_LABELS,
} from "../discord/petManager.js";
import { getGuildPet, removeGuildPet, setGuildPet } from "../state.js";
import type { GuildPetSpecies } from "../state/types.js";
import type { SlashCommand } from "./index.js";

export const petCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("pet")
    .setDescription(
      "サーバーみんなで育てるペット（餌やり・遊ぶ・お掃除で成長＆進化）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("show")
        .setDescription("ペットの現在の様子とお世話ボタンを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("adopt")
        .setDescription("新しいペットのタマゴをサーバーにお迎えします")
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("ペットの名前（最大 30 文字）")
            .setMaxLength(30)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("species")
            .setDescription("ペットの種類（省略時はネコ系）")
            .addChoices(
              { name: "🐱 ネコ系（→ ライオンキング）", value: "cat" },
              { name: "🐶 イヌ系（→ フェンリル）", value: "dog" },
              { name: "🐉 ドラゴン系（→ エンシェントドラゴン）", value: "dragon" },
              { name: "💧 スライム系（→ ゴールデンスライム）", value: "slime" },
              { name: "🐧 ペンギン系（→ エンペラーペンギン）", value: "penguin" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("rename")
        .setDescription("ペットの名前を変更します")
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("新しい名前（最大 30 文字）")
            .setMaxLength(30)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("release")
        .setDescription("現在のペットを自然に返してリセットします（要管理者権限）"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "adopt") {
      const existing = getGuildPet(interaction.guildId);
      if (existing) {
        await interaction.reply({
          content: `🐾 このサーバーにはすでに **${existing.name}**（Lv.${existing.level}）がいます！\`/pet show\` で様子を見てあげてください。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const name = interaction.options.getString("name", true).trim();
      if (!name) {
        await interaction.reply({
          content: "⚠️ ペットの名前を入力してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const species = (interaction.options.getString("species") ??
        "cat") as GuildPetSpecies;
      const pet = createInitialGuildPet(interaction.guildId, name, species);
      setGuildPet(pet);

      await interaction.reply({
        embeds: [
          buildPetEmbed(
            pet,
            `🥚 **${pet.name}**（${PET_SPECIES_LABELS[species]}）をお迎えしました！みんなで育てよう！`,
          ),
        ],
        components: buildPetComponents(),
      });
      return;
    }

    const current = getGuildPet(interaction.guildId);
    if (!current) {
      await interaction.reply({
        content:
          "🐾 このサーバーにはまだペットがいません。`/pet adopt name:<名前>` でお迎えしましょう！",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "rename") {
      const nextName = interaction.options.getString("name", true).trim();
      if (!nextName) {
        await interaction.reply({
          content: "⚠️ 新しい名前を入力してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const decayed = applyPetDecay(current);
      const updated = { ...decayed, name: nextName.slice(0, 30) };
      setGuildPet(updated);
      await interaction.reply({
        embeds: [
          buildPetEmbed(
            updated,
            `✏️ 名前を **${updated.name}** に変更しました！`,
          ),
        ],
        components: buildPetComponents(),
      });
      return;
    }

    if (sub === "release") {
      const hasAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (!hasAdmin) {
        await interaction.reply({
          content:
            "🔐 ペットを自然に返すにはサーバー管理権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      removeGuildPet(interaction.guildId);
      await interaction.reply({
        content: `🌿 **${current.name}**（Lv.${current.level}）を自然へ見送りました。また新しいタマゴを \`/pet adopt\` でお迎えできます。`,
      });
      return;
    }

    // show
    const decayed = applyPetDecay(current);
    setGuildPet(decayed);
    await interaction.reply({
      embeds: [buildPetEmbed(decayed)],
      components: buildPetComponents(),
    });
  },
};
