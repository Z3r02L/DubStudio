import React, { useEffect, useState } from 'react';
import { AlertCircle, AudioWaveform, Film, Globe, Loader2, X } from 'lucide-react';
import { Character, EpisodeMeta, OnlineAudioTrack, SessionAudioTrack } from '../types/studio';
import { DetectedSpeechSegment } from '../utils/speechExtractor';
import { ExtractTimingsTab, VadSettings } from './audio/ExtractTimingsTab';
import { OnlineAudioTab } from './audio/OnlineAudioTab';

export interface ExtractedAudioPayload {
  audioBlob?: Blob;
  audioLabel: string;
  audioSource: 'online' | 'video-extract';
  durationSec: number;
  waveformPeaks: number[];
}

interface AudioTimingsModalProps {
  meta: EpisodeMeta;
  videoUrl: string | null;
  videoSourceKind?: 'hls' | 'mp4' | 'youtube' | 'local' | null;
  videoLabel?: string;
  characters: Character[];
  existingAudioTracks: SessionAudioTrack[];
  initialTab?: 'extract' | 'online';
  initialOnlineTracks?: OnlineAudioTrack[];
  onClose: () => void;
  onMountAudioTrack: (payload: ExtractedAudioPayload) => Promise<void>;
  onApplyExtractedCues: (params: {
    segments: DetectedSpeechSegment[];
    mode: 'replace' | 'append';
    audioPayload?: ExtractedAudioPayload;
  }) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const AudioTimingsModal: React.FC<AudioTimingsModalProps> = ({
  meta,
  videoUrl,
  videoSourceKind,
  videoLabel,
  characters,
  existingAudioTracks,
  initialTab = 'extract',
  initialOnlineTracks = [],
  onClose,
  onMountAudioTrack,
  onApplyExtractedCues,
  onNotify,
}) => {
  const [tab, setTab] = useState<'extract' | 'online'>(initialTab);
  const [vadSettings, setVadSettings] = useState<VadSettings>({
    sensitivity: 0.55,
    minPauseSec: 0.45,
    minCueSec: 0.5,
    speakerCount: Math.max(2, Math.min(5, characters.length || 3)),
  });

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [progressRatio, setProgressRatio] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [onlineQuery, setOnlineQuery] = useState<string>(meta.titleEn || meta.titleRu || '');
  const [onlineTracks, setOnlineTracks] = useState<OnlineAudioTrack[]>(initialOnlineTracks);
  const [searchingOnline, setSearchingOnline] = useState<boolean>(false);

  const runOnlineAudioSearch = async (titleOverride?: string) => {
    const q = (titleOverride ?? onlineQuery).trim();
    if (!q) return;
    setSearchingOnline(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        titleEn: q,
        titleRu: meta.titleRu || '',
        episode: String(meta.episode || 1),
      });
      const res = await fetch(`/api/audio/search?${params.toString()}`);
      if (!res.ok) {
        setErrorMsg('Онлайн-поиск аудиодорожек временно не ответил.');
        return;
      }
      const data = (await res.json()) as { tracks?: OnlineAudioTrack[] };
      setOnlineTracks(data.tracks || []);
    } catch {
      setErrorMsg('Не удалось связаться с сервером для поиска аудиодорожек.');
    } finally {
      setSearchingOnline(false);
    }
  };

  useEffect(() => {
    if (tab === 'online' && onlineTracks.length === 0 && (meta.titleEn || meta.titleRu)) {
      void runOnlineAudioSearch(meta.titleEn || meta.titleRu);
    }
  }, [tab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyLabel) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busyLabel, onClose]);

  return (
    <div
      onClick={() => {
        if (!busyLabel) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Онлайн-аудиодорожки и извлечение таймингов из видео"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[760px] max-h-[90vh] bg-[#14171D] border border-[#323948] rounded flex flex-col overflow-hidden text-xs shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#252A35] bg-[#181C24]">
          <div className="flex items-center gap-2.5">
            <AudioWaveform className="w-4 h-4 text-amber-400" />
            <div>
              <h2 className="font-display font-semibold text-sm text-[#E6EAF2]">
                Онлайн-аудиодорожки и извлечение таймингов из видео
              </h2>
              <p className="text-[11px] text-[#9BA4B5]">
                {meta.titleRu || meta.titleEn} · S{String(meta.season).padStart(2, '0')}E
                {String(meta.episode).padStart(2, '0')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#9BA4B5] hover:text-[#E6EAF2] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#252A35] bg-[#111318] px-5 gap-6">
          <button
            type="button"
            onClick={() => {
              setTab('extract');
              setErrorMsg(null);
            }}
            className={`py-2.5 font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'extract'
                ? 'border-amber-400 text-[#E6EAF2]'
                : 'border-transparent text-[#9BA4B5] hover:text-[#E6EAF2]'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            Извлечь тайминги из видео / аудио
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('online');
              setErrorMsg(null);
            }}
            className={`py-2.5 font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'online'
                ? 'border-amber-400 text-[#E6EAF2]'
                : 'border-transparent text-[#9BA4B5] hover:text-[#E6EAF2]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            Онлайн-аудиодорожки ({onlineTracks.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded bg-red-500/10 border border-red-500/30 text-red-300 text-[11px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {busyLabel && (
            <div className="px-3.5 py-3 rounded bg-[#0D0F13] border border-amber-500/40 space-y-2">
              <div className="flex items-center gap-2 text-amber-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{busyLabel}</span>
              </div>
              <div className="h-1.5 bg-[#252A35] rounded overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${Math.max(8, Math.round(progressRatio * 100))}%` }}
                />
              </div>
            </div>
          )}

          {tab === 'extract' && (
            <ExtractTimingsTab
              meta={meta}
              videoUrl={videoUrl}
              videoSourceKind={videoSourceKind}
              videoLabel={videoLabel}
              characters={characters}
              existingAudioTracks={existingAudioTracks}
              vadSettings={vadSettings}
              onChangeVadSettings={setVadSettings}
              busyLabel={busyLabel}
              setBusyLabel={setBusyLabel}
              setProgressRatio={setProgressRatio}
              setErrorMsg={setErrorMsg}
              onApplyExtractedCues={onApplyExtractedCues}
              onClose={onClose}
            />
          )}

          {tab === 'online' && (
            <OnlineAudioTab
              onlineQuery={onlineQuery}
              onChangeOnlineQuery={setOnlineQuery}
              onlineTracks={onlineTracks}
              searchingOnline={searchingOnline}
              onSearchOnline={runOnlineAudioSearch}
              characters={characters}
              vadSettings={vadSettings}
              busyLabel={busyLabel}
              setBusyLabel={setBusyLabel}
              setProgressRatio={setProgressRatio}
              setErrorMsg={setErrorMsg}
              onMountAudioTrack={onMountAudioTrack}
              onApplyExtractedCues={onApplyExtractedCues}
              onNotify={onNotify}
              onClose={onClose}
            />
          )}
        </div>
      </div>
    </div>
  );
};
