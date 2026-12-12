import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  executeSmartHomeAction,
  sendWakeOnLanPacket,
} from "../discord/smartHomeManager.js";
import {
  getAllSmartHomeActions,
  getAllWolDevices,
  getSmartHomeAction,
  getWolDevice,
  upsertSmartHomeAction,
  upsertWolDevice,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const smarthomeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("smarthome")
    .setDescription("自宅 PC の Wake-on-LAN 起動やスマートホーム Webhook を実行します（管理者専用）")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("wake")
        .setDescription("登録済み自宅 PC に Wake-on-LAN マジックパケットを送信して電源 ON")
        .addStringOption((opt) =>
          opt
            .setName("device")
            .setDescription("起動する PC を選択")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("run")
        .setDescription("登録済みスマートホーム Webhook（SwitchBot 等）を実行")
        .addStringOption((opt) =>
          opt
            .setName("action")
            .setDescription("実行するアクションを選択")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("登録済みの WOL 対象 PC とスマートホームアクション一覧を表示"),
    ),

  async autocomplete(interaction) {
    const guildId = interaction.guildId ?? "";
    const focused = interaction.options.getFocused(true);
    const q = String(focused.value || "").toLowerCase();

    if (focused.name === "device") {
      const devices = getAllWolDevices(guildId || undefined);
      const choices = devices
        .filter(
          (d) =>
            !q ||
            d.name.toLowerCase().includes(q) ||
            d.macAddress.toLowerCase().includes(q),
        )
        .slice(0, 25)
        .map((d) => ({
          name: `⚡ ${d.name} (${d.macAddress})`.slice(0, 100),
          value: d.id,
        }));
      await interaction.respond(choices);
      return;
    }

    if (focused.name === "action") {
      const actions = getAllSmartHomeActions(guildId || undefined);
      const choices = actions
        .filter((a) => !q || a.name.toLowerCase().includes(q))
        .slice(0, 25)
        .map((a) => ({
          name: `${a.emoji || "🏠"} ${a.name}`.slice(0, 100),
          value: a.id,
        }));
      await interaction.respond(choices);
    }
  },

  async execute(interaction) {
    const guildId = interaction.guildId ?? "";
    const sub = interaction.options.getSubcommand();

    if (sub === "list") {
      const devices = getAllWolDevices(guildId || undefined);
      const actions = getAllSmartHomeActions(guildId || undefined);
      const embed = new EmbedBuilder()
        .setColor(0x38bdf8)
        .setTitle("🏠 自宅 PC Wake-on-LAN / スマートホーム一覧")
        .addFields(
          {
            name: `⚡ Wake-on-LAN PC (${devices.length}台)`,
            value:
              devices.length === 0
                ? "未登録（ダッシュボード「🏠 スマートホーム・WOL」から登録できます）"
                : devices
                    .map(
                      (d) =>
                        `• **${d.name}** (\`${d.macAddress}\` / ${d.broadcastIp}:${d.port})`,
                    )
                    .join("\n")
                    .slice(0, 1000),
          },
          {
            name: `🔌 スマートホーム Webhook (${actions.length}件)`,
            value:
              actions.length === 0
                ? "未登録（SwitchBot・Home Assistant・IFTTT 等をダッシュボードから登録できます）"
                : actions
                    .map(
                      (a) =>
                        `• ${a.emoji || "🏠"} **${a.name}** (\`${a.method}\`${a.lastStatus ? `・前回: ${a.lastStatus}` : ""})`,
                    )
                    .join("\n")
                    .slice(0, 1000),
          },
        );
      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "wake") {
      const id = interaction.options.getString("device", true);
      const device =
        getWolDevice(id) ??
        getAllWolDevices(guildId || undefined).find(
          (d) => d.name.toLowerCase() === id.toLowerCase(),
        );
      if (!device || (guildId && device.guildId && device.guildId !== guildId)) {
        await interaction.reply({
          content:
            "❌ 指定された PC が見つかりません。ダッシュボード「🏠 スマートホーム・WOL」から登録してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const sent = await sendWakeOnLanPacket(
          device.macAddress,
          device.broadcastIp,
          device.port,
        );
        upsertWolDevice({ ...device, lastTriggeredAt: Date.now() });
        await interaction.editReply(
          `⚡ **${device.name}** へ Wake-on-LAN マジックパケットを送信しました！\nMAC: \`${sent.macAddress}\` / 送信先: \`${sent.broadcastIp}:${sent.port}\``,
        );
      } catch (err) {
        await interaction.editReply(
          `❌ Wake-on-LAN 送信に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return;
    }

    if (sub === "run") {
      const id = interaction.options.getString("action", true);
      const action =
        getSmartHomeAction(id) ??
        getAllSmartHomeActions(guildId || undefined).find(
          (a) => a.name.toLowerCase() === id.toLowerCase(),
        );
      if (!action || (guildId && action.guildId && action.guildId !== guildId)) {
        await interaction.reply({
          content:
            "❌ 指定されたスマートホームアクションが見つかりません。ダッシュボードから登録してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await executeSmartHomeAction(action);
      upsertSmartHomeAction({
        ...action,
        lastTriggeredAt: Date.now(),
        lastStatus: res.ok ? `OK (${res.status})` : `NG (${res.message.slice(0, 40)})`,
      });
      await interaction.editReply(
        res.ok
          ? `✅ ${action.emoji || "🏠"} **${action.name}** を実行しました（${res.message}）`
          : `❌ ${action.emoji || "🏠"} **${action.name}** の実行に失敗しました（${res.message}）`,
      );
    }
  },
};
