import { useCallback, useEffect, useRef } from 'react';
import {
  CatalogCharacter,
  CatalogItem,
  Character,
  CueLine,
  DubProject,
  OnlineAudioTrack,
  OnlineVideoSource,
  STUDIO_TRACK_COLORS,
  SessionAudioTrack,
} from '../types/studio';
import { buildCuesFromParsedSubtitles, parseSubtitleFile } from '../utils/subtitles';
import { autoClassifyCharactersGender, smartAutoBalanceCast } from '../utils/workload';
import { decodeAudioBlobMeta, saveAudioBlob } from '../utils/audioDb';
import {
  DetectedSpeechSegment,
  decodeMediaBlobToAudioBuffer,
  detectSpeechTimingsVad,
  encodeMonoWavSlice,
  extractWaveformPeaksFromBuffer,
  fetchMediaBlobWithProgress,
} from '../utils/speechExtractor';
import { parseCustomVideoUrl } from '../utils/projectStorage';
import { mapCatalogCharacters, useStartupHydration } from './useStartupHydration';
import type { ExtractedAudioPayload } from '../components/AudioTimingsModal';

export interface OnlineEpisodeApplyPayload {
  item: CatalogItem;
  season: number;
  episode: number;
  episodeTitle: string;
  characters: CatalogCharacter[];
  primarySubText?: string;
  primaryLang?: 'ru' | 'en';
  secondarySubText?: string;
  secondaryLang?: 'ru' | 'en';
  selectedVideo?: OnlineVideoSource | null;
  onlineVideos: OnlineVideoSource[];
  selectedAudioTrack?: OnlineAudioTrack | null;
  onlineAudioTracks: OnlineAudioTrack[];
  autoExtractFromAudio?: boolean;
  customVideoUrl?: string;
}

interface UseProjectMediaParams {
  initialProject: DubProject;
  wasSaved: boolean;
  latestProjectRef: React.RefObject<DubProject>;
  setProject: React.Dispatch<React.SetStateAction<DubProject>>;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedCueId: React.Dispatch<React.SetStateAction<string | null>>;
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>;
  handleSeek: (timeSec: number) => void;
  onSwitchToEditor: () => void;
  notify: (message: string) => void;
}

export function useProjectMedia({
  initialProject,
  wasSaved,
  latestProjectRef,
  setProject,
  setIsPlaying,
  setSelectedCueId,
  setCurrentTime,
  handleSeek,
  onSwitchToEditor,
  notify,
}: UseProjectMediaParams) {
  const localVideoObjectUrlRef = useRef<string | null>(null);

  const revokeLocalVideoUrl = useCallback(() => {
    if (localVideoObjectUrlRef.current) {
      URL.revokeObjectURL(localVideoObjectUrlRef.current);
      localVideoObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => revokeLocalVideoUrl, [revokeLocalVideoUrl]);

  useStartupHydration({
    initialProject,
    wasSaved,
    setProject,
    setSelectedCueId,
    setCurrentTime,
    notify,
  });

  const handleImportAudioTracks = useCallback(
    async (files: FileList) => {
      const baseTrackCount = latestProjectRef.current.audioTracks.length;
      const imported: SessionAudioTrack[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const trackId = `import-${Date.now()}-${i}`;
        await saveAudioBlob(trackId, file);

        let durationSec = 10;
        let peaks: number[] = [];
        try {
          const meta = await decodeAudioBlobMeta(file, 90);
          durationSec = meta.durationSec;
          peaks = meta.peaks;
        } catch {
          peaks = Array.from({ length: 60 }, () => 0.3);
        }

        const cleanSpeaker = file.name.replace(/\.[^.]+$/, '').replace(/^\d+[-_]/, '');
        imported.push({
          id: trackId,
          source: 'import',
          speakerName: cleanSpeaker || `Участник ${i + 1}`,
          actorId: null,
          startTime: 0,
          offsetMs: 0,
          volume: 1.0,
          muted: false,
          solo: false,
          color: STUDIO_TRACK_COLORS[(baseTrackCount + i) % STUDIO_TRACK_COLORS.length],
          durationSec,
          waveformPeaks: peaks,
          createdAt: Date.now(),
        });
      }

      if (imported.length > 0) {
        setProject((prev) => ({
          ...prev,
          durationSec: Math.max(
            prev.durationSec,
            ...imported.map((t) => Math.ceil(t.startTime + t.durationSec + 2))
          ),
          audioTracks: [...prev.audioTracks, ...imported],
        }));
        notify(`Импортировано раздельных аудиодорожек: ${imported.length}.`);
      }
    },
    [latestProjectRef, setProject, notify]
  );

  const handleSelectOnlineVideo = useCallback(
    (source: OnlineVideoSource) => {
      revokeLocalVideoUrl();
      setIsPlaying(false);
      setProject((prev) => ({
        ...prev,
        videoUrl: source.url,
        videoSourceKind: source.kind,
        videoLabel: source.label,
        durationSec: source.durationSec
          ? Math.max(prev.durationSec, Math.ceil(source.durationSec))
          : prev.durationSec,
      }));
      notify(`Переключён онлайн-поток: ${source.label}`);
    },
    [revokeLocalVideoUrl, setIsPlaying, setProject, notify]
  );

  const handleVideoPlaybackError = useCallback(() => {
    const cur = latestProjectRef.current;
    const list = cur.onlineVideos || [];
    const currentIdx = list.findIndex((v) => v.url === cur.videoUrl);
    const nextFallback =
      currentIdx >= 0 && currentIdx + 1 < list.length
        ? list[currentIdx + 1]
        : list.find((v) => v.url !== cur.videoUrl);

    if (nextFallback) {
      setIsPlaying(false);
      setProject((prev) => ({
        ...prev,
        videoUrl: nextFallback.url,
        videoSourceKind: nextFallback.kind,
        videoLabel: nextFallback.label,
      }));
      notify(`Основной поток не ответил — переключено на резервный: ${nextFallback.source}`);
    } else if (cur.videoUrl && cur.videoSourceKind !== 'local') {
      setIsPlaying(false);
      setProject((prev) => ({
        ...prev,
        videoUrl: null,
        videoSourceKind: null,
        videoLabel: undefined,
      }));
      notify('Онлайн-видеопоток недоступен — выберите другой источник или вставьте URL.');
    }
  }, [latestProjectRef, setIsPlaying, setProject, notify]);

  const handleUploadVideoFile = useCallback(
    (file: File) => {
      revokeLocalVideoUrl();
      const objectUrl = URL.createObjectURL(file);
      localVideoObjectUrlRef.current = objectUrl;
      setProject((prev) => ({
        ...prev,
        videoUrl: objectUrl,
        videoSourceKind: 'local',
        videoLabel: file.name,
      }));
      const probe = document.createElement('video');
      probe.src = objectUrl;
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 1) {
          setProject((prev) => ({ ...prev, durationSec: Math.ceil(probe.duration) }));
        }
      };
      notify(`Загружено локальное видео: ${file.name}`);
    },
    [revokeLocalVideoUrl, setProject, notify]
  );

  const handleImportSubtitleFile = useCallback(
    async (file: File) => {
      const raw = await file.text();
      const parsed = parseSubtitleFile(raw);
      if (parsed.length === 0) {
        notify('Не удалось распознать реплики в файле субтитров.');
        return;
      }
      const cur = latestProjectRef.current;
      const built = buildCuesFromParsedSubtitles(parsed, cur.characters);
      const classified = autoClassifyCharactersGender(built.characters, built.cues);
      const balancedChars =
        cur.actors.length > 0
          ? smartAutoBalanceCast(built.cues, classified.characters, cur.actors).characters
          : classified.characters;
      setProject((prev) => ({
        ...prev,
        characters: balancedChars,
        cues: built.cues,
        durationSec: Math.max(prev.durationSec, built.durationSec),
        meta: { ...prev.meta, sourceLabel: `Локальный файл: ${file.name}` },
      }));
      if (built.cues[0]) {
        setSelectedCueId(built.cues[0].id);
        handleSeek(built.cues[0].startTime);
      }
      notify(
        `Импортировано реплик: ${built.cues.length} (${file.name}) · роли М: ${classified.maleCount}, Ж: ${classified.femaleCount}.`
      );
    },
    [latestProjectRef, setProject, setSelectedCueId, handleSeek, notify]
  );

  const handleMountExtractedAudioTrack = useCallback(
    async (payload: ExtractedAudioPayload) => {
      if (!payload.audioBlob) return;
      const trackId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await saveAudioBlob(trackId, payload.audioBlob);

      setProject((prev) => {
        const nextTrack: SessionAudioTrack = {
          id: trackId,
          source: payload.audioSource,
          speakerName: payload.audioLabel,
          actorId: null,
          startTime: 0,
          offsetMs: 0,
          volume: 0.9,
          muted: false,
          solo: false,
          color: STUDIO_TRACK_COLORS[(prev.audioTracks.length + 2) % STUDIO_TRACK_COLORS.length],
          durationSec: payload.durationSec,
          waveformPeaks: payload.waveformPeaks,
          createdAt: Date.now(),
        };
        return {
          ...prev,
          durationSec: Math.max(prev.durationSec, Math.ceil(payload.durationSec + 2)),
          audioTracks: [...prev.audioTracks, nextTrack],
        };
      });

      notify(`Аудиодорожка «${payload.audioLabel}» добавлена на таймлайн.`);
    },
    [setProject, notify]
  );

  const handleApplyExtractedCues = useCallback(
    async ({
      segments,
      mode,
      audioPayload,
    }: {
      segments: DetectedSpeechSegment[];
      mode: 'replace' | 'append';
      audioPayload?: ExtractedAudioPayload;
    }) => {
      let mountedTrack: SessionAudioTrack | null = null;
      if (audioPayload?.audioBlob) {
        const trackId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await saveAudioBlob(trackId, audioPayload.audioBlob);
        mountedTrack = {
          id: trackId,
          source: audioPayload.audioSource,
          speakerName: audioPayload.audioLabel,
          actorId: null,
          startTime: 0,
          offsetMs: 0,
          volume: 0.9,
          muted: false,
          solo: false,
          color: STUDIO_TRACK_COLORS[Math.floor(Math.random() * STUDIO_TRACK_COLORS.length)],
          durationSec: audioPayload.durationSec,
          waveformPeaks: audioPayload.waveformPeaks,
          createdAt: Date.now(),
        };
      }

      const now = Date.now();
      const firstCreatedCue = segments[0]
        ? { id: `cue-ext-${now}-0`, startTime: segments[0].startTime }
        : null;

      setProject((prev) => {
        // Clone character objects so gender patching never mutates previous state
        const updatedChars: Character[] = prev.characters.map((c) => ({ ...c }));
        const findOrCreateChar = (
          speakerName: string,
          gender?: 'male' | 'female' | 'neutral'
        ): string => {
          const clean = speakerName.trim() || 'Голос 1';
          const existing = updatedChars.find(
            (c) =>
              c.name.toLowerCase() === clean.toLowerCase() ||
              (c.aliases || []).some((a) => a.toLowerCase() === clean.toLowerCase())
          );
          if (existing) {
            if (!existing.gender && gender && gender !== 'neutral') {
              existing.gender = gender;
            }
            return existing.id;
          }

          const newId = `char-ext-${now}-${updatedChars.length}`;
          updatedChars.push({
            id: newId,
            name: clean,
            role: updatedChars.length < 3 ? 'Main' : 'Supporting',
            gender: gender && gender !== 'neutral' ? gender : undefined,
            color: STUDIO_TRACK_COLORS[updatedChars.length % STUDIO_TRACK_COLORS.length],
            actorId: null,
            muted: false,
            solo: false,
          });
          return newId;
        };

        const newCues: CueLine[] = segments.map((seg, idx) => ({
          id: `cue-ext-${now}-${idx}`,
          characterId: findOrCreateChar(seg.speaker, seg.gender),
          startTime: seg.startTime,
          endTime: seg.endTime,
          text: seg.text,
          status: 'pending',
          takes: [],
        }));

        const combinedCues =
          mode === 'replace'
            ? newCues
            : [...prev.cues, ...newCues].sort((a, b) => a.startTime - b.startTime);

        const classifiedChars = autoClassifyCharactersGender(updatedChars, combinedCues).characters;
        const balancedChars =
          prev.actors.length > 0
            ? smartAutoBalanceCast(combinedCues, classifiedChars, prev.actors).characters
            : classifiedChars;

        const maxEnd = Math.max(
          prev.durationSec,
          mountedTrack ? Math.ceil(mountedTrack.durationSec + 2) : 0,
          ...combinedCues.map((c) => Math.ceil(c.endTime + 3))
        );

        return {
          ...prev,
          characters: balancedChars,
          cues: combinedCues,
          audioTracks: mountedTrack ? [...prev.audioTracks, mountedTrack] : prev.audioTracks,
          durationSec: maxEnd,
        };
      });

      if (firstCreatedCue) {
        setSelectedCueId(firstCreatedCue.id);
        setCurrentTime(firstCreatedCue.startTime);
      }

      notify(
        `На таймлайн расставлено таймингов: ${segments.length}${
          mountedTrack ? ' + добавлена аудиодорожка' : ''
        }.`
      );
    },
    [setProject, setSelectedCueId, setCurrentTime, notify]
  );

  const handleApplyOnlineEpisode = useCallback(
    (payload: OnlineEpisodeApplyPayload) => {
      const primaryParsed = payload.primarySubText ? parseSubtitleFile(payload.primarySubText) : [];
      if (!payload.autoExtractFromAudio && primaryParsed.length === 0) {
        notify(
          'Не удалось распознать тайминги субтитров — выберите другую дорожку или извлеките тайминги из видео.'
        );
        return;
      }
      const secondaryParsed = payload.secondarySubText
        ? parseSubtitleFile(payload.secondarySubText)
        : undefined;

      const cur = latestProjectRef.current;
      const nextChars = mapCatalogCharacters(payload.characters, 12);
      const built =
        primaryParsed.length > 0
          ? buildCuesFromParsedSubtitles(primaryParsed, nextChars, secondaryParsed)
          : {
              characters: nextChars.length > 0 ? nextChars : cur.characters,
              cues: [],
              durationSec: 120,
            };

      const classified = autoClassifyCharactersGender(built.characters, built.cues);
      const finalChars =
        cur.actors.length > 0
          ? smartAutoBalanceCast(built.cues, classified.characters, cur.actors).characters
          : classified.characters;

      let nextVideoUrl: string | null = null;
      let nextVideoKind: 'hls' | 'mp4' | 'youtube' | 'local' | null = null;
      let nextVideoLabel: string | undefined;
      let videoDuration = 0;

      if (payload.customVideoUrl?.trim()) {
        const parsed = parseCustomVideoUrl(payload.customVideoUrl);
        nextVideoUrl = parsed.url;
        nextVideoKind = parsed.kind;
        nextVideoLabel = parsed.label;
      } else if (payload.selectedVideo) {
        nextVideoUrl = payload.selectedVideo.url;
        nextVideoKind = payload.selectedVideo.kind;
        nextVideoLabel = payload.selectedVideo.label;
        videoDuration = payload.selectedVideo.durationSec || 0;
      } else if (payload.onlineVideos.length > 0) {
        const first = payload.onlineVideos[0];
        nextVideoUrl = first.url;
        nextVideoKind = first.kind;
        nextVideoLabel = first.label;
        videoDuration = first.durationSec || 0;
      }

      revokeLocalVideoUrl();
      setIsPlaying(false);
      setProject((prev) => ({
        ...prev,
        meta: {
          titleRu: payload.item.titleRu || payload.item.titleEn,
          titleEn: payload.item.titleEn,
          malId: payload.item.malId,
          imdbId: payload.item.imdbId,
          season: payload.season,
          episode: payload.episode,
          episodeTitle: payload.episodeTitle,
          poster: payload.item.poster,
          sourceLabel: nextVideoUrl
            ? `Онлайн: ${payload.selectedVideo?.source || payload.onlineVideos[0]?.source || 'URL'}${primaryParsed.length > 0 ? ' + OpenSubtitles' : ' (Аудио/VAD)'}`
            : 'Онлайн: AniLibria / Shikimori / OpenSubtitles',
          activeSubLang: payload.primaryLang || 'ru',
          secondarySubLang: payload.secondaryLang,
        },
        videoUrl: nextVideoUrl,
        videoSourceKind: nextVideoKind,
        videoLabel: nextVideoLabel,
        onlineVideos: payload.onlineVideos,
        onlineAudioTracks: payload.onlineAudioTracks,
        characters: finalChars,
        cues: built.cues.length > 0 ? built.cues : prev.cues,
        durationSec: Math.max(built.durationSec, videoDuration ? Math.ceil(videoDuration) : 0),
      }));

      if (built.cues[0]) {
        setSelectedCueId(built.cues[0].id);
        setCurrentTime(built.cues[0].startTime);
      }
      onSwitchToEditor();

      const audioToPull =
        payload.selectedAudioTrack ||
        (payload.autoExtractFromAudio &&
        nextVideoUrl &&
        (nextVideoKind === 'mp4' || nextVideoKind === 'hls')
          ? {
              id: `vid-auto-${Date.now()}`,
              url: nextVideoUrl,
              label: `Аудио из видео (${nextVideoLabel || payload.item.titleRu || payload.item.titleEn})`,
              source: 'Извлечение из онлайн-видео',
              lang: 'unknown' as const,
              format: nextVideoKind === 'hls' ? 'HLS' : 'MP4',
              kind: 'video-audio' as const,
            }
          : null);

      if (audioToPull) {
        notify(
          payload.autoExtractFromAudio
            ? `Загрузка онлайн-аудио и извлечение таймингов озвучки: «${audioToPull.label}»...`
            : `Загрузка онлайн-аудиодорожки на таймлайн: «${audioToPull.label}»...`
        );
        void (async () => {
          try {
            const blob = await fetchMediaBlobWithProgress(audioToPull.url);
            const buffer = await decodeMediaBlobToAudioBuffer(blob);
            const peaks = extractWaveformPeaksFromBuffer(buffer, 140);
            const storableBlob =
              audioToPull.kind === 'video-audio' || blob.size > 20 * 1024 * 1024
                ? await encodeMonoWavSlice(buffer, 0, Math.min(buffer.duration, 30 * 60), 22050)
                : blob;
            const audioPayload: ExtractedAudioPayload = {
              audioBlob: storableBlob,
              audioLabel: audioToPull.label,
              audioSource: audioToPull.kind === 'video-audio' ? 'video-extract' : 'online',
              durationSec: Number(buffer.duration.toFixed(2)),
              waveformPeaks: peaks,
            };

            if (payload.autoExtractFromAudio) {
              const segments = await detectSpeechTimingsVad(buffer, {
                sensitivity: 0.55,
                minPauseSec: 0.45,
                minCueSec: 0.5,
                maxCueSec: 8.5,
                speakerCount: Math.max(2, Math.min(5, built.characters.length || 3)),
                characterNames: built.characters.map((c) => c.name),
              });
              if (segments.length > 0) {
                await handleApplyExtractedCues({ segments, mode: 'replace', audioPayload });
              } else {
                await handleMountExtractedAudioTrack(audioPayload);
              }
            } else {
              await handleMountExtractedAudioTrack(audioPayload);
            }
          } catch {
            notify(
              'Онлайн-аудиодорожку не удалось декодировать автоматически — откройте «Онлайн-аудио» на таймлайне для выбора другого потока.'
            );
          }
        })();
      } else {
        notify(
          `Загружен эпизод «${payload.item.titleRu || payload.item.titleEn}» (${built.cues.length} реплик, ${(payload.primaryLang || 'ru').toUpperCase()}${
            payload.secondaryLang ? '+' + payload.secondaryLang.toUpperCase() : ''
          }${nextVideoUrl ? ', онлайн-видео подключено' : ''}).`
        );
      }
    },
    [
      latestProjectRef,
      revokeLocalVideoUrl,
      setIsPlaying,
      setProject,
      setSelectedCueId,
      setCurrentTime,
      onSwitchToEditor,
      handleApplyExtractedCues,
      handleMountExtractedAudioTrack,
      notify,
    ]
  );

  return {
    revokeLocalVideoUrl,
    handleImportAudioTracks,
    handleSelectOnlineVideo,
    handleVideoPlaybackError,
    handleUploadVideoFile,
    handleImportSubtitleFile,
    handleMountExtractedAudioTrack,
    handleApplyExtractedCues,
    handleApplyOnlineEpisode,
  };
}
