import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from "discord.js";
import {
  type GamerCardProfile,
  getGamerCard,
  removeGamerCard,
  searchGamerCards,
  upsertGamerCard,
} from "../discord/gamerCard.js";
import type { SlashCommand } from "./index.js";

function buildGamerCardEmbed(
  card: GamerCardProfile,
  avatarUrl?: string | null,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0x38bdf8)
    .setTitle(`🎮 ${card.displayName} のゲーム名刺`)
    .setTimestamp(card.updatedAt);

  if (avatarUrl) embed.setThumbnail(avatarUrl);
  if (card.bio) embed.setDescription(card.bio);

  const ids: string[] = [];
  if (card.steamId) ids.push(`**Steam**: \`${card.steamId}\``);
  if (card.riotId) ids.push(`**Riot**: \`${card.riotId}\``);
  if (card.switchCode) ids.push(`**Switch**: \`${card.switchCode}\``);
  if (card.psnId) ids.push(`**PSN**: \`${card.psnId}\``);

  if (ids.length > 0) {
    embed.addFields({ name: "🪪 フレンドコード / ID", value: ids.join("\n") });
  }
  if (card.favoriteGames.length > 0) {
    embed.addFields({
      name: "🕹️ よく遊ぶゲーム",
      value: card.favoriteGames.map((g) => `\`${g}\``).join(" "),
    });
  }
  if (card.mainRole) {
    embed.addFields({ name: "⚔️ 得意ロール", value: card.mainRole, inline: true });
  }
  if (card.playTime) {
    embed.addFields({
      name: "🕒 活動時間帯",
      value: card.playTime,
      inline: true,
    });
  }
  return embed;
}

export const cardCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("card")
    .setDescription(
      "Steam / Riot / Switch / PSN フレンドコード＆ゲーム名刺を登録・表示・検索します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("自分のゲーム名刺を登録・更新します（指定した項目のみ更新）")
        .addStringOption((opt) =>
          opt.setName("games").setDescription("よく遊ぶゲーム（カンマ区切り: 例 Apex, FF14, マイクラ）"),
        )
        .addStringOption((opt) =>
          opt.setName("steam").setDescription("Steam フレンドコード / ID"),
        )
        .addStringOption((opt) =>
          opt.setName("riot").setDescription("Riot ID (例: Name#JP1)"),
        )
        .addStringOption((opt) =>
          opt.setName("switch").setDescription("Nintendo Switch フレンドコード (例: SW-0000-0000-0000)"),
        )
        .addStringOption((opt) =>
          opt.setName("psn").setDescription("PlayStation Network ID"),
        )
        .addStringOption((opt) =>
          opt.setName("role").setDescription("得意ロール・プレイスタイル（例: タンク / サポート / エンジョイ勢）"),
        )
        .addStringOption((opt) =>
          opt.setName("playtime").setDescription("よく遊ぶ時間帯（例: 平日 21時〜24時）"),
        )
        .addStringOption((opt) =>
          opt.setName("bio").setDescription("ひとこと自己紹介"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("show")
        .setDescription("自分または指定メンバーのゲーム名刺を表示します")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("表示するメンバー（省略時は自分）"),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("find")
        .setDescription("ゲーム名・ロール・名前でメンバーのゲーム名刺を検索します")
        .addStringOption((opt) =>
          opt.setName("query").setDescription("検索キーワード（例: FF14 / Valor / タンク。省略で全件）"),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName("delete").setDescription("自分のゲーム名刺を削除します"),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === "set") {
      const displayName =
        (interaction.member &&
          "displayName" in interaction.member &&
          interaction.member.displayName) ||
        interaction.user.displayName ||
        interaction.user.username;
      const card = upsertGamerCard({
        userId: interaction.user.id,
        displayName,
        favoriteGamesRaw: interaction.options.getString("games") ?? undefined,
        steamId: interaction.options.getString("steam") ?? undefined,
        riotId: interaction.options.getString("riot") ?? undefined,
        switchCode: interaction.options.getString("switch") ?? undefined,
        psnId: interaction.options.getString("psn") ?? undefined,
        mainRole: interaction.options.getString("role") ?? undefined,
        playTime: interaction.options.getString("playtime") ?? undefined,
        bio: interaction.options.getString("bio") ?? undefined,
      });
      await interaction.reply({
        content: "✅ ゲーム名刺を更新しました！",
        embeds: [buildGamerCardEmbed(card, interaction.user.displayAvatarURL())],
      });
      return;
    }

    if (sub === "show") {
      const target = interaction.options.getUser("user") ?? interaction.user;
      const card = getGamerCard(target.id);
      if (!card) {
        await interaction.reply({
          content: `${target.id === interaction.user.id ? "まだ名刺が登録されていません。`/card set` で登録できます。" : `<@${target.id}> さんはまだゲーム名刺を登録していません。`}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        embeds: [buildGamerCardEmbed(card, target.displayAvatarURL())],
      });
      return;
    }

    if (sub === "find") {
      const query = interaction.options.getString("query") ?? "";
      const list = searchGamerCards(query).slice(0, 12);
      if (list.length === 0) {
        await interaction.reply({
          content: query
            ? `「${query}」に一致するゲーム名刺は見つかりませんでした。`
            : "まだゲーム名刺が登録されていません。`/card set` で最初の 1 枚を登録しましょう！",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x38bdf8)
        .setTitle(
          query
            ? `🔎 ゲーム名刺検索: 「${query}」 (${list.length}件)`
            : `🎮 登録済みゲーム名刺一覧 (${list.length}件)`,
        )
        .setDescription(
          list
            .map((c) => {
              const games = c.favoriteGames.length
                ? c.favoriteGames.join(", ")
                : "ゲーム未設定";
              const role = c.mainRole ? ` / ${c.mainRole}` : "";
              return `• **${c.displayName}** (<@${c.userId}>) — ${games}${role}`;
            })
            .join("\n"),
        )
        .setFooter({ text: "詳細は /card show user:@名前 で確認できます" });
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "delete") {
      const removed = removeGamerCard(interaction.user.id);
      await interaction.reply({
        content: removed
          ? "🗑️ ゲーム名刺を削除しました。"
          : "登録されているゲーム名刺はありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
