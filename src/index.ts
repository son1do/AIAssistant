import { MessageFlags, Client, Events, GatewayIntentBits, Partials } from "discord.js";
import {
  dispatchAutocomplete,
  dispatchMessageContextMenu,
  dispatchSlashCommand,
  registerSlashCommands,
  registerSlashCommandsForGuild,
} from "./commands/index.js";
import { handleHelpSelectMenu } from "./commands/help.js";
import { config } from "./config.js";
import {
  hasAdminOrOwnerPermission,
  isAdminGuardedButton,
  isAdminGuardedCommand,
} from "./discord/adminGuard.js";
import { handleAnisonButton } from "./discord/anisonGame.js";
import {
  handleMessageDeleteAudit,
  handleMessageUpdateAudit,
} from "./discord/auditLog.js";
import { handleAutoModMessage } from "./discord/autoMod.js";
import { startBirthdayScheduler } from "./discord/birthdayManager.js";
import { handleBluffButton, handleBluffModal } from "./discord/bluffGame.js";
import {
  awardCommandCoins,
  awardMessageCoins,
  handleGachaButton,
} from "./discord/coinManager.js";
import { handleCodenamesButton } from "./discord/codenamesGame.js";
import { startCountdownScheduler } from "./discord/countdownManager.js";
import { handleDebateButton } from "./discord/debateGame.js";
import { startDigestScheduler } from "./discord/digests.js";
import {
  handleEventButton,
  startEventReminderScheduler,
} from "./discord/eventManager.js";
import { startGitHubWatchScheduler } from "./discord/githubWatch.js";
import { installGlobalErrorHandlers } from "./discord/errorHandler.js";
import { handleInsiderButton } from "./discord/insiderGame.js";
import { handleIntroButton } from "./discord/introGame.js";
import { handleItoButton, handleItoModal } from "./discord/itoGame.js";
import { handleMessageLinkExpansion } from "./discord/messageLinkExpander.js";
import {
  handleJustOneButton,
  handleJustOneModal,
} from "./discord/justoneGame.js";
import { handleNazoButton } from "./discord/nazoGame.js";
import { handleOgiriButton, handleOgiriModal } from "./discord/ogiriGame.js";
import {
  logGuildPermissionSelfCheck,
  logSingleGuildPermissionCheck,
} from "./discord/permissionCheck.js";
import { startPriceAlertScheduler } from "./discord/priceAlert.js";
import { startQuakeAlertScheduler } from "./discord/quakeAlert.js";
import {
  handleQuickLauncherButton,
  handleQuickLauncherModal,
} from "./discord/quickLauncher.js";
import {
  handleRankingButton,
  handleRankingModal,
} from "./discord/rankingGame.js";
import { awardCommandXp, awardMessageXp } from "./discord/rankSystem.js";
import { startRecapScheduler } from "./discord/recapGenerator.js";
import { startReminderScheduler } from "./discord/reminders.js";
import { startPresenceScheduler } from "./discord/presenceManager.js";
import {
  handlePetButton,
  handlePetModal,
  handlePetSelectMenu,
} from "./discord/petManager.js";
import { handleReplyActionButton } from "./discord/replyActions.js";
import { handleRolePanelButton } from "./discord/rolePanel.js";
import { startRssNotifierScheduler } from "./discord/rssNotifier.js";
import { handleRpgButton } from "./discord/rpgGame.js";
import { handleScheduleButton } from "./discord/schedulePoll.js";
import { stopAllSchedulers } from "./discord/schedulerRegistry.js";
import {
  handleStatsButton,
  recordMessageForStats,
} from "./discord/statsManager.js";
import { startSteamWatchScheduler } from "./discord/steamWatcher.js";
import { handleStickyOnMessage } from "./discord/stickyManager.js";
import { handleSuggestButton } from "./discord/suggestManager.js";
import {
  handleUsageButton,
  startUsageNotifyScheduler,
} from "./discord/usage.js";
import {
  handleVerifyButton,
  handleVerifyModal,
} from "./discord/verifyPanel.js";
import { startWatchNotifierScheduler } from "./discord/watchNotifier.js";
import { startWeatherAlertScheduler } from "./discord/weatherAlert.js";
import {
  handleGuildMemberAdd,
  handleGuildMemberRemove,
} from "./discord/welcomeManager.js";
import {
  handleSurvivalButton,
  handleSurvivalModal,
} from "./discord/survivalGame.js";
import {
  handleSynchroButton,
  handleSynchroModal,
} from "./discord/synchroGame.js";
import {
  cleanupEmptyTempVcsOnStartup,
  handleTempVcVoiceStateUpdate,
} from "./discord/tempVc.js";
import {
  handleTicketButton,
  handleTicketModal,
} from "./discord/ticketManager.js";
import { startTrainAlertScheduler } from "./discord/trainStatus.js";
import {
  handleTuringButton,
  handleTuringModal,
} from "./discord/turingGame.js";
import { handleWordWolfButton } from "./discord/wordwolfGame.js";
import { handleMessage } from "./handlers/message.js";
import { handleQuoteReaction } from "./handlers/quoteReaction.js";
import { handleReactionTranslate } from "./handlers/reaction.js";
import { installFileLogger } from "./logger.js";
import { acquireSingleInstanceLockOrExit } from "./singleInstance.js";
import {
  flushPersistStateSync,
  isChannelMuted,
  isGuildAdminGuardEnabled,
} from "./state.js";
import { runWithUsageUser } from "./usageContext.js";

installFileLogger({
  secrets: [config.discordToken, config.geminiApiKey],
});

const releaseSingleInstanceLock = acquireSingleInstanceLockOrExit(undefined, {
  handleSignals: false,
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    ...(config.enableGuildMembersIntent
      ? [GatewayIntentBits.GuildMembers]
      : []),
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.DirectMessageReactions,
  ],
  partials: [
    Partials.Channel,
    Partials.Message,
    Partials.Reaction,
    Partials.User,
  ],
});

installGlobalErrorHandlers(client, {
  ownerId: config.botOwnerId,
  secrets: [config.discordToken, config.geminiApiKey],
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(
    `ログイン完了: ${readyClient.user.tag} (Model: ${config.geminiModel})`,
  );
  startReminderScheduler(readyClient);
  startDigestScheduler(readyClient);
  startUsageNotifyScheduler(readyClient);
  startWatchNotifierScheduler(readyClient);
  startGitHubWatchScheduler(readyClient);
  startRssNotifierScheduler(readyClient);
  startSteamWatchScheduler(readyClient);
  startWeatherAlertScheduler(readyClient);
  startPriceAlertScheduler(readyClient);
  startQuakeAlertScheduler(readyClient);
  startTrainAlertScheduler(readyClient);
  startEventReminderScheduler(readyClient);
  startBirthdayScheduler(readyClient);
  startCountdownScheduler(readyClient);
  startRecapScheduler(readyClient);
  startPresenceScheduler(readyClient);
  void cleanupEmptyTempVcsOnStartup(readyClient);
  logGuildPermissionSelfCheck(readyClient);
  try {
    const joinedGuildIds = [...readyClient.guilds.cache.keys()];
    await registerSlashCommands(readyClient.user.id, joinedGuildIds);
  } catch (error) {
    console.error("スラッシュコマンド登録エラー:", error);
  }
});

client.on(Events.GuildCreate, async (guild) => {
  logSingleGuildPermissionCheck(guild);
  if (!client.user || config.discordGuildIds.length > 0) return;
  try {
    await registerSlashCommandsForGuild(client.user.id, guild.id);
  } catch (error) {
    console.error(
      `新規参加ギルド (${guild.id}) へのスラッシュコマンド登録エラー:`,
      error,
    );
  }
});

function resolveInteractionFeature(
  interaction: Parameters<Client["emit"]>[1] & {
    isChatInputCommand?: () => boolean;
    isMessageContextMenuCommand?: () => boolean;
    isButton?: () => boolean;
    isModalSubmit?: () => boolean;
    commandName?: string;
    customId?: string;
  },
): string {
  if (interaction.isChatInputCommand?.() && interaction.commandName) {
    return `/${interaction.commandName}`;
  }
  if (interaction.isMessageContextMenuCommand?.()) {
    return "右クリックメニュー";
  }
  if (
    (interaction.isButton?.() || interaction.isModalSubmit?.()) &&
    interaction.customId
  ) {
    const prefix = interaction.customId.split("_")[0];
    if (prefix) return `/${prefix}`;
  }
  return "その他";
}

client.on(Events.InteractionCreate, async (interaction) => {
  const usageUser = {
    userId: interaction.user.id,
    userName: interaction.user.displayName || interaction.user.username,
    feature: resolveInteractionFeature(interaction),
    guildId: interaction.guildId ?? "dm",
    guildName: interaction.guild?.name ?? "DM",
  };
  await runWithUsageUser(usageUser, async () => {
    try {
      if (interaction.isAutocomplete()) {
        await dispatchAutocomplete(interaction);
        return;
      }
      if (interaction.isChatInputCommand()) {
        if (
          interaction.commandName !== "mute" &&
          interaction.commandName !== "guard" &&
          interaction.commandName !== "admin" &&
          isChannelMuted(interaction.channelId)
        ) {
          await interaction.reply({
            content:
              "🔕 このチャンネルは現在 Bot ミュート中です（解除するには `/mute off` を実行してください）。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        if (
          interaction.guildId &&
          isGuildAdminGuardEnabled(interaction.guildId)
        ) {
          const subcommand = interaction.options.getSubcommand(false);
          if (
            isAdminGuardedCommand(interaction.commandName, subcommand) &&
            !hasAdminOrOwnerPermission(interaction)
          ) {
            await interaction.reply({
              content:
                "🔐 このサーバーでは設定系コマンドの権限ガードが有効です（サーバー管理者または Bot オーナーのみ実行できます）。",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
        }
        await dispatchSlashCommand(interaction);
        void awardCommandXp(interaction);
        awardCommandCoins(interaction);
        return;
      }
      if (interaction.isMessageContextMenuCommand()) {
        await dispatchMessageContextMenu(interaction);
        return;
      }
      if (interaction.isButton()) {
        if (
          interaction.guildId &&
          isGuildAdminGuardEnabled(interaction.guildId) &&
          isAdminGuardedButton(interaction.customId) &&
          !hasAdminOrOwnerPermission(interaction)
        ) {
          await interaction.reply({
            content:
              "🔐 この操作はサーバー管理者または Bot オーナーのみ実行できます。",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        if (await handleRpgButton(interaction)) return;
        if (await handleWordWolfButton(interaction)) return;
        if (await handleOgiriButton(interaction)) return;
        if (await handleNazoButton(interaction)) return;
        if (await handleSurvivalButton(interaction)) return;
        if (await handleRankingButton(interaction)) return;
        if (await handleTuringButton(interaction)) return;
        if (await handleItoButton(interaction)) return;
        if (await handleJustOneButton(interaction)) return;
        if (await handleSynchroButton(interaction)) return;
        if (await handleBluffButton(interaction)) return;
        if (await handleInsiderButton(interaction)) return;
        if (await handleCodenamesButton(interaction)) return;
        if (await handleAnisonButton(interaction)) return;
        if (await handleUsageButton(interaction)) return;
        if (await handleQuickLauncherButton(interaction)) return;
        if (await handleReplyActionButton(interaction)) return;
        if (await handleDebateButton(interaction)) return;
        if (await handleScheduleButton(interaction)) return;
        if (await handleEventButton(interaction)) return;
        if (await handleRolePanelButton(interaction)) return;
        if (await handleTicketButton(interaction)) return;
        if (await handleVerifyButton(interaction)) return;
        if (await handleStatsButton(interaction)) return;
        if (await handlePetButton(interaction)) return;
        if (await handleGachaButton(interaction)) return;
        if (await handleSuggestButton(interaction)) return;
        await handleIntroButton(interaction);
        return;
      }
      if (interaction.isStringSelectMenu()) {
        if (await handleHelpSelectMenu(interaction)) return;
        if (await handlePetSelectMenu(interaction)) return;
        return;
      }
      if (interaction.isModalSubmit()) {
        if (await handleOgiriModal(interaction)) return;
        if (await handleSurvivalModal(interaction)) return;
        if (await handleRankingModal(interaction)) return;
        if (await handleTuringModal(interaction)) return;
        if (await handleItoModal(interaction)) return;
        if (await handleJustOneModal(interaction)) return;
        if (await handleSynchroModal(interaction)) return;
        if (await handleQuickLauncherModal(interaction)) return;
        if (await handleTicketModal(interaction)) return;
        if (await handleVerifyModal(interaction)) return;
        if (await handlePetModal(interaction)) return;
        await handleBluffModal(interaction);
      }
    } catch (error) {
      console.error("[InteractionCreate] 未処理エラー:", error);
      if (interaction.isRepliable()) {
        const msg = "コマンドの実行中にエラーが発生しました。";
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply(msg).catch(() => {});
        } else {
          await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
        }
      }
    }
  });
});

client.on(Events.MessageCreate, async (message) => {
  if (!client.user) return;
  if (await handleAutoModMessage(message)) return;
  recordMessageForStats(message);
  void awardMessageXp(message);
  awardMessageCoins(message);
  void handleMessageLinkExpansion(message);
  handleStickyOnMessage(message);
  const usageUser = {
    userId: message.author.id,
    userName:
      message.member?.displayName ||
      message.author.displayName ||
      message.author.username,
    feature: "通常会話",
    guildId: message.guildId ?? "dm",
    guildName: message.guild?.name ?? "DM",
  };
  await runWithUsageUser(usageUser, async () => {
    if (!client.user) return;
    await handleMessage(message, client.user.id);
  });
});

client.on(Events.MessageReactionAdd, async (reaction, user) => {
  const usageUser = {
    userId: user.id,
    userName: ("displayName" in user && user.displayName) || user.username || user.id,
    feature: "リアクション翻訳",
    guildId: reaction.message.guildId ?? "dm",
    guildName: reaction.message.guild?.name ?? "DM",
  };
  await runWithUsageUser(usageUser, async () => {
    await handleReactionTranslate(reaction, user);
    await handleQuoteReaction(reaction, user);
  });
});

client.on(Events.MessageDelete, async (message) => {
  await handleMessageDeleteAudit(message);
});

client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
  await handleMessageUpdateAudit(oldMessage, newMessage);
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  await handleTempVcVoiceStateUpdate(oldState, newState);
});

client.on(Events.GuildMemberAdd, async (member) => {
  await handleGuildMemberAdd(member);
});

client.on(Events.GuildMemberRemove, async (member) => {
  await handleGuildMemberRemove(member);
});

let shuttingDown = false;

async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(
    `[Shutdown] ${signal} を受信しました。Discord 接続を終了しています...`,
  );
  const stoppedSchedulers = stopAllSchedulers();
  console.log(`[Shutdown] 定期スケジューラ ${stoppedSchedulers} 件を停止しました。`);
  if (flushPersistStateSync()) {
    console.log("[Shutdown] 未保存ステートを同期フラッシュしました。");
  }

  const forceTimer = setTimeout(() => {
    flushPersistStateSync();
    releaseSingleInstanceLock();
    process.exit(1);
  }, 3_000);
  forceTimer.unref();

  try {
    await client.destroy();
  } catch (error) {
    console.error("[Shutdown] client.destroy() エラー:", error);
  } finally {
    clearTimeout(forceTimer);
    flushPersistStateSync();
    releaseSingleInstanceLock();
    process.exit(0);
  }
}

process.on("SIGINT", () => {
  void gracefulShutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void gracefulShutdown("SIGTERM");
});

client.login(config.discordToken);
