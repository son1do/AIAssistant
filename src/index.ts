import { ThinkingLevel } from "@google/genai";
import { getVoiceConnection } from "@discordjs/voice";
import {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
  PermissionFlagsBits,
} from "discord.js";
import {
  dispatchAutocomplete,
  dispatchMessageContextMenu,
  dispatchSlashCommand,
  getRegisteredSlashCommands,
  registerSlashCommands,
  registerSlashCommandsForGuild,
} from "./commands/index.js";
import { config } from "./config.js";
import { recordActivityEvent } from "./discord/activityFeed.js";
import {
  hasAdminOrOwnerPermission,
  isAdminGuardedButton,
  isAdminGuardedCommand,
} from "./discord/adminGuard.js";
import {
  handleMessageDeleteAudit,
  handleMessageUpdateAudit,
} from "./discord/auditLog.js";
import {
  handleAutomationMessageCreate,
  handleAutomationReactionAdd,
  handleAutomationRoleUpdate,
  handleAutomationVoiceStateUpdate,
  startAutomationScheduleRunner,
} from "./discord/automationRuleEngine.js";
import { handleAntiRaidMessage } from "./discord/antiRaidDefense.js";
import {
  attachAutoHealListener,
  sendAutoHealTestNotification,
} from "./discord/autoHealCommitter.js";
import { handleAutoModMessage } from "./discord/autoMod.js";
import {
  attachAnomalyNotifier,
  dispatchAdminAnomalyAlert,
  notifyBotStartupIfEnabled,
} from "./discord/anomalyNotifier.js";
import {
  extractMemoryCandidatesFromConversation,
  registerPendingMemorySuggestion,
} from "./discord/memorySuggest.js";
import {
  attachSessionPhoto,
  buildOgiriBoardEmbed,
  buildOgiriButtons,
  buildOgiriPhotoFiles,
  finishAndJudgeOgiri,
  getOgiriSession,
  startOgiriSession,
  type OgiriSession,
} from "./discord/ogiriGame.js";
import { parseRemindTime } from "./discord/time.js";
import {
  sendBackupZipToChannel,
  startRemoteBackupScheduler,
} from "./discord/backupExporter.js";
import { sendCameraSnapshotToChannel } from "./discord/cameraSnapshot.js";
import {
  sendHostResourceTestAlert,
  startHostResourceMonitor,
} from "./discord/hostResourceMonitor.js";
import { startNetworkMonitorScheduler } from "./discord/networkMonitor.js";
import { startSpeedTestScheduler } from "./discord/speedTestMonitor.js";
import { startBirthdayScheduler } from "./discord/birthdayManager.js";
import { awardCommandCoins, awardMessageCoins } from "./discord/coinManager.js";
import { startCountdownScheduler } from "./discord/countdownManager.js";
import { startDigestScheduler } from "./discord/digests.js";
import {
  recordMessageEmojiAndStickerUsage,
  recordReactionEmojiUsage,
} from "./discord/emojiStats.js";
import { attachEphemeralAutoDelete } from "./discord/ephemeralAutoDelete.js";
import { installGlobalErrorHandlers } from "./discord/errorHandler.js";
import { startEventReminderScheduler } from "./discord/eventManager.js";
import {
  runGitHubWatchPollCycle,
  startGitHubWatchScheduler,
} from "./discord/githubWatch.js";
import {
  dispatchButtonInteraction,
  dispatchModalInteraction,
  dispatchSelectMenuInteraction,
} from "./discord/interactionRouter.js";
import { handleKeywordTriggerMessage } from "./discord/keywordTrigger.js";
import { handleLinkSummaryReaction } from "./discord/linkAutoSummary.js";
import { checkMaintenanceModeBlock } from "./discord/maintenanceMode.js";
import {
  sendMorningBriefingNow,
  startMorningBriefingScheduler,
} from "./discord/morningBriefing.js";
import { startPowerScheduleRunner } from "./discord/powerManager.js";
import { handleImageGalleryMessage } from "./discord/imageGalleryManager.js";
import { startMemoryCleanupScheduler } from "./discord/memoryCleanup.js";
import { handleMessageLinkExpansion } from "./discord/messageLinkExpander.js";
import {
  checkAllChannelPermissions,
  checkAllGuildPermissions,
  logGuildPermissionSelfCheck,
  logSingleGuildPermissionCheck,
} from "./discord/permissionCheck.js";
import {
  applyBotPresence,
  startPresenceScheduler,
} from "./discord/presenceManager.js";
import { startPriceAlertScheduler } from "./discord/priceAlert.js";
import { startQuakeAlertScheduler } from "./discord/quakeAlert.js";
import { awardCommandXp, awardMessageXp } from "./discord/rankSystem.js";
import {
  formatMonthLabel as formatRecapMonthLabel,
  generateRecapPayloadForGuild,
  startRecapScheduler,
} from "./discord/recapGenerator.js";
import { startReminderScheduler } from "./discord/reminders.js";
import {
  buildRolePanelComponents,
  buildRolePanelEmbed,
  deduplicateRoleItems,
  hasDangerousRolePermissions,
  validateRoleForPanel,
} from "./discord/rolePanel.js";
import {
  runRssPollCycle,
  startRssNotifierScheduler,
} from "./discord/rssNotifier.js";
import {
  buildAnnouncementPayload,
  startScheduledAnnouncementScheduler,
} from "./discord/scheduledAnnouncements.js";
import { stopAllSchedulers } from "./discord/schedulerRegistry.js";
import { createGracefulShutdown } from "./discord/shutdown.js";
import { recordMessageForStats } from "./discord/statsManager.js";
import {
  runSteamPollCycle,
  startSteamWatchScheduler,
} from "./discord/steamWatcher.js";
import {
  clearAllPendingStickyTimers,
  handleStickyOnMessage,
  refreshStickyMessage,
} from "./discord/stickyManager.js";
import {
  buildSuggestionComponents,
  buildSuggestionEmbed,
  SUGGEST_STATUS_META,
} from "./discord/suggestManager.js";
import {
  cleanupEmptyTempVcs,
  cleanupEmptyTempVcsOnStartup,
  deleteTrackedTempVc,
  handleTempVcVoiceStateUpdate,
  listActiveTempVcs,
} from "./discord/tempVc.js";
import {
  handleThreadUpdateKeepAlive,
  startThreadKeeperScheduler,
} from "./discord/threadKeeper.js";
import { startTrainAlertScheduler } from "./discord/trainStatus.js";
import {
  flushAllActiveVcSessions,
  handleVcStatsVoiceStateUpdate,
  startVcStatsFlushScheduler,
  syncActiveVcRoomsFromClient,
} from "./discord/vcStatsManager.js";
import {
  disconnectAllTtsSessions,
  handleTtsMessage,
  handleTtsVoiceStateUpdate,
  joinTtsChannel,
  leaveTtsChannel,
} from "./discord/ttsManager.js";
import { handleVcJingleVoiceStateUpdate } from "./discord/vcJingleManager.js";
import {
  sendUsageNotifyReport,
  startUsageNotifyScheduler,
} from "./discord/usage.js";
import { attachComponentsV2AutoUpgrade } from "./discord/v2AutoUpgrade.js";
import {
  buildVerifyPanelComponents,
  buildVerifyPanelEmbed,
} from "./discord/verifyPanel.js";
import {
  runWatchPollCycle,
  startWatchNotifierScheduler,
} from "./discord/watchNotifier.js";
import { startBlueskyWatchScheduler } from "./discord/blueskyWatcher.js";
import { startWebDiffWatchScheduler } from "./discord/webDiffWatcher.js";
import { startWeatherAlertScheduler } from "./discord/weatherAlert.js";
import {
  buildLeaveEmbed,
  buildWelcomeEmbed,
  DEFAULT_LEAVE_TEMPLATE,
  DEFAULT_WELCOME_TEMPLATE,
  handleGuildMemberAdd,
  handleGuildMemberRemove,
  renderWelcomeTemplate,
} from "./discord/welcomeManager.js";
import { generateWithRetry } from "./gemini.js";
import { handleMessage } from "./handlers/message.js";
import { handleThanksReaction } from "./discord/thanksManager.js";
import { handleQuoteReaction } from "./handlers/quoteReaction.js";
import { handleReactionTranslate } from "./handlers/reaction.js";
import { installFileLogger } from "./logger.js";
import { acquireSingleInstanceLockOrExit } from "./singleInstance.js";
import {
  flushPersistStateSync,
  isChannelMuted,
  isCommandDisabledForGuild,
  isGuildAdminGuardEnabled,
  recordCommandExecution,
} from "./state.js";
import { runWithUsageUser } from "./usageContext.js";
import {
  type RunningDashboardServer,
  startDashboardServer,
} from "./web/dashboard.js";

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

let dashboardServer: RunningDashboardServer | null = null;

client.once(Events.ClientReady, async (readyClient) => {
  console.log(
    `ログイン完了: ${readyClient.user.tag} (Model: ${config.geminiModel})`,
  );
  recordActivityEvent({
    kind: "system",
    guildName: "System",
    summary: `Bot 起動完了 (${readyClient.user.tag} / ${readyClient.guilds.cache.size}サーバー)`,
  });
  startReminderScheduler(readyClient);
  startDigestScheduler(readyClient);
  startUsageNotifyScheduler(readyClient);
  startWatchNotifierScheduler(readyClient);
  startGitHubWatchScheduler(readyClient);
  startRssNotifierScheduler(readyClient);
  startSteamWatchScheduler(readyClient);
  startWeatherAlertScheduler(readyClient);
  startPriceAlertScheduler(readyClient);
  startBlueskyWatchScheduler(readyClient);
  startWebDiffWatchScheduler(readyClient);
  startAutomationScheduleRunner(readyClient);
  startQuakeAlertScheduler(readyClient);
  startTrainAlertScheduler(readyClient);
  startEventReminderScheduler(readyClient);
  startBirthdayScheduler(readyClient);
  startCountdownScheduler(readyClient);
  startRecapScheduler(readyClient);
  startPresenceScheduler(readyClient);
  startMemoryCleanupScheduler();
  startScheduledAnnouncementScheduler(readyClient);
  startThreadKeeperScheduler(readyClient);
  startRemoteBackupScheduler(readyClient);
  startHostResourceMonitor(readyClient);
  startNetworkMonitorScheduler(readyClient);
  startSpeedTestScheduler(readyClient);
  startMorningBriefingScheduler(readyClient);
  startPowerScheduleRunner();
  attachAnomalyNotifier(readyClient);
  attachAutoHealListener(readyClient);
  void notifyBotStartupIfEnabled(readyClient);
  if (config.dashboardPort) {
    startDashboardServer({
      port: config.dashboardPort,
      host: config.dashboardHost,
      token: config.dashboardToken,
      getClientStats: () => ({
        guilds: readyClient.guilds.cache.size,
        pingMs: Math.round(readyClient.ws.ping),
        botTag: readyClient.user.tag,
        guildNames: Object.fromEntries(
          [...readyClient.guilds.cache.values()].map((g) => [g.id, g.name]),
        ),
        permissionChecks: checkAllGuildPermissions(readyClient).map((r) => ({
          guildId: r.guildId,
          guildName: r.guildName,
          missing: r.missing.map((m) => m.label),
        })),
        channelPermissionChecks: checkAllChannelPermissions(readyClient),
        textChannels: [...readyClient.guilds.cache.values()]
          .flatMap((g) =>
            [...g.channels.cache.values()]
              .filter(
                (ch) =>
                  ch.type === ChannelType.GuildText ||
                  ch.type === ChannelType.GuildAnnouncement,
              )
              .map((ch) => ({
                id: ch.id,
                name: ch.name,
                guildId: g.id,
                guildName: g.name,
              })),
          )
          .sort((a, b) =>
            `${a.guildName}/${a.name}`.localeCompare(
              `${b.guildName}/${b.name}`,
            ),
          ),
        voiceChannels: [...readyClient.guilds.cache.values()]
          .flatMap((g) =>
            [...g.channels.cache.values()]
              .filter((ch) => ch.type === ChannelType.GuildVoice)
              .map((ch) => ({
                id: ch.id,
                name: ch.name,
                guildId: g.id,
                guildName: g.name,
              })),
          )
          .sort((a, b) =>
            `${a.guildName}/${a.name}`.localeCompare(
              `${b.guildName}/${b.name}`,
            ),
          ),
        roles: [...readyClient.guilds.cache.values()]
          .flatMap((g) =>
            [...g.roles.cache.values()]
              .filter((r) => r.id !== g.id && !r.managed)
              .map((r) => ({
                id: r.id,
                name: r.name,
                guildId: g.id,
                guildName: g.name,
              })),
          )
          .sort((a, b) =>
            `${a.guildName}/${a.name}`.localeCompare(
              `${b.guildName}/${b.name}`,
            ),
          ),
      }),
      onPresenceUpdated: () => {
        applyBotPresence(readyClient);
      },
      onTriggerMonitorPoll: async (kind) => {
        if (kind === "watch") return runWatchPollCycle(readyClient);
        if (kind === "github") return runGitHubWatchPollCycle(readyClient);
        if (kind === "rss") return runRssPollCycle(readyClient);
        return runSteamPollCycle(readyClient);
      },
      onSendAnnouncement: async ({ channelId, content, embed, attachments }) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch)) {
          throw new Error("送信可能なテキストチャンネルが見つかりません");
        }
        const payload = buildAnnouncementPayload({ content, embed, attachments });
        const sent = await ch.send(payload);
        return { messageId: sent.id };
      },
      onEditAnnouncement: async ({ channelId, messageId, content, embed }) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("messages" in ch)) {
          throw new Error("編集可能なテキストチャンネルが見つかりません");
        }
        const msg = await ch.messages.fetch(messageId);
        const payload = buildAnnouncementPayload({ content, embed });
        await msg.edit(payload);
      },
      onResyncCommands: async () => {
        const guildIds = [...readyClient.guilds.cache.keys()];
        await registerSlashCommands(readyClient.user.id, guildIds);
        return {
          guildCount: guildIds.length,
          commandCount: getRegisteredSlashCommands().length,
        };
      },
      onRunPlayground: async ({
        prompt,
        model,
        systemInstruction,
        thinkingLevel,
      }) => {
        const levelMap = {
          low: ThinkingLevel.LOW,
          medium: ThinkingLevel.MEDIUM,
          high: ThinkingLevel.HIGH,
        } as const;
        const startedAt = Date.now();
        const result = await runWithUsageUser(
          {
            userId: "dashboard",
            userName: "Dashboard",
            feature: "AIプレイグラウンド",
            guildId: "dashboard",
            guildName: "Dashboard",
          },
          () =>
            generateWithRetry([{ role: "user", parts: [{ text: prompt }] }], {
              label: "DashboardPlayground",
              model,
              systemInstruction,
              thinkingLevel: thinkingLevel
                ? levelMap[thinkingLevel]
                : undefined,
            }),
        );
        return {
          text: result.text,
          usedModel: result.usedModel,
          latencyMs: Date.now() - startedAt,
        };
      },
      onSuggestionUpdated: async (entry, opts) => {
        let messageUpdated = false;
        let notified = false;
        const ch = await readyClient.channels
          .fetch(entry.channelId)
          .catch(() => null);
        if (!ch || !ch.isTextBased() || !("send" in ch)) {
          return { messageUpdated, notified };
        }
        const embed = buildSuggestionEmbed(entry);
        const components = buildSuggestionComponents(entry);
        let originalMsg = null;
        if (entry.messageId && "messages" in ch) {
          originalMsg = await ch.messages
            .fetch(entry.messageId)
            .catch(() => null);
          if (originalMsg && originalMsg.editable) {
            await originalMsg.edit({ embeds: [embed], components });
            messageUpdated = true;
          }
        }
        if (opts?.notifyDiscord) {
          const meta = SUGGEST_STATUS_META[entry.status];
          const lines = [
            `🛡️ 提案 **#${entry.number}「${entry.title}」** のステータスが ${meta.emoji} **${meta.label}** に更新されました。`,
          ];
          if (entry.reviewNote) {
            lines.push(`💬 **管理者コメント**: ${entry.reviewNote}`);
          }
          const content = lines.join("\n");
          if (originalMsg) {
            await originalMsg.reply({ content });
          } else {
            await ch.send({ content });
          }
          notified = true;
        }
        return { messageUpdated, notified };
      },
      onPostRolePanel: async ({ channelId, title, description, roles }) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch) || !("guild" in ch)) {
          throw new Error(
            "送信可能なサーバーテキストチャンネルが見つかりません",
          );
        }
        const guild = ch.guild;
        const me =
          guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
        if (!me) {
          throw new Error(
            "サーバー内の Bot メンバー情報を取得できませんでした",
          );
        }
        const botHighestPos = me.roles.highest.position;
        const resolvedItems = [];
        for (const item of roles) {
          const role =
            guild.roles.cache.get(item.id) ??
            (await guild.roles.fetch(item.id).catch(() => null));
          if (!role) {
            throw new Error(`ロール (${item.id}) がサーバー内に見つかりません`);
          }
          const check = validateRoleForPanel(
            {
              id: role.id,
              name: role.name,
              guildId: guild.id,
              managed: role.managed,
              position: role.position,
              hasDangerousPermissions: hasDangerousRolePermissions(role),
            },
            botHighestPos,
            botHighestPos,
            true,
          );
          if (!check.ok) {
            throw new Error(check.reason);
          }
          resolvedItems.push({
            id: role.id,
            name: item.label || role.name,
          });
        }
        const unique = deduplicateRoleItems(resolvedItems);
        const embed = buildRolePanelEmbed(title, unique, description);
        const components = buildRolePanelComponents(unique);
        const sent = await ch.send({ embeds: [embed], components });
        return { messageId: sent.id, roleCount: unique.length };
      },
      onPostVerifyPanel: async ({
        channelId,
        roleId,
        title,
        description,
        challenge,
      }) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch) || !("guild" in ch)) {
          throw new Error(
            "送信可能なサーバーテキストチャンネルが見つかりません",
          );
        }
        const guild = ch.guild;
        const me =
          guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
        if (!me) {
          throw new Error(
            "サーバー内の Bot メンバー情報を取得できませんでした",
          );
        }
        const role =
          guild.roles.cache.get(roleId) ??
          (await guild.roles.fetch(roleId).catch(() => null));
        if (!role) {
          throw new Error(
            `認証ロール (${roleId}) がサーバー内に見つかりません`,
          );
        }
        const botHighestPos = me.roles.highest.position;
        const check = validateRoleForPanel(
          {
            id: role.id,
            name: role.name,
            guildId: guild.id,
            managed: role.managed,
            position: role.position,
            hasDangerousPermissions: hasDangerousRolePermissions(role),
          },
          botHighestPos,
          botHighestPos,
          true,
        );
        if (!check.ok) {
          throw new Error(check.reason);
        }
        const embed = buildVerifyPanelEmbed({
          title,
          description,
          roleId: role.id,
          challenge,
        });
        const components = buildVerifyPanelComponents(role.id, challenge);
        const sent = await ch.send({ embeds: [embed], components });
        return { messageId: sent.id, roleName: role.name };
      },
      onRefreshSticky: async (channelId) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch)) {
          throw new Error("送信可能なテキストチャンネルが見つかりません");
        }
        await refreshStickyMessage(ch);
      },
      onTestWelcome: async ({
        channelId,
        welcomeMessage,
        leaveMessage,
        sendLeave,
      }) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch) || !("guild" in ch)) {
          throw new Error(
            "送信可能なサーバーテキストチャンネルが見つかりません",
          );
        }
        const guild = ch.guild;
        const sampleUser = readyClient.user;
        const vars = {
          userMention: `<@${sampleUser.id}>`,
          username: sampleUser.username,
          serverName: guild.name,
          memberCount: guild.memberCount,
        };
        const joinBody = renderWelcomeTemplate(
          welcomeMessage?.trim() || DEFAULT_WELCOME_TEMPLATE,
          vars,
        );
        const embeds = [
          buildWelcomeEmbed({
            username: vars.username,
            serverName: vars.serverName,
            memberCount: vars.memberCount,
            body: joinBody,
            avatarUrl: sampleUser.displayAvatarURL(),
          }),
        ];
        if (sendLeave) {
          const leaveBody = renderWelcomeTemplate(
            leaveMessage?.trim() || DEFAULT_LEAVE_TEMPLATE,
            vars,
          );
          embeds.push(
            buildLeaveEmbed({
              username: vars.username,
              serverName: vars.serverName,
              memberCount: vars.memberCount,
              body: leaveBody,
              avatarUrl: sampleUser.displayAvatarURL(),
            }),
          );
        }
        const sent = await ch.send({
          content:
            "🧪 **ウェルカムメッセージ テスト送信（ダッシュボードより）**",
          embeds,
        });
        return { messageId: sent.id, embedCount: embeds.length };
      },
      onRemindEvent: async ({
        event,
        message,
        mentionJoined,
        mentionMaybe,
      }) => {
        const ch = await readyClient.channels.fetch(event.channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch)) {
          throw new Error("イベントの投稿先チャンネルが見つかりません");
        }
        const mentions: string[] = [];
        for (const [uid, rec] of Object.entries(event.rsvps)) {
          if (mentionJoined && rec.status === "join")
            mentions.push(`<@${uid}>`);
          if (mentionMaybe && rec.status === "maybe")
            mentions.push(`<@${uid}>`);
        }
        const unix = Math.floor(event.eventAt / 1000);
        const joinedNames = Object.values(event.rsvps)
          .filter((r) => r.status === "join")
          .map((r) => r.name);
        const embed = new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle(`📣 イベントお知らせ: ${event.title}`)
          .setDescription(
            message?.trim() ||
              `開催日時が近づいています！ご参加お待ちしています。`,
          )
          .addFields(
            {
              name: "🕒 開催日時",
              value: `<t:${unix}:F>（<t:${unix}:R>）`,
              inline: true,
            },
            {
              name: "👥 参加予定",
              value:
                joinedNames.length > 0
                  ? `${joinedNames.length}人（${joinedNames.slice(0, 15).join(" / ")}）`
                  : "まだなし",
              inline: true,
            },
          )
          .setFooter({ text: "イベントリマインド (ダッシュボードより送信)" })
          .setTimestamp();
        const sent = await ch.send({
          content: mentions.length > 0 ? mentions.join(" ") : undefined,
          embeds: [embed],
        });
        return { messageId: sent.id, mentionedCount: mentions.length };
      },
      onTestUsageNotify: (cfg) =>
        sendUsageNotifyReport(readyClient, cfg, { isTest: true }),
      getActiveTempVcs: () => listActiveTempVcs(readyClient),
      onDeleteTempVc: (channelId) =>
        deleteTrackedTempVc(readyClient, channelId),
      onCleanupEmptyTempVcs: () => cleanupEmptyTempVcs(readyClient),
      onPublishRecap: async ({
        guildId,
        guildName,
        channelId,
        monthKey,
        useAi,
        customEditorial,
      }) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch)) {
          throw new Error("配信先チャンネルが見つかりません");
        }
        const monthLabel = formatRecapMonthLabel(monthKey);
        const payload =
          useAi && !customEditorial
            ? await runWithUsageUser(
                {
                  userId: "dashboard",
                  userName: "Dashboard",
                  feature: "/recap",
                  guildId,
                  guildName,
                },
                () =>
                  generateRecapPayloadForGuild(guildId, guildName, monthKey, {
                    useAi: true,
                    includeImage: true,
                  }),
              )
            : await generateRecapPayloadForGuild(guildId, guildName, monthKey, {
                useAi: false,
                customEditorial,
                includeImage: true,
              });
        const sent = await ch.send({
          embeds: [payload.embed],
          files: payload.files,
        });
        return { messageId: sent.id, monthLabel };
      },
      onSyncGuildCommands: (guildId) =>
        registerSlashCommandsForGuild(readyClient.user.id, guildId),
      onLeaveGuild: async (guildId) => {
        const guild =
          readyClient.guilds.cache.get(guildId) ??
          (await readyClient.guilds.fetch(guildId).catch(() => null));
        if (!guild) {
          throw new Error("指定されたサーバーに参加していません");
        }
        const guildName = guild.name;
        await guild.leave();
        return { guildId, guildName };
      },
      onJoinVoiceChannel: async ({ guildId, channelId }) => {
        const guild =
          readyClient.guilds.cache.get(guildId) ??
          (await readyClient.guilds.fetch(guildId).catch(() => null));
        if (!guild) {
          throw new Error("指定されたサーバーが見つかりません");
        }
        const ch =
          guild.channels.cache.get(channelId) ??
          (await guild.channels.fetch(channelId).catch(() => null));
        if (!ch || ch.guildId !== guildId || !ch.isVoiceBased()) {
          throw new Error("指定されたボイスチャンネルが見つかりません");
        }
        const me = guild.members.me;
        if (me) {
          const perms = ch.permissionsFor(me);
          if (!perms?.has("Connect") || !perms?.has("Speak")) {
            throw new Error(
              `Bot にボイスチャンネル「${ch.name}」への接続・発言権限がありません`,
            );
          }
        }
        await joinTtsChannel({
          voiceChannel: ch,
          announceGreeting: false,
          enableTts: false,
        });
        return { voiceChannelId: ch.id, voiceChannelName: ch.name };
      },
      onLeaveVoiceChannel: async (guildId?: string) => {
        const targetIds = new Set<string>();
        if (guildId) {
          targetIds.add(guildId);
        } else {
          for (const g of readyClient.guilds.cache.values()) {
            targetIds.add(g.id);
          }
        }
        const disconnectedGuildIds: string[] = [];
        for (const gid of targetIds) {
          let touched = false;
          if (leaveTtsChannel(gid)) touched = true;
          const conn = getVoiceConnection(gid);
          if (conn) {
            try {
              conn.destroy();
              touched = true;
            } catch {
              // ignore
            }
          }
          const guild = readyClient.guilds.cache.get(gid);
          const meVoice = guild?.members.me?.voice;
          if (meVoice?.channelId) {
            try {
              await meVoice.disconnect("Dashboard VC disconnect");
              touched = true;
            } catch {
              // ignore
            }
          }
          if (touched) disconnectedGuildIds.push(gid);
        }
        return { disconnectedGuildIds };
      },
      onTestAnomalyAlert: async () =>
        dispatchAdminAnomalyAlert(readyClient, {
          kind: "test",
          title: "🧪 異常検知・管理者通知テスト",
          description:
            "ダッシュボードからのテスト通知です。エラー急増・再接続ループ・Bot 再起動時にこの形式でお知らせします。",
          color: 0x5865f2,
          includeLogs: true,
        }),
      onTestHostResourceAlert: async () =>
        sendHostResourceTestAlert(readyClient),
      onTestAutoHealAlert: async () =>
        sendAutoHealTestNotification(readyClient),
      onSendCameraSnapshot: async ({ channelId, sourceId }) =>
        sendCameraSnapshotToChannel(readyClient, channelId, sourceId),
      onSendMorningBriefing: async (channelId?: string) =>
        sendMorningBriefingNow(readyClient, channelId),
      onSendRemoteBackup: async (channelId: string) =>
        sendBackupZipToChannel(readyClient, channelId, "手動外部バックアップ"),
      onPublishOgiri: async ({
        channelId,
        mode,
        topic,
        theme,
        judgeStyle,
        timeInput,
        photoUrl,
        photoAlt,
        photoPageUrl,
      }) => {
        if (getOgiriSession(channelId)) {
          throw new Error("このチャンネルではすでに大喜利バトルが進行中です");
        }
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("send" in ch)) {
          throw new Error("投稿先テキストチャンネルが見つかりません");
        }
        const now = Date.now();
        const endAt = parseRemindTime(timeInput, new Date(now));
        if (!endAt) {
          throw new Error("受付時間の形式が不正です");
        }
        const durationMs = endAt - now;
        if (durationMs < 20_000 || durationMs > 7 * 24 * 60 * 60 * 1000) {
          throw new Error("受付時間は 20秒〜7日以内 で指定してください");
        }
        const guildId = "guildId" in ch && typeof ch.guildId === "string"
          ? ch.guildId
          : undefined;
        const endUnix = Math.floor(endAt / 1000);
        const session: OgiriSession = {
          channelId,
          guildId,
          hostId: readyClient.user.id,
          mode,
          theme,
          judgeStyle,
          durationMs,
          round: 1,
          previousTopics: [topic],
          previousPhotoUrls: photoUrl ? [photoUrl] : [],
          totalScores: new Map(),
          topic,
          photoUrl,
          photoAlt,
          photoPageUrl,
          phase: "collecting",
          endUnix,
          entries: new Map(),
          judging: false,
        };
        if (mode === "photo" && photoUrl) {
          await attachSessionPhoto(session, photoUrl);
        }
        startOgiriSession(session);
        const sent = await ch.send({
          embeds: [buildOgiriBoardEmbed(session)],
          components: [buildOgiriButtons(false)],
          files: buildOgiriPhotoFiles(session),
        });
        session.boardMessage = sent;
        session.timer = setTimeout(() => {
          void finishAndJudgeOgiri(session);
        }, durationMs);
        return {
          messageId: sent.id,
          channelId,
          guildId,
          endUnix,
          topic,
          mode,
        };
      },
      onScanChannelMemorySuggestions: async ({ channelId, limit = 35 }) => {
        const ch = await readyClient.channels.fetch(channelId);
        if (!ch || !ch.isTextBased() || !("messages" in ch)) {
          throw new Error("対象テキストチャンネルのメッセージ履歴を取得できません");
        }
        const fetched = await ch.messages.fetch({
          limit: Math.min(60, Math.max(10, limit)),
        });
        const lines = [...fetched.values()]
          .reverse()
          .filter((m) => !m.author.bot && m.content.trim().length > 0)
          .map((m) => {
            const name =
              m.member?.displayName || m.author.displayName || m.author.username;
            return `${name}: ${m.content.trim().slice(0, 300)}`;
          });
        if (lines.length === 0) {
          return { channelId, candidates: [] };
        }
        const guildId =
          "guildId" in ch && typeof ch.guildId === "string"
            ? ch.guildId
            : undefined;
        const guildName =
          guildId ? readyClient.guilds.cache.get(guildId)?.name : undefined;
        const candidates = await runWithUsageUser(
          {
            userId: "dashboard",
            userName: "Dashboard",
            feature: "/memory",
            guildId,
            guildName,
          },
          () => extractMemoryCandidatesFromConversation(channelId, lines),
        );
        if (candidates.length === 0) {
          return { channelId, candidates: [] };
        }
        const entry = registerPendingMemorySuggestion(channelId, candidates);
        return {
          channelId,
          suggestionId: entry.id,
          candidates: entry.items.map((i) => i.text),
        };
      },
      onRefreshGalleryImageUrl: async ({ channelId, messageId, fileName }) => {
        if (!channelId || !messageId) return null;
        try {
          const ch = await readyClient.channels.fetch(channelId);
          if (!ch?.isTextBased() || !("messages" in ch)) return null;
          const msg = await ch.messages.fetch(messageId);
          const atts = [...msg.attachments.values()];
          const exact = atts.find(
            (a) => a.name && fileName && a.name === fileName,
          );
          if (exact?.url) return exact.url;
          const firstImage = atts.find(
            (a) =>
              a.contentType?.startsWith("image/") ||
              /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(a.name || a.url),
          );
          return firstImage?.url ?? null;
        } catch {
          return null;
        }
      },
    })
      .then((running) => {
        dashboardServer = running;
        console.log(
          `[Dashboard] ローカル管理画面を起動しました: ${running.url}${config.dashboardToken ? " (トークン認証有効)" : ""}`,
        );
        if (running.tailscaleUrls.length > 0) {
          if (
            config.dashboardHost === "0.0.0.0" ||
            config.dashboardHost === "::"
          ) {
            console.log(
              `[Dashboard] Tailscale 経由アクセス: ${running.tailscaleUrls.join(", ")}`,
            );
          } else {
            console.log(
              `[Dashboard] Tailscale IP を検出しました (${running.tailscaleUrls.join(", ")})。外部端末から開くには DASHBOARD_HOST=0.0.0.0 に設定するか、\`tailscale serve --bg http://127.0.0.1:${running.port}\` を実行してください。`,
            );
          }
        }
      })
      .catch((error) => {
        console.error("[Dashboard] 起動エラー:", error);
      });
  }
  void cleanupEmptyTempVcsOnStartup(readyClient);
  const syncedVcMembers = syncActiveVcRoomsFromClient(readyClient);
  if (syncedVcMembers > 0) {
    console.log(`[VcStats] 起動時に通話中メンバー ${syncedVcMembers} 名を計測開始しました`);
  }
  startVcStatsFlushScheduler();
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
  if (interaction.isRepliable()) {
    attachEphemeralAutoDelete(interaction);
    attachComponentsV2AutoUpgrade(interaction);
  }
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
        const isAdmin = Boolean(
          interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
            interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
        );
        const maintBlock = checkMaintenanceModeBlock({
          userId: interaction.user.id,
          isAdmin,
          commandName: interaction.commandName,
        });
        if (maintBlock.blocked) {
          await interaction.reply({
            content: maintBlock.message,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        if (
          interaction.guildId &&
          isCommandDisabledForGuild(
            interaction.guildId,
            interaction.commandName,
          )
        ) {
          await interaction.reply({
            content: `🚫 このサーバーでは \`/${interaction.commandName}\` コマンドは無効化されています（管理ダッシュボードから変更できます）。`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        recordCommandExecution(interaction.commandName);
        const subcommandGroup = interaction.options.getSubcommandGroup(false);
        const isMuteBypassCommand =
          interaction.commandName === "mute" ||
          interaction.commandName === "guard" ||
          interaction.commandName === "admin" ||
          (interaction.commandName === "mod" &&
            (subcommandGroup === "mute" || subcommandGroup === "guard"));
        if (!isMuteBypassCommand && isChannelMuted(interaction.channelId)) {
          await interaction.reply({
            content:
              "🔕 このチャンネルは現在 Bot ミュート中です（解除するには `/mod mute off` を実行してください）。",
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
        const sub = interaction.options.getSubcommand(false);
        const cmdLabel = [`/${interaction.commandName}`, subcommandGroup, sub]
          .filter(Boolean)
          .join(" ");
        recordActivityEvent({
          kind: "command",
          guildName: usageUser.guildName,
          channelName:
            interaction.channel && "name" in interaction.channel
              ? (interaction.channel.name ?? undefined)
              : undefined,
          userName: usageUser.userName,
          summary: cmdLabel,
        });
        await dispatchSlashCommand(interaction);
        void awardCommandXp(interaction);
        awardCommandCoins(interaction);
        return;
      }
      if (interaction.isMessageContextMenuCommand()) {
        recordActivityEvent({
          kind: "context",
          guildName: usageUser.guildName,
          userName: usageUser.userName,
          summary: `右クリック: ${interaction.commandName}`,
        });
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
        recordActivityEvent({
          kind: "button",
          guildName: usageUser.guildName,
          userName: usageUser.userName,
          summary: `ボタン: ${interaction.customId}`,
        });
        await dispatchButtonInteraction(interaction);
        return;
      }
      if (interaction.isStringSelectMenu()) {
        recordActivityEvent({
          kind: "select",
          guildName: usageUser.guildName,
          userName: usageUser.userName,
          summary: `メニュー: ${interaction.customId}`,
        });
        await dispatchSelectMenuInteraction(interaction);
        return;
      }
      if (interaction.isModalSubmit()) {
        recordActivityEvent({
          kind: "modal",
          guildName: usageUser.guildName,
          userName: usageUser.userName,
          summary: `モーダル: ${interaction.customId}`,
        });
        await dispatchModalInteraction(interaction);
      }
    } catch (error) {
      console.error("[InteractionCreate] 未処理エラー:", error);
      if (interaction.isRepliable()) {
        const msg = "コマンドの実行中にエラーが発生しました。";
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply(msg).catch(() => {});
        } else {
          await interaction
            .reply({ content: msg, flags: MessageFlags.Ephemeral })
            .catch(() => {});
        }
      }
    }
  });
});

client.on(Events.MessageCreate, async (message) => {
  if (!client.user) return;
  if (await handleAntiRaidMessage(message)) return;
  if (await handleAutoModMessage(message)) return;
  recordMessageForStats(message);
  recordMessageEmojiAndStickerUsage(message);
  void awardMessageXp(message);
  awardMessageCoins(message);
  void handleMessageLinkExpansion(message);
  void handleKeywordTriggerMessage(message);
  void handleImageGalleryMessage(message);
  void handleAutomationMessageCreate(message);
  handleStickyOnMessage(message);
  handleTtsMessage(message);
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
  recordReactionEmojiUsage(reaction, user);
  const usageUser = {
    userId: user.id,
    userName:
      ("displayName" in user && user.displayName) || user.username || user.id,
    feature: "リアクション翻訳",
    guildId: reaction.message.guildId ?? "dm",
    guildName: reaction.message.guild?.name ?? "DM",
  };
  await runWithUsageUser(usageUser, async () => {
    await handleReactionTranslate(reaction, user);
    await handleLinkSummaryReaction(reaction, user);
    await handleQuoteReaction(reaction, user);
    await handleThanksReaction(reaction, user);
    await handleAutomationReactionAdd(reaction, user);
  });
});

client.on(Events.MessageDelete, async (message) => {
  await handleMessageDeleteAudit(message);
});

client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
  await handleMessageUpdateAudit(oldMessage, newMessage);
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  handleVcStatsVoiceStateUpdate(oldState, newState);
  await handleTempVcVoiceStateUpdate(oldState, newState);
  await handleTtsVoiceStateUpdate(oldState, newState);
  handleVcJingleVoiceStateUpdate(oldState, newState);
  await handleAutomationVoiceStateUpdate(oldState, newState);
});

client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
  await handleAutomationRoleUpdate(oldMember, newMember);
});

client.on(Events.ThreadUpdate, async (oldThread, newThread) => {
  await handleThreadUpdateKeepAlive(oldThread, newThread);
});

client.on(Events.GuildMemberAdd, async (member) => {
  await handleGuildMemberAdd(member);
});

client.on(Events.GuildMemberRemove, async (member) => {
  await handleGuildMemberRemove(member);
});

const gracefulShutdown = createGracefulShutdown({
  stopAllSchedulers,
  clearPendingTimers: () => {
    flushAllActiveVcSessions();
    return clearAllPendingStickyTimers();
  },
  closeDashboard: async () => {
    if (dashboardServer) {
      await dashboardServer.close();
      dashboardServer = null;
    }
  },
  flushPersistStateSync,
  destroyClient: async () => {
    disconnectAllTtsSessions();
    await client.destroy();
  },
  releaseSingleInstanceLock,
});

process.on("SIGINT", () => {
  void gracefulShutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void gracefulShutdown("SIGTERM");
});

client.login(config.discordToken);
