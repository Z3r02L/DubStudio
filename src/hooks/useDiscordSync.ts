import { useCallback, useEffect, useState } from 'react';
import {
  DiscordStatus,
  DubProject,
  RecordedDiscordSession,
  STUDIO_TRACK_COLORS,
  SessionAudioTrack,
  VoiceActor,
} from '../types/studio';
import { decodeAudioBlobMeta, saveAudioBlob } from '../utils/audioDb';

interface UseDiscordSyncParams {
  actors: VoiceActor[];
  audioTracksCount: number;
  currentTime: number;
  setProject: React.Dispatch<React.SetStateAction<DubProject>>;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  onSwitchToEditor: () => void;
  notify: (message: string) => void;
}

export function useDiscordSync({
  actors,
  audioTracksCount,
  currentTime,
  setProject,
  setIsPlaying,
  onSwitchToEditor,
  notify,
}: UseDiscordSyncParams) {
  const [discordStatus, setDiscordStatus] = useState<DiscordStatus | null>(null);

  const refreshDiscordStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/discord/status');
      if (res.ok) {
        const data = (await res.json()) as DiscordStatus;
        setDiscordStatus(data);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshDiscordStatus();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let closed = false;

    const connect = () => {
      try {
        ws = new WebSocket(wsUrl);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data) as { event: string; payload: unknown };
            if (msg.event === 'discord:status') {
              setDiscordStatus(msg.payload as DiscordStatus);
            } else if (msg.event === 'discord:participants') {
              setDiscordStatus((prev) =>
                prev ? { ...prev, participants: msg.payload as DiscordStatus['participants'] } : prev
              );
            } else if (msg.event === 'discord:speaking') {
              const { userId, isSpeaking } = msg.payload as { userId: string; isSpeaking: boolean };
              setDiscordStatus((prev) =>
                prev
                  ? {
                      ...prev,
                      participants: prev.participants.map((p) =>
                        p.userId === userId ? { ...p, isSpeaking } : p
                      ),
                    }
                  : prev
              );
            }
          } catch {
            // ignore
          }
        };
        ws.onclose = () => {
          if (!closed) {
            reconnectTimer = window.setTimeout(connect, 4000);
          }
        };
      } catch {
        // ignore
      }
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [refreshDiscordStatus]);

  const mountDiscordSessionTracks = useCallback(
    async (session: RecordedDiscordSession) => {
      if (!session.tracks || session.tracks.length === 0) {
        notify('В этой сессии Discord никто не говорил — аудиодорожки пусты.');
        return;
      }

      const newTracks: SessionAudioTrack[] = [];
      for (let i = 0; i < session.tracks.length; i++) {
        const tr = session.tracks[i];
        try {
          const res = await fetch(tr.downloadUrl);
          if (!res.ok) continue;
          const blob = await res.blob();
          const trackId = `discord-${session.sessionId}-${tr.userId}`;
          await saveAudioBlob(trackId, blob);

          let durationSec = tr.durationSec;
          let peaks: number[] = [];
          try {
            const decoded = await decodeAudioBlobMeta(blob, 90);
            durationSec = decoded.durationSec;
            peaks = decoded.peaks;
          } catch {
            peaks = Array.from({ length: 60 }, () => 0.25);
          }

          const linkedActor = actors.find((a) => a.discordUserId === tr.userId) || null;
          newTracks.push({
            id: trackId,
            source: 'discord',
            speakerName: tr.displayName,
            discordUserId: tr.userId,
            actorId: linkedActor?.id || null,
            startTime: session.videoStartTime,
            offsetMs: 0,
            volume: 1.0,
            muted: false,
            solo: false,
            color:
              linkedActor?.color ||
              STUDIO_TRACK_COLORS[(audioTracksCount + i) % STUDIO_TRACK_COLORS.length],
            durationSec,
            waveformPeaks: peaks,
            createdAt: Date.now(),
          });
        } catch {
          // ignore track error
        }
      }

      if (newTracks.length > 0) {
        setProject((prev) => ({
          ...prev,
          durationSec: Math.max(
            prev.durationSec,
            ...newTracks.map((t) => Math.ceil(t.startTime + t.durationSec + 2))
          ),
          audioTracks: [
            ...prev.audioTracks.filter((ex) => !newTracks.some((n) => n.id === ex.id)),
            ...newTracks,
          ],
        }));
        notify(`Добавлено раздельных дорожек из Discord: ${newTracks.length}.`);
        onSwitchToEditor();
      }
    },
    [actors, audioTracksCount, notify, onSwitchToEditor, setProject]
  );

  const handleStartSyncedDiscordRecord = useCallback(async () => {
    try {
      const res = await fetch('/api/discord/record/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoStartTime: currentTime }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Не удалось начать запись Discord.');
        return;
      }
      setDiscordStatus(data);
      onSwitchToEditor();
      setIsPlaying(true);
      notify('Групповая запись Discord запущена синхронно с видео!');
    } catch {
      notify('Ошибка соединения с сервером при запуске записи Discord.');
    }
  }, [currentTime, notify, onSwitchToEditor, setIsPlaying]);

  const handleStopDiscordRecordAndMount = useCallback(async () => {
    setIsPlaying(false);
    try {
      const res = await fetch('/api/discord/record/stop', { method: 'POST' });
      const data = (await res.json()) as {
        session?: RecordedDiscordSession | null;
        status?: DiscordStatus;
        error?: string;
      };
      if (!res.ok) {
        notify(data.error || 'Ошибка остановки записи Discord.');
        return;
      }
      if (data.status) setDiscordStatus(data.status);
      if (data.session) {
        await mountDiscordSessionTracks(data.session);
      }
    } catch {
      notify('Ошибка сети при финализации записи Discord.');
    }
  }, [mountDiscordSessionTracks, notify, setIsPlaying]);

  return {
    discordStatus,
    refreshDiscordStatus,
    mountDiscordSessionTracks,
    handleStartSyncedDiscordRecord,
    handleStopDiscordRecordAndMount,
  };
}
