import React, { useRef } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  Crosshair,
  Globe,
  Plus,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ActorConflict } from '../../types/studio';

interface TimelineToolbarProps {
  compact: boolean;
  groupBy: 'character' | 'actor';
  onChangeGroupBy: (mode: 'character' | 'actor') => void;
  followPlayhead: boolean;
  onToggleFollowPlayhead: () => void;
  charactersCount: number;
  actorsCount: number;
  cuesCount: number;
  conflicts: ActorConflict[];
  pxPerSec: number;
  onChangePxPerSec: React.Dispatch<React.SetStateAction<number>>;
  onSeek: (timeSec: number) => void;
  onShiftAllCues?: (deltaSec: number) => void;
  onSyncCuesToPlayhead?: () => void;
  onImportAudioTracks: (files: FileList) => void;
  onOpenAudioTimingsModal: (initialTab: 'extract' | 'online') => void;
}

export const TimelineToolbar: React.FC<TimelineToolbarProps> = React.memo(
  ({
    compact,
    groupBy,
    onChangeGroupBy,
    followPlayhead,
    onToggleFollowPlayhead,
    charactersCount,
    actorsCount,
    cuesCount,
    conflicts,
    pxPerSec,
    onChangePxPerSec,
    onSeek,
    onShiftAllCues,
    onSyncCuesToPlayhead,
    onImportAudioTracks,
    onOpenAudioTimingsModal,
  }) => {
    const audioInputRef = useRef<HTMLInputElement | null>(null);

    return (
      <div
        className={`flex items-center justify-between gap-3 bg-[#14171D] border-b border-[#252A35] text-xs ${
          compact ? 'px-3 py-1' : 'px-4 py-1.5'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-display font-semibold text-[#E6EAF2] whitespace-nowrap text-[11px] sm:text-xs">
            {compact ? 'Таймлайн' : 'Таймлайн озвучки'}
          </span>

          <div className="flex items-center p-0.5 bg-[#0D0F13] border border-[#252A35] rounded">
            <button
              type="button"
              onClick={() => onChangeGroupBy('character')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                groupBy === 'character'
                  ? 'bg-[#252A35] text-amber-400'
                  : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              {compact ? `Персонажи (${charactersCount})` : `По персонажам (${charactersCount})`}
            </button>
            <button
              type="button"
              onClick={() => onChangeGroupBy('actor')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                groupBy === 'actor'
                  ? 'bg-[#252A35] text-amber-400'
                  : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              {compact ? `Актёры (${actorsCount})` : `По актёрам (${actorsCount})`}
            </button>
          </div>

          {cuesCount > 0 && (onShiftAllCues || onSyncCuesToPlayhead) && (
            <div className="hidden md:flex items-center gap-1 pl-2 border-l border-[#252A35]">
              {onShiftAllCues && (
                <>
                  <button
                    type="button"
                    onClick={() => onShiftAllCues(-0.5)}
                    className="px-1.5 py-0.5 text-[10px] font-mono-tabular bg-[#0D0F13] border border-[#252A35] hover:border-amber-500/60 text-[#9BA4B5] hover:text-[#E6EAF2] rounded whitespace-nowrap"
                    title="Сдвинуть все субтитры раньше на 0.5 сек"
                  >
                    −0.5с
                  </button>
                  <button
                    type="button"
                    onClick={() => onShiftAllCues(0.5)}
                    className="px-1.5 py-0.5 text-[10px] font-mono-tabular bg-[#0D0F13] border border-[#252A35] hover:border-amber-500/60 text-[#9BA4B5] hover:text-[#E6EAF2] rounded whitespace-nowrap"
                    title="Сдвинуть все субтитры позже на 0.5 сек"
                  >
                    +0.5с
                  </button>
                </>
              )}
              {onSyncCuesToPlayhead && (
                <button
                  type="button"
                  onClick={onSyncCuesToPlayhead}
                  className="px-2 py-0.5 text-[10px] bg-[#0D0F13] border border-[#252A35] hover:border-amber-500/60 text-amber-400 hover:text-amber-300 rounded whitespace-nowrap"
                  title="Привязать выбранную (или первую) реплику к текущей позиции плейхеда и сдвинуть всю дорожку субтитров"
                >
                  К плейхеду
                </button>
              )}
            </div>
          )}

          {conflicts.length > 0 && (
            <button
              type="button"
              onClick={() => onSeek(conflicts[0].timeSec)}
              className="flex items-center gap-1.5 text-[11px] text-red-400 hover:text-red-300 transition-colors whitespace-nowrap"
              title="Перейти к первому конфликту ролей одного актёра"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {compact ? `Конфликты: ${conflicts.length}` : `Конфликты актёров: ${conflicts.length}`}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,.wav,.ogg,.mp3,.flac,.webm"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onImportAudioTracks(e.target.files);
              }
              e.target.value = '';
            }}
          />
          {!compact && (
            <>
              <button
                type="button"
                onClick={() => onOpenAudioTimingsModal('extract')}
                className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-medium transition-colors whitespace-nowrap"
                title="Вытащить тайминги озвучки и аудиодорожку из видео или файла"
              >
                <AudioWaveform className="w-3.5 h-3.5" />
                <span>Тайминги из видео</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenAudioTimingsModal('online')}
                className="flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300 font-medium transition-colors whitespace-nowrap"
                title="Загрузить онлайн-аудиодорожку и расставить по таймлайну"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Онлайн-аудио</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className="flex items-center gap-1 text-[11px] text-[#9BA4B5] hover:text-[#E6EAF2] transition-colors whitespace-nowrap"
            title="Импортировать локальные аудиодорожки (WAV/OGG из Discord или Craig Bot)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{compact ? 'Аудио' : 'Локальное аудио'}</span>
          </button>

          <div className="flex items-center gap-1.5 pl-3 border-l border-[#252A35]">
            <button
              type="button"
              onClick={onToggleFollowPlayhead}
              className={`p-1 rounded transition-colors ${
                followPlayhead
                  ? 'bg-[#252A35] text-amber-400'
                  : 'text-[#6C7486] hover:text-[#E6EAF2]'
              }`}
              title={
                followPlayhead
                  ? 'Автопрокрутка за плейхедом включена (нажмите, чтобы отключить)'
                  : 'Включить автопрокрутку таймлайна за плейхедом'
              }
              aria-label="Автопрокрутка за плейхедом"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangePxPerSec((p) => Math.max(8, p - 6))}
              className="p-1 text-[#9BA4B5] hover:text-[#E6EAF2] rounded"
              title="Отдалить масштаб (Ctrl + колёсико)"
              aria-label="Отдалить масштаб"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={8}
              max={85}
              value={pxPerSec}
              onChange={(e) => onChangePxPerSec(Number(e.target.value))}
              className="w-20 studio-slider"
              aria-label="Масштаб таймлайна"
            />
            <button
              type="button"
              onClick={() => onChangePxPerSec((p) => Math.min(85, p + 6))}
              className="p-1 text-[#9BA4B5] hover:text-[#E6EAF2] rounded"
              title="Приблизить масштаб (Ctrl + колёсико)"
              aria-label="Приблизить масштаб"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }
);
