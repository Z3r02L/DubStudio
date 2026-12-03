import React from 'react';
import {
  Keyboard,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Square,
} from 'lucide-react';
import { formatTimecode } from '../../utils/subtitles';
import { VerticalVolumeControl } from './VerticalVolumeControl';

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

interface TransportBarProps {
  currentTime: number;
  durationSec: number;
  isPlaying: boolean;
  playbackRate: number;
  originalVolume: number;
  dubVolume: number;
  isFullscreen: boolean;
  isMicRecording: boolean;
  preRollCount: number | null;
  micLevel: number;
  showSpeedMenu: boolean;
  showHotkeys: boolean;
  onStepCue: (direction: -1 | 1) => void;
  onSeek: (timeSec: number) => void;
  onTogglePlay: () => void;
  onToggleMicRecord: () => void;
  onOriginalVolumeChange: (v: number) => void;
  onDubVolumeChange: (v: number) => void;
  onToggleOriginalMute: () => void;
  onToggleDubMute: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleSpeedMenu: () => void;
  onCloseSpeedMenu: () => void;
  onToggleHotkeys: () => void;
  onToggleFullscreen: () => void;
}

export const TransportBar: React.FC<TransportBarProps> = ({
  currentTime,
  durationSec,
  isPlaying,
  playbackRate,
  originalVolume,
  dubVolume,
  isFullscreen,
  isMicRecording,
  preRollCount,
  micLevel,
  showSpeedMenu,
  showHotkeys,
  onStepCue,
  onSeek,
  onTogglePlay,
  onToggleMicRecord,
  onOriginalVolumeChange,
  onDubVolumeChange,
  onToggleOriginalMute,
  onToggleDubMute,
  onPlaybackRateChange,
  onToggleSpeedMenu,
  onCloseSpeedMenu,
  onToggleHotkeys,
  onToggleFullscreen,
}) => (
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

      <div className="relative pl-1 border-l border-[#252A35]">
        <button
          type="button"
          onClick={onToggleSpeedMenu}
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
                  onCloseSpeedMenu();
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

      <button
        type="button"
        onClick={onToggleHotkeys}
        className={`p-1.5 rounded transition-colors ${
          showHotkeys
            ? 'bg-[#252A35] text-amber-400'
            : 'text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28]'
        }`}
        title="Горячие клавиши плеера (?)"
      >
        <Keyboard className="w-3.5 h-3.5" />
      </button>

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
);
