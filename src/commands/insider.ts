import {
  MessageFlags,
  ChannelType,
  SlashCommandBuilder,
  ThreadAutoArchiveDuration,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildInsiderLobbyButtons,
  buildInsiderLobbyEmbed,
  cancelInsiderSession,
  getInsiderSession,
  startInsiderSession,
  type InsiderSession,
} from "../discord/insiderGame.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_MINUTES = 5;

export const insiderCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("insider")
    .setDescription(
      "インサイダーゲーム！お題を当てたあと裏で誘導していたインサイダーを見抜け（3〜10人）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("インサイダーゲームの参加者募集を開始します（専用スレッド自動作成）")
        .addStringOption((option) =>
          option
            .setName("category")
            .setDescription("お題のジャンル（任意・例: FF14, 食べ物, アニメ / 省略時はなんでも）")
            .setMaxLength(50)
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("minutes")
            .setDescription("質問フェーズの制限時間（2〜10分、デフォルト5分）")
            .setMinValue(2)
            .setMaxValue(10)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("このチャンネルで進行中のインサイダーゲームを中止します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      const channel = interaction.channel;
      const canCreateThread =
        channel !== null &&
        (channel.type === ChannelType.GuildText ||
          channel.type === ChannelType.GuildAnnouncement);

      if (!canCreateThread && getInsiderSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでにインサイダーゲームが進行中です！中止するには `/insider cancel` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const category =
        interaction.options.getString("category")?.trim() || "なんでも";
      const minutes =
        interaction.options.getInteger("minutes") ?? DEFAULT_MINUTES;
      const hostName =
        interaction.user.displayName || interaction.user.username;

      let targetChannelId = interaction.channelId;
      let createdThread = null;

      if (canCreateThread) {
        try {
          createdThread = await channel.threads.create({
            name: `🕵️ インサイダー（${category}）`.slice(0, 100),
            autoArchiveDuration: ThreadAutoArchiveDuration.OneHour,
            reason: `/insider start by ${interaction.user.tag}`,
          });
          await createdThread.members
            .add(interaction.user.id)
            .catch(() => {});
          targetChannelId = createdThread.id;
        } catch (threadError) {
          console.warn(
            "[/insider] スレッド作成失敗のため現在チャンネルで開始します:",
            threadError,
          );
        }
      }

      const session: InsiderSession = {
        channelId: targetChannelId,
        hostId: interaction.user.id,
        category,
        minutes,
        phase: "lobby",
        players: new Map([
          [interaction.user.id, { userId: interaction.user.id, name: hostName }],
        ]),
        questionCount: 0,
        votes: new Map(),
        busy: false,
      };

      startInsiderSession(session);

      if (createdThread) {
        const msg = await createdThread.send({
          embeds: [buildInsiderLobbyEmbed(session)],
          components: [buildInsiderLobbyButtons(session.players.size)],
        });
        session.boardMessage = msg;
        await interaction.reply(
          `🕵️ インサイダーゲームのスレッドを作成しました！ <#${createdThread.id}> で参加募集しています！`,
        );
      } else {
        const msg = await interaction.reply({
          embeds: [buildInsiderLobbyEmbed(session)],
          components: [buildInsiderLobbyButtons(session.players.size)],
          fetchReply: true,
        });
        session.boardMessage = msg;
      }
      return;
    }

    if (sub === "cancel") {
      const ended = cancelInsiderSession(interaction.channelId);
      await interaction.reply({
        content: ended
          ? "🛑 進行中のインサイダーゲームを中止しました。"
          : "このチャンネルで進行中のインサイダーゲームはありません。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
