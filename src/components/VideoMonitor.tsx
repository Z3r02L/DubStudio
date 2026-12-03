import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Mic,
  Square,
  Volume2,
  Volume1,
  VolumeX,
  Headphones,
  Film,
  Link2,
  Radio,
  AudioWaveform,
  Maximize2,
  Minimize2,
  Keyboard,
  Monitor,
  PanelBottom,
  Columns3,
  X,
} from 'lucide-react';
import {
  Character,
  CueLine,
  EpisodeMeta,
  FALLBACK_STORYBOARD_FRAMES,
  OnlineVideoSource,
  SubtitleStyle,
  VoiceActor,
} from '../types/studio';
import { formatTimecode } from '../utils/subtitles';

export type EditorLayoutPreset = 'watch' | 'balanced' | 'montage';

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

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
  // Layout preset switcher
  editorLayout: EditorLayoutPreset;
  onEditorLayoutChange: (layout: EditorLayoutPreset) => void;
  // Fullscreen & OSD
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  osdFeedback: PlayerOsdState | null;
  // Mic recording
  isMicRecording: boolean;
  preRollCount: number | null;
  micLevel: number; // 0..1
  onToggleMicRecord: () => void;
  // Discord recording banner
  isDiscordRecording: boolean;
  discordChannelName: string | null;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function buildSubtitleTextShadow(
  style: SubtitleStyle,
  shadowColorOverride?: string
): string {
  const shadows: string[] = [];

  if (style.outlineEnabled && style.outlineWidth > 0) {
    const w = style.outlineWidth;
    const c = style.outlineColor;
    // 8-point crisp outline without stroke artifacts on Cyrillic glyphs
    const offsets = [
      [-w, 0],
      [w, 0],
      [0, -w],
      [0, w],
      [-w * 0.72, -w * 0.72],
      [w * 0.72, -w * 0.72],
      [-w * 0.72, w * 0.72],
      [w * 0.72, w * 0.72],
    ];
    for (const [ox, oy] of offsets) {
      shadows.push(`${ox.toFixed(1)}px ${oy.toFixed(1)}px 0px ${c}`);
    }
  }

  if (style.shadowEnabled) {
    const activeColor = shadowColorOverride || style.shadowColor;
    if (shadowColorOverride) {
      const clearBlur = Math.max(
        style.shadowBlur,
        (style.outlineEnabled ? style.outlineWidth * 2 : 0) + 8
      );
      const glowAlpha = Math.max(0.65, style.shadowOpacity);
      shadows.push(
        `${style.shadowOffsetX}px ${style.shadowOffsetY}px ${clearBlur}px ${hexToRgba(
          activeColor,
          Math.max(0.75, style.shadowOpacity)
        )}`,
        `0px 0px ${Math.max(10, clearBlur + 2)}px ${hexToRgba(activeColor, glowAlpha)}`
      );
    } else {
      shadows.push(
        `${style.shadowOffsetX}px ${style.shadowOffsetY}px ${style.shadowBlur}px ${hexToRgba(
          activeColor,
          style.shadowOpacity
        )}`
      );
    }
  }

  return shadows.length > 0 ? shadows.join(', ') : 'none';
}

interface VerticalVolumeControlProps {
  label: string;
  shortLabel: string;
  value: number;
  max: number;
  accentHex: string;
  iconKind: 'original' | 'dub';
  shortcutHint: string;
  onChange: (value: number) => void;
  onToggleMute: () => void;
}

const VerticalVolumeControl: React.FC<VerticalVolumeControlProps> = ({
  label,
  shortLabel,
  value,
  max,
  accentHex,
  iconKind,
  shortcutHint,
  onChange,
  onToggleMute,
}) => {
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const isOpen = hovered || dragging;
  const percent = Math.round(value * 100);
  const fillPercent = Math.max(0, Math.min(100, (value / max) * 100));
  const unityPercent = max > 1 ? (1 / max) * 100 : null;

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      const ratio = 1 - (clientY - rect.top) / rect.height;
      const clamped = Math.max(0, Math.min(1, ratio));
      const stepped = Math.round((clamped * max) / 0.05) * 0.05;
      onChange(Number(Math.max(0, Math.min(max, stepped)).toFixed(2)));
    },
    [max, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientY(e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    const next = Math.max(0, Math.min(max, Number((value + delta).toFixed(2))));
    onChange(next);
  };

  const renderIcon = () => {
    if (value <= 0.001) {
      return <VolumeX className="w-3.5 h-3.5 text-red-400 shrink-0" />;
    }
    if (iconKind === 'dub') {
      return <Headphones className="w-3.5 h-3.5 shrink-0" style={{ color: accentHex }} />;
    }
    if (value < 0.45) {
      return <Volume1 className="w-3.5 h-3.5 shrink-0" style={{ color: accentHex }} />;
    }
    return <Volume2 className="w-3.5 h-3.5 shrink-0" style={{ color: accentHex }} />;
  };

  return (
    <div
      className="relative flex items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onWheel={handleWheel}
    >
      {/* Floating Vertical Fader Popover (with seamless bottom hover bridge) */}
      <div
        className={`absolute bottom-full left-1/2 -translate-x-1/2 pb-2 z-40 transition-all duration-150 ${
          isOpen
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-1 pointer-events-none'
        }`}
      >
        <div className="w-12 py-2.5 px-2 bg-[#14171D] border border-[#323948] rounded shadow-2xl flex flex-col items-center gap-2">
          <span
            className="font-mono-tabular text-[10px] font-semibold leading-none"
            style={{ color: value <= 0.001 ? '#F87171' : accentHex }}
          >
            {percent}%
          </span>

          {/* Interactive Vertical Rail */}
          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={Math.round(max * 100)}
            aria-valuenow={percent}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                onChange(Number(Math.min(max, value + 0.05).toFixed(2)));
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                onChange(Number(Math.max(0, value - 0.05).toFixed(2)));
              }
            }}
            className="relative w-6 h-28 flex items-center justify-center cursor-ns-resize touch-none focus:outline-none"
          >
            {/* Background Track */}
            <div className="relative w-1.5 h-full bg-[#252A35] rounded-full overflow-hidden">
              {/* Unity 100% Reference Tick for >100% faders */}
              {unityPercent !== null && (
                <div
                  className="absolute inset-x-0 h-[1px] bg-[#6C7486] z-10 pointer-events-none"
                  style={{ bottom: `${unityPercent}%` }}
                />
              )}
              {/* Bottom-up Active Fill */}
              <div
                className="absolute bottom-0 inset-x-0 rounded-full"
                style={{
                  height: `${fillPercent}%`,
                  backgroundColor: value <= 0.001 ? '#EF4444' : accentHex,
                }}
              />
            </div>

            {/* Hardware Thumb Cap */}
            <div
              className="absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-3.5 h-2 rounded-[2px] border border-[#0D0F13] shadow pointer-events-none"
              style={{
                bottom: `${fillPercent}%`,
                backgroundColor: value <= 0.001 ? '#EF4444' : accentHex,
              }}
            />
          </div>

          <span className="text-[9px] text-[#6C7486] whitespace-nowrap leading-none">
            {shortLabel}
          </span>
        </div>
      </div>

      {/* Compact Trigger Button */}
      <button
        type="button"
        onClick={onToggleMute}
        className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] transition-colors whitespace-nowrap ${
          isOpen
            ? 'bg-[#1B1F28] border-[#3B4354] text-[#E6EAF2]'
            : 'bg-transparent border-transparent hover:bg-[#1B1F28] hover:border-[#252A35] text-[#9BA4B5] hover:text-[#E6EAF2]'
        }`}
        title={`${label} (${percent}%) · Клик: вкл/выкл (${shortcutHint}), наведение или колесо: громкость`}
      >
        {renderIcon()}
        <span className="hidden sm:inline">{shortLabel}</span>
        <span
          className={`font-mono-tabular text-[10px] w-[30px] text-right ${
            value <= 0.001 ? 'text-red-400' : 'text-[#9BA4B5]'
          }`}
        >
          {percent}%
        </span>
      </button>
    </div>
  );
};

const HOTKEY_GROUPS: Array<{ title: string; items: Array<{ keys: string[]; label: string }> }> = [
  {
    title: 'Воспроизведение и навигация',
    items: [
      { keys: ['Пробел', 'K'], label: 'Пауза / Воспроизведение' },
      { keys: ['←', '→'], label: 'Перемотка −5с / +5с' },
      { keys: ['Shift', '←/→'], label: 'Точный шаг −1с / +1с' },
      { keys: ['J', 'L'], label: 'Перемотка −10с / +10с' },
      { keys: [',', '.'], label: 'Покадровый шаг (на паузе)' },
      { keys: ['[', ']'], label: 'Пред. / След. реплика' },
    ],
  },
  {
    title: 'Звук, скорость и режимы',
    items: [
      { keys: ['↑', '↓'], label: 'Громкость оригинала ±5%' },
      { keys: ['Shift', '↑/↓'], label: 'Громкость озвучки ±5%' },
      { keys: ['M'], label: 'Выкл / Вкл звук оригинала' },
      { keys: ['Shift', 'M'], label: 'Выкл / Вкл звук озвучки' },
      { keys: ['Shift', ',/.'], label: 'Скорость воспроизведения' },
      { keys: ['F'], label: 'Полный экран плеера' },
      { keys: ['R'], label: 'Запись дубля с микрофона' },
      { keys: ['Alt', '1/2/3'], label: 'Пресет: Просмотр / Баланс / Монтаж' },
      { keys: ['1–9'], label: 'Назначить персонажа реплике' },
    ],
  },
];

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const watchHoverTimerRef = useRef<number | null>(null);
  const onVideoPlaybackErrorRef = useRef(onVideoPlaybackError);
  onVideoPlaybackErrorRef.current = onVideoPlaybackError;

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [watchScrubExpanded, setWatchScrubExpanded] = useState(false);
  const [watchGroupBy, setWatchGroupBy] = useState<'actor' | 'character'>('actor');
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState<number>(0);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showHotkeys, setShowHotkeys] = useState(false);

  useEffect(() => {
    if (editorLayout !== 'watch') {
      if (watchHoverTimerRef.current) {
        window.clearTimeout(watchHoverTimerRef.current);
        watchHoverTimerRef.current = null;
      }
      setWatchScrubExpanded(false);
    }
    return () => {
      if (watchHoverTimerRef.current) {
        window.clearTimeout(watchHoverTimerRef.current);
        watchHoverTimerRef.current = null;
      }
    };
  }, [editorLayout]);

  const isHlsStream = Boolean(
    videoUrl &&
      videoSourceKind !== 'youtube' &&
      (videoSourceKind === 'hls' || /\.m3u8(\?|$)/i.test(videoUrl))
  );

  // Attach hls.js for HLS (.m3u8) episode streams
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoUrl || !isHlsStream) return;

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hls.loadSource(videoUrl);
      hls.attachMedia(videoEl);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          hls.destroy();
          onVideoPlaybackErrorRef.current();
        }
      });
      return () => {
        hls.destroy();
      };
    }

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = videoUrl;
      return () => {
        videoEl.removeAttribute('src');
        videoEl.load();
      };
    }

    onVideoPlaybackErrorRef.current();
    return undefined;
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

  const activeChar = useMemo(
    () => (activeCue ? charMap.get(activeCue.characterId) || null : null),
    [activeCue, charMap]
  );

  const activeActor = useMemo(
    () => (activeChar?.actorId ? actorMap.get(activeChar.actorId) || null : null),
    [activeChar, actorMap]
  );

  const nextChar = useMemo(
    () => (nextCue ? charMap.get(nextCue.characterId) || null : null),
    [nextCue, charMap]
  );

  const hoveredCues = useMemo(() => {
    if (hoverTime === null) return [];
    return cues.filter((c) => hoverTime >= c.startTime && hoverTime <= c.endTime).slice(0, 3);
  }, [hoverTime, cues]);

  const watchLanes = useMemo(() => {
    const lanes: Array<{ id: string; name: string; color: string; cues: CueLine[] }> = [];

    if (watchGroupBy === 'actor') {
      const assignedCharIds = new Set<string>();
      for (const actor of actors) {
        const actorCharIds = new Set(
          characters.filter((c) => c.actorId === actor.id).map((c) => c.id)
        );
        for (const id of actorCharIds) assignedCharIds.add(id);
        const actorCues = cues.filter((c) => actorCharIds.has(c.characterId));
        if (actorCues.length > 0) {
          lanes.push({ id: actor.id, name: actor.name, color: actor.color, cues: actorCues });
        }
      }
      const unassignedCues = cues.filter((c) => !assignedCharIds.has(c.characterId));
      if (unassignedCues.length > 0) {
        lanes.push({
          id: 'lane-unassigned',
          name: 'Без актёра',
          color: '#6C7486',
          cues: unassignedCues,
        });
      }
    } else {
      const seenIds = new Set<string>();
      for (const ch of characters) {
        const charCues = cues.filter((c) => c.characterId === ch.id);
        if (charCues.length > 0) {
          lanes.push({ id: ch.id, name: ch.name, color: ch.color, cues: charCues });
          seenIds.add(ch.id);
        }
      }
      const orphanCues = cues.filter((c) => !seenIds.has(c.characterId));
      if (orphanCues.length > 0) {
        lanes.push({ id: 'lane-other', name: 'Прочие', color: '#9BA4B5', cues: orphanCues });
      }
    }

    if (lanes.length === 0) {
      lanes.push({
        id: 'lane-empty',
        name: watchGroupBy === 'actor' ? 'Актёры' : 'Роли',
        color: '#9BA4B5',
        cues: [],
      });
    }
    return lanes;
  }, [watchGroupBy, actors, characters, cues]);

  const storyboardFrame = useMemo(() => {
    const segment = Math.floor(currentTime / 24) % FALLBACK_STORYBOARD_FRAMES.length;
    return FALLBACK_STORYBOARD_FRAMES[segment];
  }, [currentTime]);

  const activeShadowColor =
    (subtitleStyle.shadowColorFromActor ?? false) && activeActor ? activeActor.color : undefined;

  const textShadow = useMemo(
    () => buildSubtitleTextShadow(subtitleStyle, activeShadowColor),
    [subtitleStyle, activeShadowColor]
  );
  const bgRgba = useMemo(
    () => hexToRgba(subtitleStyle.bgColor, subtitleStyle.bgOpacity),
    [subtitleStyle.bgColor, subtitleStyle.bgOpacity]
  );

  const alignClass =
    subtitleStyle.textAlign === 'left'
      ? 'items-start text-left'
      : subtitleStyle.textAlign === 'right'
        ? 'items-end text-right'
        : 'items-center text-center';

  const subtitleScaleFactor =
    isFullscreen || editorLayout === 'watch' ? 1.05 : editorLayout === 'balanced' ? 0.94 : 0.82;
  const scaledFontSize = Math.max(13, Math.round(subtitleStyle.fontSize * subtitleScaleFactor));

  const safeDuration = Math.max(1, durationSec);
  const progressPercent = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));

  const computeTimeFromPointer = useCallback(
    (clientX: number) => {
      const rect = scrubRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return { time: 0, pct: 0 };
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return { time: ratio * safeDuration, pct: ratio * 100 };
    },
    [safeDuration]
  );

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    const { time, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(time);
    setHoverPercent(pct);
    onSeek(time);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { time, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(time);
    setHoverPercent(pct);
    if (isScrubbing) {
      onSeek(time);
    }
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbing(false);
  };

  const isExpandedStage = isFullscreen || editorLayout === 'watch' || editorLayout === 'balanced';

  return (
    <div
      ref={fullscreenContainerRef}
      className="flex flex-col h-full bg-[#0D0F13] select-none"
    >
      {/* Episode Context, Layout Preset Switcher & Online Stream Strip */}
      <div className="flex items-center justify-between gap-3 px-4 py-1.5 border-b border-[#252A35] bg-[#14171D] text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-[#E6EAF2] truncate">
            {meta.titleRu || meta.titleEn}
          </span>
          <span className="text-[#6C7486]" aria-hidden="true">·</span>
          <span className="font-mono-tabular text-[#9BA4B5] whitespace-nowrap">
            S{String(meta.season).padStart(2, '0')}E{String(meta.episode).padStart(2, '0')}
          </span>
          {videoLabel && (
            <>
              <span className="text-[#6C7486] hidden 2xl:inline" aria-hidden="true">·</span>
              <span className="text-amber-400/90 truncate hidden 2xl:inline max-w-[180px]">
                {videoLabel}
              </span>
            </>
          )}
        </div>

        {/* Center/Right: UI Layout Preset Segmented Control */}
        <div className="flex items-center gap-2.5 shrink-0">
          {!isFullscreen && (
            <div
              className="flex items-center p-0.5 bg-[#0D0F13] border border-[#252A35] rounded"
              role="group"
              aria-label="Режим интерфейса монтажа"
            >
              {(
                [
                  {
                    id: 'watch',
                    label: 'Просмотр',
                    icon: Monitor,
                    hint: 'Большой экран без лишних панелей (Alt+1)',
                  },
                  {
                    id: 'balanced',
                    label: 'Баланс',
                    icon: PanelBottom,
                    hint: 'Большой экран видео + компактный таймлайн озвучки (Alt+2)',
                  },
                  {
                    id: 'montage',
                    label: 'Монтаж',
                    icon: Columns3,
                    hint: 'Полная студия: сценарий, инспектор и мультитрек (Alt+3)',
                  },
                ] as Array<{
                  id: EditorLayoutPreset;
                  label: string;
                  icon: React.ComponentType<{ className?: string }>;
                  hint: string;
                }>
              ).map(({ id, label, icon: Icon, hint }) => {
                const active = editorLayout === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onEditorLayoutChange(id)}
                    title={hint}
                    className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#252A35] text-amber-400'
                        : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
                    }`}
                  >
                    <Icon className="w-3 h-3 shrink-0" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {onlineVideos.length > 0 && (
            <select
              value={videoUrl || ''}
              onChange={(e) => {
                const hit = onlineVideos.find((v) => v.url === e.target.value);
                if (hit) onSelectOnlineVideo(hit);
              }}
              className="max-w-[180px] xl:max-w-[210px] bg-[#0D0F13] border border-[#323948] rounded px-2 py-1 text-[11px] text-[#E6EAF2] focus:outline-none focus:border-amber-500"
              title="Выбрать онлайн-видеопоток серии"
            >
              {onlineVideos.map((v) => (
                <option key={v.id} value={v.url}>
                  {v.kind === 'youtube'
                    ? '[YouTube] '
                    : v.subtitleMode === 'none'
                      ? '[1 · Без субт.] '
                      : v.subtitleMode === 'ru'
                        ? '[2 · RU субт.] '
                        : v.subtitleMode === 'en'
                          ? '[3 · EN субт.] '
                          : v.kind === 'hls'
                            ? '[HLS] '
                            : '[MP4] '}
                  {v.label}
                </option>
              ))}
              {videoSourceKind === 'local' && videoUrl && (
                <option value={videoUrl}>Локальный файл: {videoLabel || 'MP4'}</option>
              )}
            </select>
          )}

          <button
            type="button"
            onClick={onOpenVideoUrlPrompt}
            className="flex items-center gap-1 text-[#9BA4B5] hover:text-[#E6EAF2] transition-colors whitespace-nowrap"
            title="Подключить онлайн-видеопоток по URL (HLS .m3u8 / MP4 / WebM / YouTube)"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">URL</span>
          </button>

          <span className="text-[#252A35] hidden sm:inline" aria-hidden="true">|</span>

          <button
            type="button"
            onClick={onOpenExtractTimings}
            className="flex items-center gap-1 text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap"
            title="Вытащить аудиодорожку и тайминги озвучки из видео"
          >
            <AudioWaveform className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Тайминги</span>
          </button>

          <span className="text-[#252A35] hidden sm:inline" aria-hidden="true">|</span>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/ogg,video/x-matroska"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadVideoFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 text-[#6C7486] hover:text-[#E6EAF2] transition-colors whitespace-nowrap"
            title="Открыть локальный видеофайл"
          >
            <Film className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Файл</span>
          </button>
        </div>
      </div>

      {/* 16:9 Viewport Stage (container-query exact 16:9 fit across all layout presets) */}
      <div
        className={`relative flex-1 min-h-0 flex items-center justify-center bg-[#06070A] overflow-hidden ${
          isFullscreen ? 'p-0' : editorLayout === 'watch' ? 'p-2' : 'p-2.5'
        }`}
        style={{ containerType: 'size' }}
      >
        <div
          onClick={() => {
            if (videoSourceKind !== 'youtube') {
              onTogglePlay();
            }
          }}
          onDoubleClick={() => {
            if (videoSourceKind !== 'youtube') {
              onToggleFullscreen();
            }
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

          {/* Transient Hotkey / Action OSD Feedback */}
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

          {/* Active Discord Recording Indicator */}
          {isDiscordRecording && (
            <div className="absolute top-3 right-3.5 flex items-center gap-2 px-2.5 py-1 bg-[#DC2626]/90 text-white text-xs font-medium rounded pointer-events-none z-20">
              <Radio className="w-3.5 h-3.5" />
              <span>Запись Discord: {discordChannelName || 'Канал'}</span>
            </div>
          )}

          {/* Pre-Roll Countdown Overlay */}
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

          {/* Live Teleprompter Cue Hint when recording */}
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

          {/* LIVE SUBTITLE RENDERING LAYER */}
          {activeCue && (
            <div
              className={`absolute inset-x-0 flex flex-col px-6 pointer-events-none z-10 ${alignClass}`}
              style={{ bottom: `${subtitleStyle.bottomOffset}%` }}
            >
              <div
                className="transition-all duration-100"
                style={{
                  maxWidth: `${subtitleStyle.maxWidthPercent}%`,
                  backgroundColor: subtitleStyle.bgMode === 'box' ? bgRgba : 'transparent',
                  backdropFilter:
                    subtitleStyle.bgMode === 'box' && subtitleStyle.bgBlur > 0
                      ? `blur(${subtitleStyle.bgBlur}px)`
                      : undefined,
                  padding:
                    subtitleStyle.bgMode === 'box'
                      ? `${subtitleStyle.bgPaddingY}px ${subtitleStyle.bgPaddingX}px`
                      : 0,
                  borderRadius: subtitleStyle.bgMode === 'box' ? `${subtitleStyle.bgRadius}px` : 0,
                }}
              >
                {subtitleStyle.showSpeakerName && activeChar && (
                  <div
                    className="mb-1 text-xs font-semibold tracking-wide"
                    style={{
                      color: subtitleStyle.speakerColorFromTrack
                        ? activeActor?.color || activeChar.color
                        : '#E6EAF2',
                      textShadow: activeShadowColor
                        ? `0 1px 6px ${hexToRgba(activeShadowColor, Math.max(0.7, subtitleStyle.shadowOpacity))}`
                        : '0 1px 4px rgba(0,0,0,0.9)',
                    }}
                  >
                    {activeChar.name}
                  </div>
                )}

                {subtitleStyle.showSecondaryLang && activeCue.secondaryText && (
                  <div
                    className="mb-1 opacity-80"
                    style={{
                      fontFamily: subtitleStyle.fontFamily,
                      fontSize: `${Math.max(11, Math.round(scaledFontSize * 0.68))}px`,
                      color: '#CBD5E1',
                      textShadow: activeShadowColor
                        ? `0 1px 6px ${hexToRgba(activeShadowColor, Math.max(0.7, subtitleStyle.shadowOpacity))}`
                        : '0 1px 4px rgba(0,0,0,0.9)',
                    }}
                  >
                    {activeCue.secondaryText}
                  </div>
                )}

                <div
                  style={{
                    fontFamily: subtitleStyle.fontFamily,
                    fontSize: `${scaledFontSize}px`,
                    fontWeight: subtitleStyle.fontWeight,
                    letterSpacing: `${subtitleStyle.letterSpacing}px`,
                    lineHeight: subtitleStyle.lineHeight,
                    color:
                      (subtitleStyle.textColorFromActor ?? true) && activeActor
                        ? activeActor.color
                        : subtitleStyle.textColor,
                    textShadow,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {subtitleStyle.bgMode === 'per-line' ? (
                    <span
                      style={{
                        backgroundColor: bgRgba,
                        padding: `${subtitleStyle.bgPaddingY}px ${subtitleStyle.bgPaddingX}px`,
                        borderRadius: `${subtitleStyle.bgRadius}px`,
                        boxDecorationBreak: 'clone',
                        WebkitBoxDecorationBreak: 'clone',
                        backdropFilter:
                          subtitleStyle.bgBlur > 0 ? `blur(${subtitleStyle.bgBlur}px)` : undefined,
                      }}
                    >
                      {activeCue.text}
                    </span>
                  ) : (
                    activeCue.text
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Hotkeys Cheat-Sheet Overlay */}
          {showHotkeys && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 z-30 bg-[#07080B]/82 backdrop-blur-[3px] flex items-center justify-center p-4"
            >
              <div className="w-full max-w-[560px] bg-[#14171D] border border-[#323948] rounded shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#252A35]">
                  <div className="flex items-center gap-2 text-xs font-display font-semibold text-[#E6EAF2]">
                    <Keyboard className="w-4 h-4 text-amber-400" />
                    <span>Горячие клавиши плеера</span>
                    <span className="text-[11px] font-normal text-[#6C7486]">
                      (работают в RU и EN раскладке)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowHotkeys(false)}
                    className="p-1 text-[#9BA4B5] hover:text-[#E6EAF2] rounded"
                    aria-label="Закрыть подсказку"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 text-xs">
                  {HOTKEY_GROUPS.map((group) => (
                    <div key={group.title} className="space-y-2">
                      <div className="text-[11px] font-semibold text-[#9BA4B5] uppercase tracking-wider">
                        {group.title}
                      </div>
                      <div className="space-y-1.5">
                        {group.items.map((item) => (
                          <div
                            key={item.label}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="text-[#CBD5E1]">{item.label}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.keys.map((k) => (
                                <kbd
                                  key={k}
                                  className="px-1.5 py-0.5 bg-[#0D0F13] border border-[#323948] rounded text-[10px] font-mono-tabular text-amber-400"
                                >
                                  {k}
                                </kbd>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Full-Width Player Progress Scrubber with Cue Markers */}
      <div
        onMouseEnter={() => {
          if (editorLayout !== 'watch') return;
          if (watchHoverTimerRef.current) window.clearTimeout(watchHoverTimerRef.current);
          watchHoverTimerRef.current = window.setTimeout(() => {
            setWatchScrubExpanded(true);
          }, 160);
        }}
        onMouseLeave={() => {
          if (watchHoverTimerRef.current) {
            window.clearTimeout(watchHoverTimerRef.current);
            watchHoverTimerRef.current = null;
          }
          if (!isScrubbing) {
            setWatchScrubExpanded(false);
          }
        }}
        className="relative bg-[#14171D] border-t border-[#252A35] px-4 pt-2 pb-0.5 shrink-0"
      >
        {(() => {
          const isWatchExpanded = editorLayout === 'watch' && (watchScrubExpanded || isScrubbing);
          const expandedRailHeight = Math.min(160, Math.max(36, watchLanes.length * 20));
          const expandedContainerHeight = expandedRailHeight + 8;

          return (
            <>
              {isWatchExpanded && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="flex items-center justify-between gap-2 pb-1.5 text-[10px]"
                >
                  <span className="text-[#9BA4B5] font-medium whitespace-nowrap">
                    {watchGroupBy === 'actor'
                      ? `Таймлайн актёров (${watchLanes.length})`
                      : `Таймлайн ролей (${watchLanes.length})`}
                  </span>
                  <div className="flex items-center p-0.5 bg-[#0D0F13] border border-[#252A35] rounded">
                    <button
                      type="button"
                      onClick={() => setWatchGroupBy('actor')}
                      className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                        watchGroupBy === 'actor'
                          ? 'bg-[#252A35] text-amber-400'
                          : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
                      }`}
                    >
                      По актёрам
                    </button>
                    <button
                      type="button"
                      onClick={() => setWatchGroupBy('character')}
                      className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                        watchGroupBy === 'character'
                          ? 'bg-[#252A35] text-amber-400'
                          : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
                      }`}
                    >
                      По ролям
                    </button>
                  </div>
                </div>
              )}

              <div
                ref={scrubRef}
                role="slider"
                aria-label="Перемотка видео"
                aria-valuemin={0}
                aria-valuemax={Math.round(safeDuration)}
                aria-valuenow={Math.round(currentTime)}
                onPointerDown={(e) => {
                  if (editorLayout === 'watch') setWatchScrubExpanded(true);
                  handleScrubPointerDown(e);
                }}
                onPointerMove={handleScrubPointerMove}
                onPointerUp={(e) => {
                  handleScrubPointerUp(e);
                  if (editorLayout === 'watch' && !e.currentTarget.matches(':hover')) {
                    setWatchScrubExpanded(false);
                  }
                }}
                onPointerCancel={handleScrubPointerUp}
                onPointerLeave={() => {
                  if (!isScrubbing) setHoverTime(null);
                }}
                className="group/scrub relative flex items-center cursor-pointer touch-none transition-[height] duration-200 ease-out"
                style={{ height: isWatchExpanded ? `${expandedContainerHeight}px` : '16px' }}
              >
                {/* Floating Hover Timestamp & Multi-Cue Preview Tooltip */}
                {hoverTime !== null && (
                  <div
                    className="absolute bottom-full mb-1.5 -translate-x-1/2 pointer-events-none z-30 px-2.5 py-1 bg-[#0D0F13] border border-[#323948] rounded shadow-xl max-w-[300px]"
                    style={{
                      left: `${Math.max(4, Math.min(96, hoverPercent))}%`,
                    }}
                  >
                    <div className="font-mono-tabular text-[11px] font-semibold text-amber-400 text-center">
                      {formatTimecode(hoverTime)}
                    </div>
                    {hoveredCues.map((hc) => {
                      const ch = charMap.get(hc.characterId);
                      const actor = ch?.actorId ? actorMap.get(ch.actorId) : null;
                      const badgeColor =
                        watchGroupBy === 'actor' && actor ? actor.color : ch?.color || '#9BA4B5';
                      return (
                        <div key={hc.id} className="text-[10px] text-[#CBD5E1] truncate mt-0.5">
                          {(actor || ch) && (
                            <span className="font-semibold mr-1" style={{ color: badgeColor }}>
                              {watchGroupBy === 'actor'
                                ? actor
                                  ? `${actor.name}${ch ? ` (${ch.name})` : ''}:`
                                  : `${ch?.name || 'Без актёра'}:`
                                : `${ch?.name}:`}
                            </span>
                          )}
                          {hc.text}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Base Rail */}
                <div
                  className={`relative w-full overflow-hidden transition-all duration-200 ease-out ${
                    isWatchExpanded
                      ? 'bg-[#0D0F13] border border-[#252A35] rounded-[4px] overflow-y-auto'
                      : 'h-1 group-hover/scrub:h-1.5 bg-[#252A35] rounded-full'
                  }`}
                  style={isWatchExpanded ? { height: `${expandedRailHeight}px` } : undefined}
                >
                  {isWatchExpanded ? (
                    <div className="relative w-full">
                      {watchLanes.map((lane) => (
                        <div
                          key={lane.id}
                          className="relative h-5 border-b border-[#1A1E27] last:border-b-0"
                        >
                          {/* Translucent Left Track Label */}
                          <div className="absolute left-1.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none flex items-center gap-1 px-1.5 py-0.5 bg-[#0D0F13]/85 border border-[#252A35]/80 rounded-[2px] max-w-[130px]">
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: lane.color }}
                            />
                            <span className="text-[9px] font-medium text-[#E6EAF2] truncate leading-none">
                              {lane.name}
                            </span>
                          </div>

                          {/* Lane Cue Clips */}
                          {lane.cues.map((cue) => {
                            const leftPct = Math.max(0, Math.min(100, (cue.startTime / safeDuration) * 100));
                            const widthPct = Math.max(
                              0.35,
                              Math.min(100 - leftPct, ((cue.endTime - cue.startTime) / safeDuration) * 100)
                            );
                            const ch = charMap.get(cue.characterId);
                            const clipColor =
                              watchGroupBy === 'actor' ? lane.color : ch?.color || lane.color;
                            const hasTake = cue.takes.length > 0 || cue.status !== 'pending';
                            return (
                              <div
                                key={cue.id}
                                className="absolute top-0.5 bottom-0.5 rounded-[2px] flex items-center px-1 overflow-hidden pointer-events-none"
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                  backgroundColor: `${clipColor}B3`,
                                  border: `1px solid ${clipColor}`,
                                }}
                              >
                                {widthPct >= 2.8 && (
                                  <span className="text-[9px] font-medium text-white truncate leading-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]">
                                    {hasTake ? '● ' : ''}
                                    {watchGroupBy === 'actor' && ch?.name ? `${ch.name}: ` : ''}
                                    {cue.text}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))}

                      {/* Hover Ghost Sweep across all lanes */}
                      {hoverTime !== null && (
                        <div
                          className="absolute inset-y-0 left-0 bg-white/10 pointer-events-none"
                          style={{ width: `${hoverPercent}%` }}
                        />
                      )}

                      {/* Played Progress Sweep across all lanes */}
                      <div
                        className="absolute inset-y-0 left-0 bg-[#F59E0B]/15 border-r-2 border-[#F59E0B] pointer-events-none z-20"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  ) : (
                    <>
                      {/* Compact Single-Rail Cue Markers */}
                      {cues.map((cue) => {
                        const leftPct = Math.max(0, Math.min(100, (cue.startTime / safeDuration) * 100));
                        const widthPct = Math.max(
                          0.35,
                          Math.min(100 - leftPct, ((cue.endTime - cue.startTime) / safeDuration) * 100)
                        );
                        const cueChar = charMap.get(cue.characterId);
                        const actor = cueChar?.actorId ? actorMap.get(cueChar.actorId) : null;
                        const color =
                          watchGroupBy === 'actor' && actor
                            ? actor.color
                            : cueChar?.color || '#9BA4B5';
                        return (
                          <div
                            key={cue.id}
                            className="absolute inset-y-0 opacity-45 pointer-events-none"
                            style={{
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              backgroundColor: color,
                            }}
                          />
                        );
                      })}

                      {/* Hover Ghost Fill */}
                      {hoverTime !== null && (
                        <div
                          className="absolute inset-y-0 left-0 bg-white/15 pointer-events-none"
                          style={{ width: `${hoverPercent}%` }}
                        />
                      )}

                      {/* Played Progress Fill */}
                      <div
                        className="absolute inset-y-0 left-0 bg-[#F59E0B] pointer-events-none"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </>
                  )}
                </div>

                {/* Scrub Thumb */}
                <div
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 bg-[#F59E0B] border border-[#0D0F13] shadow transition-all pointer-events-none z-30 ${
                    isWatchExpanded
                      ? 'w-1.5 rounded-[1px] scale-100'
                      : 'w-2.5 h-2.5 rounded-full scale-90 group-hover/scrub:scale-115'
                  }`}
                  style={{
                    left: `${progressPercent}%`,
                    ...(isWatchExpanded ? { height: `${expandedRailHeight + 4}px` } : {}),
                  }}
                />
              </div>
            </>
          );
        })()}
      </div>

      {/* Studio Transport & Audio Mix Bar */}
      <div className="flex items-center justify-between gap-2 px-4 py-2 bg-[#14171D] shrink-0">
        {/* Left: Playback, Quick Seek & Cue Navigation */}
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => onStepCue(-1)}
            className="p-1.5 text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28] rounded transition-colors"
            title="Предыдущая реплика ([)"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onSeek(currentTime - 5)}
            className="flex items-center gap-0.5 px-1.5 py-1 text-[11px] font-mono-tabular text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28] rounded transition-colors"
            title="Назад на 5 сек (←)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">5</span>
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="flex items-center justify-center w-9 h-8 mx-0.5 bg-[#F59E0B] hover:bg-[#D97706] text-[#0D0F13] rounded font-semibold transition-colors shrink-0"
            title="Воспроизведение / Пауза (Пробел или K)"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSeek(currentTime + 5)}
            className="flex items-center gap-0.5 px-1.5 py-1 text-[11px] font-mono-tabular text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28] rounded transition-colors"
            title="Вперёд на 5 сек (→)"
          >
            <span className="hidden sm:inline">5</span>
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onStepCue(1)}
            className="p-1.5 text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28] rounded transition-colors"
            title="Следующая реплика (])"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <div className="ml-2 flex items-baseline gap-1 font-mono-tabular text-xs whitespace-nowrap">
            <span className="text-[#F59E0B] font-semibold">{formatTimecode(currentTime)}</span>
            <span className="text-[#6C7486]">/</span>
            <span className="text-[#9BA4B5]">{formatTimecode(durationSec)}</span>
          </div>
        </div>

        {/* Right: Record Dub + Vertical Hover Volume Mixers + Speed + Hotkeys + Fullscreen */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleMicRecord}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              isMicRecording || preRollCount !== null
                ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                : 'bg-[#1B1F28] text-[#E6EAF2] border border-[#323948] hover:border-[#DC2626]/70'
            }`}
            title="Запись дубля с микрофона (R)"
          >
            {isMicRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Стоп</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-[#DC2626]" />
                <span className="hidden md:inline">Запись</span>
              </>
            )}
          </button>

          {/* Compact Live Mic VU Meter */}
          {isMicRecording && (
            <div
              className="w-14 h-2 bg-[#0D0F13] border border-[#252A35] rounded overflow-hidden"
              title="Уровень микрофона"
            >
              <div
                className="h-full transition-all duration-75"
                style={{
                  width: `${Math.min(100, Math.round(micLevel * 100))}%`,
                  backgroundColor:
                    micLevel > 0.85 ? '#DC2626' : micLevel > 0.55 ? '#F59E0B' : '#16A34A',
                }}
              />
            </div>
          )}

          {/* Vertical Hover Volume Controls: Original & Dub */}
          <div className="flex items-center gap-0.5 pl-1.5 border-l border-[#252A35]">
            <VerticalVolumeControl
              label="Громкость оригинального видео"
              shortLabel="Ориг."
              value={originalVolume}
              max={1}
              accentHex="#F59E0B"
              iconKind="original"
              shortcutHint="M"
              onChange={onOriginalVolumeChange}
              onToggleMute={onToggleOriginalMute}
            />
            <VerticalVolumeControl
              label="Громкость озвучки и дорожек Discord"
              shortLabel="Озвучка"
              value={dubVolume}
              max={1.5}
              accentHex="#10B981"
              iconKind="dub"
              shortcutHint="Shift+M"
              onChange={onDubVolumeChange}
              onToggleMute={onToggleDubMute}
            />
          </div>

          {/* Playback Speed Selector */}
          <div className="relative pl-1 border-l border-[#252A35]">
            <button
              type="button"
              onClick={() => {
                setShowSpeedMenu((prev) => !prev);
                setShowHotkeys(false);
              }}
              className={`px-2 py-1 rounded text-[11px] font-mono-tabular font-medium transition-colors whitespace-nowrap ${
                playbackRate !== 1
                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/40'
                  : 'text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28] border border-transparent'
              }`}
              title="Скорость воспроизведения (Shift + < / >)"
            >
              {playbackRate}×
            </button>

            {showSpeedMenu && (
              <div className="absolute bottom-full right-0 mb-2 z-40 w-24 py-1 bg-[#14171D] border border-[#323948] rounded shadow-2xl">
                <div className="px-2.5 py-1 text-[10px] text-[#6C7486] border-b border-[#252A35]">
                  Скорость
                </div>
                {PLAYBACK_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => {
                      onPlaybackRateChange(rate);
                      setShowSpeedMenu(false);
                    }}
                    className={`w-full px-2.5 py-1 text-left font-mono-tabular text-[11px] flex items-center justify-between transition-colors ${
                      playbackRate === rate
                        ? 'bg-[#252A35] text-amber-400 font-semibold'
                        : 'text-[#CBD5E1] hover:bg-[#1B1F28]'
                    }`}
                  >
                    <span>{rate}×</span>
                    {rate === 1 && <span className="text-[9px] text-[#6C7486]">норм</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Keyboard Shortcuts Legend Button */}
          <button
            type="button"
            onClick={() => {
              setShowHotkeys((prev) => !prev);
              setShowSpeedMenu(false);
            }}
            className={`p-1.5 rounded transition-colors ${
              showHotkeys
                ? 'bg-[#252A35] text-amber-400'
                : 'text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28]'
            }`}
            title="Горячие клавиши плеера (?)"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>

          {/* Fullscreen Monitor Toggle */}
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="p-1.5 text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28] rounded transition-colors"
            title={isFullscreen ? 'Выйти из полного экрана (F)' : 'Полный экран плеера (F)'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
