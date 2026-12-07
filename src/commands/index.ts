import {
  REST,
  Routes,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type MessageContextMenuCommandInteraction,
  type SlashCommandOptionsOnlyBuilder,
} from "discord.js";
import { config } from "../config.js";
import { adminCommand } from "./admin.js";
import { akinatorCommand } from "./akinator.js";
import { anisonCommand } from "./anison.js";
import { appraiseCommand } from "./appraise.js";
import { askCommand } from "./ask.js";
import { auditCommand } from "./audit.js";
import { automodCommand } from "./automod.js";
import { battleCommand } from "./battle.js";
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
import { eventCommand } from "./event.js";
import { fortuneCommand } from "./fortune.js";
import { gachaCommand } from "./gacha.js";
import { githubCommand } from "./github.js";
import { guardCommand } from "./guard.js";
import { helpCommand } from "./help.js";
import { insiderCommand } from "./insider.js";
import { introCommand } from "./intro.js";
import { itoCommand } from "./ito.js";
import { justoneCommand } from "./justone.js";
import { leaderboardCommand } from "./leaderboard.js";
import { lovestoryCommand } from "./lovestory.js";
import { memoryCommand } from "./memory.js";
import { modelCommand } from "./model.js";
import { muteCommand } from "./mute.js";
import { nazoCommand } from "./nazo.js";
import { ogiriCommand } from "./ogiri.js";
import { personaCommand } from "./persona.js";
import { petCommand } from "./pet.js";
import { priceCommand } from "./price.js";
import { profileCommand } from "./profile.js";
import { purgeCommand } from "./purge.js";
import { quakeCommand } from "./quake.js";
import { quizCommand } from "./quiz.js";
import { quoteCommand } from "./quote.js";
import { rankCommand } from "./rank.js";
import { rankingCommand } from "./ranking.js";
import { recapCommand } from "./recap.js";
import { remindCommand } from "./remind.js";
import { resetCommand } from "./reset.js";
import { rolepanelCommand } from "./rolepanel.js";
import { rpgCommand } from "./rpg.js";
import { rssCommand } from "./rss.js";
import { scheduleCommand } from "./schedule.js";
import { searchCommand } from "./search.js";
import { statsCommand } from "./stats.js";
import { statusCommand } from "./status.js";
import { steamCommand } from "./steam.js";
import { stickyCommand } from "./sticky.js";
import { suggestCommand } from "./suggest.js";
import { summarizeCommand } from "./summarize.js";
import { survivalCommand } from "./survival.js";
import { synchroCommand } from "./synchro.js";
import { teamCommand } from "./team.js";
import { tempvcCommand } from "./tempvc.js";
import { thinkingCommand } from "./thinking.js";
import { threadCommand } from "./thread.js";
import { ticketCommand } from "./ticket.js";
import { trainCommand } from "./train.js";
import { translateBridgeCommand } from "./translateBridge.js";
import { tripCommand } from "./trip.js";
import { turingCommand } from "./turing.js";
import { turtleCommand } from "./turtle.js";
import { urlCommand } from "./url.js";
import { usageCommand } from "./usage.js";
import { verifyCommand } from "./verify.js";
import { watchCommand } from "./watch.js";
import { weatherCommand } from "./weather.js";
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
  muteCommand,
  guardCommand,
  rolepanelCommand,
  auditCommand,
  automodCommand,
  tempvcCommand,
  ticketCommand,
  purgeCommand,
  stickyCommand,
  welcomeCommand,
  verifyCommand,
  suggestCommand,
  translateBridgeCommand,
  threadCommand,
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
  gachaCommand,
  fortuneCommand,
  diceCommand,
  teamCommand,
  quoteCommand,
  scheduleCommand,
  eventCommand,
  tripCommand,
  birthdayCommand,
  countdownCommand,
  remindCommand,
  digestCommand,
  watchCommand,
  githubCommand,
  rssCommand,
  steamCommand,
  weatherCommand,
  quakeCommand,
  trainCommand,
  priceCommand,
  resetCommand,
  statsCommand,
  statusCommand,
  usageCommand,
  adminCommand,
  helpCommand,
];

const commandMap = new Map<string, SlashCommand>(
  commandList.map((cmd) => [cmd.data.name, cmd]),
);

const contextCommandMap = new Map<string, MessageContextCommand>(
  messageContextCommands.map((cmd) => [cmd.data.name, cmd]),
);

function buildCommandPayload() {
  return [
    ...commandList.map((cmd) => cmd.data.toJSON()),
    ...messageContextCommands.map((cmd) => cmd.data.toJSON()),
  ];
}

export async function registerSlashCommandsForGuild(
  applicationId: string,
  guildId: string,
): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const body = buildCommandPayload();
  await rest.put(Routes.applicationGuildCommands(applicationId, guildId), {
    body,
  });
  console.log(
    `スラッシュコマンド＆右クリックメニューを新規参加ギルド (${guildId}) に即時登録しました。`,
  );
}

export async function registerSlashCommands(
  applicationId: string,
  joinedGuildIds: string[] = [],
): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const body = buildCommandPayload();

  if (config.discordGuildIds.length > 0) {
    // 以前グローバル登録された古いコマンドが残っていると重複するためクリア
    await rest.put(Routes.applicationCommands(applicationId), { body: [] });
    for (const guildId of config.discordGuildIds) {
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
