import {
  MessageFlags,
  ChannelType,
  EmbedBuilder,
  SlashCommandBuilder,
  ThreadAutoArchiveDuration,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  buildRpgActionButtons,
  buildRpgTurnEmbed,
  endRpgSession,
  formatHpBar,
  getRpgSession,
  startRpgSession,
  type RpgSession,
} from "../discord/rpgGame.js";
import { formatErrorMessage } from "../discord/stream.js";
import { startRpgAdventure } from "../gemini.js";
import type { SlashCommand } from "./index.js";

const DEFAULT_MAX_HP = 20;
const DEFAULT_MAX_TURNS = 8;

export const rpgCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("rpg")
    .setDescription("AIゲームマスターと遊ぶミニTRPG（1d20ダイス＆HP管理）")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("新しい冒険を開始します（専用スレッド自動作成）")
        .addStringOption((option) =>
          option
            .setName("world")
            .setDescription(
              "世界観を自由入力（例: 剣と魔法のファンタジー, サイバーパンク, FF14風 / 省略時はファンタジー）",
            )
            .setMaxLength(60)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("現在進行中の冒険のHP・所持品・目標を確認します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("end")
        .setDescription("進行中の冒険を終了します"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const sub = interaction.options.getSubcommand();

    if (sub === "start") {
      const channel = interaction.channel;
      const canCreateThread =
        channel !== null &&
        (channel.type === ChannelType.GuildText ||
          channel.type === ChannelType.GuildAnnouncement);

      if (!canCreateThread && getRpgSession(interaction.channelId)) {
        await interaction.reply({
          content:
            "このチャンネルではすでに冒険が進行中です！終了するには `/rpg end` を実行してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const world =
        interaction.options.getString("world")?.trim() ||
        "剣と魔法のファンタジー";
      const playerName =
        interaction.user.displayName || interaction.user.username;

      await interaction.deferReply();

      try {
        const intro = await startRpgAdventure(world, playerName);

        let targetChannelId = interaction.channelId;
        let createdThread = null;

        if (canCreateThread) {
          try {
            createdThread = await channel.threads.create({
              name: `🗡️ ${intro.title}`.slice(0, 100),
              autoArchiveDuration: ThreadAutoArchiveDuration.OneHour,
              reason: `/rpg start by ${interaction.user.tag}`,
            });
            await createdThread.members
              .add(interaction.user.id)
              .catch(() => {});
            targetChannelId = createdThread.id;
          } catch (threadError) {
            console.warn(
              "[/rpg] スレッド作成失敗のため現在チャンネルで開始します:",
              threadError,
            );
          }
        }

        const session: RpgSession = {
          channelId: targetChannelId,
          hostId: interaction.user.id,
          world,
          title: intro.title,
          goal: intro.goal,
          hp: DEFAULT_MAX_HP,
          maxHp: DEFAULT_MAX_HP,
          inventory: [],
          turnCount: 0,
          maxTurns: DEFAULT_MAX_TURNS,
          recentLog: [`[開始] ${intro.turn.narration.slice(0, 140)}`],
          currentChoices: intro.turn.choices,
          busy: false,
        };

        startRpgSession(session);
        const embed = buildRpgTurnEmbed(session, intro.turn);
        const components = [buildRpgActionButtons(intro.turn.choices, false)];

        if (createdThread) {
          const sent = await createdThread.send({
            embeds: [embed],
            components,
          });
          session.lastPromptMessage = sent;
          await interaction.editReply(
            `🗡️ ミニ TRPG **「${intro.title}」** の冒険スレッドを作成しました！ <#${createdThread.id}> で冒険を始めましょう！`,
          );
        } else {
          const sent = await interaction.editReply({
            embeds: [embed],
            components,
          });
          session.lastPromptMessage = sent;
        }
      } catch (error) {
        console.error("Gemini API error (/rpg start):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "status") {
      const session = getRpgSession(interaction.channelId);
      if (!session) {
        await interaction.reply({
          content:
            "このチャンネルで進行中の冒険はありません（`/rpg start` で始められます）。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle(`🗡️ ${session.title}（ステータス）`)
        .addFields(
          { name: "HP", value: formatHpBar(session.hp, session.maxHp), inline: true },
          {
            name: "ターン",
            value: `${session.turnCount}/${session.maxTurns}`,
            inline: true,
          },
          {
            name: "🎒 所持品",
            value:
              session.inventory.length > 0 ? session.inventory.join("、") : "なし",
          },
          { name: "🎯 目標", value: session.goal },
        );

      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "end") {
      const ended = endRpgSession(interaction.channelId);
      if (!ended) {
        await interaction.reply({
          content: "このチャンネルで進行中の冒険はありません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.reply(
        `🏕️ 冒険 **「${ended.title}」** を終了しました（全 ${ended.turnCount} ターン / 残り HP ${ended.hp}/${ended.maxHp}）。お疲れさまでした！`,
      );
    }
  },
};
