import {
  PermissionFlagsBits,
  Team,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
} from "discord.js";
import { config } from "../config.js";

const FULL_GUARDED_COMMANDS = new Set([
  "usage",
  "model",
  "persona",
  "thinking",
  "reset",
]);

const SUBCOMMAND_GUARDED_COMMANDS: Record<string, Set<string>> = {
  digest: new Set(["set", "off"]),
  memory: new Set(["clear"]),
};

export const ADMIN_GUARDED_COMMAND_LIST = [
  "`/usage`（使用量レポート・CSV・定期通知）",
  "`/model`（使用モデルの切り替え）",
  "`/persona`（キャラ・役割の切り替え）",
  "`/thinking`（思考レベルの切り替え）",
  "`/digest set|off`（デイリーダイジェスト設定・解除）",
  "`/memory clear`（記憶メモの全削除）",
  "`/reset`（会話履歴リセット）",
];

export function isAdminGuardedCommand(
  commandName: string,
  subcommand?: string | null,
): boolean {
  if (FULL_GUARDED_COMMANDS.has(commandName)) {
    return true;
  }
  const subSet = SUBCOMMAND_GUARDED_COMMANDS[commandName];
  if (subSet && subcommand && subSet.has(subcommand)) {
    return true;
  }
  return false;
}

export function isAdminGuardedButton(customId: string): boolean {
  return customId.startsWith("usage_");
}

export function resolveBotOwnerIdSync(client: Client): string | undefined {
  if (config.botOwnerId) return config.botOwnerId;
  const owner = client.application?.owner;
  if (!owner) return undefined;
  if (owner instanceof Team) {
    return owner.ownerId ?? undefined;
  }
  return owner.id;
}

export interface PermissionCheckTarget {
  userId: string;
  guildOwnerId?: string | null;
  hasAdminOrManageGuild: boolean;
}

export function canBypassAdminGuard(
  target: PermissionCheckTarget,
  botOwnerId?: string,
): boolean {
  if (botOwnerId && target.userId === botOwnerId) return true;
  if (target.guildOwnerId && target.userId === target.guildOwnerId) return true;
  return target.hasAdminOrManageGuild;
}

export function hasAdminOrOwnerPermission(
  interaction: ChatInputCommandInteraction | ButtonInteraction,
): boolean {
  const botOwnerId = resolveBotOwnerIdSync(interaction.client);
  const perms = interaction.memberPermissions;
  const hasAdminOrManageGuild = Boolean(
    perms?.has(PermissionFlagsBits.Administrator) ||
      perms?.has(PermissionFlagsBits.ManageGuild),
  );
  return canBypassAdminGuard(
    {
      userId: interaction.user.id,
      guildOwnerId: interaction.guild?.ownerId,
      hasAdminOrManageGuild,
    },
    botOwnerId,
  );
}
