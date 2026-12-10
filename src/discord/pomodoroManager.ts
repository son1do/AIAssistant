import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  type ButtonInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type Message,
} from "discord.js";
import {
  AMBIENT_PRESETS,
  DEFAULT_AMBIENT_VOLUME,
  getAmbientPreset,
  type AmbientPresetId,
} from "./ambientSynth.js";
import { synthesizeSfxPcm } from "./sfxSynth.js";
import {
  enqueueTtsPcm,
  enqueueTtsText,
  getTtsSessionInfo,
  isTtsActiveInGuild,
  joinTtsChannel,
  startAmbientLoop,
  stopAmbientLoop,
} from "./ttsManager.js";

export const POMODORO_BUTTON_PREFIX = "pomo:";

export type PomodoroPhase = "work" | "break" | "completed";

export interface PomodoroSession {
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  hostId: string;
  workMinutes: number;
  breakMinutes: number;
  totalCycles: number;
  currentCycle: number;
  phase: PomodoroPhase;
  paused: boolean;
  remainingMs: number;
  phaseEndsAt: number;
  ambientPreset: AmbientPresetId | "none";
  volumePct: number;
  timer?: ReturnType<typeof setTimeout>;
  panelMessage?: Message;
  client?: Client;
}

const sessions = new Map<string, PomodoroSession>();

export function getPomodoroSession(guildId: string): PomodoroSession | null {
  return sessions.get(guildId) ?? null;
}

export function getAllPomodoroSessions(): PomodoroSession[] {
  return [...sessions.values()];
}

export function cyclePomodoroAmbientPreset(
  guildId: string,
): PomodoroSession | null {
  const session = sessions.get(guildId);
  if (!session || session.phase === "completed") return null;
  session.ambientPreset = getNextAmbientPreset(session.ambientPreset);
  if (session.phase === "work" && !session.paused) {
    if (session.ambientPreset !== "none") {
      startAmbientLoop(
        session.guildId,
        session.ambientPreset,
        session.volumePct,
      );
    } else {
      stopAmbientLoop(session.guildId);
    }
  }
  return session;
}

export function clearAllPomodoroSessionsForTests(): void {
  for (const s of sessions.values()) {
    if (s.timer) clearTimeout(s.timer);
  }
  sessions.clear();
}

function getNextAmbientPreset(
  current: AmbientPresetId | "none",
): AmbientPresetId | "none" {
  const order: Array<AmbientPresetId | "none"> = [
    ...AMBIENT_PRESETS.map((p) => p.id),
    "none",
  ];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length] ?? "lofi";
}

function formatAmbientLabel(preset: AmbientPresetId | "none"): string {
  if (preset === "none") return "🔇 BGM なし";
  const p = getAmbientPreset(preset);
  return `${p.emoji} ${p.label}`;
}

export function buildPomodoroPanelV2Payload(session: PomodoroSession) {
  const phaseBadge =
    session.phase === "completed"
      ? "✅ 全サイクル完了！"
      : session.paused
        ? `⏸️ 一時停止中（${session.phase === "work" ? "🍅 作業" : "☕ 休憩"}）`
        : session.phase === "work"
          ? "🍅 集中作業タイム"
          : "☕ 休憩タイム";

  const accentColor =
    session.phase === "completed"
      ? 0x10b981
      : session.paused
        ? 0xf59e0b
        : session.phase === "work"
          ? 0xef4444
          : 0x3b82f6;

  const endUnix = Math.floor(session.phaseEndsAt / 1000);
  const remainMin = Math.max(0, Math.ceil(session.remainingMs / 60_000));
  const timeLine =
    session.phase === "completed"
      ? `🎉 全 **${session.totalCycles} サイクル**（作業 ${session.workMinutes * session.totalCycles} 分）を達成しました！`
      : session.paused
        ? `⏱️ 残り時間: **約 ${remainMin} 分**（一時停止中）`
        : `⏱️ 次の切替: <t:${endUnix}:R>（<t:${endUnix}:t>）`;

  const cycleBar = Array.from({ length: session.totalCycles }, (_, i) => {
    const idx = i + 1;
    if (session.phase === "completed" || idx < session.currentCycle) return "🍅";
    if (idx === session.currentCycle) {
      return session.phase === "work" ? "🔥" : "☕";
    }
    return "⬜";
  }).join("");

  const isDone = session.phase === "completed";
  const ctrlRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${POMODORO_BUTTON_PREFIX}toggle`)
      .setLabel(session.paused ? "▶️ 再開" : "⏸️ 一時停止")
      .setStyle(session.paused ? ButtonStyle.Success : ButtonStyle.Primary)
      .setDisabled(isDone),
    new ButtonBuilder()
      .setCustomId(`${POMODORO_BUTTON_PREFIX}skip`)
      .setLabel("⏭️ 次のフェーズ")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(isDone),
    new ButtonBuilder()
      .setCustomId(`${POMODORO_BUTTON_PREFIX}bgm`)
      .setLabel(`🎧 BGM切替`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(isDone),
    new ButtonBuilder()
      .setCustomId(`${POMODORO_BUTTON_PREFIX}stop`)
      .setLabel("⏹️ 終了")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(isDone),
  );

  const container = new ContainerBuilder()
    .setAccentColor(accentColor)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          `### 🍅 作業通話ポモドーロタイマー — ${phaseBadge}`,
          `• **サイクル**: **${session.currentCycle} / ${session.totalCycles}**　${cycleBar}`,
          `• **設定**: 作業 ${session.workMinutes}分 ／ 休憩 ${session.breakMinutes}分`,
          `• **VC / BGM**: <#${session.voiceChannelId}> ／ ${formatAmbientLabel(session.ambientPreset)}（音量 ${session.volumePct}%）`,
          `• ${timeLine}`,
        ].join("\n"),
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(ctrlRow)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# 作業中は環境音自動ループ ・ 休憩切替時にチャイム＆音声アナウンスでお知らせ",
      ),
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
  };
}

function playPhaseAudio(
  session: PomodoroSession,
  kind: "start_work" | "start_break" | "complete",
): void {
  if (!isTtsActiveInGuild(session.guildId)) return;

  if (kind === "start_work") {
    enqueueTtsPcm(session.guildId, synthesizeSfxPcm("bell"));
    enqueueTtsText(
      session.guildId,
      `第${session.currentCycle}サイクル、作業を開始します。${session.workMinutes}分間集中しましょう。`,
    );
    if (session.ambientPreset !== "none") {
      startAmbientLoop(session.guildId, session.ambientPreset, session.volumePct);
    } else {
      stopAmbientLoop(session.guildId);
    }
    return;
  }

  if (kind === "start_break") {
    stopAmbientLoop(session.guildId);
    enqueueTtsPcm(session.guildId, synthesizeSfxPcm("fanfare"));
    enqueueTtsText(
      session.guildId,
      `お疲れ様でした！${session.breakMinutes}分間の休憩タイムです。飲み物を飲んだりストレッチしましょう。`,
    );
    return;
  }

  // complete
  stopAmbientLoop(session.guildId);
  enqueueTtsPcm(session.guildId, synthesizeSfxPcm("levelup"));
  enqueueTtsText(
    session.guildId,
    `全${session.totalCycles}サイクル完了しました！本当にお疲れ様でした。`,
  );
}

async function notifyPhaseChange(
  session: PomodoroSession,
  noticeText: string,
): Promise<void> {
  if (session.panelMessage) {
    await session.panelMessage
      .edit(buildPomodoroPanelV2Payload(session))
      .catch(() => {});
  }
  const ch =
    session.panelMessage?.channel ??
    (session.client
      ? await session.client.channels
          .fetch(session.textChannelId)
          .catch(() => null)
      : null);
  if (ch && "send" in ch && typeof ch.send === "function") {
    await ch.send(noticeText).catch(() => {});
  }
}

function scheduleNextPhaseTimer(session: PomodoroSession): void {
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }
  if (session.paused || session.phase === "completed") return;

  const waitMs = Math.max(1000, session.phaseEndsAt - Date.now());
  session.timer = setTimeout(() => {
    void advancePomodoroPhase(session.guildId);
  }, waitMs);
}

/**
 * 現在のフェーズを終了し、次のフェーズ（作業→休憩 / 休憩→次作業 / 完了）へ進める。
 */
export async function advancePomodoroPhase(
  guildId: string,
  now = Date.now(),
): Promise<PomodoroSession | null> {
  const session = sessions.get(guildId);
  if (!session || session.phase === "completed") return session ?? null;

  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = undefined;
  }
  session.paused = false;

  if (session.phase === "work") {
    if (session.currentCycle >= session.totalCycles) {
      session.phase = "completed";
      session.remainingMs = 0;
      session.phaseEndsAt = now;
      playPhaseAudio(session, "complete");
      await notifyPhaseChange(
        session,
        `🎉 **ポモドーロ全 ${session.totalCycles} サイクル完了！**（合計作業 ${session.workMinutes * session.totalCycles} 分）お疲れ様でした！`,
      );
      sessions.delete(guildId);
      return session;
    }

    session.phase = "break";
    session.remainingMs = session.breakMinutes * 60_000;
    session.phaseEndsAt = now + session.remainingMs;
    playPhaseAudio(session, "start_break");
    scheduleNextPhaseTimer(session);
    await notifyPhaseChange(
      session,
      `☕ **休憩タイム（${session.breakMinutes} 分）**に入りました！第 ${session.currentCycle} サイクルお疲れ様でした。`,
    );
    return session;
  }

  // break -> 次のサイクルの作業へ
  session.currentCycle += 1;
  session.phase = "work";
  session.remainingMs = session.workMinutes * 60_000;
  session.phaseEndsAt = now + session.remainingMs;
  playPhaseAudio(session, "start_work");
  scheduleNextPhaseTimer(session);
  await notifyPhaseChange(
    session,
    `🍅 **第 ${session.currentCycle} / ${session.totalCycles} サイクル開始！**（作業 ${session.workMinutes} 分）集中していきましょう！`,
  );
  return session;
}

export async function startPomodoroSession(input: {
  guild: Guild;
  member: GuildMember | null;
  textChannelId: string;
  hostId: string;
  workMinutes?: number;
  breakMinutes?: number;
  totalCycles?: number;
  ambientPreset?: AmbientPresetId | "none";
  volumePct?: number;
  client?: Client;
}): Promise<{ ok: boolean; session?: PomodoroSession; error?: string }> {
  const { guild, member } = input;
  let vcId = getTtsSessionInfo(guild.id)?.voiceChannelId;

  if (!isTtsActiveInGuild(guild.id)) {
    const vc = member?.voice.channel;
    if (!vc) {
      return {
        ok: false,
        error: "先にボイスチャンネルに参加してから `/pomodoro start` を実行してください。",
      };
    }
    const me = guild.members.me;
    const perms = me ? vc.permissionsFor(me) : null;
    if (
      perms &&
      (!perms.has(PermissionFlagsBits.Connect) ||
        !perms.has(PermissionFlagsBits.Speak))
    ) {
      return {
        ok: false,
        error: "Bot に VC の「接続」または「発言」権限がありません。",
      };
    }
    try {
      await joinTtsChannel({
        voiceChannel: vc,
        extraTextChannelId: input.textChannelId,
        announceGreeting: false,
      });
      vcId = vc.id;
    } catch (err) {
      return {
        ok: false,
        error: `VC 接続に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // 既存タイマーがあれば停止
  const prev = sessions.get(guild.id);
  if (prev?.timer) clearTimeout(prev.timer);

  const workMinutes = Math.max(5, Math.min(90, input.workMinutes ?? 25));
  const breakMinutes = Math.max(1, Math.min(30, input.breakMinutes ?? 5));
  const totalCycles = Math.max(1, Math.min(12, input.totalCycles ?? 4));
  const ambientPreset = input.ambientPreset ?? "lofi";
  const volumePct = Math.max(
    10,
    Math.min(100, input.volumePct ?? DEFAULT_AMBIENT_VOLUME),
  );
  const now = Date.now();

  const session: PomodoroSession = {
    guildId: guild.id,
    voiceChannelId: vcId ?? "",
    textChannelId: input.textChannelId,
    hostId: input.hostId,
    workMinutes,
    breakMinutes,
    totalCycles,
    currentCycle: 1,
    phase: "work",
    paused: false,
    remainingMs: workMinutes * 60_000,
    phaseEndsAt: now + workMinutes * 60_000,
    ambientPreset,
    volumePct,
    client: input.client,
  };

  sessions.set(guild.id, session);
  playPhaseAudio(session, "start_work");
  scheduleNextPhaseTimer(session);
  return { ok: true, session };
}

export function stopPomodoroSession(guildId: string): boolean {
  const session = sessions.get(guildId);
  if (!session) return false;
  if (session.timer) clearTimeout(session.timer);
  session.phase = "completed";
  sessions.delete(guildId);
  stopAmbientLoop(guildId);
  return true;
}

export function togglePomodoroPause(
  guildId: string,
  now = Date.now(),
): PomodoroSession | null {
  const session = sessions.get(guildId);
  if (!session || session.phase === "completed") return null;

  if (!session.paused) {
    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = undefined;
    }
    session.remainingMs = Math.max(1000, session.phaseEndsAt - now);
    session.paused = true;
    stopAmbientLoop(guildId);
  } else {
    session.paused = false;
    session.phaseEndsAt = now + session.remainingMs;
    if (session.phase === "work" && session.ambientPreset !== "none") {
      startAmbientLoop(guildId, session.ambientPreset, session.volumePct);
    }
    scheduleNextPhaseTimer(session);
  }
  return session;
}

export async function handlePomodoroButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(POMODORO_BUTTON_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const action = interaction.customId.slice(POMODORO_BUTTON_PREFIX.length);
  const session = sessions.get(interaction.guildId);
  if (!session) {
    await interaction.reply({
      content: "現在進行中のポモドーロタイマーはありません（`/pomodoro start` で開始できます）。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "toggle") {
    togglePomodoroPause(interaction.guildId);
    await interaction.update(buildPomodoroPanelV2Payload(session));
    return true;
  }

  if (action === "skip") {
    await interaction.deferUpdate();
    await advancePomodoroPhase(interaction.guildId);
    return true;
  }

  if (action === "bgm") {
    session.ambientPreset = getNextAmbientPreset(session.ambientPreset);
    if (session.phase === "work" && !session.paused) {
      if (session.ambientPreset !== "none") {
        startAmbientLoop(
          session.guildId,
          session.ambientPreset,
          session.volumePct,
        );
      } else {
        stopAmbientLoop(session.guildId);
      }
    }
    await interaction.update(buildPomodoroPanelV2Payload(session));
    return true;
  }

  if (action === "stop") {
    stopPomodoroSession(interaction.guildId);
    await interaction.update(buildPomodoroPanelV2Payload(session));
    return true;
  }

  return true;
}
