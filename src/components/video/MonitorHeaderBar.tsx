import React, { useRef } from 'react';
import {
  AudioWaveform,
  Columns3,
  Film,
  Link2,
  Monitor,
  PanelBottom,
} from 'lucide-react';
import { EpisodeMeta, OnlineVideoSource } from '../../types/studio';
import type { EditorLayoutPreset } from '../VideoMonitor';

const LAYOUT_OPTIONS: Array<{
  id: EditorLayoutPreset;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  hint: string;
}> = [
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
];

interface MonitorHeaderBarProps {
  meta: EpisodeMeta;
  videoUrl: string | null;
  videoSourceKind?: 'hls' | 'mp4' | 'youtube' | 'local' | null;
  videoLabel?: string;
  onlineVideos: OnlineVideoSource[];
  editorLayout: EditorLayoutPreset;
  isFullscreen: boolean;
  onEditorLayoutChange: (layout: EditorLayoutPreset) => void;
  onSelectOnlineVideo: (source: OnlineVideoSource) => void;
  onOpenVideoUrlPrompt: () => void;
  onOpenExtractTimings: () => void;
  onUploadVideoFile: (file: File) => void;
}

export const MonitorHeaderBar: React.FC<MonitorHeaderBarProps> = React.memo(
  ({
    meta,
    videoUrl,
    videoSourceKind,
    videoLabel,
    onlineVideos,
    editorLayout,
    isFullscreen,
    onEditorLayoutChange,
    onSelectOnlineVideo,
    onOpenVideoUrlPrompt,
    onOpenExtractTimings,
    onUploadVideoFile,
  }) => {
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    return (
      <div className="flex items-center justify-between gap-3 px-4 py-1.5 border-b border-[#252A35] bg-[#14171D] text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-[#E6EAF2] truncate">
            {meta.titleRu || meta.titleEn}
          </span>
          <span className="text-[#6C7486]" aria-hidden="true">
            ·
          </span>
          <span className="font-mono-tabular text-[#9BA4B5] whitespace-nowrap">
            S{String(meta.season).padStart(2, '0')}E{String(meta.episode).padStart(2, '0')}
          </span>
          {videoLabel && (
            <>
              <span className="text-[#6C7486] hidden 2xl:inline" aria-hidden="true">
                ·
              </span>
              <span className="text-amber-400/90 truncate hidden 2xl:inline max-w-[180px]">
                {videoLabel}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {!isFullscreen && (
            <div
              className="flex items-center p-0.5 bg-[#0D0F13] border border-[#252A35] rounded"
              role="group"
              aria-label="Режим интерфейса монтажа"
            >
              {LAYOUT_OPTIONS.map(({ id, label, icon: Icon, hint }) => {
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

          <span className="text-[#252A35] hidden sm:inline" aria-hidden="true">
            |
          </span>

          <button
            type="button"
            onClick={onOpenExtractTimings}
            className="flex items-center gap-1 text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap"
            title="Вытащить аудиодорожку и тайминги озвучки из видео"
          >
            <AudioWaveform className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Тайминги</span>
          </button>

          <span className="text-[#252A35] hidden sm:inline" aria-hidden="true">
            |
          </span>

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
    );
  }
);
