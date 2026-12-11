import { Readable } from "node:stream";
import {
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  type AudioPlayer,
  type AudioResource,
  type VoiceConnection,
} from "@discordjs/voice";
import type {
  Message,
  VoiceBasedChannel,
  VoiceState,
} from "discord.js";
import { getGuildTtsConfig } from "../state.js";
import {
  DEFAULT_AMBIENT_VOLUME,
  scalePcmVolume,
  synthesizeAmbientLoopPcm,
  type AmbientPresetId,
} from "./ambientSynth.js";
import {
  normalizeTtsText,
  synthesizeTtsToDiscordPcm,
} from "./ttsEngine.js";

const MAX_QUEUE_SIZE = 20;

export interface TtsSessionInfo {
  guildId: string;
  voiceChannelId: string;
  textChannelIds: string[];
  queueLength: number;
  speaking: boolean;
  ttsEnabled: boolean;
  connectedAt: number;
}

type TtsQueueItem =
  | { kind: "text"; text: string }
  | { kind: "pcm"; pcm: Buffer };

interface AmbientLoopState {
  presetId: AmbientPresetId;
  volumePct: number;
  active: boolean;
  stream?: Readable;
}

interface TtsSession {
  guildId: string;
  voiceChannelId: string;
  textChannelIds: Set<string>;
  notifyChannelId: string;
  connection: VoiceConnection;
  player: AudioPlayer;
  queue: TtsQueueItem[];
  processing: boolean;
  ambient?: AmbientLoopState;
  activeMusicResource?: AudioResource;
  cleanupMusicListeners?: () => void;
  ttsEnabled: boolean;
  connectedAt: number;
  destroyed: boolean;
}

const sessions = new Map<string, TtsSession>();
const sessionCleanupHooks = new Set<(guildId: string) => void>();

export function registerVoiceSessionCleanupHook(
  hook: (guildId: string) => void,
): () => void {
  sessionCleanupHooks.add(hook);
  return () => {
    sessionCleanupHooks.delete(hook);
  };
}

export function getTtsAudioPlayerStatus(
  guildId: string,
): AudioPlayerStatus | null {
  const s = sessions.get(guildId);
  if (!s || s.destroyed) return null;
  return s.player.state.status;
}

/**
 * AudioPlayer がエラーやスタック状態になった際に安全に再初期化する。
 */
export function recreateTtsAudioPlayer(guildId: string): boolean {
  const s = sessions.get(guildId);
  if (!s || s.destroyed) return false;
  detachMusicListeners(s);
  s.activeMusicResource = undefined;
  try {
    s.player.removeAllListeners();
    s.player.stop(true);
  } catch {}
  const nextPlayer = createAudioPlayer({
    behaviors: {
      noSubscriber: NoSubscriberBehavior.Stop,
    },
  });
  s.player = nextPlayer;
  try {
    s.connection.subscribe(nextPlayer);
  } catch (err) {
    console.warn(
      `[VoiceSelfHeal] AudioPlayer 再購読に失敗 (guild=${guildId}):`,
      err instanceof Error ? err.message : String(err),
    );
    return false;
  }
  console.warn(`[VoiceSelfHeal] AudioPlayer を再初期化しました (guild=${guildId})`);
  return true;
}

export function getTtsSessionInfo(guildId: string): TtsSessionInfo | null {
  const s = sessions.get(guildId);
  if (!s || s.destroyed) return null;
  return {
    guildId: s.guildId,
    voiceChannelId: s.voiceChannelId,
    textChannelIds: [...s.textChannelIds],
    queueLength: s.queue.length,
    speaking:
      s.processing || s.player.state.status === AudioPlayerStatus.Playing,
    ttsEnabled: s.ttsEnabled,
    connectedAt: s.connectedAt,
  };
}

export function setTtsReadingEnabled(
  guildId: string,
  enabled?: boolean,
): boolean | null {
  const s = sessions.get(guildId);
  if (!s || s.destroyed) return null;
  s.ttsEnabled = typeof enabled === "boolean" ? enabled : !s.ttsEnabled;
  return s.ttsEnabled;
}

export function isTtsActiveInGuild(guildId: string): boolean {
  const s = sessions.get(guildId);
  return Boolean(s && !s.destroyed);
}

function stopAmbientStreamOnly(session: TtsSession): void {
  if (session.ambient?.stream) {
    try {
      session.ambient.stream.destroy();
    } catch {}
    session.ambient.stream = undefined;
  }
}

function createLoopingPcmStream(pcm: Buffer): Readable {
  const chunkSize = 19_200; // 0.1秒分 (48kHz * 4bytes * 0.1)
  let offset = 0;
  return new Readable({
    read() {
      if (pcm.length === 0) {
        this.push(null);
        return;
      }
      const end = Math.min(offset + chunkSize, pcm.length);
      this.push(pcm.subarray(offset, end));
      offset = end >= pcm.length ? 0 : end;
    },
  });
}

function playAmbientLoopIfIdle(session: TtsSession): void {
  if (
    session.destroyed ||
    session.processing ||
    session.queue.length > 0 ||
    !session.ambient?.active
  ) {
    return;
  }
  stopAmbientStreamOnly(session);
  const basePcm = synthesizeAmbientLoopPcm(session.ambient.presetId);
  const scaled = scalePcmVolume(basePcm, session.ambient.volumePct);
  const stream = createLoopingPcmStream(scaled);
  session.ambient.stream = stream;
  const resource = createAudioResource(stream, {
    inputType: StreamType.Raw,
  });
  session.player.play(resource);
}

type VoiceSpeakingListener = (
  guildId: string,
  userId: string | null,
  speaking: boolean,
) => void;

const speakingListeners = new Set<VoiceSpeakingListener>();

/**
 * VC 内の発話開始・終了（またはセッション切断時の userId=null リセット）を購読する
 */
export function onVoiceSpeakingChange(
  listener: VoiceSpeakingListener,
): () => void {
  speakingListeners.add(listener);
  return () => {
    speakingListeners.delete(listener);
  };
}

function emitVoiceSpeakingChange(
  guildId: string,
  userId: string | null,
  speaking: boolean,
): void {
  for (const fn of speakingListeners) {
    try {
      fn(guildId, userId, speaking);
    } catch {}
  }
}

function detachMusicListeners(s: TtsSession): void {
  const fn = s.cleanupMusicListeners;
  if (!fn) return;
  s.cleanupMusicListeners = undefined;
  fn();
}

function cleanupSession(guildId: string, destroyConn = true): void {
  const s = sessions.get(guildId);
  if (!s) return;
  s.destroyed = true;
  emitVoiceSpeakingChange(guildId, null, false);
  if (s.ambient) {
    s.ambient.active = false;
    stopAmbientStreamOnly(s);
  }
  detachMusicListeners(s);
  s.activeMusicResource = undefined;
  s.queue.length = 0;
  try {
    s.player.stop(true);
  } catch {}
  if (destroyConn) {
    try {
      if (s.connection.state.status !== VoiceConnectionStatus.Destroyed) {
        s.connection.destroy();
      }
    } catch {}
  }
  sessions.delete(guildId);
  for (const hook of sessionCleanupHooks) {
    try {
      hook(guildId);
    } catch {}
  }
}

async function processQueue(session: TtsSession): Promise<void> {
  if (session.processing || session.destroyed) return;
  session.processing = true;

  // 環境音ループが再生中なら一時停止してキュー再生を優先
  if (session.ambient?.stream) {
    stopAmbientStreamOnly(session);
    try {
      session.player.stop(true);
    } catch {}
  }

  try {
    while (!session.destroyed && session.queue.length > 0) {
      const item = session.queue.shift();
      if (!item) continue;

      let pcm48kStereo: Buffer;
      if (item.kind === "pcm") {
        pcm48kStereo = item.pcm;
      } else {
        const cfg = getGuildTtsConfig(session.guildId);
        try {
          const result = await synthesizeTtsToDiscordPcm({
            text: item.text,
            engine: cfg.engine,
            voice: cfg.voice,
            speed: cfg.speed,
            guildId: session.guildId,
          });
          pcm48kStereo = result.pcm48kStereo;
        } catch (err) {
          console.warn(
            `[TTS] 音声合成エラー (guild=${session.guildId}):`,
            err instanceof Error ? err.message : String(err),
          );
          continue;
        }
      }

      if (session.destroyed || pcm48kStereo.length === 0) continue;

      const resource = createAudioResource(Readable.from([pcm48kStereo]), {
        inputType: StreamType.Raw,
      });

      const playDone = new Promise<void>((resolve) => {
        const onIdle = () => {
          cleanup();
          resolve();
        };
        const onError = (err: Error) => {
          console.warn(
            `[TTS] 再生エラー (guild=${session.guildId}):`,
            err.message,
          );
          cleanup();
          resolve();
        };
        const cleanup = () => {
          session.player.off(AudioPlayerStatus.Idle, onIdle);
          session.player.off("error", onError);
        };
        session.player.once(AudioPlayerStatus.Idle, onIdle);
        session.player.once("error", onError);
      });

      session.player.play(resource);
      await playDone;
    }
  } finally {
    session.processing = false;
    if (!session.destroyed && session.queue.length > 0) {
      void processQueue(session);
    } else if (!session.destroyed && session.ambient?.active) {
      playAmbientLoopIfIdle(session);
    }
  }
}

export function startAmbientLoop(
  guildId: string,
  presetId: AmbientPresetId,
  volumePct = DEFAULT_AMBIENT_VOLUME,
): boolean {
  const session = sessions.get(guildId);
  if (!session || session.destroyed) return false;
  const vol = Math.max(1, Math.min(100, Math.round(volumePct)));
  stopAmbientStreamOnly(session);
  session.ambient = {
    presetId,
    volumePct: vol,
    active: true,
  };
  if (!session.processing && session.queue.length === 0) {
    try {
      session.player.stop(true);
    } catch {}
    playAmbientLoopIfIdle(session);
  }
  return true;
}

export function stopAmbientLoop(guildId: string): boolean {
  const session = sessions.get(guildId);
  if (!session || !session.ambient?.active) return false;
  session.ambient.active = false;
  stopAmbientStreamOnly(session);
  if (!session.processing) {
    try {
      session.player.stop(true);
    } catch {}
  }
  return true;
}

export function setAmbientVolume(guildId: string, volumePct: number): number | null {
  const session = sessions.get(guildId);
  if (!session || !session.ambient?.active) return null;
  const vol = Math.max(1, Math.min(100, Math.round(volumePct)));
  session.ambient.volumePct = vol;
  if (!session.processing && session.queue.length === 0) {
    stopAmbientStreamOnly(session);
    try {
      session.player.stop(true);
    } catch {}
    playAmbientLoopIfIdle(session);
  }
  return vol;
}

export function getAmbientState(
  guildId: string,
): { presetId: AmbientPresetId; volumePct: number } | null {
  const session = sessions.get(guildId);
  if (!session || session.destroyed || !session.ambient?.active) return null;
  return {
    presetId: session.ambient.presetId,
    volumePct: session.ambient.volumePct,
  };
}

export function enqueueTtsText(guildId: string, text: string): boolean {
  const session = sessions.get(guildId);
  if (!session || session.destroyed) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (session.queue.length >= MAX_QUEUE_SIZE) {
    session.queue.shift();
  }
  session.queue.push({ kind: "text", text: trimmed });
  void processQueue(session);
  return true;
}

/**
 * 効果音などの 48kHz Stereo PCM バッファをそのまま VC 再生キューへ投入する
 */
export function enqueueTtsPcm(guildId: string, pcm48kStereo: Buffer): boolean {
  const session = sessions.get(guildId);
  if (!session || session.destroyed || pcm48kStereo.length === 0) return false;
  if (session.queue.length >= MAX_QUEUE_SIZE) {
    session.queue.shift();
  }
  session.queue.push({ kind: "pcm", pcm: pcm48kStereo });
  void processQueue(session);
  return true;
}

export async function joinTtsChannel(input: {
  voiceChannel: VoiceBasedChannel;
  extraTextChannelId?: string;
  announceGreeting?: boolean;
  enableTts?: boolean;
}): Promise<TtsSessionInfo> {
  const {
    voiceChannel,
    extraTextChannelId,
    announceGreeting = false,
    enableTts = false,
  } = input;
  const guildId = voiceChannel.guild.id;

  // 既存セッションがあれば一度クリーンアップ
  if (sessions.has(guildId)) {
    cleanupSession(guildId, true);
  }

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    // オートダッキング用に connection.receiver.speaking を受信するため selfDeaf は false にする（音声パケット自体は購読・保存しない）
    selfDeaf: false,
    selfMute: false,
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
  } catch (err) {
    try {
      connection.destroy();
    } catch {}
    throw new Error(
      `VC への接続がタイムアウトしました: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const player = createAudioPlayer({
    behaviors: {
      noSubscriber: NoSubscriberBehavior.Stop,
    },
  });
  connection.subscribe(player);

  const textChannelIds = new Set<string>([voiceChannel.id]);
  if (extraTextChannelId) {
    textChannelIds.add(extraTextChannelId);
  }

  const session: TtsSession = {
    guildId,
    voiceChannelId: voiceChannel.id,
    textChannelIds,
    notifyChannelId: extraTextChannelId ?? voiceChannel.id,
    connection,
    player,
    queue: [],
    processing: false,
    ttsEnabled: enableTts,
    connectedAt: Date.now(),
    destroyed: false,
  };
  sessions.set(guildId, session);

  try {
    connection.receiver.speaking.on("start", (userId: string) => {
      if (session.destroyed) return;
      emitVoiceSpeakingChange(guildId, userId, true);
    });
    connection.receiver.speaking.on("end", (userId: string) => {
      if (session.destroyed) return;
      emitVoiceSpeakingChange(guildId, userId, false);
    });
  } catch {}

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    if (session.destroyed) return;
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
      // 再接続シーケンスに入ったので Ready 復帰を待つ
      await entersState(connection, VoiceConnectionStatus.Ready, 10_000);
    } catch {
      // 1 回だけ rejoin を試みて復帰できなければ安全にクリーンアップ
      if (!session.destroyed) {
        try {
          console.warn(
            `[VoiceSelfHeal] VC 切断を検知したため再接続を試行します (guild=${guildId})`,
          );
          connection.rejoin();
          await entersState(connection, VoiceConnectionStatus.Ready, 8_000);
          console.info(`[VoiceSelfHeal] VC 再接続に成功しました (guild=${guildId})`);
          return;
        } catch {
          console.warn(
            `[VoiceSelfHeal] VC 再接続に失敗したためセッションをクリーンアップします (guild=${guildId})`,
          );
        }
      }
      cleanupSession(guildId, true);
    }
  });

  connection.on(VoiceConnectionStatus.Destroyed, () => {
    cleanupSession(guildId, false);
  });

  if (announceGreeting) {
    enqueueTtsText(guildId, "読み上げを開始します");
  }

  return getTtsSessionInfo(guildId)!;
}

export function leaveTtsChannel(guildId: string): boolean {
  if (!sessions.has(guildId)) return false;
  cleanupSession(guildId, true);
  return true;
}

export function skipTtsCurrent(guildId: string, clearQueue = false): boolean {
  const s = sessions.get(guildId);
  if (!s || s.destroyed) return false;
  if (clearQueue) {
    s.queue.length = 0;
  }
  s.player.stop(true);
  return true;
}

export function pauseTtsPlayer(guildId: string): boolean {
  const s = sessions.get(guildId);
  if (!s || s.destroyed) return false;
  return s.player.pause(true);
}

export function unpauseTtsPlayer(guildId: string): boolean {
  const s = sessions.get(guildId);
  if (!s || s.destroyed) return false;
  return s.player.unpause();
}

/**
 * 音楽トラック用の PCM バッファを VC プレイヤーで再生し、再生終了時にコールバックを呼ぶ。
 */
/** 音楽プレイヤー 100% 時の最大リニアゲイン（旧最大 0.5 の 60% = 0.3 を 100% としてスケーリング） */
const MUSIC_VOLUME_MAX_GAIN = 0.3;

export function musicVolumePctToGain(volumePct: number): number {
  const clamped = Math.max(0, Math.min(100, Math.round(volumePct)));
  return Number(((clamped / 100) * MUSIC_VOLUME_MAX_GAIN).toFixed(6));
}

export function playMusicPcmOnTtsPlayer(
  guildId: string,
  pcm48kStereo: Buffer,
  onFinished?: () => void,
  initialVolumePct = 100,
  startByteOffset = 0,
): boolean {
  const s = sessions.get(guildId);
  if (!s || s.destroyed || pcm48kStereo.length === 0) return false;

  // 環境音ループが再生中なら停止して音楽再生を優先
  if (s.ambient) {
    s.ambient.active = false;
    stopAmbientStreamOnly(s);
  }
  s.queue.length = 0;

  const chunkSize = 19_200; // 0.1秒チャンクでストリーム供給
  const alignedStart = Math.min(
    Math.max(0, Math.floor(startByteOffset / 4) * 4),
    Math.max(0, pcm48kStereo.length - 4),
  );
  let offset = alignedStart;
  const stream = new Readable({
    read() {
      if (offset >= pcm48kStereo.length) {
        this.push(null);
        return;
      }
      const end = Math.min(offset + chunkSize, pcm48kStereo.length);
      this.push(pcm48kStereo.subarray(offset, end));
      offset = end;
    },
  });

  // 前回の音楽再生リスナーが残っていれば先に解除する（シーク・スキップ・EQ変更等の連続上書き再生による MaxListenersExceededWarning 防止）
  detachMusicListeners(s);

  const resource = createAudioResource(stream, {
    inputType: StreamType.Raw,
    inlineVolume: true,
  });
  resource.volume?.setVolume(musicVolumePctToGain(initialVolumePct));
  s.activeMusicResource = resource;

  let done = false;
  const detach = () => {
    done = true;
    s.player.off(AudioPlayerStatus.Idle, onIdle);
    s.player.off("error", onError);
    if (s.cleanupMusicListeners === detach) {
      s.cleanupMusicListeners = undefined;
    }
  };
  const onIdle = () => {
    if (done) return;
    detach();
    if (s.activeMusicResource === resource) {
      s.activeMusicResource = undefined;
    }
    onFinished?.();
  };
  const onError = (err: Error) => {
    if (done) return;
    detach();
    if (s.activeMusicResource === resource) {
      s.activeMusicResource = undefined;
    }
    console.warn(
      `[VoiceSelfHeal] 音楽再生エラーを検知したため AudioPlayer を再初期化して次曲へ進めます (guild=${guildId}):`,
      err?.message || String(err),
    );
    recreateTtsAudioPlayer(guildId);
    onFinished?.();
  };
  s.cleanupMusicListeners = detach;
  s.player.once(AudioPlayerStatus.Idle, onIdle);
  s.player.once("error", onError);
  s.player.play(resource);
  return true;
}

/**
 * 再生中の音楽トラックの音量をリアルタイムで変更する（1〜100%）
 */
export function setActiveMusicPlayerVolume(
  guildId: string,
  volumePct: number,
): boolean {
  const s = sessions.get(guildId);
  if (!s || s.destroyed || !s.activeMusicResource?.volume) return false;
  s.activeMusicResource.volume.setVolume(musicVolumePctToGain(volumePct));
  return true;
}

/**
 * 再生中の音楽トラックを durationMs かけて滑らかにフェードアウトする
 */
export async function fadeOutActiveMusicPlayer(
  guildId: string,
  durationMs = 1500,
): Promise<boolean> {
  const s = sessions.get(guildId);
  const vol = s?.activeMusicResource?.volume;
  if (!s || s.destroyed || !vol) return false;
  const startVol = Math.max(0.01, vol.volume);
  const steps = Math.max(3, Math.min(20, Math.round(durationMs / 100)));
  const stepMs = Math.max(30, Math.round(durationMs / steps));
  const targetResource = s.activeMusicResource;
  for (let i = 1; i <= steps; i++) {
    if (s.destroyed || s.activeMusicResource !== targetResource) return false;
    const nextVol = Math.max(0.005, startVol * (1 - i / steps));
    vol.setVolume(nextVol);
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return true;
}

export function disconnectAllTtsSessions(): void {
  for (const guildId of [...sessions.keys()]) {
    cleanupSession(guildId, true);
  }
}

/**
 * Events.MessageCreate フック: 対象チャンネル（VC 内チャット含む）のメッセージを自動読み上げ
 */
export function handleTtsMessage(message: Message): void {
  if (!message.guildId || !message.guild) return;
  if (message.author.bot || message.system) return;

  const session = sessions.get(message.guildId);
  if (!session || session.destroyed || !session.ttsEnabled) return;
  if (!session.textChannelIds.has(message.channelId)) return;

  const raw = (message.content ?? "").trim();
  // 他 Bot 向けの短いコマンド行（!play 等）は読み上げない
  if (/^[!;/！；]/.test(raw)) return;

  const cfg = getGuildTtsConfig(message.guildId);
  let body = normalizeTtsText(raw, {
    maxLength: cfg.maxLength,
    dictionary: cfg.dictionary,
    resolveUserName: (uid) =>
      message.mentions.members?.get(uid)?.displayName ??
      message.mentions.users.get(uid)?.displayName ??
      message.mentions.users.get(uid)?.username,
    resolveChannelName: (cid) => message.guild?.channels.cache.get(cid)?.name,
    resolveRoleName: (rid) => message.guild?.roles.cache.get(rid)?.name,
  });

  if (!body) {
    if (message.stickers.size > 0) {
      const firstSticker = message.stickers.first();
      body = firstSticker?.name
        ? `スタンプ、${firstSticker.name}`
        : "スタンプが送信されました";
    } else if (message.attachments.size > 0) {
      const firstAtt = message.attachments.first();
      const ct = firstAtt?.contentType ?? "";
      body = ct.startsWith("image/")
        ? "画像が送信されました"
        : ct.startsWith("video/")
          ? "動画が送信されました"
          : "ファイルが送信されました";
    }
  }

  if (!body) return;

  const authorName =
    message.member?.displayName ||
    message.author.displayName ||
    message.author.username;
  const spoken = cfg.readAuthorName ? `${authorName}、${body}` : body;
  enqueueTtsText(message.guildId, spoken);
}

/**
 * Events.VoiceStateUpdate フック: 入退出読み上げ ＆ VC 無人時の自動退出
 */
export async function handleTtsVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
): Promise<void> {
  const guild = newState.guild ?? oldState.guild;
  const session = sessions.get(guild.id);
  if (!session || session.destroyed) return;

  const botId = guild.client.user?.id;
  const member = newState.member ?? oldState.member;
  if (!member) return;

  // Bot 自身が VC から抜けた・切断された場合
  if (botId && member.id === botId) {
    if (!newState.channelId) {
      cleanupSession(guild.id, false);
    } else if (newState.channelId !== session.voiceChannelId) {
      // 別 VC へ移動された場合は追従
      session.textChannelIds.delete(session.voiceChannelId);
      session.voiceChannelId = newState.channelId;
      session.textChannelIds.add(newState.channelId);
    }
    return;
  }

  if (member.user.bot) return;

  const prevCh = oldState.channelId;
  const nextCh = newState.channelId;
  if (prevCh === nextCh) return;

  const targetVcId = session.voiceChannelId;
  const cfg = getGuildTtsConfig(guild.id);
  const displayName =
    member.displayName || member.user.displayName || member.user.username;

  // 接続中 VC に入室
  if (nextCh === targetVcId && prevCh !== targetVcId) {
    if (session.ttsEnabled && cfg.readJoinLeave) {
      enqueueTtsText(guild.id, `${displayName}さんが参加しました`);
    }
    return;
  }

  // 接続中 VC から退出
  if (prevCh === targetVcId && nextCh !== targetVcId) {
    const vc = guild.channels.cache.get(targetVcId);
    const humanCount = vc?.isVoiceBased()
      ? vc.members.filter((m) => !m.user.bot).size
      : 0;

    if (humanCount === 0) {
      const notifyChId = session.notifyChannelId;
      cleanupSession(guild.id, true);
      const notifyCh = guild.channels.cache.get(notifyChId);
      if (notifyCh?.isTextBased() && "send" in notifyCh) {
        await notifyCh
          .send("👋 VC に誰もいなくなったため、退出しました。")
          .catch(() => {});
      }
      return;
    }

    if (session.ttsEnabled && cfg.readJoinLeave) {
      enqueueTtsText(guild.id, `${displayName}さんが退出しました`);
    }
  }
}
