import React from 'react';
import { Play, Mic, Trash2, CheckCircle2, Crosshair } from 'lucide-react';
import { Character, CueLine } from '../types/studio';
import { formatTimecode } from '../utils/subtitles';

interface CueInspectorPanelProps {
  cue: CueLine | null;
  characters: Character[];
  getCurrentTime?: () => number;
  onUpdateCue: (cueId: string, patch: Partial<CueLine>) => void;
  onDeleteCue: (cueId: string) => void;
  onRecordForCue: (cue: CueLine) => void;
  onPlayTake: (takeId: string) => void;
  onSelectActiveTake: (cueId: string, takeId: string) => void;
  onDeleteTake: (cueId: string, takeId: string) => void;
}

export const CueInspectorPanel: React.FC<CueInspectorPanelProps> = React.memo(
  ({
    cue,
    characters,
    getCurrentTime,
    onUpdateCue,
    onDeleteCue,
    onRecordForCue,
    onPlayTake,
    onSelectActiveTake,
    onDeleteTake,
  }) => {
    if (!cue) {
      return (
        <div className="p-6 text-center text-xs text-[#6C7486]">
          Выберите реплику в списке слева или на таймлайне, чтобы отредактировать текст, тайминг и
          дубли.
        </div>
      );
    }

    const durationSec = Math.max(0.1, cue.endTime - cue.startTime);
    const charCount = cue.text.replace(/\s+/g, ' ').trim().length;
    const cps = Math.round(charCount / durationSec);
    const fastPace = cps > 22;

    const snapStartToPlayhead = () => {
      if (!getCurrentTime) return;
      const t = Number(Math.max(0, getCurrentTime()).toFixed(2));
      onUpdateCue(cue.id, { startTime: t, endTime: Math.max(t + 0.4, cue.endTime) });
    };

    const snapEndToPlayhead = () => {
      if (!getCurrentTime) return;
      const t = Number(Math.max(cue.startTime + 0.3, getCurrentTime()).toFixed(2));
      onUpdateCue(cue.id, { endTime: t });
    };

    return (
      <div className="flex flex-col divide-y divide-[#252A35] text-xs">
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
                Редактор реплики
              </h3>
              <div className="text-[11px] font-mono-tabular text-[#6C7486] mt-0.5 flex items-center gap-1.5">
                <span>{durationSec.toFixed(1)} с</span>
                <span aria-hidden="true">·</span>
                <span className={fastPace ? 'text-amber-400' : 'text-[#9BA4B5]'}>
                  {cps} зн/с{fastPace ? ' (быстро)' : ''}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDeleteCue(cue.id)}
              className="text-[#6C7486] hover:text-red-400 transition-colors flex items-center gap-1 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Удалить</span>
            </button>
          </div>

          <div className="space-y-1">
            <label className="text-[#9BA4B5] block">Персонаж</label>
            <select
              value={cue.characterId}
              onChange={(e) => onUpdateCue(cue.id, { characterId: e.target.value })}
              className="w-full bg-[#0D0F13] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
            >
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[#9BA4B5]">Начало (сек)</label>
                {getCurrentTime && (
                  <button
                    type="button"
                    onClick={snapStartToPlayhead}
                    className="flex items-center gap-0.5 text-[10px] text-amber-400 hover:text-amber-300"
                    title="Установить начало по текущей позиции плейхеда"
                  >
                    <Crosshair className="w-2.5 h-2.5" />
                    <span>Плейхед</span>
                  </button>
                )}
              </div>
              <input
                type="number"
                step={0.1}
                min={0}
                value={cue.startTime}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value) || 0);
                  onUpdateCue(cue.id, { startTime: v, endTime: Math.max(v + 0.3, cue.endTime) });
                }}
                className="w-full font-mono-tabular bg-[#0D0F13] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[#9BA4B5]">Конец (сек)</label>
                {getCurrentTime && (
                  <button
                    type="button"
                    onClick={snapEndToPlayhead}
                    className="flex items-center gap-0.5 text-[10px] text-amber-400 hover:text-amber-300"
                    title="Установить конец по текущей позиции плейхеда"
                  >
                    <Crosshair className="w-2.5 h-2.5" />
                    <span>Плейхед</span>
                  </button>
                )}
              </div>
              <input
                type="number"
                step={0.1}
                min={cue.startTime + 0.2}
                value={cue.endTime}
                onChange={(e) => {
                  const v = Math.max(
                    cue.startTime + 0.2,
                    Number(e.target.value) || cue.startTime + 1
                  );
                  onUpdateCue(cue.id, { endTime: v });
                }}
                className="w-full font-mono-tabular bg-[#0D0F13] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[#9BA4B5] block">Текст субтитров (основной)</label>
            <textarea
              rows={3}
              value={cue.text}
              onChange={(e) => onUpdateCue(cue.id, { text: e.target.value })}
              className="w-full bg-[#0D0F13] border border-[#323948] rounded px-2.5 py-2 text-[#E6EAF2] leading-relaxed focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[#9BA4B5] block">Второй язык / оригинал (EN/RU)</label>
            <textarea
              rows={2}
              value={cue.secondaryText || ''}
              onChange={(e) => onUpdateCue(cue.id, { secondaryText: e.target.value })}
              placeholder="Оригинальная строка для сверки перевода..."
              className="w-full bg-[#0D0F13] border border-[#252A35] rounded px-2.5 py-1.5 text-[#9BA4B5] focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[#9BA4B5] block">Заметка по работе над ошибками</label>
            <input
              type="text"
              value={cue.reviewNote || ''}
              onChange={(e) => onUpdateCue(cue.id, { reviewNote: e.target.value })}
              placeholder="Например: потише в конце, быстрее темп..."
              className="w-full bg-[#0D0F13] border border-[#252A35] rounded px-2.5 py-1.5 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0D0F13] border border-[#252A35] rounded">
            {(
              [
                ['pending', 'Ожидает'],
                ['recorded', 'Записан'],
                ['approved', 'Утверждён'],
              ] as const
            ).map(([st, label]) => (
              <button
                key={st}
                type="button"
                onClick={() => onUpdateCue(cue.id, { status: st })}
                className={`py-1.5 text-[11px] font-medium rounded transition-colors ${
                  cue.status === st
                    ? 'bg-[#252A35] text-amber-400'
                    : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Takes Section */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
                Дубли реплики ({cue.takes.length})
              </h3>
              <p className="text-[11px] text-[#6C7486] font-mono-tabular">
                {formatTimecode(cue.startTime)} → {formatTimecode(cue.endTime)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRecordForCue(cue)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-medium rounded transition-colors whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Записать дубль</span>
            </button>
          </div>

          {cue.takes.length === 0 ? (
            <p className="text-[11px] text-[#6C7486]">
              Пока нет записанных микрофонных дублей для этой реплики.
            </p>
          ) : (
            <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#0D0F13]">
              {cue.takes.map((take) => {
                const isActive = cue.activeTakeId === take.id;
                return (
                  <div key={take.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectActiveTake(cue.id, take.id)}
                      className="flex items-center gap-2 min-w-0 text-left"
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-emerald-400' : 'text-[#323948]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs text-[#E6EAF2] truncate">{take.label}</div>
                        <div className="text-[10px] font-mono-tabular text-[#6C7486]">
                          {take.durationSec.toFixed(1)} с {isActive ? '· активный' : ''}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPlayTake(take.id)}
                        className="p-1.5 text-amber-400 hover:bg-[#1B1F28] rounded"
                        title="Прослушать дубль"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTake(cue.id, take.id)}
                        className="p-1.5 text-[#6C7486] hover:text-red-400 rounded"
                        title="Удалить дубль"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }
);
