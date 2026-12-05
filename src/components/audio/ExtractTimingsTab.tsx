import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { Character, EpisodeMeta, SessionAudioTrack } from '../../types/studio';
import {
  DetectedSpeechSegment,
  blobToBase64,
  decodeMediaBlobToAudioBuffer,
  detectSpeechTimingsVad,
  encodeMonoWavSlice,
  extractWaveformPeaksFromBuffer,
  fetchMediaBlobWithProgress,
} from '../../utils/speechExtractor';
import { loadAudioBlob } from '../../utils/audioDb';
import { formatTimecode } from '../../utils/subtitles';
import type { ExtractedAudioPayload } from '../AudioTimingsModal';
import { ExtractionMethodPanel } from './ExtractionMethodPanel';
import { ExtractedTimingsPreview } from './ExtractedTimingsPreview';

export interface VadSettings {
  sensitivity: number;
  minPauseSec: number;
  minCueSec: number;
  speakerCount: number;
}

interface ExtractTimingsTabProps {
  meta: EpisodeMeta;
  videoUrl: string | null;
  videoSourceKind?: 'hls' | 'mp4' | 'youtube' | 'local' | null;
  videoLabel?: string;
  characters: Character[];
  existingAudioTracks: SessionAudioTrack[];
  vadSettings: VadSettings;
  onChangeVadSettings: React.Dispatch<React.SetStateAction<VadSettings>>;
  busyLabel: string | null;
  setBusyLabel: (label: string | null) => void;
  setProgressRatio: (ratio: number) => void;
  setErrorMsg: (msg: string | null) => void;
  onApplyExtractedCues: (params: {
    segments: DetectedSpeechSegment[];
    mode: 'replace' | 'append';
    audioPayload?: ExtractedAudioPayload;
  }) => Promise<void>;
  onClose: () => void;
}

export const ExtractTimingsTab: React.FC<ExtractTimingsTabProps> = ({
  meta,
  videoUrl,
  videoSourceKind,
  videoLabel,
  characters,
  existingAudioTracks,
  vadSettings,
  onChangeVadSettings,
  busyLabel,
  setBusyLabel,
  setProgressRatio,
  setErrorMsg,
  onApplyExtractedCues,
  onClose,
}) => {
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
  const [mountExtractedAudio, setMountExtractedAudio] = useState<boolean>(true);
  const [aiLang, setAiLang] = useState<'auto' | 'ru' | 'en'>('ru');
  const [rangeStartSec, setRangeStartSec] = useState<number>(0);
  const [rangeEndSec, setRangeEndSec] = useState<number>(180);

  // Decoded cache so user can tweak VAD sliders instantaneously without re-downloading
  const decodedCacheRef = useRef<{
    key: string;
    buffer: AudioBuffer;
    peaks: number[];
    blob: Blob;
    label: string;
    source: 'online' | 'video-extract';
  } | null>(null);

  const [previewSegments, setPreviewSegments] = useState<DetectedSpeechSegment[]>([]);
  const [previewPeaks, setPreviewPeaks] = useState<number[]>([]);
  const [previewDuration, setPreviewDuration] = useState<number>(0);
  const [previewAudioPayload, setPreviewAudioPayload] = useState<ExtractedAudioPayload | null>(
    null
  );

  const loadSelectedSourceBuffer = async () => {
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
        throw new Error(
          'Для извлечения из видео требуется прямой MP4/WebM поток или локальный файл (YouTube iframe не отдаёт сырой аудиопоток браузеру).'
        );
      }
      setBusyLabel('Загрузка аудиопотока из видео...');
      rawBlob = await fetchMediaBlobWithProgress(videoUrl, (ratio, mb) => {
        setProgressRatio(ratio * 0.65);
        setBusyLabel(`Загрузка потока видео: ${mb.toFixed(1)} МБ...`);
      });
      label = `Аудио из видео (${videoLabel || meta.titleRu})`;
      source = 'video-extract';
    } else if (sourceKind === 'file') {
      if (!localFile) throw new Error('Выберите видео- или аудиофайл с диска.');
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

    const audioBlob =
      rawBlob.type.startsWith('video/') || rawBlob.size > 20 * 1024 * 1024
        ? await encodeMonoWavSlice(buffer, 0, Math.min(buffer.duration, 30 * 60), 22050)
        : rawBlob;

    const entry = { key: cacheKey, buffer, peaks, blob: audioBlob, label, source };
    decodedCacheRef.current = entry;
    setPreviewPeaks(peaks);
    setPreviewDuration(Number(buffer.duration.toFixed(2)));
    setRangeEndSec((prev) =>
      prev <= 0 || prev > buffer.duration ? Math.min(Math.ceil(buffer.duration), 180) : prev
    );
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
          sensitivity: vadSettings.sensitivity,
          minPauseSec: vadSettings.minPauseSec,
          minCueSec: vadSettings.minCueSec,
          maxCueSec: 8.5,
          speakerCount: vadSettings.speakerCount,
          characterNames: charNames,
        });
        if (segments.length === 0) {
          throw new Error(
            'Речевых интервалов не найдено — попробуйте повысить чувствительность анализа.'
          );
        }
      } else {
        const safeStart = Math.max(0, Math.min(loaded.buffer.duration - 1, rangeStartSec));
        const safeEnd = Math.min(
          loaded.buffer.duration,
          Math.max(safeStart + 5, Math.min(rangeEndSec, safeStart + 240))
        );
        setBusyLabel(
          `Подготовка фрагмента ${formatTimecode(safeStart)}–${formatTimecode(safeEnd)}...`
        );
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
          cues?: Array<{
            startTime: number;
            endTime: number;
            speaker: string;
            text: string;
            gender?: 'male' | 'female' | 'neutral';
          }>;
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.cues) || data.cues.length === 0) {
          throw new Error(data.error || 'Не удалось распознать реплики в этом фрагменте.');
        }

        const speakerIndexMap = new Map<string, number>();
        segments = data.cues.map((c) => {
          const sp = c.speaker || 'Персонаж 1';
          if (!speakerIndexMap.has(sp)) speakerIndexMap.set(sp, speakerIndexMap.size);
          return {
            startTime: c.startTime,
            endTime: c.endTime,
            speaker: sp,
            speakerIndex: speakerIndexMap.get(sp) || 0,
            text: c.text,
            energy: 0.85,
            gender: c.gender,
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
        audioPayload:
          mountExtractedAudio && sourceKind !== 'track' && previewAudioPayload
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

  return (
    <>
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

      <ExtractionMethodPanel
        analysisMethod={analysisMethod}
        onChangeAnalysisMethod={setAnalysisMethod}
        vadSettings={vadSettings}
        onChangeVadSettings={onChangeVadSettings}
        aiLang={aiLang}
        onChangeAiLang={setAiLang}
        rangeStartSec={rangeStartSec}
        onChangeRangeStartSec={setRangeStartSec}
        rangeEndSec={rangeEndSec}
        onChangeRangeEndSec={setRangeEndSec}
        showMountCheckbox={sourceKind !== 'track'}
        mountExtractedAudio={mountExtractedAudio}
        onChangeMountExtractedAudio={setMountExtractedAudio}
        busy={Boolean(busyLabel)}
        hasPreview={previewSegments.length > 0}
        onRunExtraction={() => void handleRunExtraction()}
      />

      <ExtractedTimingsPreview
        segments={previewSegments}
        peaks={previewPeaks}
        durationSec={previewDuration}
        busy={Boolean(busyLabel)}
        onApply={(mode) => void handleApplyPreview(mode)}
      />
    </>
  );
};
