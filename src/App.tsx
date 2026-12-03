import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CatalogCharacter,
  CatalogItem,
  Character,
  CueLine,
  DiscordStatus,
  DubProject,
  OnlineAudioTrack,
  OnlineSubtitleTrack,
  OnlineVideoSource,
  RecordedDiscordSession,
  STUDIO_TRACK_COLORS,
  SessionAudioTrack,
  createInitialFallbackProject,
} from './types/studio';
import {
  buildCuesFromParsedSubtitles,
  parseSubtitleFile,
} from './utils/subtitles';
import { computeActorWorkloads } from './utils/workload';
import {
  decodeAudioBlobMeta,
  deleteAudioBlob,
  getAudibleTracks,
  loadAudioBlob,
  saveAudioBlob,
} from './utils/audioDb';
import {
  DetectedSpeechSegment,
  decodeMediaBlobToAudioBuffer,
  detectSpeechTimingsVad,
  encodeMonoWavSlice,
  extractWaveformPeaksFromBuffer,
  fetchMediaBlobWithProgress,
} from './utils/speechExtractor';
import {
  EditorLayoutPreset,
  PLAYBACK_RATES,
  PlayerOsdState,
  VideoMonitor,
} from './components/VideoMonitor';
import { SubtitleStyler } from './components/SubtitleStyler';
import { CueScriptPanel } from './components/CueScriptPanel';
import { MultiTrackTimeline } from './components/MultiTrackTimeline';
import { CastingWorkloadView } from './components/CastingWorkloadView';
import { CueInspectorPanel } from './components/CueInspectorPanel';
import { DiscordVoiceRoom } from './components/DiscordVoiceRoom';
import { OnlineCatalogView } from './components/OnlineCatalogView';
import { ExportStudioModal } from './components/ExportStudioModal';
import { AudioTimingsModal, ExtractedAudioPayload } from './components/AudioTimingsModal';

const STORAGE_KEY = 'dubdesk_studio_project_v1';
const LAYOUT_STORAGE_KEY = 'dubdesk_editor_layout_v1';

type WorkspaceTab = 'editor' | 'casting' | 'discord' | 'catalog';
type InspectorTab = 'style' | 'roles' | 'cue';

function loadSavedEditorLayout(): EditorLayoutPreset {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (raw === 'watch' || raw === 'balanced' || raw === 'montage') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'montage';
}

function parseCustomVideoUrl(raw: string): {
  url: string;
  kind: 'hls' | 'mp4' | 'youtube';
  label: string;
} {
  const trimmed = raw.trim();
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
  );
  if (ytMatch) {
    return {
      url: `https://www.youtube.com/embed/${ytMatch[1]}?enablejsapi=1&rel=0&modestbranding=1&playsinline=1`,
      kind: 'youtube',
      label: 'YouTube URL',
    };
  }
  if (/\.m3u8(\?|$)/i.test(trimmed)) {
    return {
      url: trimmed,
      kind: 'hls',
      label: 'HLS поток (.m3u8)',
    };
  }
  return {
    url: trimmed,
    kind: 'mp4',
    label: 'Онлайн-поток URL',
  };
}

function loadSavedProject(): { project: DubProject; wasSaved: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DubProject;
      if (parsed && Array.isArray(parsed.cues) && Array.isArray(parsed.characters)) {
        const isBlob = Boolean(parsed.videoUrl?.startsWith('blob:'));
        const inferredKind = parsed.videoUrl
          ? /\.m3u8(\?|$)/i.test(parsed.videoUrl)
            ? 'hls'
            : 'mp4'
          : null;
        return {
          project: {
            ...parsed,
            videoUrl: isBlob ? null : parsed.videoUrl,
            videoSourceKind: isBlob ? null : parsed.videoSourceKind ?? inferredKind,
          },
          wasSaved: true,
        };
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return { project: createInitialFallbackProject(), wasSaved: false };
}

export default function App() {
  const initialRef = useRef(loadSavedProject());
  const [project, setProject] = useState<DubProject>(initialRef.current.project);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [editorLayout, setEditorLayout] = useState<EditorLayoutPreset>(loadSavedEditorLayout);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('style');
  const [selectedCueId, setSelectedCueId] = useState<string | null>(
    initialRef.current.project.cues[0]?.id || null
  );

  // Playback state
  const [currentTime, setCurrentTime] = useState<number>(
    initialRef.current.project.cues[0]?.startTime || 0
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [originalVolume, setOriginalVolume] = useState<number>(0.65);
  const [dubVolume, setDubVolume] = useState<number>(1.0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [osdFeedback, setOsdFeedback] = useState<PlayerOsdState | null>(null);

  // Modals & notifications
  const [showExportModal, setShowExportModal] = useState(false);
  const [showVideoUrlModal, setShowVideoUrlModal] = useState(false);
  const [audioTimingsModalTab, setAudioTimingsModalTab] = useState<'extract' | 'online' | null>(null);
  const [videoUrlDraft, setVideoUrlDraft] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  // Local Mic recording state
  const [isMicRecording, setIsMicRecording] = useState(false);
  const [preRollCount, setPreRollCount] = useState<number | null>(null);
  const [micLevel, setMicLevel] = useState(0);

  // Discord live state
  const [discordStatus, setDiscordStatus] = useState<DiscordStatus | null>(null);

  // Refs for media & audio playback
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const fullscreenContainerRef = useRef<HTMLDivElement | null>(null);
  const lastOriginalVolRef = useRef<number>(0.65);
  const lastDubVolRef = useRef<number>(1.0);
  const osdTimerRef = useRef<number | null>(null);
  const osdSeqRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const playbackAudioCtxRef = useRef<AudioContext | null>(null);
  const activeAudioNodesRef = useRef<AudioBufferSourceNode[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRafRef = useRef<number | null>(null);
  const micRecordCueIdRef = useRef<string | null>(null);
  const micRecordStartMsRef = useRef<number>(0);
  const preRollTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showOsd = useCallback((label: string, detail?: string) => {
    osdSeqRef.current += 1;
    setOsdFeedback({ id: osdSeqRef.current, label, detail });
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => setOsdFeedback(null), 1150);
  }, []);

  const handleEditorLayoutChange = useCallback(
    (layout: EditorLayoutPreset, withOsd = false) => {
      setEditorLayout(layout);
      try {
        localStorage.setItem(LAYOUT_STORAGE_KEY, layout);
      } catch {
        // ignore storage errors
      }
      if (withOsd) {
        const names: Record<EditorLayoutPreset, string> = {
          watch: 'Просмотр',
          balanced: 'Баланс',
          montage: 'Монтаж',
        };
        showOsd('Режим экрана', names[layout]);
      }
    },
    [showOsd]
  );

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const el = fullscreenContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  }, []);

  const handleOriginalVolumeChange = useCallback((next: number) => {
    const clamped = Number(Math.max(0, Math.min(1, next)).toFixed(2));
    if (clamped > 0.01) {
      lastOriginalVolRef.current = clamped;
    }
    setOriginalVolume(clamped);
  }, []);

  const handleDubVolumeChange = useCallback((next: number) => {
    const clamped = Number(Math.max(0, Math.min(1.5, next)).toFixed(2));
    if (clamped > 0.01) {
      lastDubVolRef.current = clamped;
    }
    setDubVolume(clamped);
  }, []);

  const handleToggleOriginalMute = useCallback(() => {
    setOriginalVolume((prev) => {
      if (prev > 0.01) {
        lastOriginalVolRef.current = prev;
        showOsd('Оригинал', 'Без звука');
        return 0;
      }
      const restored = lastOriginalVolRef.current > 0.01 ? lastOriginalVolRef.current : 0.65;
      showOsd('Оригинал', `${Math.round(restored * 100)}%`);
      return restored;
    });
  }, [showOsd]);

  const handleToggleDubMute = useCallback(() => {
    setDubVolume((prev) => {
      if (prev > 0.01) {
        lastDubVolRef.current = prev;
        showOsd('Озвучка', 'Без звука');
        return 0;
      }
      const restored = lastDubVolRef.current > 0.01 ? lastDubVolRef.current : 1.0;
      showOsd('Озвучка', `${Math.round(restored * 100)}%`);
      return restored;
    });
  }, [showOsd]);

  const postYoutubeCmd = useCallback((func: string, args: unknown[] = []) => {
    try {
      youtubeIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func, args }),
        '*'
      );
    } catch {
      // ignore cross-origin postMessage errors
    }
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  // Persist project metadata to localStorage
  useEffect(() => {
    try {
      const toSave: DubProject = {
        ...project,
        videoUrl: project.videoUrl?.startsWith('blob:') ? null : project.videoUrl,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // storage quota full
    }
  }, [project]);

  // On startup: auto-hydrate online video (priority over local) & on first launch fetch online anime episode + validated RU/EN subtitles
  useEffect(() => {
    let cancelled = false;

    const hydrateOnlineVideoOnly = async () => {
      const meta = initialRef.current.project.meta;
      if (initialRef.current.project.videoUrl && initialRef.current.project.videoSourceKind !== 'local') {
        return;
      }
      try {
        const params = new URLSearchParams({
          titleEn: meta.titleEn || 'Cowboy Bebop',
          titleRu: meta.titleRu || '',
          season: String(meta.season || 1),
          episode: String(meta.episode || 1),
          type: 'anime',
        });
        if (meta.malId) params.set('malId', String(meta.malId));
        const vidRes = await fetch(`/api/videos/search?${params.toString()}`);
        if (!vidRes.ok || cancelled) return;
        const vidData = (await vidRes.json()) as { videos?: OnlineVideoSource[] };
        const videos = vidData.videos || [];
        if (videos.length === 0 || cancelled) return;
        const best = videos[0];
        setProject((prev) => {
          if (prev.videoUrl && prev.videoSourceKind !== 'local') return prev;
          return {
            ...prev,
            videoUrl: best.url,
            videoSourceKind: best.kind,
            videoLabel: best.label,
            onlineVideos: videos,
            durationSec: best.durationSec
              ? Math.max(prev.durationSec, Math.ceil(best.durationSec))
              : prev.durationSec,
          };
        });
        notify(`Автоматически подключён онлайн-поток видео: ${best.source}`);
      } catch {
        // ignore silently
      }
    };

    const hydrateDefaultOnlineEpisode = async () => {
      try {
        const [detailsRes, vidRes] = await Promise.all([
          fetch('/api/catalog/anime/1'),
          fetch('/api/videos/search?titleEn=Cowboy+Bebop&titleRu=%D0%9A%D0%BE%D0%B2%D0%B1%D0%BE%D0%B9+%D0%91%D0%B8%D0%B1%D0%BE%D0%BF&malId=1&season=1&episode=1&type=anime'),
        ]);
        if (cancelled) return;

        const videos: OnlineVideoSource[] = vidRes.ok
          ? ((await vidRes.json()) as { videos?: OnlineVideoSource[] }).videos || []
          : [];
        const bestVideo = videos[0] || null;

        if (bestVideo) {
          setProject((prev) => ({
            ...prev,
            videoUrl: bestVideo.url,
            videoSourceKind: bestVideo.kind,
            videoLabel: bestVideo.label,
            onlineVideos: videos,
            durationSec: bestVideo.durationSec
              ? Math.max(prev.durationSec, Math.ceil(bestVideo.durationSec))
              : prev.durationSec,
          }));
        }

        if (!detailsRes.ok || cancelled) return;
        const details = (await detailsRes.json()) as {
          item: CatalogItem;
          episodes: Array<{ number: number; title: string }>;
          characters: CatalogCharacter[];
        };

        const subsRes = await fetch(
          `/api/subtitles/search?imdbId=${encodeURIComponent(details.item.imdbId || 'tt0213338')}&season=1&episode=1&type=series`
        );
        if (!subsRes.ok || cancelled) return;
        const subsData = (await subsRes.json()) as { tracks: OnlineSubtitleTrack[] };
        const tracks = subsData.tracks || [];
        if (tracks.length === 0) return;

        const bestSubsRes = await fetch('/api/subtitles/fetch-best', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tracks }),
        });
        if (!bestSubsRes.ok || cancelled) return;
        const bestSubs = (await bestSubsRes.json()) as {
          primaryText?: string;
          primaryLang?: 'ru' | 'en';
          secondaryText?: string;
          secondaryLang?: 'ru' | 'en';
        };
        if (!bestSubs.primaryText || cancelled) return;

        const primaryParsed = parseSubtitleFile(bestSubs.primaryText);
        if (primaryParsed.length < 3 || cancelled) return;
        const secondaryParsed = bestSubs.secondaryText
          ? parseSubtitleFile(bestSubs.secondaryText)
          : undefined;

        const primaryLang: 'ru' | 'en' = bestSubs.primaryLang === 'ru' ? 'ru' : 'en';

        setProject((prev) => {
          const nextChars: Character[] = (details.characters.length > 0
            ? details.characters.slice(0, 8)
            : []
          ).map((ch, idx) => ({
            id: ch.id,
            name: ch.name,
            role: ch.role,
            avatar: ch.avatar,
            color: STUDIO_TRACK_COLORS[idx % STUDIO_TRACK_COLORS.length],
            actorId: prev.actors[idx % prev.actors.length]?.id || null,
            muted: false,
            solo: false,
          }));

          const built = buildCuesFromParsedSubtitles(primaryParsed, nextChars, secondaryParsed);
          if (built.cues[0]) {
            setSelectedCueId(built.cues[0].id);
            setCurrentTime(built.cues[0].startTime);
          }

          const finalDuration = Math.max(
            built.durationSec,
            bestVideo?.durationSec ? Math.ceil(bestVideo.durationSec) : 0
          );

          return {
            ...prev,
            meta: {
              titleRu: details.item.titleRu || details.item.titleEn,
              titleEn: details.item.titleEn,
              malId: details.item.malId,
              imdbId: details.item.imdbId,
              season: 1,
              episode: 1,
              episodeTitle: details.episodes[0]?.title || 'Asteroid Blues',
              poster: details.item.poster,
              sourceLabel: bestVideo
                ? `Онлайн: ${bestVideo.source} + OpenSubtitles`
                : 'Онлайн: Shikimori + OpenSubtitles',
              activeSubLang: primaryLang,
              secondarySubLang: bestSubs.secondaryLang,
            },
            videoUrl: bestVideo ? bestVideo.url : prev.videoUrl,
            videoSourceKind: bestVideo ? bestVideo.kind : prev.videoSourceKind,
            videoLabel: bestVideo ? bestVideo.label : prev.videoLabel,
            onlineVideos: videos.length > 0 ? videos : prev.onlineVideos,
            characters: built.characters,
            cues: built.cues,
            durationSec: finalDuration,
          };
        });

        notify(
          `Подгружены онлайн-субтитры (${primaryLang.toUpperCase()}${
            bestSubs.secondaryLang ? ' + ' + bestSubs.secondaryLang.toUpperCase() : ''
          })${bestVideo ? ` и видеопоток (${bestVideo.source})` : ''}.`
        );
      } catch {
        // Keep clean fallback scene silently if offline
      }
    };

    if (initialRef.current.wasSaved) {
      void hydrateOnlineVideoOnly();
    } else {
      void hydrateDefaultOnlineEpisode();
    }

    return () => {
      cancelled = true;
    };
  }, [notify]);

  // Fetch Discord status & open WebSocket for real-time speaking/recording events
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

  // Compute workload & timing conflicts
  const { workloads, allConflicts, unassignedCueCount } = useMemo(
    () => computeActorWorkloads(project.cues, project.characters, project.actors),
    [project.cues, project.characters, project.actors]
  );

  // Active & next cue at current playhead
  const activeCue = useMemo(() => {
    const exact = project.cues.find((c) => currentTime >= c.startTime && currentTime <= c.endTime);
    if (exact) return exact;
    if (!isPlaying && selectedCueId) {
      return project.cues.find((c) => c.id === selectedCueId) || null;
    }
    return null;
  }, [project.cues, currentTime, isPlaying, selectedCueId]);

  const nextCue = useMemo(() => {
    return project.cues.find((c) => c.startTime > currentTime) || null;
  }, [project.cues, currentTime]);

  const selectedCue = useMemo(
    () => project.cues.find((c) => c.id === selectedCueId) || null,
    [project.cues, selectedCueId]
  );

  // Stop all scheduled Web Audio dub/Discord playback nodes
  const stopScheduledDubAudio = useCallback(() => {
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

  // Schedule all audible Discord tracks & active cue takes from `fromSec`
  const startScheduledDubAudio = useCallback(
    async (fromSec: number) => {
      stopScheduledDubAudio();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!playbackAudioCtxRef.current || playbackAudioCtxRef.current.state === 'closed') {
        playbackAudioCtxRef.current = new AudioCtx();
      }
      const ctx = playbackAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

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

      const now = ctx.currentTime;
      for (const item of itemsToPlay) {
        const blob = await loadAudioBlob(item.blobId);
        if (!blob) continue;
        try {
          const decoded = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0));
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
        } catch {
          // ignore unreadable blob
        }
      }
    },
    [project.audioTracks, project.cues, project.characters, dubVolume, playbackRate, stopScheduledDubAudio]
  );

  // Sync original video volume (both native HTMLVideoElement & YouTube iframe)
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = originalVolume;
    }
    if (project.videoSourceKind === 'youtube') {
      postYoutubeCmd('setVolume', [Math.round(originalVolume * 100)]);
    }
  }, [originalVolume, project.videoSourceKind, postYoutubeCmd]);

  // Sync playback speed across native video & YouTube iframe
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
    if (project.videoSourceKind === 'youtube') {
      postYoutubeCmd('setPlaybackRate', [playbackRate]);
    }
  }, [playbackRate, project.videoSourceKind, postYoutubeCmd]);

  const handlePlaybackRateChange = useCallback(
    (nextRate: number) => {
      setPlaybackRate(nextRate);
      showOsd('Скорость', `${nextRate}×`);
    },
    [showOsd]
  );

  // Re-schedule dub audio smoothly if playbackRate or dubVolume changes mid-playback
  useEffect(() => {
    if (isPlaying) {
      void startScheduledDubAudio(currentTime);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackRate, dubVolume]);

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

    void startScheduledDubAudio(currentTime);

    if (isNativeVideo && videoRef.current) {
      videoRef.current.currentTime = currentTime;
      videoRef.current.volume = originalVolume;
      videoRef.current.playbackRate = playbackRate;
      void videoRef.current.play().catch(() => {});
    } else if (isYoutube) {
      postYoutubeCmd('seekTo', [currentTime, true]);
      postYoutubeCmd('setVolume', [Math.round(originalVolume * 100)]);
      postYoutubeCmd('setPlaybackRate', [playbackRate]);
      postYoutubeCmd('playVideo');
    }

    lastFrameMsRef.current = performance.now();
    const tick = (now: number) => {
      if (isNativeVideo && videoRef.current && videoRef.current.readyState >= 2 && !videoRef.current.paused) {
        const t = videoRef.current.currentTime;
        setCurrentTime(t);
        if (videoRef.current.ended) {
          setIsPlaying(false);
          return;
        }
        lastFrameMsRef.current = now;
      } else {
        const dt = ((now - lastFrameMsRef.current) / 1000) * playbackRate;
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
  }, [isPlaying, project.videoUrl, project.videoSourceKind, project.durationSec, playbackRate, postYoutubeCmd]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(project.durationSec, timeSec));
      setCurrentTime(clamped);
      if (project.videoSourceKind === 'youtube' && project.videoUrl) {
        postYoutubeCmd('seekTo', [clamped, true]);
      } else if (videoRef.current && project.videoUrl) {
        videoRef.current.currentTime = clamped;
      }
      if (isPlaying) {
        void startScheduledDubAudio(clamped);
      }
    },
    [project.durationSec, project.videoUrl, project.videoSourceKind, isPlaying, startScheduledDubAudio, postYoutubeCmd]
  );

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && currentTime >= project.durationSec - 0.1) {
        setCurrentTime(0);
      }
      return !prev;
    });
  }, [currentTime, project.durationSec]);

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
    [project.cues, selectedCueId, handleSeek]
  );

  // --- Local Microphone Recording with 3s Pre-Roll & VU Meter ---
  const stopMicRecording = useCallback(() => {
    if (preRollTimerRef.current) {
      window.clearInterval(preRollTimerRef.current);
      preRollTimerRef.current = null;
      setPreRollCount(null);
    }
    if (micAnalyserRafRef.current) {
      cancelAnimationFrame(micAnalyserRafRef.current);
      micAnalyserRafRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    setIsMicRecording(false);
    setMicLevel(0);
    setIsPlaying(false);
  }, []);

  const startMicRecordingForCue = useCallback(
    async (cue: CueLine | null) => {
      const targetCue = cue || selectedCue || project.cues[0];
      if (!targetCue) {
        notify('Сначала выберите реплику для записи дубля.');
        return;
      }

      setSelectedCueId(targetCue.id);
      micRecordCueIdRef.current = targetCue.id;
      handleSeek(targetCue.startTime);

      // Request mic permission upfront
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        notify('Нет доступа к микрофону. Разрешите микрофон в настройках браузера.');
        return;
      }
      micStreamRef.current = stream;

      // 3-second studio pre-roll
      let count = 3;
      setPreRollCount(count);
      preRollTimerRef.current = window.setInterval(() => {
        count -= 1;
        if (count > 0) {
          setPreRollCount(count);
        } else {
          if (preRollTimerRef.current) window.clearInterval(preRollTimerRef.current);
          preRollTimerRef.current = null;
          setPreRollCount(null);

          // Begin actual MediaRecorder capture
          const chunks: BlobPart[] = [];
          const recorder = new MediaRecorder(stream);
          mediaRecorderRef.current = recorder;
          micRecordStartMsRef.current = performance.now();

          recorder.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunks.push(ev.data);
          };

          recorder.onstop = async () => {
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const durationSec = Math.max(
              0.3,
              (performance.now() - micRecordStartMsRef.current) / 1000
            );
            const takeId = `take-${Date.now()}`;
            await saveAudioBlob(takeId, blob);

            const targetId = micRecordCueIdRef.current;
            if (targetId) {
              setProject((prev) => ({
                ...prev,
                cues: prev.cues.map((c) => {
                  if (c.id !== targetId) return c;
                  const nextTakes = [
                    ...c.takes,
                    {
                      id: takeId,
                      createdAt: Date.now(),
                      durationSec: Number(durationSec.toFixed(2)),
                      label: `Дубль #${c.takes.length + 1}`,
                    },
                  ];
                  return {
                    ...c,
                    takes: nextTakes,
                    activeTakeId: takeId,
                    status: 'recorded',
                  };
                }),
              }));
              notify('Дубль записан и привязан к реплике.');
            }
          };

          // Live VU meter via Web Audio AnalyserNode
          try {
            const AudioCtx =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const meterCtx = new AudioCtx();
            const source = meterCtx.createMediaStreamSource(stream);
            const analyser = meterCtx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);

            const pollLevel = () => {
              analyser.getByteTimeDomainData(data);
              let maxDev = 0;
              for (let i = 0; i < data.length; i++) {
                const dev = Math.abs(data[i] - 128) / 128;
                if (dev > maxDev) maxDev = dev;
              }
              setMicLevel(Math.min(1, maxDev * 2.4));
              micAnalyserRafRef.current = requestAnimationFrame(pollLevel);
            };
            pollLevel();
          } catch {
            // ignore VU error
          }

          recorder.start();
          setIsMicRecording(true);
          setIsPlaying(true);
        }
      }, 800);
    },
    [selectedCue, project.cues, handleSeek, notify]
  );

  const handleToggleMicRecord = useCallback(() => {
    if (isMicRecording || preRollCount !== null) {
      stopMicRecording();
    } else {
      void startMicRecordingForCue(selectedCue);
    }
  }, [isMicRecording, preRollCount, stopMicRecording, startMicRecordingForCue, selectedCue]);

  // Comprehensive layout-independent keyboard shortcuts (e.code works in RU & EN layouts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showExportModal || showVideoUrlModal || audioTimingsModalTab !== null) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        targetEl?.isContentEditable
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey) return;

      // Alt+1 / Alt+2 / Alt+3: Switch Montage UI layout presets
      if (e.altKey && activeTab === 'editor') {
        if (e.code === 'Digit1') {
          e.preventDefault();
          handleEditorLayoutChange('watch', true);
        } else if (e.code === 'Digit2') {
          e.preventDefault();
          handleEditorLayoutChange('balanced', true);
        } else if (e.code === 'Digit3') {
          e.preventDefault();
          handleEditorLayoutChange('montage', true);
        }
        return;
      }

      if (e.altKey) return;

      switch (e.code) {
        case 'Space':
        case 'KeyK': {
          e.preventDefault();
          const nextPlaying = !isPlaying;
          handleTogglePlay();
          showOsd(nextPlaying ? 'Воспроизведение' : 'Пауза');
          break;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          const step = e.shiftKey ? 1 : 5;
          handleSeek(currentTime - step);
          showOsd('Перемотка', `−${step}с`);
          break;
        }
        case 'ArrowRight': {
          e.preventDefault();
          const step = e.shiftKey ? 1 : 5;
          handleSeek(currentTime + step);
          showOsd('Перемотка', `+${step}с`);
          break;
        }
        case 'KeyJ': {
          e.preventDefault();
          handleSeek(currentTime - 10);
          showOsd('Перемотка', '−10с');
          break;
        }
        case 'KeyL': {
          e.preventDefault();
          handleSeek(currentTime + 10);
          showOsd('Перемотка', '+10с');
          break;
        }
        case 'Comma': {
          e.preventDefault();
          if (e.shiftKey) {
            const idx = PLAYBACK_RATES.indexOf(playbackRate as (typeof PLAYBACK_RATES)[number]);
            const nextRate = PLAYBACK_RATES[Math.max(0, (idx === -1 ? 2 : idx) - 1)];
            handlePlaybackRateChange(nextRate);
          } else {
            if (isPlaying) setIsPlaying(false);
            handleSeek(currentTime - 1 / 24);
            showOsd('Кадр', '−1');
          }
          break;
        }
        case 'Period': {
          e.preventDefault();
          if (e.shiftKey) {
            const idx = PLAYBACK_RATES.indexOf(playbackRate as (typeof PLAYBACK_RATES)[number]);
            const nextRate =
              PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, (idx === -1 ? 2 : idx) + 1)];
            handlePlaybackRateChange(nextRate);
          } else {
            if (isPlaying) setIsPlaying(false);
            handleSeek(currentTime + 1 / 24);
            showOsd('Кадр', '+1');
          }
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          if (e.shiftKey) {
            const next = Number(Math.min(1.5, dubVolume + 0.05).toFixed(2));
            handleDubVolumeChange(next);
            showOsd('Озвучка', `${Math.round(next * 100)}%`);
          } else {
            const next = Number(Math.min(1, originalVolume + 0.05).toFixed(2));
            handleOriginalVolumeChange(next);
            showOsd('Оригинал', `${Math.round(next * 100)}%`);
          }
          break;
        }
        case 'ArrowDown': {
          e.preventDefault();
          if (e.shiftKey) {
            const next = Number(Math.max(0, dubVolume - 0.05).toFixed(2));
            handleDubVolumeChange(next);
            showOsd('Озвучка', `${Math.round(next * 100)}%`);
          } else {
            const next = Number(Math.max(0, originalVolume - 0.05).toFixed(2));
            handleOriginalVolumeChange(next);
            showOsd('Оригинал', `${Math.round(next * 100)}%`);
          }
          break;
        }
        case 'KeyM': {
          e.preventDefault();
          if (e.shiftKey) {
            handleToggleDubMute();
          } else {
            handleToggleOriginalMute();
          }
          break;
        }
        case 'BracketLeft': {
          e.preventDefault();
          handleStepCue(-1);
          showOsd('Реплика', 'Предыдущая');
          break;
        }
        case 'BracketRight': {
          e.preventDefault();
          handleStepCue(1);
          showOsd('Реплика', 'Следующая');
          break;
        }
        case 'KeyF': {
          if (activeTab === 'editor') {
            e.preventDefault();
            handleToggleFullscreen();
          }
          break;
        }
        case 'KeyR': {
          if (activeTab === 'editor' && !e.shiftKey) {
            e.preventDefault();
            handleToggleMicRecord();
          }
          break;
        }
        default: {
          if (!e.shiftKey && e.code.startsWith('Digit') && selectedCueId) {
            const digit = Number(e.code.replace('Digit', ''));
            if (digit >= 1 && digit <= 9) {
              const targetChar = project.characters[digit - 1];
              if (targetChar) {
                setProject((prev) => ({
                  ...prev,
                  cues: prev.cues.map((c) =>
                    c.id === selectedCueId ? { ...c, characterId: targetChar.id } : c
                  ),
                }));
                notify(`Реплика назначена персонажу «${targetChar.name}» (клавиша ${digit}).`);
              }
            }
          }
          break;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    showExportModal,
    showVideoUrlModal,
    audioTimingsModalTab,
    isPlaying,
    currentTime,
    playbackRate,
    originalVolume,
    dubVolume,
    selectedCueId,
    project.characters,
    handleTogglePlay,
    handleSeek,
    handleStepCue,
    handlePlaybackRateChange,
    handleOriginalVolumeChange,
    handleDubVolumeChange,
    handleToggleOriginalMute,
    handleToggleDubMute,
    handleToggleFullscreen,
    handleToggleMicRecord,
    handleEditorLayoutChange,
    showOsd,
    notify,
  ]);

  const handlePlaySingleTake = async (takeId: string) => {
    const blob = await loadAudioBlob(takeId);
    if (!blob) {
      notify('Аудиофайл дубля не найден в локальном хранилище.');
      return;
    }
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = Math.min(1, dubVolume);
    audio.onended = () => URL.revokeObjectURL(url);
    void audio.play();
  };

  // --- Discord Multi-Track Synced Recording & Track Mounting ---
  const mountDiscordSessionTracks = async (session: RecordedDiscordSession) => {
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

        const linkedActor = project.actors.find((a) => a.discordUserId === tr.userId) || null;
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
            STUDIO_TRACK_COLORS[(project.audioTracks.length + i) % STUDIO_TRACK_COLORS.length],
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
      setActiveTab('editor');
    }
  };

  const handleStartSyncedDiscordRecord = async () => {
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
      setActiveTab('editor');
      setIsPlaying(true);
      notify('Групповая запись Discord запущена синхронно с видео!');
    } catch {
      notify('Ошибка соединения с сервером при запуске записи Discord.');
    }
  };

  const handleStopDiscordRecordAndMount = async () => {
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
  };

  // --- Multi-Track Audio Import (Craig Bot / Local WAV Stems) ---
  const handleImportAudioTracks = async (files: FileList) => {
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
        color: STUDIO_TRACK_COLORS[(project.audioTracks.length + i) % STUDIO_TRACK_COLORS.length],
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
  };

  // --- Online & Local Video Selection ---
  const handleSelectOnlineVideo = useCallback(
    (source: OnlineVideoSource) => {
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
    [notify]
  );

  const handleVideoPlaybackError = useCallback(() => {
    const list = project.onlineVideos || [];
    const currentIdx = list.findIndex((v) => v.url === project.videoUrl);
    const nextFallback =
      currentIdx >= 0 && currentIdx + 1 < list.length
        ? list[currentIdx + 1]
        : list.find((v) => v.url !== project.videoUrl);

    if (nextFallback) {
      setIsPlaying(false);
      setProject((prev) => ({
        ...prev,
        videoUrl: nextFallback.url,
        videoSourceKind: nextFallback.kind,
        videoLabel: nextFallback.label,
      }));
      notify(`Основной поток не ответил — переключено на резервный: ${nextFallback.source}`);
    } else if (project.videoUrl && project.videoSourceKind !== 'local') {
      setIsPlaying(false);
      setProject((prev) => ({
        ...prev,
        videoUrl: null,
        videoSourceKind: null,
        videoLabel: undefined,
      }));
      notify('Онлайн-видеопоток недоступен — выберите другой источник или вставьте URL.');
    }
  }, [project.onlineVideos, project.videoUrl, project.videoSourceKind, notify]);

  const handleUploadVideoFile = (file: File) => {
    const objectUrl = URL.createObjectURL(file);
    setProject((prev) => ({
      ...prev,
      videoUrl: objectUrl,
      videoSourceKind: 'local',
      videoLabel: file.name,
    }));
    // Probe duration cleanly
    const probe = document.createElement('video');
    probe.src = objectUrl;
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 1) {
        setProject((prev) => ({ ...prev, durationSec: Math.ceil(probe.duration) }));
      }
    };
    notify(`Загружено локальное видео: ${file.name}`);
  };

  const handleImportSubtitleFile = async (file: File) => {
    const raw = await file.text();
    const parsed = parseSubtitleFile(raw);
    if (parsed.length === 0) {
      notify('Не удалось распознать реплики в файле субтитров.');
      return;
    }
    const built = buildCuesFromParsedSubtitles(parsed, project.characters);
    setProject((prev) => ({
      ...prev,
      characters: built.characters,
      cues: built.cues,
      durationSec: Math.max(prev.durationSec, built.durationSec),
      meta: { ...prev.meta, sourceLabel: `Локальный файл: ${file.name}` },
    }));
    if (built.cues[0]) {
      setSelectedCueId(built.cues[0].id);
      handleSeek(built.cues[0].startTime);
    }
    notify(`Импортировано реплик: ${built.cues.length} (${file.name}).`);
  };

  // --- Mount Online / Extracted Audio Track & Apply Extracted Speech Timings ---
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
          color:
            STUDIO_TRACK_COLORS[
              (prev.audioTracks.length + 2) % STUDIO_TRACK_COLORS.length
            ],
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
    [notify]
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

      setProject((prev) => {
        const updatedChars = [...prev.characters];
        const findOrCreateChar = (speakerName: string): string => {
          const clean = speakerName.trim() || 'Голос 1';
          const existing = updatedChars.find(
            (c) => c.name.toLowerCase() === clean.toLowerCase()
          );
          if (existing) return existing.id;

          const newId = `char-ext-${Date.now()}-${updatedChars.length}`;
          updatedChars.push({
            id: newId,
            name: clean,
            role: updatedChars.length < 3 ? 'Main' : 'Supporting',
            color: STUDIO_TRACK_COLORS[updatedChars.length % STUDIO_TRACK_COLORS.length],
            actorId: prev.actors[updatedChars.length % Math.max(1, prev.actors.length)]?.id || null,
            muted: false,
            solo: false,
          });
          return newId;
        };

        const newCues: CueLine[] = segments.map((seg, idx) => ({
          id: `cue-ext-${Date.now()}-${idx}`,
          characterId: findOrCreateChar(seg.speaker),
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

        const maxEnd = Math.max(
          prev.durationSec,
          mountedTrack ? Math.ceil(mountedTrack.durationSec + 2) : 0,
          ...combinedCues.map((c) => Math.ceil(c.endTime + 3))
        );

        if (newCues[0]) {
          setSelectedCueId(newCues[0].id);
          setCurrentTime(newCues[0].startTime);
        }

        return {
          ...prev,
          characters: updatedChars,
          cues: combinedCues,
          audioTracks: mountedTrack ? [...prev.audioTracks, mountedTrack] : prev.audioTracks,
          durationSec: maxEnd,
        };
      });

      notify(
        `На таймлайн расставлено таймингов: ${segments.length}${
          mountedTrack ? ' + добавлена аудиодорожка' : ''
        }.`
      );
    },
    [notify]
  );

  // --- Online Catalog Episode Apply (Online video & audio prioritized over local) ---
  const handleApplyOnlineEpisode = (payload: {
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
  }) => {
    const primaryParsed = payload.primarySubText ? parseSubtitleFile(payload.primarySubText) : [];
    if (!payload.autoExtractFromAudio && primaryParsed.length === 0) {
      notify('Не удалось распознать тайминги субтитров — выберите другую дорожку или извлеките тайминги из видео.');
      return;
    }
    const secondaryParsed = payload.secondarySubText
      ? parseSubtitleFile(payload.secondarySubText)
      : undefined;

    const nextChars: Character[] = payload.characters.slice(0, 10).map((ch, idx) => ({
      id: ch.id,
      name: ch.name,
      role: ch.role,
      avatar: ch.avatar,
      color: STUDIO_TRACK_COLORS[idx % STUDIO_TRACK_COLORS.length],
      actorId: project.actors[idx % project.actors.length]?.id || null,
      muted: false,
      solo: false,
    }));

    const built =
      primaryParsed.length > 0
        ? buildCuesFromParsedSubtitles(primaryParsed, nextChars, secondaryParsed)
        : { characters: nextChars.length > 0 ? nextChars : project.characters, cues: [], durationSec: 120 };

    // Prioritize online video: custom URL -> selected online stream -> first discovered online stream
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
      characters: built.characters,
      cues: built.cues.length > 0 ? built.cues : prev.cues,
      durationSec: Math.max(built.durationSec, videoDuration ? Math.ceil(videoDuration) : 0),
    }));

    if (built.cues[0]) {
      setSelectedCueId(built.cues[0].id);
      setCurrentTime(built.cues[0].startTime);
    }
    setActiveTab('editor');

    // Automatically download & mount selected online audio track (and extract timings if no subtitles!)
    const audioToPull =
      payload.selectedAudioTrack ||
      (payload.autoExtractFromAudio && nextVideoUrl && (nextVideoKind === 'mp4' || nextVideoKind === 'hls')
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
          notify('Онлайн-аудиодорожку не удалось декодировать автоматически — откройте «Онлайн-аудио» на таймлайне для выбора другого потока.');
        }
      })();
    } else {
      notify(
        `Загружен эпизод «${payload.item.titleRu || payload.item.titleEn}» (${built.cues.length} реплик, ${(payload.primaryLang || 'ru').toUpperCase()}${
          payload.secondaryLang ? '+' + payload.secondaryLang.toUpperCase() : ''
        }${nextVideoUrl ? ', онлайн-видео подключено' : ''}).`
      );
    }
  };

  // --- Auto-Balance Unassigned / Conflicting Roles Across Actors ---
  const handleAutoBalanceCast = () => {
    if (project.actors.length === 0) return;

    // Sort characters by total speech duration descending
    const charDurations = new Map<string, number>();
    for (const c of project.characters) {
      const sec = project.cues
        .filter((cue) => cue.characterId === c.id)
        .reduce((s, cue) => s + Math.max(0.1, cue.endTime - cue.startTime), 0);
      charDurations.set(c.id, sec);
    }

    const sortedChars = [...project.characters].sort(
      (a, b) => (charDurations.get(b.id) || 0) - (charDurations.get(a.id) || 0)
    );

    const assignedChars: Character[] = project.characters.map((c) => ({ ...c, actorId: null }));
    const actorLoad = new Map<string, number>(project.actors.map((a) => [a.id, 0]));

    for (const ch of sortedChars) {
      const target = assignedChars.find((x) => x.id === ch.id)!;
      // Pick actor with fewest conflicts first, then lowest current speech load
      let bestActorId = project.actors[0].id;
      let bestScore = Infinity;

      for (const actor of project.actors) {
        target.actorId = actor.id;
        const { allConflicts: testConflicts } = computeActorWorkloads(
          project.cues,
          assignedChars,
          project.actors
        );
        const conflictPenalty = testConflicts.filter((cf) => cf.actorId === actor.id).length * 500;
        const score = conflictPenalty + (actorLoad.get(actor.id) || 0);
        if (score < bestScore) {
          bestScore = score;
          bestActorId = actor.id;
        }
      }

      target.actorId = bestActorId;
      actorLoad.set(bestActorId, (actorLoad.get(bestActorId) || 0) + (charDurations.get(ch.id) || 0));
    }

    setProject((prev) => ({ ...prev, characters: assignedChars }));
    notify('Роли автоматически сбалансированы по нагрузке с минимизацией конфликтов.');
  };

  const hasSecondaryLang = useMemo(
    () => project.cues.some((c) => Boolean(c.secondaryText?.trim())),
    [project.cues]
  );

  const handleSwapLanguages = () => {
    setProject((prev) => ({
      ...prev,
      meta: {
        ...prev.meta,
        activeSubLang: prev.meta.activeSubLang === 'ru' ? 'en' : 'ru',
        secondarySubLang: prev.meta.activeSubLang,
      },
      cues: prev.cues.map((c) =>
        c.secondaryText
          ? { ...c, text: c.secondaryText, secondaryText: c.text }
          : c
      ),
    }));
  };

  return (
    <div className="h-screen flex flex-col bg-[#0D0F13] text-[#E6EAF2] overflow-hidden">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-12 px-5 bg-[#14171D] border-b border-[#252A35] flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('editor')}
          className="font-display text-[15px] font-bold tracking-tight text-[#E6EAF2] whitespace-nowrap shrink-0"
        >
          DubDesk Studio
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="flex items-center gap-6 text-xs font-medium overflow-x-auto">
          {([
            ['editor', 'Монтаж'],
            ['casting', 'Кастинг и роли'],
            ['discord', 'Discord-комната'],
            ['catalog', 'Онлайн-каталог'],
          ] as Array<[WorkspaceTab, string]>).map(([tab, label]) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`py-3.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-amber-400 text-[#E6EAF2]'
                    : 'border-transparent text-[#9BA4B5] hover:text-[#E6EAF2]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0"
          >
            Экспорт
          </button>
        </div>
      </header>

      {/* Main Active Workspace */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'editor' && (
          <>
            {/* Upper Studio Deck (adapts to Просмотр / Баланс / Монтаж presets) */}
            <div className="flex-1 min-h-0 flex overflow-hidden">
              {/* Left: Cue Script List (visible in full Montage preset) */}
              {editorLayout === 'montage' && (
                <aside className="hidden md:flex flex-col w-[290px] xl:w-[310px] shrink-0 min-h-0">
                  <CueScriptPanel
                    cues={project.cues}
                    characters={project.characters}
                    actors={project.actors}
                    selectedCueId={selectedCueId}
                    activeCueId={activeCue?.id || null}
                    hasSecondaryLang={hasSecondaryLang}
                    activeSubLang={project.meta.activeSubLang}
                    onSelectCue={(cue) => {
                      setSelectedCueId(cue.id);
                      handleSeek(cue.startTime);
                    }}
                    onAssignCueCharacter={(cueId, characterId) => {
                      setProject((prev) => ({
                        ...prev,
                        cues: prev.cues.map((c) => (c.id === cueId ? { ...c, characterId } : c)),
                      }));
                    }}
                    onAddCue={() => {
                      const start = Number(currentTime.toFixed(2));
                      const end = Number((start + 3.2).toFixed(2));
                      const newCue: CueLine = {
                        id: `cue-${Date.now()}`,
                        characterId: project.characters[0]?.id || 'char-1',
                        startTime: start,
                        endTime: end,
                        text: 'Новая реплика для озвучки',
                        status: 'pending',
                        takes: [],
                      };
                      setProject((prev) => ({
                        ...prev,
                        durationSec: Math.max(prev.durationSec, Math.ceil(end + 3)),
                        cues: [...prev.cues, newCue].sort((a, b) => a.startTime - b.startTime),
                      }));
                      setSelectedCueId(newCue.id);
                      setInspectorTab('cue');
                    }}
                    onImportSubtitleFile={(f) => void handleImportSubtitleFile(f)}
                    onSwapLanguages={handleSwapLanguages}
                  />
                </aside>
              )}

              {/* Center: 16:9 Video Monitor + Live Subtitle Engine */}
              <section className="flex-1 min-w-0 min-h-0 flex flex-col">
                <VideoMonitor
                  videoRef={videoRef}
                  youtubeIframeRef={youtubeIframeRef}
                  fullscreenContainerRef={fullscreenContainerRef}
                  videoUrl={project.videoUrl}
                  videoSourceKind={project.videoSourceKind}
                  videoLabel={project.videoLabel}
                  onlineVideos={project.onlineVideos}
                  onSelectOnlineVideo={handleSelectOnlineVideo}
                  onVideoPlaybackError={handleVideoPlaybackError}
                  meta={project.meta}
                  currentTime={currentTime}
                  durationSec={project.durationSec}
                  isPlaying={isPlaying}
                  playbackRate={playbackRate}
                  onPlaybackRateChange={handlePlaybackRateChange}
                  onTogglePlay={handleTogglePlay}
                  onSeek={handleSeek}
                  onStepCue={handleStepCue}
                  cues={project.cues}
                  activeCue={activeCue}
                  nextCue={nextCue}
                  characters={project.characters}
                  subtitleStyle={project.subtitleStyle}
                  originalVolume={originalVolume}
                  dubVolume={dubVolume}
                  onOriginalVolumeChange={handleOriginalVolumeChange}
                  onDubVolumeChange={handleDubVolumeChange}
                  onToggleOriginalMute={handleToggleOriginalMute}
                  onToggleDubMute={handleToggleDubMute}
                  onUploadVideoFile={handleUploadVideoFile}
                  onOpenVideoUrlPrompt={() => {
                    setVideoUrlDraft(project.videoUrl && !project.videoUrl.startsWith('blob:') ? project.videoUrl : '');
                    setShowVideoUrlModal(true);
                  }}
                  onOpenExtractTimings={() => setAudioTimingsModalTab('extract')}
                  editorLayout={editorLayout}
                  onEditorLayoutChange={(next) => handleEditorLayoutChange(next, false)}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={handleToggleFullscreen}
                  osdFeedback={osdFeedback}
                  isMicRecording={isMicRecording}
                  preRollCount={preRollCount}
                  micLevel={micLevel}
                  onToggleMicRecord={handleToggleMicRecord}
                  isDiscordRecording={Boolean(discordStatus?.recording)}
                  discordChannelName={discordStatus?.connectedChannelName || null}
                />
              </section>

              {/* Right: Context Inspector (visible in full Montage preset) */}
              {editorLayout === 'montage' && (
                <aside className="hidden lg:flex flex-col w-[330px] xl:w-[350px] shrink-0 min-h-0 bg-[#14171D] border-l border-[#252A35]">
                  <div className="flex border-b border-[#252A35] text-xs shrink-0">
                    {([
                      ['style', 'Субтитры'],
                      ['roles', 'Роли'],
                      ['cue', 'Реплика'],
                    ] as Array<[InspectorTab, string]>).map(([t, label]) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setInspectorTab(t)}
                        className={`flex-1 py-2.5 font-medium border-b-2 transition-colors whitespace-nowrap ${
                          inspectorTab === t
                            ? 'border-amber-400 text-[#E6EAF2] bg-[#181C24]'
                            : 'border-transparent text-[#9BA4B5] hover:text-[#E6EAF2]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex-1 overflow-y-auto">
                    {inspectorTab === 'style' && (
                      <SubtitleStyler
                        style={project.subtitleStyle}
                        presets={project.presets}
                        onChange={(nextStyle) =>
                          setProject((prev) => ({ ...prev, subtitleStyle: nextStyle }))
                        }
                        onSavePreset={(name) => {
                          setProject((prev) => ({
                            ...prev,
                            presets: [
                              ...prev.presets,
                              { id: `preset-${Date.now()}`, name, style: { ...prev.subtitleStyle } },
                            ],
                          }));
                          notify(`Пресет «${name}» сохранён.`);
                        }}
                        onDeletePreset={(id) =>
                          setProject((prev) => ({
                            ...prev,
                            presets: prev.presets.filter((p) => p.id !== id),
                          }))
                        }
                      />
                    )}

                    {inspectorTab === 'roles' && (
                      <CastingWorkloadView
                        compact
                        characters={project.characters}
                        actors={project.actors}
                        cues={project.cues}
                        workloads={workloads}
                        conflicts={allConflicts}
                        unassignedCueCount={unassignedCueCount}
                        onAssignActor={(charId, actorId) =>
                          setProject((prev) => ({
                            ...prev,
                            characters: prev.characters.map((c) =>
                              c.id === charId ? { ...c, actorId } : c
                            ),
                          }))
                        }
                        onCycleCharacterColor={(charId) =>
                          setProject((prev) => ({
                            ...prev,
                            characters: prev.characters.map((c) => {
                              if (c.id !== charId) return c;
                              const idx = STUDIO_TRACK_COLORS.indexOf(
                                c.color as (typeof STUDIO_TRACK_COLORS)[number]
                              );
                              return {
                                ...c,
                                color: STUDIO_TRACK_COLORS[(idx + 1) % STUDIO_TRACK_COLORS.length],
                              };
                            }),
                          }))
                        }
                        onAddCharacter={(name, note) =>
                          setProject((prev) => ({
                            ...prev,
                            characters: [
                              ...prev.characters,
                              {
                                id: `char-${Date.now()}`,
                                name,
                                note,
                                role: 'Supporting',
                                color:
                                  STUDIO_TRACK_COLORS[
                                    prev.characters.length % STUDIO_TRACK_COLORS.length
                                  ],
                                actorId: null,
                                muted: false,
                                solo: false,
                              },
                            ],
                          }))
                        }
                        onDeleteCharacter={(charId) =>
                          setProject((prev) => {
                            const remaining = prev.characters.filter((c) => c.id !== charId);
                            const fallbackId = remaining[0]?.id || '';
                            return {
                              ...prev,
                              characters: remaining,
                              cues: prev.cues.map((q) =>
                                q.characterId === charId ? { ...q, characterId: fallbackId } : q
                              ),
                            };
                          })
                        }
                        onAddActor={(name, voiceType) =>
                          setProject((prev) => ({
                            ...prev,
                            actors: [
                              ...prev.actors,
                              {
                                id: `actor-${Date.now()}`,
                                name,
                                voiceType,
                                color:
                                  STUDIO_TRACK_COLORS[
                                    (prev.actors.length + 3) % STUDIO_TRACK_COLORS.length
                                  ],
                              },
                            ],
                          }))
                        }
                        onUpdateActor={(actorId, patch) =>
                          setProject((prev) => ({
                            ...prev,
                            actors: prev.actors.map((a) =>
                              a.id === actorId ? { ...a, ...patch } : a
                            ),
                          }))
                        }
                        onDeleteActor={(actorId) =>
                          setProject((prev) => ({
                            ...prev,
                            actors: prev.actors.filter((a) => a.id !== actorId),
                            characters: prev.characters.map((c) =>
                              c.actorId === actorId ? { ...c, actorId: null } : c
                            ),
                          }))
                        }
                        onAutoBalanceCast={handleAutoBalanceCast}
                        onJumpToTime={handleSeek}
                      />
                    )}

                    {inspectorTab === 'cue' && (
                      <CueInspectorPanel
                        cue={selectedCue}
                        characters={project.characters}
                        onUpdateCue={(cueId, patch) =>
                          setProject((prev) => ({
                            ...prev,
                            cues: prev.cues
                              .map((c) => (c.id === cueId ? { ...c, ...patch } : c))
                              .sort((a, b) => a.startTime - b.startTime),
                          }))
                        }
                        onDeleteCue={(cueId) => {
                          setProject((prev) => ({
                            ...prev,
                            cues: prev.cues.filter((c) => c.id !== cueId),
                          }));
                          setSelectedCueId(null);
                        }}
                        onRecordForCue={(cue) => void startMicRecordingForCue(cue)}
                        onPlayTake={(takeId) => void handlePlaySingleTake(takeId)}
                        onSelectActiveTake={(cueId, takeId) =>
                          setProject((prev) => ({
                            ...prev,
                            cues: prev.cues.map((c) =>
                              c.id === cueId ? { ...c, activeTakeId: takeId } : c
                            ),
                          }))
                        }
                        onDeleteTake={(cueId, takeId) => {
                          void deleteAudioBlob(takeId);
                          setProject((prev) => ({
                            ...prev,
                            cues: prev.cues.map((c) => {
                              if (c.id !== cueId) return c;
                              const nextTakes = c.takes.filter((t) => t.id !== takeId);
                              return {
                                ...c,
                                takes: nextTakes,
                                activeTakeId:
                                  c.activeTakeId === takeId ? nextTakes[0]?.id : c.activeTakeId,
                                status: nextTakes.length === 0 ? 'pending' : c.status,
                              };
                            }),
                          }));
                        }}
                      />
                    )}
                  </div>
                </aside>
              )}
            </div>

            {/* Bottom Multi-Track Timeline (hidden in Просмотр, minimalist in Баланс, full in Монтаж) */}
            {editorLayout !== 'watch' && (
              <div
                className={
                  editorLayout === 'balanced'
                    ? 'h-[168px] xl:h-[188px] shrink-0'
                    : 'h-[260px] xl:h-[290px] shrink-0'
                }
              >
                <MultiTrackTimeline
                  compact={editorLayout === 'balanced'}
                  durationSec={project.durationSec}
                  currentTime={currentTime}
                  characters={project.characters}
                  actors={project.actors}
                  cues={project.cues}
                  audioTracks={project.audioTracks}
                  conflicts={allConflicts}
                  selectedCueId={selectedCueId}
                  onSeek={handleSeek}
                  onSelectCue={(cue) => {
                    setSelectedCueId(cue.id);
                    handleSeek(cue.startTime);
                  }}
                  onUpdateCueTiming={(cueId, startTime, endTime) =>
                    setProject((prev) => ({
                      ...prev,
                      cues: prev.cues.map((c) =>
                        c.id === cueId ? { ...c, startTime, endTime } : c
                      ),
                    }))
                  }
                  onToggleCharacterMute={(charId) =>
                    setProject((prev) => ({
                      ...prev,
                      characters: prev.characters.map((c) =>
                        c.id === charId ? { ...c, muted: !c.muted } : c
                      ),
                    }))
                  }
                  onToggleCharacterSolo={(charId) =>
                    setProject((prev) => ({
                      ...prev,
                      characters: prev.characters.map((c) =>
                        c.id === charId ? { ...c, solo: !c.solo } : c
                      ),
                    }))
                  }
                  onUpdateAudioTrack={(trackId, patch) =>
                    setProject((prev) => ({
                      ...prev,
                      audioTracks: prev.audioTracks.map((t) =>
                        t.id === trackId ? { ...t, ...patch } : t
                      ),
                    }))
                  }
                  onDeleteAudioTrack={(trackId) => {
                    void deleteAudioBlob(trackId);
                    setProject((prev) => ({
                      ...prev,
                      audioTracks: prev.audioTracks.filter((t) => t.id !== trackId),
                    }));
                  }}
                  onImportAudioTracks={(files) => void handleImportAudioTracks(files)}
                  onOpenAudioTimingsModal={(tab) => setAudioTimingsModalTab(tab)}
                />
              </div>
            )}
          </>
        )}

        {activeTab === 'casting' && (
          <div className="flex-1 overflow-y-auto">
            <CastingWorkloadView
              characters={project.characters}
              actors={project.actors}
              cues={project.cues}
              workloads={workloads}
              conflicts={allConflicts}
              unassignedCueCount={unassignedCueCount}
              onAssignActor={(charId, actorId) =>
                setProject((prev) => ({
                  ...prev,
                  characters: prev.characters.map((c) =>
                    c.id === charId ? { ...c, actorId } : c
                  ),
                }))
              }
              onCycleCharacterColor={(charId) =>
                setProject((prev) => ({
                  ...prev,
                  characters: prev.characters.map((c) => {
                    if (c.id !== charId) return c;
                    const idx = STUDIO_TRACK_COLORS.indexOf(
                      c.color as (typeof STUDIO_TRACK_COLORS)[number]
                    );
                    return {
                      ...c,
                      color: STUDIO_TRACK_COLORS[(idx + 1) % STUDIO_TRACK_COLORS.length],
                    };
                  }),
                }))
              }
              onAddCharacter={(name, note) =>
                setProject((prev) => ({
                  ...prev,
                  characters: [
                    ...prev.characters,
                    {
                      id: `char-${Date.now()}`,
                      name,
                      note,
                      role: 'Supporting',
                      color:
                        STUDIO_TRACK_COLORS[
                          prev.characters.length % STUDIO_TRACK_COLORS.length
                        ],
                      actorId: null,
                      muted: false,
                      solo: false,
                    },
                  ],
                }))
              }
              onDeleteCharacter={(charId) =>
                setProject((prev) => {
                  const remaining = prev.characters.filter((c) => c.id !== charId);
                  const fallbackId = remaining[0]?.id || '';
                  return {
                    ...prev,
                    characters: remaining,
                    cues: prev.cues.map((q) =>
                      q.characterId === charId ? { ...q, characterId: fallbackId } : q
                    ),
                  };
                })
              }
              onAddActor={(name, voiceType) =>
                setProject((prev) => ({
                  ...prev,
                  actors: [
                    ...prev.actors,
                    {
                      id: `actor-${Date.now()}`,
                      name,
                      voiceType,
                      color:
                        STUDIO_TRACK_COLORS[
                          (prev.actors.length + 3) % STUDIO_TRACK_COLORS.length
                        ],
                    },
                  ],
                }))
              }
              onUpdateActor={(actorId, patch) =>
                setProject((prev) => ({
                  ...prev,
                  actors: prev.actors.map((a) =>
                    a.id === actorId ? { ...a, ...patch } : a
                  ),
                }))
              }
              onDeleteActor={(actorId) =>
                setProject((prev) => ({
                  ...prev,
                  actors: prev.actors.filter((a) => a.id !== actorId),
                  characters: prev.characters.map((c) =>
                    c.actorId === actorId ? { ...c, actorId: null } : c
                  ),
                }))
              }
              onAutoBalanceCast={handleAutoBalanceCast}
              onJumpToTime={(sec) => {
                setActiveTab('editor');
                handleSeek(sec);
              }}
            />
          </div>
        )}

        {activeTab === 'discord' && (
          <div className="flex-1 overflow-y-auto">
            <DiscordVoiceRoom
              status={discordStatus}
              currentTime={currentTime}
              actors={project.actors}
              audioTracks={project.audioTracks}
              onRefreshStatus={refreshDiscordStatus}
              onStartSyncedDiscordRecord={handleStartSyncedDiscordRecord}
              onStopDiscordRecordAndMount={handleStopDiscordRecordAndMount}
              onMountDiscordSession={mountDiscordSessionTracks}
              onImportAudioTracks={handleImportAudioTracks}
              onUpdateAudioTrack={(trackId, patch) =>
                setProject((prev) => ({
                  ...prev,
                  audioTracks: prev.audioTracks.map((t) =>
                    t.id === trackId ? { ...t, ...patch } : t
                  ),
                }))
              }
              onDeleteAudioTrack={(trackId) => {
                void deleteAudioBlob(trackId);
                setProject((prev) => ({
                  ...prev,
                  audioTracks: prev.audioTracks.filter((t) => t.id !== trackId),
                }));
              }}
              onLinkActorDiscord={(actorId, discordUserId) => {
                setProject((prev) => ({
                  ...prev,
                  actors: prev.actors.map((a) =>
                    a.id === actorId ? { ...a, discordUserId } : a
                  ),
                }));
                notify('Участник Discord привязан к актёру.');
              }}
              onNotify={notify}
            />
          </div>
        )}

        {activeTab === 'catalog' && (
          <div className="flex-1 overflow-y-auto">
            <OnlineCatalogView
              currentMalId={project.meta.malId}
              currentImdbId={project.meta.imdbId}
              onApplyOnlineEpisode={handleApplyOnlineEpisode}
              onNotify={notify}
            />
          </div>
        )}
      </main>

      {/* Direct Video Stream URL Modal */}
      {showVideoUrlModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = videoUrlDraft.trim();
              if (!clean) {
                setProject((prev) => ({
                  ...prev,
                  videoUrl: null,
                  videoSourceKind: null,
                  videoLabel: undefined,
                }));
                setShowVideoUrlModal(false);
                notify('Включён режим раскадровки серии.');
                return;
              }
              const parsed = parseCustomVideoUrl(clean);
              setIsPlaying(false);
              setProject((prev) => ({
                ...prev,
                videoUrl: parsed.url,
                videoSourceKind: parsed.kind,
                videoLabel: parsed.label,
              }));
              setShowVideoUrlModal(false);
              notify(`Онлайн-видео подключено (${parsed.kind === 'youtube' ? 'YouTube' : 'поток URL'}).`);
            }}
            className="w-full max-w-[480px] bg-[#14171D] border border-[#323948] rounded p-5 space-y-4 text-xs"
          >
            <div>
              <h3 className="font-display font-semibold text-sm text-[#E6EAF2]">
                Подключить онлайн-видеопоток по URL
              </h3>
              <p className="text-[#9BA4B5] mt-1">
                Укажите прямую ссылку на .m3u8 (HLS), .mp4/.webm или ссылку YouTube. Оставьте пустым, чтобы вернуться к раскадровке.
              </p>
            </div>
            <input
              type="url"
              value={videoUrlDraft}
              onChange={(e) => setVideoUrlDraft(e.target.value)}
              placeholder="https://.../playlist.m3u8, https://.../episode.mp4 или https://youtu.be/..."
              className="w-full bg-[#0D0F13] border border-[#323948] rounded px-3 py-2 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVideoUrlModal(false)}
                className="px-3 py-1.5 text-[#9BA4B5] hover:text-[#E6EAF2]"
              >
                Отмена
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] font-semibold rounded"
              >
                Применить
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Online Audio Tracks & Video Speech Timing Extraction Modal */}
      {audioTimingsModalTab && (
        <AudioTimingsModal
          meta={project.meta}
          videoUrl={project.videoUrl}
          videoSourceKind={project.videoSourceKind}
          videoLabel={project.videoLabel}
          characters={project.characters}
          existingAudioTracks={project.audioTracks}
          initialTab={audioTimingsModalTab}
          initialOnlineTracks={project.onlineAudioTracks || []}
          onClose={() => setAudioTimingsModalTab(null)}
          onMountAudioTrack={handleMountExtractedAudioTrack}
          onApplyExtractedCues={handleApplyExtractedCues}
          onNotify={notify}
        />
      )}

      {/* Export Modal */}
      {showExportModal && (
        <ExportStudioModal
          project={project}
          videoRef={videoRef}
          originalVolume={originalVolume}
          dubVolume={dubVolume}
          onClose={() => setShowExportModal(false)}
          onImportProjectJson={(imported) => {
            setProject(imported);
            setSelectedCueId(imported.cues[0]?.id || null);
            setCurrentTime(imported.cues[0]?.startTime || 0);
            notify('Проект восстановлен из JSON.');
          }}
          onNotify={notify}
        />
      )}

      {/* Subtle Studio Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 bg-[#1B1F28] border border-amber-500/50 text-xs text-[#E6EAF2] rounded shadow-xl max-w-md">
          {toast}
        </div>
      )}
    </div>
  );
}
