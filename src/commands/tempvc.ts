import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { DEFAULT_TEMP_VC_TEMPLATE } from "../discord/tempVc.js";
import {
  getAllTrackedTempVcs,
  getGuildTempVcConfig,
  removeGuildTempVcConfig,
  setGuildTempVcConfig,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const tempvcCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("tempvc")
    .setDescription(
      "「＋部屋を作る」VC に入ると一時通話部屋を自動作成し、全員退出で自動削除する機能を設定します",
    )
    .addSubcommand((sub) =>
      sub
        .setName("setup")
        .setDescription(
          "部屋作成用ロビー VC を設定します（未指定時は「➕ 部屋を作る」VC を自動作成）",
        )
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("既存のロビー用ボイスチャンネル（省略すると新規作成）")
            .addChannelTypes(ChannelType.GuildVoice),
        )
        .addStringOption((opt) =>
          opt
            .setName("name_template")
            .setDescription(
              "自動作成する部屋名テンプレート（{user} が入室者名になります。既定: {user}の部屋）",
            )
            .setMaxLength(80),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("user_limit")
            .setDescription("作成部屋の人数上限（0 = 無制限 / 0〜99）")
            .setMinValue(0)
            .setMaxValue(99),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在のサーバーの一時 VC 自動作成設定を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("一時 VC 自動作成機能を無効化します（ロビー VC 自体は削除しません）"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild || !interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const cfg = getGuildTempVcConfig(interaction.guildId);
      const guildTrackedCount = getAllTrackedTempVcs().filter((id) =>
        interaction.guild?.channels.cache.has(id),
      ).length;

      await interaction.reply({
        content: cfg
          ? [
              "🏠 **一時ボイスチャンネル自動作成（Join-to-Create）**: **ON**",
              `• **ロビー VC**: <#${cfg.lobbyChannelId}>`,
              `• **部屋名テンプレート**: \`${cfg.nameTemplate}\``,
              `• **人数上限**: ${cfg.userLimit && cfg.userLimit > 0 ? `${cfg.userLimit}人` : "無制限"}`,
              `• **現在稼働中の一時部屋**: ${guildTrackedCount} 部屋`,
            ].join("\n")
          : "🏠 **一時ボイスチャンネル自動作成**: **OFF**（`/tempvc setup` で設定できます）",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasPerm =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!hasPerm) {
      await interaction.reply({
        content:
          "一時 VC 自動作成の設定は **チャンネルの管理（Manage Channels）** または管理者権限を持つメンバーのみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "off") {
      const removed = removeGuildTempVcConfig(interaction.guildId);
      await interaction.reply({
        content: removed
          ? "🏠 一時ボイスチャンネル自動作成を無効化しました。"
          : "このサーバーには現在、一時 VC 自動作成は設定されていません。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // sub === "setup"
    const me =
      interaction.guild.members.me ??
      (await interaction.guild.members.fetchMe().catch(() => null));
    if (
      !me ||
      !me.permissions.has(PermissionFlagsBits.ManageChannels) ||
      !me.permissions.has(PermissionFlagsBits.MoveMembers)
    ) {
      await interaction.reply({
        content:
          "⚠️ Bot に **「チャンネルの管理（Manage Channels）」** と **「メンバーを移動（Move Members）」** 権限が必要です。サーバー設定から権限を付与してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const nameTemplate =
      interaction.options.getString("name_template")?.trim() ||
      DEFAULT_TEMP_VC_TEMPLATE;
    const userLimit = interaction.options.getInteger("user_limit") ?? 0;

    let lobbyId: string;
    let categoryId: string | undefined;

    const specified = interaction.options.getChannel("channel");
    if (specified) {
      lobbyId = specified.id;
      const fetched = interaction.guild.channels.cache.get(specified.id);
      categoryId = fetched?.parentId ?? undefined;
    } else {
      const currentParentId =
        interaction.channel && "parentId" in interaction.channel
          ? (interaction.channel.parentId ?? undefined)
          : undefined;
      try {
        const createdLobby = await interaction.guild.channels.create({
          name: "➕ 部屋を作る",
          type: ChannelType.GuildVoice,
          parent: currentParentId,
          reason: "Join-to-Create ロビー VC 作成 (/tempvc setup)",
        });
        lobbyId = createdLobby.id;
        categoryId = createdLobby.parentId ?? undefined;
      } catch (error) {
        console.error("[TempVC] ロビー VC 作成エラー:", error);
        await interaction.reply({
          content:
            "⚠️ ロビー用ボイスチャンネルの自動作成に失敗しました。Bot の権限を確認してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }

    setGuildTempVcConfig({
      guildId: interaction.guildId,
      lobbyChannelId: lobbyId,
      categoryId,
      nameTemplate,
      userLimit: userLimit > 0 ? userLimit : undefined,
      updatedAt: Date.now(),
    });

    await interaction.reply({
      content: [
        "🏠 **一時ボイスチャンネル自動作成（Join-to-Create）を設定しました！**",
        `• **ロビー VC**: <#${lobbyId}>（入室すると専用部屋を自動作成して移動します）`,
        `• **部屋名テンプレート**: \`${nameTemplate}\``,
        `• **人数上限**: ${userLimit > 0 ? `${userLimit}人` : "無制限"}`,
        "• 全員が退出すると一時部屋は自動で削除されます。",
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  },
};
