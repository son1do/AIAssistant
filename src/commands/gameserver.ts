import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "../config.js";
import {
  getGameServerSnapshot,
  refreshGameServerStatus,
  sendGameServerCommand,
  startGameServer,
  stopGameServer,
} from "../discord/gameServerManager.js";
import type { SlashCommand } from "./index.js";

function hasServerControlPermission(
  interaction: Parameters<SlashCommand["execute"]>[0],
): boolean {
  if (config.botOwnerId && interaction.user.id === config.botOwnerId) {
    return true;
  }
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
  );
}

export const gameserverCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("gameserver")
    .setDescription(
      "マイクラ等の自宅ゲームサーバーの状態確認・起動・停止・RCON 実行を行います",
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("登録済みゲームサーバーの一覧とオンライン人数を表示"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("ゲームサーバーを起動します（管理者限定）")
        .addStringOption((opt) =>
          opt
            .setName("server")
            .setDescription("サーバー名または ID")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("stop")
        .setDescription("ゲームサーバーを停止します（管理者限定）")
        .addStringOption((opt) =>
          opt
            .setName("server")
            .setDescription("サーバー名または ID")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("rcon")
        .setDescription("RCON / コンソールコマンドを送信します（管理者限定）")
        .addStringOption((opt) =>
          opt
            .setName("server")
            .setDescription("サーバー名または ID")
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("command")
            .setDescription("実行するコマンド（例: list / say こんにちは）")
            .setRequired(true),
        ),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const snap = getGameServerSnapshot();

    if (sub === "list") {
      await interaction.deferReply();
      if (snap.servers.length === 0) {
        await interaction.editReply(
          "登録済みのゲームサーバーはまだありません。Web ダッシュボードの「操作・バックアップ → Bot 操作」から登録してください。",
        );
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle("🎮 自宅ゲームサーバー稼働状況")
        .setTimestamp();

      for (const s of snap.servers.slice(0, 10)) {
        const live = await refreshGameServerStatus(s.id);
        const stateLabel = live?.online
          ? "🟢 オンライン"
          : s.managedRunning
            ? "🟡 起動中"
            : "⚪ オフライン";
        const players =
          live?.playersOnline !== null && live?.playersOnline !== undefined
            ? ` / 👥 ${live.playersOnline}/${live.playersMax ?? "?"}人`
            : "";
        const ping = live?.latencyMs != null ? ` (${live.latencyMs}ms)` : "";
        embed.addFields({
          name: `${s.name} (\`${s.id}\`)`,
          value: `${stateLabel}${players}${ping}\n\`${s.host}:${s.port}\`${live?.version ? ` ・ ${live.version}` : ""}`,
        });
      }
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (!hasServerControlPermission(interaction)) {
      await interaction.reply({
        content: "この操作にはサーバー管理権限または Bot オーナー権限が必要です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const query = interaction.options.getString("server", true).trim().toLowerCase();
    const target = snap.servers.find(
      (s) => s.id.toLowerCase() === query || s.name.toLowerCase().includes(query),
    );
    if (!target) {
      await interaction.reply({
        content: `該当するゲームサーバーが見つかりません: \`${query}\``,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      if (sub === "start") {
        const res = startGameServer(target.id);
        await interaction.editReply(`🚀 ${res.message}`);
        return;
      }
      if (sub === "stop") {
        const res = await stopGameServer(target.id);
        await interaction.editReply(`🛑 ${res.message}`);
        return;
      }
      if (sub === "rcon") {
        const cmd = interaction.options.getString("command", true);
        const res = await sendGameServerCommand(target.id, cmd);
        await interaction.editReply(
          `💻 **${target.name}** 実行結果:\n\`\`\`\n${res.output.slice(0, 1700)}\n\`\`\``,
        );
      }
    } catch (err) {
      await interaction.editReply(
        `❌ エラー: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  },
};
