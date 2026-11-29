import {
  REST,
  Routes,
  type ChatInputCommandInteraction,
  type MessageContextMenuCommandInteraction,
  type SlashCommandOptionsOnlyBuilder,
} from "discord.js";
import { config } from "../config.js";
import { akinatorCommand } from "./akinator.js";
import { askCommand } from "./ask.js";
import {
  messageContextCommands,
  type MessageContextCommand,
} from "./contextMenus.js";
import { digestCommand } from "./digest.js";
import { helpCommand } from "./help.js";
import { memoryCommand } from "./memory.js";
import { modelCommand } from "./model.js";
import { personaCommand } from "./persona.js";
import { quizCommand } from "./quiz.js";
import { remindCommand } from "./remind.js";
import { resetCommand } from "./reset.js";
import { searchCommand } from "./search.js";
import { statusCommand } from "./status.js";
import { summarizeCommand } from "./summarize.js";
import { thinkingCommand } from "./thinking.js";
import { threadCommand } from "./thread.js";
import { urlCommand } from "./url.js";

export interface SlashCommand {
  data: Pick<SlashCommandOptionsOnlyBuilder, "name" | "toJSON">;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

const commandList: SlashCommand[] = [
  askCommand,
  searchCommand,
  summarizeCommand,
  urlCommand,
  personaCommand,
  thinkingCommand,
  modelCommand,
  memoryCommand,
  threadCommand,
  quizCommand,
  akinatorCommand,
  remindCommand,
  digestCommand,
  resetCommand,
  statusCommand,
  helpCommand,
];

const commandMap = new Map<string, SlashCommand>(
  commandList.map((cmd) => [cmd.data.name, cmd]),
);

const contextCommandMap = new Map<string, MessageContextCommand>(
  messageContextCommands.map((cmd) => [cmd.data.name, cmd]),
);

export async function registerSlashCommands(
  applicationId: string,
): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const body = [
    ...commandList.map((cmd) => cmd.data.toJSON()),
    ...messageContextCommands.map((cmd) => cmd.data.toJSON()),
  ];

  if (config.discordGuildId) {
    // 以前グローバル登録された古いコマンドが残っていると重複するためクリア
    await rest.put(Routes.applicationCommands(applicationId), { body: [] });
    await rest.put(
      Routes.applicationGuildCommands(applicationId, config.discordGuildId),
      { body },
    );
    console.log(
      `スラッシュコマンド＆右クリックメニューをギルド (${config.discordGuildId}) に登録しました。`,
    );
  } else {
    await rest.put(Routes.applicationCommands(applicationId), { body });
    console.log(
      "スラッシュコマンド＆右クリックメニューをグローバルに登録しました（反映まで数分かかる場合があります）。",
    );
  }
}

export async function dispatchSlashCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const command = commandMap.get(interaction.commandName);
  if (!command) return;
  await command.execute(interaction);
}

export async function dispatchMessageContextMenu(
  interaction: MessageContextMenuCommandInteraction,
): Promise<void> {
  const command = contextCommandMap.get(interaction.commandName);
  if (!command) return;
  await command.execute(interaction);
}
