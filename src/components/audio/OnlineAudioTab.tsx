import React, { useState } from 'react';
import { AudioWaveform, Download, Loader2, Search } from 'lucide-react';
import { Character, OnlineAudioTrack } from '../../types/studio';
import {
  DetectedSpeechSegment,
  decodeMediaBlobToAudioBuffer,
  detectSpeechTimingsVad,
  encodeMonoWavSlice,
  extractWaveformPeaksFromBuffer,
  fetchMediaBlobWithProgress,
} from '../../utils/speechExtractor';
import { formatTimecode } from '../../utils/subtitles';
import type { ExtractedAudioPayload } from '../AudioTimingsModal';
import type { VadSettings } from './ExtractTimingsTab';

interface OnlineAudioTabProps {
  onlineQuery: string;
  onChangeOnlineQuery: (q: string) => void;
  onlineTracks: OnlineAudioTrack[];
  searchingOnline: boolean;
  onSearchOnline: (titleOverride?: string) => Promise<void>;
  characters: Character[];
  vadSettings: VadSettings;
  busyLabel: string | null;
  setBusyLabel: (label: string | null) => void;
  setProgressRatio: (ratio: number) => void;
  setErrorMsg: (msg: string | null) => void;
  onMountAudioTrack: (payload: ExtractedAudioPayload) => Promise<void>;
  onApplyExtractedCues: (params: {
    segments: DetectedSpeechSegment[];
    mode: 'replace' | 'append';
    audioPayload?: ExtractedAudioPayload;
  }) => Promise<void>;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export const OnlineAudioTab: React.FC<OnlineAudioTabProps> = ({
  onlineQuery,
  onChangeOnlineQuery,
  onlineTracks,
  searchingOnline,
  onSearchOnline,
  characters,
  vadSettings,
  busyLabel,
  setBusyLabel,
  setProgressRatio,
  setErrorMsg,
  onMountAudioTrack,
  onApplyExtractedCues,
  onNotify,
  onClose,
}) => {
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [customAudioUrl, setCustomAudioUrl] = useState<string>('');

  const handleMountOnlineTrack = async (
    track: { id: string; url: string; label: string; kind?: 'audio' | 'video-audio' },
    alsoExtractTimings: boolean
  ) => {
    setLoadingTrackId(track.id);
    setErrorMsg(null);
    setProgressRatio(0.1);
    try {
      setBusyLabel(`Загрузка онлайн-аудио: ${track.label}...`);
      const blob = await fetchMediaBlobWithProgress(track.url, (ratio, mb) => {
        setProgressRatio(ratio * 0.7);
        setBusyLabel(`Загрузка ${track.label.slice(0, 32)}: ${mb.toFixed(1)} МБ...`);
      });

      setBusyLabel('Декодирование аудиоволны...');
      const buffer = await decodeMediaBlobToAudioBuffer(blob);
      const peaks = extractWaveformPeaksFromBuffer(buffer, 140);
      const storableBlob =
        track.kind === 'video-audio' || blob.size > 20 * 1024 * 1024
          ? await encodeMonoWavSlice(buffer, 0, Math.min(buffer.duration, 30 * 60), 22050)
          : blob;

      const audioPayload: ExtractedAudioPayload = {
        audioBlob: storableBlob,
        audioLabel: track.label,
        audioSource: track.kind === 'video-audio' ? 'video-extract' : 'online',
        durationSec: Number(buffer.duration.toFixed(2)),
        waveformPeaks: peaks,
      };

      if (alsoExtractTimings) {
        setBusyLabel('Автоматическая расстановка таймингов озвучки по волне...');
        const segments = await detectSpeechTimingsVad(buffer, {
          sensitivity: vadSettings.sensitivity,
          minPauseSec: vadSettings.minPauseSec,
          minCueSec: vadSettings.minCueSec,
          maxCueSec: 8.5,
          speakerCount: vadSettings.speakerCount,
          characterNames: characters.map((c) => c.name),
        });
        if (segments.length === 0) {
          await onMountAudioTrack(audioPayload);
          onNotify(
            `Дорожка «${track.label}» добавлена на таймлайн, но речевых интервалов не обнаружено.`
          );
        } else {
          await onApplyExtractedCues({
            segments,
            mode: 'replace',
            audioPayload,
          });
        }
        onClose();
      } else {
        await onMountAudioTrack(audioPayload);
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки онлайн-аудиодорожки.');
    } finally {
      setLoadingTrackId(null);
      setBusyLabel(null);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onSearchOnline();
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-[#6C7486] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={onlineQuery}
            onChange={(e) => onChangeOnlineQuery(e.target.value)}
            placeholder="Поиск аудиодорожек / озвучек на Archive.org (напр. Cowboy Bebop, Death Note)..."
            className="w-full bg-[#0D0F13] border border-[#323948] rounded pl-9 pr-3 py-2 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
          />
        </div>
        <button
          type="submit"
          disabled={searchingOnline}
          className="px-4 py-2 bg-[#252A35] hover:bg-[#323948] text-[#E6EAF2] font-medium rounded transition-colors flex items-center gap-1.5"
        >
          {searchingOnline ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Search className="w-3.5 h-3.5" />
          )}
          Найти
        </button>
      </form>

      <div className="flex gap-2 p-3 rounded bg-[#0D0F13] border border-[#252A35]">
        <input
          type="url"
          value={customAudioUrl}
          onChange={(e) => setCustomAudioUrl(e.target.value)}
          placeholder="Прямая ссылка на онлайн-аудио (https://archive.org/.../track.mp3 или .ogg/.wav)"
          className="flex-1 bg-[#14171D] border border-[#323948] rounded px-3 py-1.5 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
        />
        <button
          type="button"
          disabled={!customAudioUrl.trim() || Boolean(busyLabel)}
          onClick={() =>
            void handleMountOnlineTrack(
              {
                id: `custom-${Date.now()}`,
                url: customAudioUrl.trim(),
                label: 'Онлайн-аудио URL',
                kind: 'audio',
              },
              true
            )
          }
          className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0D0F13] font-semibold rounded transition-colors whitespace-nowrap"
        >
          Загрузить + тайминги
        </button>
      </div>

      <div className="space-y-2">
        {searchingOnline ? (
          <div className="py-8 flex items-center justify-center gap-2 text-[#9BA4B5]">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
            <span>Поиск онлайн-аудиодорожек для «{onlineQuery}»...</span>
          </div>
        ) : onlineTracks.length === 0 ? (
          <div className="py-8 text-center text-[#9BA4B5] bg-[#0D0F13] rounded border border-[#252A35]">
            Онлайн-аудиодорожек по этому запросу не найдено. Введите английское название тайтла или загрузите дорожку по прямой ссылке выше.
          </div>
        ) : (
          onlineTracks.map((tr) => {
            const isLoading = loadingTrackId === tr.id;
            return (
              <div
                key={tr.id}
                className="p-3 rounded bg-[#0D0F13] border border-[#252A35] hover:border-[#3A4252] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#E6EAF2] truncate">{tr.label}</div>
                  <div className="text-[11px] text-[#9BA4B5] flex items-center gap-2 mt-0.5">
                    <span>{tr.source}</span>
                    <span>·</span>
                    <span className="uppercase text-amber-400/90">
                      {tr.lang === 'unknown' ? tr.format : tr.lang}
                    </span>
                    {tr.durationSec && (
                      <>
                        <span>·</span>
                        <span className="font-mono-tabular">{formatTimecode(tr.durationSec)}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(busyLabel)}
                    onClick={() => void handleMountOnlineTrack(tr, false)}
                    className="px-2.5 py-1.5 bg-[#252A35] hover:bg-[#323948] disabled:opacity-40 text-[#E6EAF2] rounded text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap"
                  >
                    {isLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Download className="w-3 h-3" />
                    )}
                    На таймлайн
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyLabel)}
                    onClick={() => void handleMountOnlineTrack(tr, true)}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0D0F13] rounded text-[11px] font-semibold transition-colors flex items-center gap-1 whitespace-nowrap"
                  >
                    <AudioWaveform className="w-3 h-3" />+ Тайминги
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
