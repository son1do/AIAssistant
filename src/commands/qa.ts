import {
  ChannelType,
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  buildQaPanelV2Payload,
  buildQaQuestionV2Payload,
  createQaEntry,
} from "../discord/qaManager.js";
import {
  getGuildQaConfig,
  getGuildQaEntriesByGuild,
  setGuildQaConfig,
  upsertGuildQaEntry,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const qaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("qa")
    .setDescription(
      "匿名質問箱・マシュマロ（匿名で質問送信＆ボタンから綺麗な Q&A カードで回答公開）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("ask")
        .setDescription(
          "完全匿名で質問・マシュマロを送信します（送信者は一切非公開）",
        )
        .addStringOption((opt) =>
          opt
            .setName("question")
            .setDescription("質問・メッセージ内容（最大 600 文字）")
            .setMaxLength(600)
            .setRequired(true),
        )
        .addUserOption((opt) =>
          opt
            .setName("to")
            .setDescription(
              "宛先メンバー（任意・指定するとその本人も回答できます）",
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("setup")
        .setDescription(
          "質問箱の投稿先チャンネル・既定の回答者を設定します（要管理権限）",
        )
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("質問カードが投稿されるチャンネル")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
            )
            .setRequired(true),
        )
        .addUserOption((opt) =>
          opt
            .setName("target")
            .setDescription("既定の回答担当メンバー（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("panel")
        .setDescription(
          "「🍡 匿名で質問を送る」ボタン付きの質問箱パネルを設置します（要管理権限）",
        )
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("パネルのタイトル（省略可）")
            .setMaxLength(80)
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("description")
            .setDescription("パネルの説明文（省略可）")
            .setMaxLength(400)
            .setRequired(false),
        )
        .addUserOption((opt) =>
          opt
            .setName("target")
            .setDescription("このパネルの回答担当メンバー（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーの未回答マシュマロ一覧を表示します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "⚠️ `/qa` はサーバー内のチャンネルで使用してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const hasAdmin = Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
    );

    if (sub === "setup") {
      if (!hasAdmin) {
        await interaction.reply({
          content: "🔐 質問箱の設定にはサーバー管理権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const channel = interaction.options.getChannel("channel", true);
      const target = interaction.options.getUser("target");
      const prev = getGuildQaConfig(interaction.guildId);
      setGuildQaConfig({
        guildId: interaction.guildId,
        channelId: channel.id,
        defaultTargetId: target?.id,
        counter: prev?.counter ?? 0,
        updatedAt: Date.now(),
      });
      await interaction.reply({
        content: [
          `✅ 匿名質問箱を設定しました！`,
          `• 投稿先チャンネル: <#${channel.id}>`,
          `• 既定の回答担当: ${target ? `<@${target.id}>` : "サーバー管理者（または質問ごとの宛先）"}`,
          "• `/qa panel` でボタン付きパネルを設置できます。",
        ].join("\n"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "panel") {
      if (!hasAdmin) {
        await interaction.reply({
          content: "🔐 質問箱パネルの設置にはサーバー管理権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const title = interaction.options.getString("title") ?? undefined;
      const description =
        interaction.options.getString("description") ?? undefined;
      const target = interaction.options.getUser("target");
      const payload = buildQaPanelV2Payload(
        {
          title,
          description,
          targetUserId: target?.id,
        },
        interaction.guild,
      );
      await interaction.reply({
        flags: payload.flags,
        components: payload.components,
      });
      return;
    }

    if (sub === "list") {
      const openList = getGuildQaEntriesByGuild(interaction.guildId).filter(
        (e) => e.status === "open",
      );
      if (openList.length === 0) {
        await interaction.reply({
          content: "📭 現在、回答待ちのマシュマロはありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const lines = openList.slice(0, 15).map((e) => {
        const preview =
          e.question.length > 48 ? `${e.question.slice(0, 48)}…` : e.question;
        const link = e.messageId
          ? ` — [回答パネルへ](https://discord.com/channels/${e.guildId}/${e.channelId}/${e.messageId})`
          : "";
        return `• **#${e.number}** ${preview}${e.targetUserId ? ` (宛先: <@${e.targetUserId}>)` : ""}${link}`;
      });
      await interaction.reply({
        content: `🍡 **回答待ちのマシュマロ（${openList.length}件）**\n${lines.join("\n")}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // ask
    const question = interaction.options.getString("question", true).trim();
    const toUser = interaction.options.getUser("to");
    const cfg = getGuildQaConfig(interaction.guildId);
    const targetChannelId = cfg?.channelId ?? interaction.channelId;
    const targetUserId = toUser?.id ?? cfg?.defaultTargetId;
    const targetUserName = toUser?.displayName || toUser?.username;

    const entry = createQaEntry({
      guildId: interaction.guildId,
      channelId: targetChannelId,
      question,
      targetUserId,
      targetUserName,
    });

    const targetCh = await interaction.client.channels
      .fetch(targetChannelId)
      .catch(() => null);
    if (!targetCh?.isTextBased() || !("send" in targetCh)) {
      await interaction.reply({
        content: "⚠️ 投稿先チャンネルにメッセージを送信できませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const payload = buildQaQuestionV2Payload(entry, {
      mentionText: entry.targetUserId
        ? `<@${entry.targetUserId}> 🍡 新しい匿名マシュマロが届きました！`
        : undefined,
      guild: interaction.guild,
    });
    const sent = await targetCh.send({
      flags: payload.flags,
      components: payload.components,
    });
    upsertGuildQaEntry({ ...entry, messageId: sent.id });

    await interaction.reply({
      content: `🍡 匿名マシュマロ **#${entry.number}** を <#${targetChannelId}> へ送信しました！（あなたの名前・IDは非公開です）`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
