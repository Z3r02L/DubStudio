import React, { useRef, useState } from 'react';
import { Upload, Trash2, CheckCircle2, Sliders } from 'lucide-react';
import { SessionAudioTrack, VoiceActor } from '../../types/studio';
import { formatTimecode } from '../../utils/subtitles';

interface MultiTrackMixerPanelProps {
  actors: VoiceActor[];
  audioTracks: SessionAudioTrack[];
  onImportAudioTracks: (files: FileList) => Promise<void>;
  onUpdateAudioTrack: (trackId: string, patch: Partial<SessionAudioTrack>) => void;
  onDeleteAudioTrack: (trackId: string) => void;
}

export const MultiTrackMixerPanel: React.FC<MultiTrackMixerPanelProps> = ({
  actors,
  audioTracks,
  onImportAudioTracks,
  onUpdateAudioTrack,
  onDeleteAudioTrack,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  return (
    <div className="lg:col-span-5 space-y-5">
      {/* Multi-Track Import (Craig Bot / OBS / Local Stems) with Drag & Drop */}
      <div className="p-5 bg-[#14171D] border border-[#252A35] rounded space-y-3">
        <div>
          <h3 className="font-display font-semibold text-sm text-[#E6EAF2]">
            Импорт раздельных дорожек (Craig Bot / WAV)
          </h3>
          <p className="text-xs text-[#9BA4B5] mt-0.5">
            Загрузите или перетащите несколько аудиофайлов друзей — каждый ляжет на свою синхронную
            дорожку таймлайна.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.wav,.ogg,.mp3,.flac,.webm"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void onImportAudioTracks(e.target.files);
            }
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              void onImportAudioTracks(e.dataTransfer.files);
            }
          }}
          className={`w-full py-5 px-4 border border-dashed rounded flex flex-col items-center justify-center gap-2 text-xs transition-colors ${
            isDragging
              ? 'border-amber-400 bg-amber-500/10 text-[#E6EAF2]'
              : 'border-[#323948] hover:border-amber-500/70 bg-[#0D0F13] text-[#9BA4B5] hover:text-[#E6EAF2]'
          }`}
        >
          <Upload className="w-5 h-5 text-amber-400" />
          <span>
            {isDragging
              ? 'Отпустите файлы для импорта на таймлайн'
              : 'Выбрать или перетащить аудиодорожки (WAV, OGG, MP3, FLAC)'}
          </span>
          <span className="text-[11px] text-[#6C7486]">
            Поддерживается множественный выбор сразу на всю компанию
          </span>
        </button>
      </div>

      {/* Mounted Discord / Multi-Track Audio Mixer & Ping Sync */}
      <div className="p-5 bg-[#14171D] border border-[#252A35] rounded space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-amber-400" />
            <h3 className="font-display font-semibold text-sm text-[#E6EAF2]">
              Дорожки компании на таймлайне ({audioTracks.length})
            </h3>
          </div>
          <span className="text-[11px] text-[#6C7486]">Синхронизация пинга ±мс</span>
        </div>

        {audioTracks.length === 0 ? (
          <p className="text-xs text-[#6C7486] py-3">
            Здесь появятся раздельные аудиодорожки участников после записи из Discord или импорта
            файлов. Вы сможете отрегулировать громкость каждого друга, сдвинуть задержку по
            миллисекундам и экспортировать видео с переозвучкой.
          </p>
        ) : (
          <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#0D0F13]">
            {audioTracks.map((tr) => (
              <div key={tr.id} className="p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-5 rounded-[2px] shrink-0"
                      style={{ backgroundColor: tr.color }}
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-[#E6EAF2] truncate">{tr.speakerName}</div>
                      <div className="text-[10px] font-mono-tabular text-[#6C7486]">
                        {tr.source === 'discord' ? 'Discord' : 'Импорт'} · старт{' '}
                        {formatTimecode(tr.startTime)} · {tr.durationSec} с
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateAudioTrack(tr.id, { muted: !tr.muted })}
                      className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded border ${
                        tr.muted
                          ? 'bg-red-500/20 border-red-500/60 text-red-300'
                          : 'bg-[#14171D] border-[#252A35] text-[#9BA4B5]'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateAudioTrack(tr.id, { solo: !tr.solo })}
                      className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded border ${
                        tr.solo
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                          : 'bg-[#14171D] border-[#252A35] text-[#9BA4B5]'
                      }`}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAudioTrack(tr.id)}
                      className="p-1 text-[#6C7486] hover:text-red-400"
                      title="Удалить дорожку"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9BA4B5]">
                      <span>Громкость</span>
                      <span className="font-mono-tabular text-[#E6EAF2]">
                        {Math.round(tr.volume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={tr.volume}
                      onChange={(e) =>
                        onUpdateAudioTrack(tr.id, { volume: Number(e.target.value) })
                      }
                      className="w-full studio-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9BA4B5]">
                      <span>Компенсация пинга</span>
                      <span className="font-mono-tabular text-amber-300">
                        {tr.offsetMs >= 0 ? `+${tr.offsetMs}` : tr.offsetMs} мс
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-1500}
                      max={1500}
                      step={10}
                      value={tr.offsetMs}
                      onChange={(e) =>
                        onUpdateAudioTrack(tr.id, { offsetMs: Number(e.target.value) })
                      }
                      className="w-full studio-slider"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#9BA4B5]">
                  <span>Актёр в проекте:</span>
                  <select
                    value={tr.actorId || ''}
                    onChange={(e) =>
                      onUpdateAudioTrack(tr.id, { actorId: e.target.value || null })
                    }
                    className="bg-[#14171D] border border-[#252A35] rounded px-2 py-1 text-[11px] text-[#E6EAF2]"
                  >
                    <option value="">Без привязки</option>
                    {actors.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}

        {audioTracks.length > 0 && (
          <div className="flex items-center gap-2 text-[11px] text-emerald-400 pt-1">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Готово к прослушиванию на монтажном экране и экспорту отдельных WAV / памятного видео.
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
