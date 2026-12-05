import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import {
  Character,
  CueLine,
  EpisodeMeta,
  FALLBACK_STORYBOARD_FRAMES,
  OnlineVideoSource,
  SubtitleStyle,
  VoiceActor,
} from '../types/studio';
import { HotkeysPopover } from './video/HotkeysPopover';
import { VideoScrubber } from './video/VideoScrubber';
import { SubtitleOverlay, buildSubtitleTextShadow } from './video/SubtitleOverlay';
import { MonitorHeaderBar } from './video/MonitorHeaderBar';
import { PLAYBACK_RATES, TransportBar } from './video/TransportBar';

export { buildSubtitleTextShadow, PLAYBACK_RATES };

export type EditorLayoutPreset = 'watch' | 'balanced' | 'montage';

export interface PlayerOsdState {
  id: number;
  label: string;
  detail?: string;
}

interface VideoMonitorProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  youtubeIframeRef: React.RefObject<HTMLIFrameElement | null>;
  fullscreenContainerRef: React.RefObject<HTMLDivElement | null>;
  videoUrl: string | null;
  videoSourceKind?: 'hls' | 'mp4' | 'youtube' | 'local' | null;
  videoLabel?: string;
  onlineVideos?: OnlineVideoSource[];
  onSelectOnlineVideo: (source: OnlineVideoSource) => void;
  onVideoPlaybackError: () => void;
  meta: EpisodeMeta;
  currentTime: number;
  durationSec: number;
  isPlaying: boolean;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onStepCue: (direction: -1 | 1) => void;
  cues: CueLine[];
  activeCue: CueLine | null;
  nextCue: CueLine | null;
  characters: Character[];
  actors?: VoiceActor[];
  subtitleStyle: SubtitleStyle;
  originalVolume: number;
  dubVolume: number;
  onOriginalVolumeChange: (v: number) => void;
  onDubVolumeChange: (v: number) => void;
  onToggleOriginalMute: () => void;
  onToggleDubMute: () => void;
  onUploadVideoFile: (file: File) => void;
  onOpenVideoUrlPrompt: () => void;
  onOpenExtractTimings: () => void;
  editorLayout: EditorLayoutPreset;
  onEditorLayoutChange: (layout: EditorLayoutPreset) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  osdFeedback: PlayerOsdState | null;
  isMicRecording: boolean;
  preRollCount: number | null;
  micLevel: number;
  onToggleMicRecord: () => void;
  isDiscordRecording: boolean;
  discordChannelName: string | null;
}

export const VideoMonitor: React.FC<VideoMonitorProps> = ({
  videoRef,
  youtubeIframeRef,
  fullscreenContainerRef,
  videoUrl,
  videoSourceKind,
  videoLabel,
  onlineVideos = [],
  onSelectOnlineVideo,
  onVideoPlaybackError,
  meta,
  currentTime,
  durationSec,
  isPlaying,
  playbackRate,
  onPlaybackRateChange,
  onTogglePlay,
  onSeek,
  onStepCue,
  cues,
  activeCue,
  nextCue,
  characters,
  actors = [],
  subtitleStyle,
  originalVolume,
  dubVolume,
  onOriginalVolumeChange,
  onDubVolumeChange,
  onToggleOriginalMute,
  onToggleDubMute,
  onUploadVideoFile,
  onOpenVideoUrlPrompt,
  onOpenExtractTimings,
  editorLayout,
  onEditorLayoutChange,
  isFullscreen,
  onToggleFullscreen,
  osdFeedback,
  isMicRecording,
  preRollCount,
  micLevel,
  onToggleMicRecord,
  isDiscordRecording,
  discordChannelName,
}) => {
  const onVideoPlaybackErrorRef = useRef(onVideoPlaybackError);
  onVideoPlaybackErrorRef.current = onVideoPlaybackError;

  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showHotkeys, setShowHotkeys] = useState(false);

  const isHlsStream = Boolean(
    videoUrl &&
      videoSourceKind !== 'youtube' &&
      (videoSourceKind === 'hls' || /\.m3u8(\?|$)/i.test(videoUrl))
  );

  // Attach hls.js lazily only when an HLS (.m3u8) stream is active
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoUrl || !isHlsStream) return;

    let cancelled = false;
    let hlsInstance: { destroy: () => void } | null = null;
    let usedNativeHls = false;

    void import('hls.js')
      .then(({ default: Hls }) => {
        if (cancelled) return;
        if (Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
          });
          hlsInstance = hls;
          hls.loadSource(videoUrl);
          hls.attachMedia(videoEl);
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) {
              hls.destroy();
              hlsInstance = null;
              onVideoPlaybackErrorRef.current();
            }
          });
          return;
        }

        if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
          usedNativeHls = true;
          videoEl.src = videoUrl;
          return;
        }

        onVideoPlaybackErrorRef.current();
      })
      .catch(() => {
        if (!cancelled) onVideoPlaybackErrorRef.current();
      });

    return () => {
      cancelled = true;
      if (hlsInstance) {
        hlsInstance.destroy();
        hlsInstance = null;
      }
      if (usedNativeHls) {
        videoEl.removeAttribute('src');
        videoEl.load();
      }
    };
  }, [videoUrl, isHlsStream, videoRef]);

  // Toggle hotkeys overlay with '?' and close popovers on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) {
        return;
      }
      if (e.key === 'Escape') {
        setShowSpeedMenu(false);
        setShowHotkeys(false);
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShowHotkeys((prev) => !prev);
        setShowSpeedMenu(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const charMap = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
  const actorMap = useMemo(() => new Map(actors.map((a) => [a.id, a])), [actors]);

  const activeChar = activeCue ? charMap.get(activeCue.characterId) || null : null;
  const activeActor = activeChar?.actorId ? actorMap.get(activeChar.actorId) || null : null;
  const nextChar = nextCue ? charMap.get(nextCue.characterId) || null : null;

  const storyboardSegment = Math.floor(currentTime / 24) % FALLBACK_STORYBOARD_FRAMES.length;
  const storyboardFrame = FALLBACK_STORYBOARD_FRAMES[storyboardSegment];

  const subtitleScaleFactor =
    isFullscreen || editorLayout === 'watch' ? 1.05 : editorLayout === 'balanced' ? 0.94 : 0.82;
  const scaledFontSize = Math.max(13, Math.round(subtitleStyle.fontSize * subtitleScaleFactor));
  const isExpandedStage = isFullscreen || editorLayout === 'watch' || editorLayout === 'balanced';

  return (
    <div
      ref={fullscreenContainerRef}
      className="flex flex-col h-full bg-[#0D0F13] select-none"
    >
      <MonitorHeaderBar
        meta={meta}
        videoUrl={videoUrl}
        videoSourceKind={videoSourceKind}
        videoLabel={videoLabel}
        onlineVideos={onlineVideos}
        editorLayout={editorLayout}
        isFullscreen={isFullscreen}
        onEditorLayoutChange={onEditorLayoutChange}
        onSelectOnlineVideo={onSelectOnlineVideo}
        onOpenVideoUrlPrompt={onOpenVideoUrlPrompt}
        onOpenExtractTimings={onOpenExtractTimings}
        onUploadVideoFile={onUploadVideoFile}
      />

      {/* 16:9 Viewport Stage */}
      <div
        className={`relative flex-1 min-h-0 flex items-center justify-center bg-[#06070A] overflow-hidden ${
          isFullscreen ? 'p-0' : editorLayout === 'watch' ? 'p-2' : 'p-2.5'
        }`}
        style={{ containerType: 'size' }}
      >
        <div
          onClick={() => {
            if (videoSourceKind !== 'youtube') onTogglePlay();
          }}
          onDoubleClick={() => {
            if (videoSourceKind !== 'youtube') onToggleFullscreen();
          }}
          className={`relative bg-[#0A0C10] overflow-hidden shadow-2xl ${
            isFullscreen ? 'border-0' : 'border border-[#252A35]'
          } ${videoSourceKind !== 'youtube' ? 'cursor-pointer' : ''}`}
          style={{
            width: isExpandedStage
              ? 'min(100cqw, calc(100cqh * 16 / 9))'
              : 'min(960px, 100cqw, calc(100cqh * 16 / 9))',
            height: isExpandedStage
              ? 'min(100cqh, calc(100cqw * 9 / 16))'
              : 'min(540px, 100cqh, calc(100cqw * 9 / 16))',
          }}
        >
          {videoUrl && videoSourceKind === 'youtube' ? (
            <iframe
              ref={youtubeIframeRef}
              src={videoUrl}
              title={videoLabel || meta.titleRu || meta.titleEn}
              allow="autoplay; encrypted-media; picture-in-picture"
              className="w-full h-full border-0 bg-black"
            />
          ) : videoUrl ? (
            <video
              ref={videoRef}
              src={isHlsStream ? undefined : videoUrl}
              className="w-full h-full object-contain bg-black"
              playsInline
              onError={isHlsStream ? undefined : onVideoPlaybackError}
            />
          ) : (
            <div className="relative w-full h-full">
              <img
                src={storyboardFrame}
                alt={meta.titleRu || meta.titleEn}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-85 transition-opacity duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/35 pointer-events-none" />
              <div className="absolute top-3 left-3.5 flex items-center gap-2 text-[11px] text-[#E6EAF2]/80 pointer-events-none">
                <span>Синхронный монитор серии</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#9BA4B5]">
                  Онлайн-видео не найдено для этого эпизода — вставьте URL или выберите другой тайтл
                </span>
              </div>
            </div>
          )}

          {osdFeedback && (
            <div
              key={osdFeedback.id}
              className="absolute top-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 bg-[#0D0F13]/88 border border-[#323948] rounded shadow-xl flex items-center gap-2 text-xs"
            >
              <span className="font-medium text-[#E6EAF2] whitespace-nowrap">
                {osdFeedback.label}
              </span>
              {osdFeedback.detail && (
                <span className="font-mono-tabular text-amber-400 font-semibold whitespace-nowrap">
                  {osdFeedback.detail}
                </span>
              )}
            </div>
          )}

          {isDiscordRecording && (
            <div className="absolute top-3 right-3.5 flex items-center gap-2 px-2.5 py-1 bg-[#DC2626]/90 text-white text-xs font-medium rounded pointer-events-none z-20">
              <Radio className="w-3.5 h-3.5" />
              <span>Запись Discord: {discordChannelName || 'Канал'}</span>
            </div>
          )}

          {preRollCount !== null && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[2px] z-20"
            >
              <div className="font-mono-tabular text-6xl font-bold text-amber-400">
                {preRollCount}
              </div>
              <div className="mt-2 text-xs text-[#E6EAF2] tracking-wide">
                Приготовьтесь к записи дубля
              </div>
            </div>
          )}

          {(isMicRecording || isDiscordRecording) && nextCue && (
            <div className="absolute top-11 left-1/2 -translate-x-1/2 max-w-[75%] px-3 py-1 bg-[#0D0F13]/80 border border-[#252A35] text-[11px] text-[#9BA4B5] truncate rounded pointer-events-none z-10">
              <span className="text-[#6C7486] mr-1.5">Далее:</span>
              {nextChar && (
                <span className="font-medium mr-1.5" style={{ color: nextChar.color }}>
                  {nextChar.name}
                </span>
              )}
              <span>{nextCue.text}</span>
            </div>
          )}

          {activeCue && (
            <SubtitleOverlay
              activeCue={activeCue}
              activeChar={activeChar}
              activeActor={activeActor}
              subtitleStyle={subtitleStyle}
              scaledFontSize={scaledFontSize}
            />
          )}

          {showHotkeys && <HotkeysPopover onClose={() => setShowHotkeys(false)} />}
        </div>
      </div>

      <VideoScrubber
        editorLayout={editorLayout}
        currentTime={currentTime}
        durationSec={durationSec}
        cues={cues}
        characters={characters}
        actors={actors}
        charMap={charMap}
        actorMap={actorMap}
        onSeek={onSeek}
      />

      <TransportBar
        currentTime={currentTime}
        durationSec={durationSec}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        originalVolume={originalVolume}
        dubVolume={dubVolume}
        isFullscreen={isFullscreen}
        isMicRecording={isMicRecording}
        preRollCount={preRollCount}
        micLevel={micLevel}
        showSpeedMenu={showSpeedMenu}
        showHotkeys={showHotkeys}
        onStepCue={onStepCue}
        onSeek={onSeek}
        onTogglePlay={onTogglePlay}
        onToggleMicRecord={onToggleMicRecord}
        onOriginalVolumeChange={onOriginalVolumeChange}
        onDubVolumeChange={onDubVolumeChange}
        onToggleOriginalMute={onToggleOriginalMute}
        onToggleDubMute={onToggleDubMute}
        onPlaybackRateChange={onPlaybackRateChange}
        onToggleSpeedMenu={() => {
          setShowSpeedMenu((prev) => !prev);
          setShowHotkeys(false);
        }}
        onCloseSpeedMenu={() => setShowSpeedMenu(false)}
        onToggleHotkeys={() => {
          setShowHotkeys((prev) => !prev);
          setShowSpeedMenu(false);
        }}
        onToggleFullscreen={onToggleFullscreen}
      />
    </div>
  );
};
