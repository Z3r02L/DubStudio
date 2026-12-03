import React, { useEffect, useState } from 'react';
import {
  DiscordGuildInfo,
  DiscordStatus,
  RecordedDiscordSession,
  SessionAudioTrack,
  VoiceActor,
} from '../types/studio';
import { BotConnectionPanel } from './discord/BotConnectionPanel';
import { MultiTrackMixerPanel } from './discord/MultiTrackMixerPanel';

interface DiscordVoiceRoomProps {
  status: DiscordStatus | null;
  currentTime: number;
  actors: VoiceActor[];
  audioTracks: SessionAudioTrack[];
  onRefreshStatus: () => Promise<void>;
  onStartSyncedDiscordRecord: () => Promise<void>;
  onStopDiscordRecordAndMount: () => Promise<void>;
  onMountDiscordSession: (session: RecordedDiscordSession) => Promise<void>;
  onImportAudioTracks: (files: FileList) => Promise<void>;
  onUpdateAudioTrack: (trackId: string, patch: Partial<SessionAudioTrack>) => void;
  onDeleteAudioTrack: (trackId: string) => void;
  onLinkActorDiscord: (actorId: string, discordUserId: string) => void;
  onNotify: (msg: string) => void;
}

export const DiscordVoiceRoom: React.FC<DiscordVoiceRoomProps> = ({
  status,
  currentTime,
  actors,
  audioTracks,
  onRefreshStatus,
  onStartSyncedDiscordRecord,
  onStopDiscordRecordAndMount,
  onMountDiscordSession,
  onImportAudioTracks,
  onUpdateAudioTrack,
  onDeleteAudioTrack,
  onLinkActorDiscord,
  onNotify,
}) => {
  const [guilds, setGuilds] = useState<DiscordGuildInfo[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState<string>('');
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadGuilds = async () => {
    setLoadingGuilds(true);
    try {
      const res = await fetch('/api/discord/guilds');
      if (res.ok) {
        const data = (await res.json()) as { guilds: DiscordGuildInfo[] };
        setGuilds(data.guilds || []);
        if (data.guilds.length > 0 && !selectedGuildId) {
          setSelectedGuildId(data.guilds[0].id);
        }
      }
    } catch {
      onNotify('Не удалось получить список серверов Discord.');
    } finally {
      setLoadingGuilds(false);
    }
  };

  useEffect(() => {
    if (status?.botReady) {
      void loadGuilds();
    }
  }, [status?.botReady]);

  const activeGuild = guilds.find((g) => g.id === selectedGuildId) || guilds[0] || null;

  const handleJoinChannel = async (guildId: string, channelId: string) => {
    setBusyAction(channelId);
    try {
      const res = await fetch('/api/discord/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId, channelId }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Не удалось подключить бота к каналу.');
      } else {
        onNotify('Discord-бот подключён к голосовому каналу.');
        await onRefreshStatus();
      }
    } catch {
      onNotify('Ошибка сети при подключении к голосовому каналу Discord.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLeaveChannel = async () => {
    setBusyAction('leave');
    try {
      await fetch('/api/discord/leave', { method: 'POST' });
      await onRefreshStatus();
      onNotify('Бот вышел из голосового канала.');
    } catch {
      onNotify('Не удалось отключить бота от канала.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto w-full p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
      <BotConnectionPanel
        status={status}
        currentTime={currentTime}
        actors={actors}
        guilds={guilds}
        activeGuild={activeGuild}
        loadingGuilds={loadingGuilds}
        busyAction={busyAction}
        onSelectGuildId={setSelectedGuildId}
        onRefresh={() => {
          void onRefreshStatus();
          if (status?.botReady) void loadGuilds();
        }}
        onJoinChannel={(gId, chId) => void handleJoinChannel(gId, chId)}
        onLeaveChannel={() => void handleLeaveChannel()}
        onStartSyncedRecord={() => void onStartSyncedDiscordRecord()}
        onStopRecordAndMount={() => void onStopDiscordRecordAndMount()}
        onMountSession={(sess) => void onMountDiscordSession(sess)}
        onLinkActorDiscord={onLinkActorDiscord}
      />

      <MultiTrackMixerPanel
        actors={actors}
        audioTracks={audioTracks}
        onImportAudioTracks={onImportAudioTracks}
        onUpdateAudioTrack={onUpdateAudioTrack}
        onDeleteAudioTrack={onDeleteAudioTrack}
      />
    </div>
  );
};
