import {
  REST,
  Routes,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type MessageContextMenuCommandInteraction,
  type SlashCommandOptionsOnlyBuilder,
} from "discord.js";
import { config } from "../config.js";
import { getGeminiBillingConfig } from "../state.js";
import { adminCommand } from "./admin.js";
import { akinatorCommand } from "./akinator.js";
import { ambientCommand } from "./ambient.js";
import { anisonCommand } from "./anison.js";
import { musicCommand } from "./music.js";
import { pomodoroCommand } from "./pomodoro.js";
import { appraiseCommand } from "./appraise.js";
import { askCommand } from "./ask.js";
import { battleCommand } from "./battle.js";
import { betCommand } from "./bet.js";
import { birthdayCommand } from "./birthday.js";
import { bluffCommand } from "./bluff.js";
import { codenamesCommand } from "./codenames.js";
import { coinCommand } from "./coin.js";
import { countdownCommand } from "./countdown.js";
import { debateCommand } from "./debate.js";
import { debugCommand } from "./debug.js";
import {
  messageContextCommands,
  type MessageContextCommand,
} from "./contextMenus.js";
import { diceCommand } from "./dice.js";
import { digestCommand } from "./digest.js";
import { emojistatsCommand } from "./emojistats.js";
import { eventCommand } from "./event.js";
import { faqCommand } from "./faq.js";
import { fortuneCommand } from "./fortune.js";
import { gachaCommand } from "./gacha.js";
import { geminiCommand } from "./gemini.js";
import { helpCommand } from "./help.js";
import { insiderCommand } from "./insider.js";
import { introCommand } from "./intro.js";
import { itoCommand } from "./ito.js";
import { justoneCommand } from "./justone.js";
import { leaderboardCommand } from "./leaderboard.js";
import { lovestoryCommand } from "./lovestory.js";
import { memoryCommand } from "./memory.js";
import { modCommand } from "./mod.js";
import { modelCommand } from "./model.js";
import { monitorCommand } from "./monitor.js";
import { nazoCommand } from "./nazo.js";
import { ogiriCommand } from "./ogiri.js";
import { personaCommand } from "./persona.js";
import { petCommand } from "./pet.js";
import { profileCommand } from "./profile.js";
import { qaCommand } from "./qa.js";
import { quizCommand } from "./quiz.js";
import { quoteCommand } from "./quote.js";
import { rankCommand } from "./rank.js";
import { rankingCommand } from "./ranking.js";
import { recapCommand } from "./recap.js";
import { recruitCommand } from "./recruit.js";
import { remindCommand } from "./remind.js";
import { resetCommand } from "./reset.js";
import { rolepanelCommand } from "./rolepanel.js";
import { rpgCommand } from "./rpg.js";
import { scheduleCommand } from "./schedule.js";
import { searchCommand } from "./search.js";
import { sfxCommand } from "./sfx.js";
import { statsCommand } from "./stats.js";
import { statusCommand } from "./status.js";
import { stickyCommand } from "./sticky.js";
import { suggestCommand } from "./suggest.js";
import { summarizeCommand } from "./summarize.js";
import { survivalCommand } from "./survival.js";
import { synchroCommand } from "./synchro.js";
import { teamCommand } from "./team.js";
import { tempvcCommand } from "./tempvc.js";
import { thinkingCommand } from "./thinking.js";
import { threadCommand } from "./thread.js";
import { threadKeeperCommand } from "./threadKeeper.js";
import { ticketCommand } from "./ticket.js";
import { translateBridgeCommand } from "./translateBridge.js";
import { triggerCommand } from "./trigger.js";
import { tripCommand } from "./trip.js";
import { ttsCommand } from "./tts.js";
import { turingCommand } from "./turing.js";
import { turtleCommand } from "./turtle.js";
import { urlCommand } from "./url.js";
import { usageCommand } from "./usage.js";
import { verifyCommand } from "./verify.js";
import { welcomeCommand } from "./welcome.js";
import { wordwolfCommand } from "./wordwolf.js";
import { ytCommand } from "./yt.js";

export interface SlashCommand {
  data: Pick<SlashCommandOptionsOnlyBuilder, "name" | "toJSON">;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
  autocomplete?(interaction: AutocompleteInteraction): Promise<void>;
}

const commandList: SlashCommand[] = [
  askCommand,
  debugCommand,
  searchCommand,
  summarizeCommand,
  urlCommand,
  ytCommand,
  personaCommand,
  thinkingCommand,
  modelCommand,
  memoryCommand,
  modCommand,
  rolepanelCommand,
  tempvcCommand,
  ticketCommand,
  stickyCommand,
  triggerCommand,
  welcomeCommand,
  verifyCommand,
  suggestCommand,
  qaCommand,
  translateBridgeCommand,
  ttsCommand,
  sfxCommand,
  ambientCommand,
  musicCommand,
  pomodoroCommand,
  threadCommand,
  threadKeeperCommand,
  quizCommand,
  akinatorCommand,
  rpgCommand,
  wordwolfCommand,
  turtleCommand,
  battleCommand,
  debateCommand,
  lovestoryCommand,
  profileCommand,
  appraiseCommand,
  ogiriCommand,
  nazoCommand,
  survivalCommand,
  rankingCommand,
  turingCommand,
  itoCommand,
  justoneCommand,
  synchroCommand,
  bluffCommand,
  insiderCommand,
  codenamesCommand,
  anisonCommand,
  introCommand,
  leaderboardCommand,
  rankCommand,
  recapCommand,
  petCommand,
  coinCommand,
  betCommand,
  gachaCommand,
  fortuneCommand,
  diceCommand,
  teamCommand,
  quoteCommand,
  scheduleCommand,
  eventCommand,
  faqCommand,
  recruitCommand,
  tripCommand,
  birthdayCommand,
  countdownCommand,
  remindCommand,
  digestCommand,
  monitorCommand,
  resetCommand,
  statsCommand,
  emojistatsCommand,
  statusCommand,
  usageCommand,
  geminiCommand,
  adminCommand,
  helpCommand,
];

export function getRegisteredSlashCommands(): readonly SlashCommand[] {
  return commandList;
}

const commandMap = new Map<string, SlashCommand>(
  commandList.map((cmd) => [cmd.data.name, cmd]),
);

const contextCommandMap = new Map<string, MessageContextCommand>(
  messageContextCommands.map((cmd) => [cmd.data.name, cmd]),
);

/** Gemini API 課金機能を使用するスラッシュコマンド名一覧（課金停止サーバーでは自動非表示） */
export const GEMINI_BILLING_COMMAND_NAMES = new Set<string>([
  "ask",
  "debug",
  "search",
  "summarize",
  "url",
  "yt",
  "persona",
  "thinking",
  "model",
  "memory",
  "translate-bridge",
  "thread",
  "trip",
  "digest",
  "reset",
  "quiz",
  "akinator",
  "rpg",
  "wordwolf",
  "turtle",
  "battle",
  "debate",
  "lovestory",
  "profile",
  "appraise",
  "ogiri",
  "nazo",
  "survival",
  "ranking",
  "turing",
  "ito",
  "justone",
  "synchro",
  "bluff",
  "insider",
  "codenames",
  "fortune",
]);

export function isGeminiBillingDisabledForGuild(
  guildId?: string | null,
): boolean {
  const billing = getGeminiBillingConfig();
  if (!billing.enabled) return true;
  if (guildId && billing.disabledGuilds?.[guildId]) return true;
  return false;
}

export function buildCommandPayloadForGuild(guildId?: string | null) {
  const hideAi = isGeminiBillingDisabledForGuild(guildId);
  if (!hideAi) {
    return [
      ...commandList.map((cmd) => cmd.data.toJSON()),
      ...messageContextCommands.map((cmd) => cmd.data.toJSON()),
    ];
  }
  return commandList
    .filter((cmd) => !GEMINI_BILLING_COMMAND_NAMES.has(cmd.data.name))
    .map((cmd) => cmd.data.toJSON());
}

export async function registerSlashCommandsForGuild(
  applicationId: string,
  guildId: string,
): Promise<{ commandCount: number; aiHidden: boolean }> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const aiHidden = isGeminiBillingDisabledForGuild(guildId);
  const body = buildCommandPayloadForGuild(guildId);
  await rest.put(Routes.applicationGuildCommands(applicationId, guildId), {
    body,
  });
  console.log(
    `スラッシュコマンドをギルド (${guildId}) に即時同期しました (${body.length}件${aiHidden ? "・AI課金系コマンド非表示" : ""})。`,
  );
  return { commandCount: body.length, aiHidden };
}

export async function registerSlashCommands(
  applicationId: string,
  joinedGuildIds: string[] = [],
): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);

  if (config.discordGuildIds.length > 0) {
    // 以前グローバル登録された古いコマンドが残っていると重複するためクリア
    await rest.put(Routes.applicationCommands(applicationId), { body: [] });
    for (const guildId of config.discordGuildIds) {
      const body = buildCommandPayloadForGuild(guildId);
      await rest.put(Routes.applicationGuildCommands(applicationId, guildId), {
        body,
      });
    }
    console.log(
      `スラッシュコマンド＆右クリックメニューをギルド (${config.discordGuildIds.join(", ")}) に登録しました。`,
    );
  } else if (joinedGuildIds.length > 0) {
    // 重複表示を防ぐためグローバルコマンドをクリアし、参加中の全サーバーへ即時反映（ギルド登録）
    await rest.put(Routes.applicationCommands(applicationId), { body: [] });
    const succeeded: string[] = [];
    for (const guildId of joinedGuildIds) {
      try {
        const body = buildCommandPayloadForGuild(guildId);
        await rest.put(Routes.applicationGuildCommands(applicationId, guildId), {
          body,
        });
        succeeded.push(guildId);
      } catch (error) {
        console.error(`ギルド (${guildId}) へのコマンド登録エラー:`, error);
      }
    }
    console.log(
      `スラッシュコマンド＆右クリックメニューを参加中の全 ${succeeded.length} サーバーに即時登録しました (${succeeded.join(", ")})。`,
    );
  } else {
    const body = buildCommandPayloadForGuild(null);
    await rest.put(Routes.applicationCommands(applicationId), { body });
    console.log(
      "スラッシュコマンド＆右クリックメニューをグローバル登録しました（参加サーバーなし）。",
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

export async function dispatchAutocomplete(
  interaction: AutocompleteInteraction,
): Promise<void> {
  const command = commandMap.get(interaction.commandName);
  if (!command?.autocomplete) {
    await interaction.respond([]).catch(() => {});
    return;
  }
  await command.autocomplete(interaction);
}

export async function dispatchMessageContextMenu(
  interaction: MessageContextMenuCommandInteraction,
): Promise<void> {
  const command = contextCommandMap.get(interaction.commandName);
  if (!command) return;
  await command.execute(interaction);
}
