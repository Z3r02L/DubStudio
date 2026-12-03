import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  AudioWaveform,
  Globe,
  Upload,
  Loader2,
  Sparkles,
  Download,
  Search,
  Check,
  AlertCircle,
  Film,
} from 'lucide-react';
import {
  Character,
  EpisodeMeta,
  OnlineAudioTrack,
  STUDIO_TRACK_COLORS,
  SessionAudioTrack,
} from '../types/studio';
import {
  DetectedSpeechSegment,
  blobToBase64,
  decodeMediaBlobToAudioBuffer,
  detectSpeechTimingsVad,
  encodeMonoWavSlice,
  extractWaveformPeaksFromBuffer,
  fetchMediaBlobWithProgress,
} from '../utils/speechExtractor';
import { loadAudioBlob } from '../utils/audioDb';
import { formatTimecode } from '../utils/subtitles';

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

  // --- Extract tab state ---
  const canExtractCurrentVideo = Boolean(videoUrl && videoSourceKind !== 'youtube');
  const [sourceKind, setSourceKind] = useState<'video' | 'file' | 'track'>(
    canExtractCurrentVideo ? 'video' : existingAudioTracks.length > 0 ? 'track' : 'file'
  );
  const [selectedExistingTrackId, setSelectedExistingTrackId] = useState<string>(
    existingAudioTracks[0]?.id || ''
  );
  const [localFile, setLocalFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [analysisMethod, setAnalysisMethod] = useState<'vad' | 'ai'>('vad');
  const [sensitivity, setSensitivity] = useState<number>(0.55);
  const [minPauseSec, setMinPauseSec] = useState<number>(0.45);
  const [minCueSec, setMinCueSec] = useState<number>(0.5);
  const [speakerCount, setSpeakerCount] = useState<number>(
    Math.max(2, Math.min(5, characters.length || 3))
  );
  const [mountExtractedAudio, setMountExtractedAudio] = useState<boolean>(true);
  const [aiLang, setAiLang] = useState<'auto' | 'ru' | 'en'>('ru');
  const [rangeStartSec, setRangeStartSec] = useState<number>(0);
  const [rangeEndSec, setRangeEndSec] = useState<number>(180);

  // Decoded cache so user can tweak VAD sliders instantaneously without re-downloading!
  const decodedCacheRef = useRef<{
    key: string;
    buffer: AudioBuffer;
    peaks: number[];
    blob: Blob;
    label: string;
    source: 'online' | 'video-extract';
  } | null>(null);

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [progressRatio, setProgressRatio] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [previewSegments, setPreviewSegments] = useState<DetectedSpeechSegment[]>([]);
  const [previewPeaks, setPreviewPeaks] = useState<number[]>([]);
  const [previewDuration, setPreviewDuration] = useState<number>(0);
  const [previewAudioPayload, setPreviewAudioPayload] = useState<ExtractedAudioPayload | null>(null);

  // --- Online audio search state ---
  const [onlineQuery, setOnlineQuery] = useState<string>(meta.titleEn || meta.titleRu || '');
  const [onlineTracks, setOnlineTracks] = useState<OnlineAudioTrack[]>(initialOnlineTracks);
  const [searchingOnline, setSearchingOnline] = useState<boolean>(false);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [customAudioUrl, setCustomAudioUrl] = useState<string>('');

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

  const loadSelectedSourceBuffer = async (): Promise<{
    buffer: AudioBuffer;
    peaks: number[];
    blob: Blob;
    label: string;
    source: 'online' | 'video-extract';
  }> => {
    const cacheKey =
      sourceKind === 'video'
        ? `video:${videoUrl}`
        : sourceKind === 'file'
          ? `file:${localFile?.name}:${localFile?.size}`
          : `track:${selectedExistingTrackId}`;

    if (decodedCacheRef.current && decodedCacheRef.current.key === cacheKey) {
      return decodedCacheRef.current;
    }

    let rawBlob: Blob;
    let label: string;
    let source: 'online' | 'video-extract' = 'video-extract';

    if (sourceKind === 'video') {
      if (!videoUrl || videoSourceKind === 'youtube') {
        throw new Error('Для извлечения из видео требуется прямой MP4/WebM поток или локальный файл (YouTube iframe не отдаёт сырой аудиопоток браузеру).');
      }
      setBusyLabel('Загрузка аудиопотока из видео...');
      rawBlob = await fetchMediaBlobWithProgress(videoUrl, (ratio, mb) => {
        setProgressRatio(ratio * 0.65);
        setBusyLabel(`Загрузка потока видео: ${mb.toFixed(1)} МБ...`);
      });
      label = `Аудио из видео (${videoLabel || meta.titleRu})`;
      source = 'video-extract';
    } else if (sourceKind === 'file') {
      if (!localFile) {
        throw new Error('Выберите видео- или аудиофайл с диска.');
      }
      rawBlob = localFile;
      label = localFile.name.replace(/\.[^.]+$/, '');
      source = 'video-extract';
      setProgressRatio(0.35);
    } else {
      const tr = existingAudioTracks.find((t) => t.id === selectedExistingTrackId);
      if (!tr) throw new Error('Выберите загруженную аудиодорожку.');
      const stored = await loadAudioBlob(tr.id);
      if (!stored) throw new Error('Аудиоданные выбранной дорожки не найдены в локальном кэше.');
      rawBlob = stored;
      label = tr.speakerName;
      source = 'online';
      setProgressRatio(0.4);
    }

    setBusyLabel('Декодирование аудиодорожки в Web Audio...');
    const buffer = await decodeMediaBlobToAudioBuffer(rawBlob);
    setProgressRatio(0.75);
    const peaks = extractWaveformPeaksFromBuffer(buffer, 140);

    // Compact 16kHz mono WAV for fast IndexedDB storage when extracted from heavy video
    const audioBlob =
      rawBlob.type.startsWith('video/') || rawBlob.size > 20 * 1024 * 1024
        ? await encodeMonoWavSlice(buffer, 0, Math.min(buffer.duration, 30 * 60), 22050)
        : rawBlob;

    const entry = { key: cacheKey, buffer, peaks, blob: audioBlob, label, source };
    decodedCacheRef.current = entry;
    setPreviewPeaks(peaks);
    setPreviewDuration(Number(buffer.duration.toFixed(2)));
    setRangeEndSec((prev) => (prev <= 0 || prev > buffer.duration ? Math.min(Math.ceil(buffer.duration), 180) : prev));
    return entry;
  };

  const handleRunExtraction = async () => {
    setErrorMsg(null);
    setProgressRatio(0.08);
    try {
      const loaded = await loadSelectedSourceBuffer();
      const charNames = characters.map((c) => c.name);

      let segments: DetectedSpeechSegment[] = [];

      if (analysisMethod === 'vad') {
        setBusyLabel('Анализ речевого диапазона (300–3400 Гц) и кластеризация голосов...');
        setProgressRatio(0.85);
        segments = await detectSpeechTimingsVad(loaded.buffer, {
          sensitivity,
          minPauseSec,
          minCueSec,
          maxCueSec: 8.5,
          speakerCount,
          characterNames: charNames,
        });
        if (segments.length === 0) {
          throw new Error('Речевых интервалов не найдено — попробуйте повысить чувствительность анализа.');
        }
      } else {
        const safeStart = Math.max(0, Math.min(loaded.buffer.duration - 1, rangeStartSec));
        const safeEnd = Math.min(loaded.buffer.duration, Math.max(safeStart + 5, Math.min(rangeEndSec, safeStart + 240)));
        setBusyLabel(`Подготовка фрагмента ${formatTimecode(safeStart)}–${formatTimecode(safeEnd)}...`);
        setProgressRatio(0.8);
        const wavSlice = await encodeMonoWavSlice(loaded.buffer, safeStart, safeEnd, 16000);
        const base64Audio = await blobToBase64(wavSlice);

        setBusyLabel('Распознавание реплик, ролей и таймингов...');
        setProgressRatio(0.92);
        const res = await fetch('/api/audio/extract-timings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base64Audio,
            mimeType: 'audio/wav',
            offsetSec: safeStart,
            language: aiLang,
            characterNames: charNames,
          }),
        });
        const data = (await res.json()) as {
          cues?: Array<{ startTime: number; endTime: number; speaker: string; text: string }>;
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.cues) || data.cues.length === 0) {
          throw new Error(data.error || 'Не удалось распознать реплики в этом фрагменте.');
        }

        const speakerIndexMap = new Map<string, number>();
        segments = data.cues.map((c) => {
          const sp = c.speaker || 'Персонаж 1';
          if (!speakerIndexMap.has(sp)) {
            speakerIndexMap.set(sp, speakerIndexMap.size);
          }
          return {
            startTime: c.startTime,
            endTime: c.endTime,
            speaker: sp,
            speakerIndex: speakerIndexMap.get(sp) || 0,
            text: c.text,
            energy: 0.85,
          };
        });
      }

      setPreviewSegments(segments);
      setPreviewAudioPayload({
        audioBlob: loaded.blob,
        audioLabel: loaded.label,
        audioSource: loaded.source,
        durationSec: Number(loaded.buffer.duration.toFixed(2)),
        waveformPeaks: loaded.peaks,
      });
      setProgressRatio(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка извлечения таймингов.');
    } finally {
      setBusyLabel(null);
    }
  };

  const handleApplyPreview = async (mode: 'replace' | 'append') => {
    if (previewSegments.length === 0) return;
    setBusyLabel('Размещение таймингов на дорожках...');
    try {
      await onApplyExtractedCues({
        segments: previewSegments,
        mode,
        audioPayload: mountExtractedAudio && sourceKind !== 'track' && previewAudioPayload
          ? previewAudioPayload
          : undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось применить тайминги.');
    } finally {
      setBusyLabel(null);
    }
  };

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
          sensitivity,
          minPauseSec,
          minCueSec,
          maxCueSec: 8.5,
          speakerCount,
          characterNames: characters.map((c) => c.name),
        });
        if (segments.length === 0) {
          await onMountAudioTrack(audioPayload);
          onNotify(`Дорожка «${track.label}» добавлена на таймлайн, но речевых интервалов не обнаружено.`);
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
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-[760px] max-h-[90vh] bg-[#14171D] border border-[#323948] rounded flex flex-col overflow-hidden text-xs shadow-2xl">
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
            <>
              {/* Source selection */}
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[#9BA4B5] uppercase tracking-wider">
                  1. Источник аудио / видео
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={!canExtractCurrentVideo}
                    onClick={() => setSourceKind('video')}
                    className={`p-2.5 rounded border text-left transition-colors ${
                      sourceKind === 'video'
                        ? 'border-amber-500/70 bg-amber-500/10 text-[#E6EAF2]'
                        : 'border-[#252A35] bg-[#0D0F13] text-[#9BA4B5] hover:border-[#3A4252]'
                    } disabled:opacity-40 disabled:cursor-not-allowed`}
                  >
                    <div className="font-medium text-[#E6EAF2]">Текущее видео</div>
                    <div className="text-[10px] text-[#9BA4B5] truncate mt-0.5">
                      {canExtractCurrentVideo
                        ? videoLabel || 'Онлайн MP4-поток'
                        : 'Нужен прямой MP4 или локальное видео'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSourceKind('file');
                      fileInputRef.current?.click();
                    }}
                    className={`p-2.5 rounded border text-left transition-colors ${
                      sourceKind === 'file'
                        ? 'border-amber-500/70 bg-amber-500/10 text-[#E6EAF2]'
                        : 'border-[#252A35] bg-[#0D0F13] text-[#9BA4B5] hover:border-[#3A4252]'
                    }`}
                  >
                    <div className="font-medium text-[#E6EAF2] flex items-center gap-1">
                      <Upload className="w-3 h-3" /> Файл с диска
                    </div>
                    <div className="text-[10px] text-[#9BA4B5] truncate mt-0.5">
                      {localFile ? localFile.name : 'MP4, WebM, MP3, WAV, OGG'}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={existingAudioTracks.length === 0}
                    onClick={() => setSourceKind('track')}
                    className={`p-2.5 rounded border text-left transition-colors ${
                      sourceKind === 'track'
                        ? 'border-amber-500/70 bg-amber-500/10 text-[#E6EAF2]'
                        : 'border-[#252A35] bg-[#0D0F13] text-[#9BA4B5] hover:border-[#3A4252]'
                    } disabled:opacity-40 disabled:cursor-not-allowed`}
                  >
                    <div className="font-medium text-[#E6EAF2]">Дорожка таймлайна</div>
                    <div className="text-[10px] text-[#9BA4B5] truncate mt-0.5">
                      {existingAudioTracks.length > 0
                        ? `Загружено дорожек: ${existingAudioTracks.length}`
                        : 'Нет аудиодорожек'}
                    </div>
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*,audio/*,.mp4,.webm,.mp3,.wav,.ogg,.m4a,.flac"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setLocalFile(f);
                      setSourceKind('file');
                    }
                    e.target.value = '';
                  }}
                />

                {sourceKind === 'track' && existingAudioTracks.length > 0 && (
                  <select
                    value={selectedExistingTrackId}
                    onChange={(e) => setSelectedExistingTrackId(e.target.value)}
                    className="w-full bg-[#0D0F13] border border-[#323948] rounded px-3 py-1.5 text-[#E6EAF2]"
                  >
                    {existingAudioTracks.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.speakerName} ({formatTimecode(tr.durationSec)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Analysis method */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-medium text-[#9BA4B5] uppercase tracking-wider">
                  2. Способ извлечения таймингов озвучки
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAnalysisMethod('vad')}
                    className={`p-3 rounded border text-left transition-colors ${
                      analysisMethod === 'vad'
                        ? 'border-amber-500/70 bg-amber-500/10'
                        : 'border-[#252A35] bg-[#0D0F13] hover:border-[#3A4252]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[#E6EAF2]">
                      <AudioWaveform className="w-3.5 h-3.5 text-amber-400" />
                      Быстрый анализ по волне (VAD)
                    </div>
                    <p className="text-[11px] text-[#9BA4B5] mt-1">
                      Мгновенно находит речевые интервалы по всей серии (фильтр 300–3400 Гц) и раскладывает голоса по цветным дорожкам персонажей.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAnalysisMethod('ai')}
                    className={`p-3 rounded border text-left transition-colors ${
                      analysisMethod === 'ai'
                        ? 'border-amber-500/70 bg-amber-500/10'
                        : 'border-[#252A35] bg-[#0D0F13] hover:border-[#3A4252]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[#E6EAF2]">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      Распознавание речи + ролей (ИИ)
                    </div>
                    <p className="text-[11px] text-[#9BA4B5] mt-1">
                      Извлекает точный текст диалогов, имена говорящих и тайминги фрагмента (до 4 мин за проход).
                    </p>
                  </button>
                </div>

                {analysisMethod === 'vad' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded bg-[#0D0F13] border border-[#252A35]">
                    <label className="space-y-1">
                      <div className="flex justify-between text-[11px] text-[#9BA4B5]">
                        <span>Чувствительность</span>
                        <span className="font-mono-tabular text-[#E6EAF2]">
                          {Math.round(sensitivity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={0.85}
                        step={0.05}
                        value={sensitivity}
                        onChange={(e) => setSensitivity(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </label>

                    <label className="space-y-1">
                      <div className="flex justify-between text-[11px] text-[#9BA4B5]">
                        <span>Мин. пауза</span>
                        <span className="font-mono-tabular text-[#E6EAF2]">{minPauseSec.toFixed(2)}с</span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={1.2}
                        step={0.05}
                        value={minPauseSec}
                        onChange={(e) => setMinPauseSec(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </label>

                    <label className="space-y-1">
                      <div className="flex justify-between text-[11px] text-[#9BA4B5]">
                        <span>Мин. реплика</span>
                        <span className="font-mono-tabular text-[#E6EAF2]">{minCueSec.toFixed(2)}с</span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={1.4}
                        step={0.05}
                        value={minCueSec}
                        onChange={(e) => setMinCueSec(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </label>

                    <label className="space-y-1">
                      <div className="flex justify-between text-[11px] text-[#9BA4B5]">
                        <span>Голосов (ролей)</span>
                        <span className="font-mono-tabular text-[#E6EAF2]">{speakerCount}</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={6}
                        step={1}
                        value={speakerCount}
                        onChange={(e) => setSpeakerCount(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </label>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded bg-[#0D0F13] border border-[#252A35]">
                    <label className="space-y-1">
                      <span className="text-[11px] text-[#9BA4B5]">Язык распознавания</span>
                      <select
                        value={aiLang}
                        onChange={(e) => setAiLang(e.target.value as 'auto' | 'ru' | 'en')}
                        className="w-full bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2]"
                      >
                        <option value="ru">Русский (приоритет RU)</option>
                        <option value="en">Английский (EN)</option>
                        <option value="auto">Автоопределение</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-[#9BA4B5]">Начало фрагмента (сек)</span>
                      <input
                        type="number"
                        min={0}
                        step={5}
                        value={rangeStartSec}
                        onChange={(e) => setRangeStartSec(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] font-mono-tabular"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-[#9BA4B5]">Конец (макс. +240с)</span>
                      <input
                        type="number"
                        min={rangeStartSec + 5}
                        max={rangeStartSec + 240}
                        step={5}
                        value={rangeEndSec}
                        onChange={(e) =>
                          setRangeEndSec(
                            Math.min(rangeStartSec + 240, Math.max(rangeStartSec + 5, Number(e.target.value) || 60))
                          )
                        }
                        className="w-full bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] font-mono-tabular"
                      />
                    </label>
                  </div>
                )}

                {sourceKind !== 'track' && (
                  <label className="flex items-center gap-2 text-[11px] text-[#C8D0E0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mountExtractedAudio}
                      onChange={(e) => setMountExtractedAudio(e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>Также добавить извлечённую аудиодорожку (с волной) на таймлайн</span>
                  </label>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(busyLabel)}
                    onClick={() => void handleRunExtraction()}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0D0F13] font-semibold rounded transition-colors flex items-center gap-1.5"
                  >
                    <AudioWaveform className="w-3.5 h-3.5" />
                    {previewSegments.length > 0 ? 'Пересчитать тайминги' : 'Извлечь тайминги'}
                  </button>
                </div>
              </div>

              {/* Preview of extracted waveform & speech segments */}
              {previewSegments.length > 0 && (
                <div className="space-y-3 p-3.5 rounded bg-[#0D0F13] border border-[#252A35]">
                  <div className="flex items-center justify-between">
                    <div className="text-[#E6EAF2] font-medium">
                      Найдено реплик: <span className="text-amber-400 font-mono-tabular">{previewSegments.length}</span>
                      <span className="text-[#9BA4B5] ml-2 font-mono-tabular">
                        ({formatTimecode(previewDuration)})
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9BA4B5]">
                      Голосов: {new Set(previewSegments.map((s) => s.speaker)).size}
                    </div>
                  </div>

                  {/* Mini visual waveform + speech timeline bar */}
                  <div className="relative h-14 bg-[#14171D] rounded border border-[#252A35] overflow-hidden px-1">
                    <div className="absolute inset-0 flex items-center gap-px opacity-35 px-1">
                      {previewPeaks.map((p, idx) => (
                        <div
                          key={idx}
                          className="flex-1 bg-[#7C879E] rounded-xs"
                          style={{ height: `${Math.max(8, Math.round(p * 90))}%` }}
                        />
                      ))}
                    </div>
                    <div className="absolute inset-0">
                      {previewSegments.map((seg, idx) => {
                        const leftPct = (seg.startTime / Math.max(1, previewDuration)) * 100;
                        const widthPct = Math.max(
                          0.5,
                          ((seg.endTime - seg.startTime) / Math.max(1, previewDuration)) * 100
                        );
                        const color = STUDIO_TRACK_COLORS[seg.speakerIndex % STUDIO_TRACK_COLORS.length];
                        return (
                          <div
                            key={idx}
                            title={`${seg.speaker}: ${formatTimecode(seg.startTime)}–${formatTimecode(seg.endTime)}`}
                            className="absolute top-2 bottom-2 rounded-xs opacity-85"
                            style={{
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              backgroundColor: color,
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* First few extracted cues */}
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#1E232E] text-[11px]">
                    {previewSegments.slice(0, 12).map((seg, idx) => {
                      const color = STUDIO_TRACK_COLORS[seg.speakerIndex % STUDIO_TRACK_COLORS.length];
                      return (
                        <div key={idx} className="py-1.5 flex items-center gap-2.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <span className="font-mono-tabular text-[#9BA4B5] shrink-0">
                            {formatTimecode(seg.startTime)}–{formatTimecode(seg.endTime)}
                          </span>
                          <span className="font-medium text-[#E6EAF2] shrink-0 max-w-[120px] truncate">
                            {seg.speaker}
                          </span>
                          <span className="text-[#9BA4B5] truncate">{seg.text}</span>
                        </div>
                      );
                    })}
                    {previewSegments.length > 12 && (
                      <div className="py-1.5 text-center text-[#6C7486]">
                        …и ещё {previewSegments.length - 12} реплик
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#252A35]">
                    <button
                      type="button"
                      disabled={Boolean(busyLabel)}
                      onClick={() => void handleApplyPreview('append')}
                      className="px-3.5 py-1.5 bg-[#252A35] hover:bg-[#323948] text-[#E6EAF2] font-medium rounded transition-colors"
                    >
                      Добавить к текущим репликам
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyLabel)}
                      onClick={() => void handleApplyPreview('replace')}
                      className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] font-semibold rounded transition-colors flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Заменить таймлайн озвучки
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'online' && (
            <div className="space-y-4">
              {/* Search bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runOnlineAudioSearch();
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#6C7486] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={onlineQuery}
                    onChange={(e) => setOnlineQuery(e.target.value)}
                    placeholder="Поиск аудиодорожек / озвучек на Archive.org (напр. Cowboy Bebop, Death Note)..."
                    className="w-full bg-[#0D0F13] border border-[#323948] rounded pl-9 pr-3 py-2 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searchingOnline}
                  className="px-4 py-2 bg-[#252A35] hover:bg-[#323948] text-[#E6EAF2] font-medium rounded transition-colors flex items-center gap-1.5"
                >
                  {searchingOnline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  Найти
                </button>
              </form>

              {/* Direct audio URL input */}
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

              {/* Discovered tracks */}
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
                            <span className="uppercase text-amber-400/90">{tr.lang === 'unknown' ? tr.format : tr.lang}</span>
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
                            <AudioWaveform className="w-3 h-3" />
                            + Тайминги
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
