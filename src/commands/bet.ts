import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  attachBetMessageId,
  buildBetV2Payload,
  cancelBetEvent,
  computeBetPoolStats,
  createBetEvent,
  resolveBetEvent,
} from "../discord/betManager.js";
import { getGuildBetEvent, getGuildBetEvents } from "../state.js";
import type { SlashCommand } from "./index.js";

export const betCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("bet")
    .setDescription("試合やイベントの結果にサーバーコインを賭ける勝敗予想イベントを作成・管理します")
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("ボタン式の勝敗予想パネルを作成します（2〜4択）")
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("予想のお題（例: 週末スプラ大会 決勝！）")
            .setMaxLength(120)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("option1")
            .setDescription("選択肢 1（例: チームA 勝利）")
            .setMaxLength(60)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("option2")
            .setDescription("選択肢 2（例: チームB 勝利）")
            .setMaxLength(60)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("option3")
            .setDescription("選択肢 3（任意）")
            .setMaxLength(60)
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("option4")
            .setDescription("選択肢 4（任意）")
            .setMaxLength(60)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーの直近の勝敗予想一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("resolve")
        .setDescription("予想の結果を確定して的中者へコインを配当します（主催者/管理者）")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("予想 ID（パネル下部または /bet list で確認）")
            .setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("winner")
            .setDescription("勝者の選択肢番号（1〜4）")
            .setMinValue(1)
            .setMaxValue(4)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("予想を中止して参加者全員へコインを全額返金します（主催者/管理者）")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("予想 ID")
            .setRequired(true),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.guild) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ利用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const myName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;

    if (sub === "create") {
      const title = interaction.options.getString("title", true);
      const options = [
        interaction.options.getString("option1", true),
        interaction.options.getString("option2", true),
        interaction.options.getString("option3") ?? "",
        interaction.options.getString("option4") ?? "",
      ].filter((x) => x.trim().length > 0);

      const ev = createBetEvent({
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        title,
        options,
        creatorId: interaction.user.id,
        creatorName: myName,
      });

      const sent = await interaction.reply({
        ...buildBetV2Payload(ev),
        fetchReply: true,
      });
      if (sent && "id" in sent) {
        attachBetMessageId(ev.id, sent.id);
      }
      return;
    }

    if (sub === "list") {
      const list = getGuildBetEvents(interaction.guildId).slice(0, 10);
      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle("🎲 サーバー内の勝敗予想一覧")
        .setDescription(
          list.length === 0
            ? "まだ予想イベントはありません。`/bet create` で作成できます。"
            : list
                .map((e) => {
                  const st = computeBetPoolStats(e);
                  const icon =
                    e.status === "open"
                      ? "🟢"
                      : e.status === "locked"
                        ? "🔒"
                        : e.status === "resolved"
                          ? "🏆"
                          : "↩️";
                  return `${icon} \`${e.id}\` **${e.title}** — 総プール **${st.totalPool.toLocaleString()} C**（${st.totalBettors}人）`;
                })
                .join("\n"),
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    const id = interaction.options.getString("id", true).trim();
    const ev = getGuildBetEvent(id);
    if (!ev || ev.guildId !== interaction.guildId) {
      await interaction.reply({
        content: `⚠️ 予想 ID \`${id}\` が見つかりませんでした。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const isAdmin = Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
    );
    if (interaction.user.id !== ev.creatorId && !isAdmin) {
      await interaction.reply({
        content: "⚠️ この操作は主催者またはサーバー管理者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "resolve") {
      const winnerIdx = interaction.options.getInteger("winner", true) - 1;
      const res = resolveBetEvent(ev.id, winnerIdx);
      if (!res.ok || !res.event) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const payoutLines = res.refundedAll
        ? "的中者がいなかったため、全員へ全額返金しました。"
        : res.payouts
            .sort((a, b) => b.payout - a.payout)
            .slice(0, 10)
            .map((p) => `• <@${p.userId}>: **+${p.payout.toLocaleString()} C**`)
            .join("\n");
      await interaction.reply({
        content:
          `🏆 予想「**${res.event.title}**」の結果を確定しました！\n` +
          `勝者: **${res.event.options[winnerIdx]}**（総プール: **${res.totalPool.toLocaleString()} C**）\n` +
          payoutLines,
      });
      return;
    }

    // cancel
    const res = cancelBetEvent(ev.id);
    if (!res.ok || !res.event) {
      await interaction.reply({
        content: `⚠️ ${res.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.reply({
      content: `↩️ 予想「**${res.event.title}**」を中止し、${res.refundedCount} 名へ合計 **${res.refundedTotal.toLocaleString()} C** を返金しました。`,
    });
  },
};
