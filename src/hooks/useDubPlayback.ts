import { useCallback, useEffect, useRef } from 'react';
import { DubProject } from '../types/studio';
import { getAudibleTracks, loadAudioBlob } from '../utils/audioDb';

const MAX_CACHED_AUDIO_BUFFERS = 60;

interface UseDubPlaybackParams {
  project: DubProject;
  currentTime: number;
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  playbackRate: number;
  setPlaybackRate: React.Dispatch<React.SetStateAction<number>>;
  originalVolume: number;
  dubVolume: number;
  selectedCueId: string | null;
  setSelectedCueId: React.Dispatch<React.SetStateAction<string | null>>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  postYoutubeCmd: (func: string, args?: unknown[]) => void;
  showOsd: (label: string, detail?: string) => void;
  notify: (message: string) => void;
}

export function useDubPlayback({
  project,
  currentTime,
  setCurrentTime,
  isPlaying,
  setIsPlaying,
  playbackRate,
  setPlaybackRate,
  originalVolume,
  dubVolume,
  selectedCueId,
  setSelectedCueId,
  videoRef,
  postYoutubeCmd,
  showOsd,
  notify,
}: UseDubPlaybackParams) {
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const playbackAudioCtxRef = useRef<AudioContext | null>(null);
  const activeAudioNodesRef = useRef<AudioBufferSourceNode[]>([]);
  const bufferCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const scheduleGenRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(currentTime);
  currentTimeRef.current = currentTime;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;

  const invalidateAudioBuffer = useCallback((blobId: string) => {
    bufferCacheRef.current.delete(blobId);
  }, []);

  const stopScheduledDubAudio = useCallback(() => {
    scheduleGenRef.current += 1;
    for (const node of activeAudioNodesRef.current) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // ignore
      }
    }
    activeAudioNodesRef.current = [];
  }, []);

  const getDecodedBuffer = useCallback(
    async (ctx: AudioContext, blobId: string): Promise<AudioBuffer | null> => {
      const cached = bufferCacheRef.current.get(blobId);
      if (cached) return cached;

      const blob = await loadAudioBlob(blobId);
      if (!blob) return null;
      try {
        const decoded = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0));
        if (bufferCacheRef.current.size >= MAX_CACHED_AUDIO_BUFFERS) {
          const oldestKey = bufferCacheRef.current.keys().next().value;
          if (oldestKey) bufferCacheRef.current.delete(oldestKey);
        }
        bufferCacheRef.current.set(blobId, decoded);
        return decoded;
      } catch {
        return null;
      }
    },
    []
  );

  // Schedule all audible Discord tracks & active cue takes from `fromSec`
  const startScheduledDubAudio = useCallback(
    async (fromSec: number) => {
      stopScheduledDubAudio();
      const myGen = scheduleGenRef.current;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!playbackAudioCtxRef.current || playbackAudioCtxRef.current.state === 'closed') {
        playbackAudioCtxRef.current = new AudioCtx();
        bufferCacheRef.current.clear();
      }
      const ctx = playbackAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (scheduleGenRef.current !== myGen) return;

      const audibleSessionTracks = getAudibleTracks(project.audioTracks);
      const hasSoloChar = project.characters.some((c) => c.solo);
      const charMap = new Map(project.characters.map((c) => [c.id, c]));

      const itemsToPlay: Array<{ blobId: string; startSec: number; volume: number }> = [];

      for (const tr of audibleSessionTracks) {
        itemsToPlay.push({
          blobId: tr.id,
          startSec: tr.startTime + tr.offsetMs / 1000,
          volume: tr.volume * dubVolume,
        });
      }

      for (const cue of project.cues) {
        if (!cue.activeTakeId) continue;
        const ch = charMap.get(cue.characterId);
        if (ch && (hasSoloChar ? !ch.solo : ch.muted)) continue;
        if (cue.endTime < fromSec) continue;
        itemsToPlay.push({
          blobId: cue.activeTakeId,
          startSec: cue.startTime,
          volume: dubVolume,
        });
      }

      if (itemsToPlay.length === 0) return;

      const decodedPairs = await Promise.all(
        itemsToPlay.map(async (item) => ({
          item,
          decoded: await getDecodedBuffer(ctx, item.blobId),
        }))
      );
      if (scheduleGenRef.current !== myGen) return;

      const now = ctx.currentTime;
      for (const { item, decoded } of decodedPairs) {
        if (!decoded) continue;
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.playbackRate.value = playbackRate;
        const gain = ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(2, item.volume));
        src.connect(gain);
        gain.connect(ctx.destination);

        const relStart = item.startSec - fromSec;
        if (relStart >= 0) {
          src.start(now + relStart / playbackRate);
        } else {
          const offsetInClip = Math.abs(relStart);
          if (offsetInClip < decoded.duration) {
            src.start(now, offsetInClip);
          } else {
            continue;
          }
        }
        activeAudioNodesRef.current.push(src);
      }
    },
    [
      project.audioTracks,
      project.cues,
      project.characters,
      dubVolume,
      playbackRate,
      stopScheduledDubAudio,
      getDecodedBuffer,
    ]
  );

  // Clean up AudioContext on unmount
  useEffect(() => {
    return () => {
      stopScheduledDubAudio();
      if (playbackAudioCtxRef.current && playbackAudioCtxRef.current.state !== 'closed') {
        void playbackAudioCtxRef.current.close().catch(() => {});
      }
      bufferCacheRef.current.clear();
    };
  }, [stopScheduledDubAudio]);

  // Sync original video volume (both native HTMLVideoElement & YouTube iframe)
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = originalVolume;
    }
    if (project.videoSourceKind === 'youtube') {
      postYoutubeCmd('setVolume', [Math.round(originalVolume * 100)]);
    }
  }, [originalVolume, project.videoSourceKind, postYoutubeCmd, videoRef]);

  // Sync playback speed across native video & YouTube iframe
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
    if (project.videoSourceKind === 'youtube') {
      postYoutubeCmd('setPlaybackRate', [playbackRate]);
    }
  }, [playbackRate, project.videoSourceKind, postYoutubeCmd, videoRef]);

  const handlePlaybackRateChange = useCallback(
    (nextRate: number) => {
      setPlaybackRate(nextRate);
      showOsd('Скорость', `${nextRate}×`);
    },
    [setPlaybackRate, showOsd]
  );

  const originalVolumeRef = useRef<number>(originalVolume);
  originalVolumeRef.current = originalVolume;
  const playbackRateRef = useRef<number>(playbackRate);
  playbackRateRef.current = playbackRate;
  const startScheduledDubAudioRef = useRef(startScheduledDubAudio);
  startScheduledDubAudioRef.current = startScheduledDubAudio;

  // Re-schedule dub audio smoothly if playbackRate, dubVolume, or tracks/cues change mid-playback
  useEffect(() => {
    if (isPlaying) {
      void startScheduledDubAudio(currentTimeRef.current);
    }
  }, [isPlaying, playbackRate, dubVolume, startScheduledDubAudio]);

  // Playback loop (drives HTMLVideoElement, YouTube iframe & storyboard timer)
  useEffect(() => {
    const isYoutube = project.videoSourceKind === 'youtube' && Boolean(project.videoUrl);
    const isNativeVideo = Boolean(project.videoUrl) && !isYoutube;

    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
      if (isYoutube) {
        postYoutubeCmd('pauseVideo');
      }
      stopScheduledDubAudio();
      return;
    }

    const startFrom = currentTimeRef.current;

    if (isNativeVideo && videoRef.current) {
      videoRef.current.currentTime = startFrom;
      videoRef.current.volume = originalVolumeRef.current;
      videoRef.current.playbackRate = playbackRateRef.current;
      void videoRef.current.play().catch(() => {});
    } else if (isYoutube) {
      postYoutubeCmd('seekTo', [startFrom, true]);
      postYoutubeCmd('setVolume', [Math.round(originalVolumeRef.current * 100)]);
      postYoutubeCmd('setPlaybackRate', [playbackRateRef.current]);
      postYoutubeCmd('playVideo');
    }

    lastFrameMsRef.current = performance.now();
    const tick = (now: number) => {
      if (
        isNativeVideo &&
        videoRef.current &&
        videoRef.current.readyState >= 2 &&
        !videoRef.current.paused
      ) {
        const t = videoRef.current.currentTime;
        if (Math.abs(t - currentTimeRef.current) >= 0.008) {
          currentTimeRef.current = t;
          setCurrentTime(t);
        }
        if (videoRef.current.ended) {
          setIsPlaying(false);
          return;
        }
        lastFrameMsRef.current = now;
      } else {
        const dt = ((now - lastFrameMsRef.current) / 1000) * playbackRateRef.current;
        lastFrameMsRef.current = now;
        setCurrentTime((prev) => {
          const next = prev + dt;
          if (next >= project.durationSec) {
            setIsPlaying(false);
            return project.durationSec;
          }
          return next;
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [
    isPlaying,
    project.videoUrl,
    project.videoSourceKind,
    project.durationSec,
    postYoutubeCmd,
    setCurrentTime,
    setIsPlaying,
    stopScheduledDubAudio,
    videoRef,
  ]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(project.durationSec, timeSec));
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      if (project.videoSourceKind === 'youtube' && project.videoUrl) {
        postYoutubeCmd('seekTo', [clamped, true]);
      } else if (videoRef.current && project.videoUrl) {
        videoRef.current.currentTime = clamped;
      }
      if (isPlayingRef.current) {
        void startScheduledDubAudioRef.current(clamped);
      }
    },
    [
      project.durationSec,
      project.videoUrl,
      project.videoSourceKind,
      postYoutubeCmd,
      setCurrentTime,
      videoRef,
    ]
  );

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && currentTimeRef.current >= project.durationSec - 0.1) {
        currentTimeRef.current = 0;
        setCurrentTime(0);
      }
      return !prev;
    });
  }, [project.durationSec, setCurrentTime, setIsPlaying]);

  const handleStepCue = useCallback(
    (direction: -1 | 1) => {
      if (project.cues.length === 0) return;
      const idx = project.cues.findIndex((c) => c.id === selectedCueId);
      const nextIdx =
        idx === -1
          ? 0
          : Math.max(0, Math.min(project.cues.length - 1, idx + direction));
      const target = project.cues[nextIdx];
      setSelectedCueId(target.id);
      handleSeek(target.startTime);
    },
    [project.cues, selectedCueId, setSelectedCueId, handleSeek]
  );

  const handlePlaySingleTake = useCallback(
    async (takeId: string) => {
      const blob = await loadAudioBlob(takeId);
      if (!blob) {
        notify('Аудиофайл дубля не найден в локальном хранилище.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const cleanup = () => URL.revokeObjectURL(url);
      const audio = new Audio(url);
      audio.volume = Math.min(1, dubVolume);
      audio.onended = cleanup;
      audio.onerror = cleanup;
      void audio.play().catch(cleanup);
    },
    [dubVolume, notify]
  );

  return {
    handleSeek,
    handleTogglePlay,
    handleStepCue,
    handlePlaybackRateChange,
    handlePlaySingleTake,
    invalidateAudioBuffer,
  };
}
