/**
 * Real Discord Voice Channel multi-track recorder using discord.js + @discordjs/voice
 * with pure-JS Opus decoding (opusscript) and libsodium-wrappers encryption.
 * Captures each participant in a Discord voice channel into a time-aligned stereo 48kHz WAV track.
 */

import { Client, GatewayIntentBits, ChannelType } from 'discord.js';
import {
  joinVoiceChannel,
  VoiceConnection,
  VoiceConnectionStatus,
  EndBehaviorType,
  entersState,
} from '@discordjs/voice';
import prism from 'prism-media';
import sodium from 'libsodium-wrappers';

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const BITS_PER_SAMPLE = 16;
const BYTES_PER_SECOND = (SAMPLE_RATE * CHANNELS * BITS_PER_SAMPLE) / 8; // 192,000 bytes/sec
const MAX_RECORDING_SECONDS = 30 * 60; // 30 min safety cap per track

export interface DiscordParticipant {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  isSpeaking: boolean;
  isBot: boolean;
}

export interface DiscordVoiceChannelInfo {
  id: string;
  name: string;
  memberCount: number;
  members: DiscordParticipant[];
}

export interface DiscordGuildInfo {
  id: string;
  name: string;
  iconUrl?: string;
  voiceChannels: DiscordVoiceChannelInfo[];
}

export interface RecordedTrackMeta {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  durationSec: number;
  byteLength: number;
  downloadUrl: string;
}

export interface RecordedDiscordSession {
  sessionId: string;
  channelName: string;
  startedAt: number;
  videoStartTime: number;
  durationSec: number;
  tracks: RecordedTrackMeta[];
}

interface ActiveUserCapture {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  chunks: Buffer[];
  totalBytesWritten: number;
  activeStreams: number;
}

function buildWavBuffer(pcmData: Buffer): Buffer {
  const dataSize = pcmData.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(CHANNELS, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(BYTES_PER_SECOND, 28);
  header.writeUInt16LE((CHANNELS * BITS_PER_SAMPLE) / 8, 32);
  header.writeUInt16LE(BITS_PER_SAMPLE, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmData]);
}

function alignBytesToFrame(bytes: number): number {
  const frameBytes = (CHANNELS * BITS_PER_SAMPLE) / 8; // 4 bytes
  return Math.max(0, Math.floor(bytes / frameBytes) * frameBytes);
}

export class DiscordVoiceManager {
  private client: Client | null = null;
  private connection: VoiceConnection | null = null;
  private connectedGuildId: string | null = null;
  private connectedChannelId: string | null = null;
  private connectedChannelName: string | null = null;
  private botReady = false;
  private botError: string | null = null;
  private speakingUsers = new Set<string>();

  // Recording state
  private isRecording = false;
  private currentSessionId: string | null = null;
  private recordingStartMs = 0;
  private recordingVideoStartTime = 0;
  private activeCaptures = new Map<string, ActiveUserCapture>();
  private subscribedUserIds = new Set<string>();

  // Stored finished WAV sessions (in memory, capped to last 5 sessions)
  private sessions = new Map<string, { meta: RecordedDiscordSession; wavs: Map<string, Buffer> }>();

  private broadcast: (event: string, payload: unknown) => void;

  constructor(broadcast: (event: string, payload: unknown) => void) {
    this.broadcast = broadcast;
  }

  async init(): Promise<void> {
    const token = process.env.DISCORD_BOT_TOKEN?.trim();
    if (!token) {
      this.botReady = false;
      this.botError = null;
      return;
    }

    try {
      await sodium.ready;
    } catch {
      // libsodium fallback handled by @discordjs/voice
    }

    const client = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
    });

    client.once('ready', () => {
      this.botReady = true;
      this.botError = null;
      this.broadcast('discord:status', this.getStatus());
    });

    client.on('voiceStateUpdate', (oldState, newState) => {
      if (
        this.connectedChannelId &&
        (oldState.channelId === this.connectedChannelId || newState.channelId === this.connectedChannelId)
      ) {
        this.broadcast('discord:participants', this.getCurrentChannelParticipants());
      }
    });

    client.on('error', (err) => {
      this.botError = err.message;
      this.broadcast('discord:status', this.getStatus());
    });

    this.client = client;
    try {
      await client.login(token);
    } catch (err) {
      this.botReady = false;
      this.botError = err instanceof Error ? err.message : 'Не удалось авторизовать Discord-бота.';
    }
  }

  getInviteUrl(): string | null {
    const clientId = process.env.DISCORD_CLIENT_ID?.trim() || this.client?.user?.id;
    if (!clientId) return null;
    // Permissions: View Channel (1024) + Connect (1048576) = 1049600
    return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&permissions=1049600&scope=bot`;
  }

  getStatus() {
    return {
      configured: Boolean(process.env.DISCORD_BOT_TOKEN?.trim()),
      botReady: this.botReady,
      botTag: this.client?.user?.tag || null,
      botError: this.botError,
      inviteUrl: this.getInviteUrl(),
      connectedGuildId: this.connectedGuildId,
      connectedChannelId: this.connectedChannelId,
      connectedChannelName: this.connectedChannelName,
      recording: this.isRecording,
      recordingSessionId: this.currentSessionId,
      recordingStartedAt: this.recordingStartMs || null,
      videoStartTime: this.recordingVideoStartTime,
      participants: this.getCurrentChannelParticipants(),
      sessions: Array.from(this.sessions.values()).map((s) => s.meta),
    };
  }

  listGuilds(): DiscordGuildInfo[] {
    if (!this.client || !this.botReady) return [];
    const result: DiscordGuildInfo[] = [];

    for (const guild of this.client.guilds.cache.values()) {
      const voiceChannels: DiscordVoiceChannelInfo[] = [];
      for (const ch of guild.channels.cache.values()) {
        if (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice) {
          const members: DiscordParticipant[] = [];
          for (const member of ch.members.values()) {
            if (member.user.bot) continue;
            members.push({
              userId: member.id,
              username: member.user.username,
              displayName: member.displayName || member.user.globalName || member.user.username,
              avatarUrl: member.user.displayAvatarURL({ size: 128 }),
              isSpeaking: this.speakingUsers.has(member.id),
              isBot: member.user.bot,
            });
          }
          voiceChannels.push({
            id: ch.id,
            name: ch.name,
            memberCount: members.length,
            members,
          });
        }
      }
      result.push({
        id: guild.id,
        name: guild.name,
        iconUrl: guild.iconURL({ size: 128 }) || undefined,
        voiceChannels,
      });
    }
    return result;
  }

  getCurrentChannelParticipants(): DiscordParticipant[] {
    if (!this.client || !this.connectedGuildId || !this.connectedChannelId) return [];
    const guild = this.client.guilds.cache.get(this.connectedGuildId);
    const channel = guild?.channels.cache.get(this.connectedChannelId);
    if (
      !channel ||
      (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice)
    ) {
      return [];
    }

    const participants: DiscordParticipant[] = [];
    for (const member of channel.members.values()) {
      if (member.user.bot) continue;
      participants.push({
        userId: member.id,
        username: member.user.username,
        displayName: member.displayName || member.user.globalName || member.user.username,
        avatarUrl: member.user.displayAvatarURL({ size: 128 }),
        isSpeaking: this.speakingUsers.has(member.id),
        isBot: false,
      });
    }
    return participants;
  }

  async joinChannel(guildId: string, channelId: string) {
    if (!this.client || !this.botReady) {
      throw new Error('Discord-бот не запущен. Добавьте DISCORD_BOT_TOKEN в Secrets.');
    }

    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Сервер Discord не найден.');
    const channel = guild.channels.cache.get(channelId);
    if (!channel || (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice)) {
      throw new Error('Голосовой канал не найден.');
    }

    if (this.connection) {
      await this.leaveChannel();
    }

    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: false, // Must be false to receive users' audio streams
      selfMute: true,
    });

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
    } catch {
      connection.destroy();
      throw new Error('Не удалось подключиться к голосовому каналу Discord (тайм-аут). Проверьте права бота.');
    }

    this.connection = connection;
    this.connectedGuildId = guild.id;
    this.connectedChannelId = channel.id;
    this.connectedChannelName = channel.name;
    this.speakingUsers.clear();

    connection.receiver.speaking.on('start', (userId) => {
      this.speakingUsers.add(userId);
      this.broadcast('discord:speaking', { userId, isSpeaking: true });
      if (this.isRecording) {
        this.attachUserAudioStream(userId);
      }
    });

    connection.receiver.speaking.on('end', (userId) => {
      this.speakingUsers.delete(userId);
      this.broadcast('discord:speaking', { userId, isSpeaking: false });
    });

    connection.on(VoiceConnectionStatus.Disconnected, () => {
      this.leaveChannel();
    });

    this.broadcast('discord:status', this.getStatus());
    return this.getStatus();
  }

  async leaveChannel() {
    if (this.isRecording) {
      await this.stopRecording();
    }
    if (this.connection) {
      try {
        this.connection.destroy();
      } catch {
        // ignore
      }
    }
    this.connection = null;
    this.connectedGuildId = null;
    this.connectedChannelId = null;
    this.connectedChannelName = null;
    this.speakingUsers.clear();
    this.broadcast('discord:status', this.getStatus());
    return this.getStatus();
  }

  private ensureUserCapture(userId: string): ActiveUserCapture {
    let capture = this.activeCaptures.get(userId);
    if (!capture) {
      const participant = this.getCurrentChannelParticipants().find((p) => p.userId === userId);
      capture = {
        userId,
        displayName: participant?.displayName || `Участник ${userId.slice(-4)}`,
        avatarUrl: participant?.avatarUrl,
        chunks: [],
        totalBytesWritten: 0,
        activeStreams: 0,
      };
      this.activeCaptures.set(userId, capture);
    }
    return capture;
  }

  private attachUserAudioStream(userId: string) {
    if (!this.connection || !this.isRecording) return;
    if (this.subscribedUserIds.has(userId)) return;

    const capture = this.ensureUserCapture(userId);
    this.subscribedUserIds.add(userId);
    capture.activeStreams += 1;

    // Pad silence from session start / last audio byte up to current wallclock offset
    const elapsedSec = Math.max(0, (Date.now() - this.recordingStartMs) / 1000);
    const targetOffsetBytes = alignBytesToFrame(Math.min(elapsedSec, MAX_RECORDING_SECONDS) * BYTES_PER_SECOND);
    if (targetOffsetBytes > capture.totalBytesWritten) {
      const silenceLen = targetOffsetBytes - capture.totalBytesWritten;
      capture.chunks.push(Buffer.alloc(silenceLen));
      capture.totalBytesWritten += silenceLen;
    }

    const opusStream = this.connection.receiver.subscribe(userId, {
      end: {
        behavior: EndBehaviorType.AfterSilence,
        duration: 1200,
      },
    });

    const decoder = new prism.opus.Decoder({
      frameSize: 960,
      channels: CHANNELS,
      rate: SAMPLE_RATE,
    });

    opusStream.pipe(decoder);

    decoder.on('data', (pcmChunk: Buffer) => {
      if (!this.isRecording) return;
      if (capture.totalBytesWritten < MAX_RECORDING_SECONDS * BYTES_PER_SECOND) {
        capture.chunks.push(Buffer.from(pcmChunk));
        capture.totalBytesWritten += pcmChunk.length;
      }
    });

    const cleanup = () => {
      this.subscribedUserIds.delete(userId);
      capture.activeStreams = Math.max(0, capture.activeStreams - 1);
      try {
        opusStream.destroy();
        decoder.destroy();
      } catch {
        // ignore
      }
    };

    decoder.on('end', cleanup);
    decoder.on('error', cleanup);
    opusStream.on('error', cleanup);
  }

  startRecording(videoStartTime = 0) {
    if (!this.connection || !this.connectedChannelId) {
      throw new Error('Сначала подключите бота к голосовому каналу Discord.');
    }
    if (this.isRecording) {
      return this.getStatus();
    }

    this.isRecording = true;
    this.currentSessionId = `rec-${Date.now()}`;
    this.recordingStartMs = Date.now();
    this.recordingVideoStartTime = Math.max(0, Number(videoStartTime) || 0);
    this.activeCaptures.clear();
    this.subscribedUserIds.clear();

    // Immediately attach any users already speaking
    for (const userId of this.speakingUsers) {
      this.attachUserAudioStream(userId);
    }

    this.broadcast('discord:status', this.getStatus());
    return this.getStatus();
  }

  async stopRecording(): Promise<RecordedDiscordSession | null> {
    if (!this.isRecording || !this.currentSessionId) return null;

    this.isRecording = false;
    const sessionId = this.currentSessionId;
    const durationSec = Math.max(0.5, (Date.now() - this.recordingStartMs) / 1000);
    const totalTargetBytes = alignBytesToFrame(durationSec * BYTES_PER_SECOND);

    const wavs = new Map<string, Buffer>();
    const tracks: RecordedTrackMeta[] = [];

    for (const capture of this.activeCaptures.values()) {
      if (capture.totalBytesWritten === 0) continue;
      // Pad trailing silence so all tracks share exact session length
      if (totalTargetBytes > capture.totalBytesWritten) {
        capture.chunks.push(Buffer.alloc(totalTargetBytes - capture.totalBytesWritten));
      }
      const pcmBuffer = Buffer.concat(capture.chunks);
      const wavBuffer = buildWavBuffer(pcmBuffer);
      wavs.set(capture.userId, wavBuffer);

      tracks.push({
        userId: capture.userId,
        displayName: capture.displayName,
        avatarUrl: capture.avatarUrl,
        durationSec: Number((pcmBuffer.length / BYTES_PER_SECOND).toFixed(2)),
        byteLength: wavBuffer.length,
        downloadUrl: `/api/discord/sessions/${encodeURIComponent(sessionId)}/tracks/${encodeURIComponent(capture.userId)}.wav`,
      });
    }

    const meta: RecordedDiscordSession = {
      sessionId,
      channelName: this.connectedChannelName || 'Discord Voice',
      startedAt: this.recordingStartMs,
      videoStartTime: this.recordingVideoStartTime,
      durationSec: Number(durationSec.toFixed(2)),
      tracks,
    };

    // Keep at most 5 recorded sessions in memory
    if (this.sessions.size >= 5) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey) this.sessions.delete(oldestKey);
    }
    this.sessions.set(sessionId, { meta, wavs });

    this.currentSessionId = null;
    this.activeCaptures.clear();
    this.subscribedUserIds.clear();

    this.broadcast('discord:recording-finished', meta);
    this.broadcast('discord:status', this.getStatus());
    return meta;
  }

  getTrackWav(sessionId: string, userId: string): Buffer | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    return session.wavs.get(userId) || null;
  }
}
