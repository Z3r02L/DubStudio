import React from 'react';
import { AudioWaveform, Sparkles } from 'lucide-react';
import type { VadSettings } from './ExtractTimingsTab';

interface ExtractionMethodPanelProps {
  analysisMethod: 'vad' | 'ai';
  onChangeAnalysisMethod: (method: 'vad' | 'ai') => void;
  vadSettings: VadSettings;
  onChangeVadSettings: React.Dispatch<React.SetStateAction<VadSettings>>;
  aiLang: 'auto' | 'ru' | 'en';
  onChangeAiLang: (lang: 'auto' | 'ru' | 'en') => void;
  rangeStartSec: number;
  onChangeRangeStartSec: (sec: number) => void;
  rangeEndSec: number;
  onChangeRangeEndSec: (sec: number) => void;
  showMountCheckbox: boolean;
  mountExtractedAudio: boolean;
  onChangeMountExtractedAudio: (checked: boolean) => void;
  busy: boolean;
  hasPreview: boolean;
  onRunExtraction: () => void;
}

export const ExtractionMethodPanel: React.FC<ExtractionMethodPanelProps> = ({
  analysisMethod,
  onChangeAnalysisMethod,
  vadSettings,
  onChangeVadSettings,
  aiLang,
  onChangeAiLang,
  rangeStartSec,
  onChangeRangeStartSec,
  rangeEndSec,
  onChangeRangeEndSec,
  showMountCheckbox,
  mountExtractedAudio,
  onChangeMountExtractedAudio,
  busy,
  hasPreview,
  onRunExtraction,
}) => (
  <div className="space-y-2.5">
    <div className="text-[11px] font-medium text-[#9BA4B5] uppercase tracking-wider">
      2. Способ извлечения таймингов озвучки
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <button
        type="button"
        onClick={() => onChangeAnalysisMethod('vad')}
        className={`p-3 rounded border text-left transition-colors ${
          analysisMethod === 'vad'
            ? 'border-amber-500/70 bg-amber-500/10'
            : 'border-[#252A35] bg-[#0D0F13] hover:border-[#3A4252]'
        }`}
      >
        <div className="flex items-center gap-1.5 font-semibold text-[#E6EAF2]">
          <AudioWaveform className="w-3.5 h-3.5 text-amber-400" />
          Быстрый анализ по волне (VAD)
        </div>
        <p className="text-[11px] text-[#9BA4B5] mt-1">
          Мгновенно находит речевые интервалы по всей серии (фильтр 300–3400 Гц) и раскладывает голоса по цветным дорожкам персонажей.
        </p>
      </button>

      <button
        type="button"
        onClick={() => onChangeAnalysisMethod('ai')}
        className={`p-3 rounded border text-left transition-colors ${
          analysisMethod === 'ai'
            ? 'border-amber-500/70 bg-amber-500/10'
            : 'border-[#252A35] bg-[#0D0F13] hover:border-[#3A4252]'
        }`}
      >
        <div className="flex items-center gap-1.5 font-semibold text-[#E6EAF2]">
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          Распознавание речи + ролей (ИИ)
        </div>
        <p className="text-[11px] text-[#9BA4B5] mt-1">
          Извлекает точный текст диалогов, имена говорящих и тайминги фрагмента (до 4 мин за проход).
        </p>
      </button>
    </div>

    {analysisMethod === 'vad' ? (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded bg-[#0D0F13] border border-[#252A35]">
        <label className="space-y-1">
          <div className="flex justify-between text-[11px] text-[#9BA4B5]">
            <span>Чувствительность</span>
            <span className="font-mono-tabular text-[#E6EAF2]">
              {Math.round(vadSettings.sensitivity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.15}
            max={0.85}
            step={0.05}
            value={vadSettings.sensitivity}
            onChange={(e) =>
              onChangeVadSettings((s) => ({ ...s, sensitivity: Number(e.target.value) }))
            }
            className="w-full accent-amber-400"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between text-[11px] text-[#9BA4B5]">
            <span>Мин. пауза</span>
            <span className="font-mono-tabular text-[#E6EAF2]">
              {vadSettings.minPauseSec.toFixed(2)}с
            </span>
          </div>
          <input
            type="range"
            min={0.2}
            max={1.2}
            step={0.05}
            value={vadSettings.minPauseSec}
            onChange={(e) =>
              onChangeVadSettings((s) => ({ ...s, minPauseSec: Number(e.target.value) }))
            }
            className="w-full accent-amber-400"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between text-[11px] text-[#9BA4B5]">
            <span>Мин. реплика</span>
            <span className="font-mono-tabular text-[#E6EAF2]">
              {vadSettings.minCueSec.toFixed(2)}с
            </span>
          </div>
          <input
            type="range"
            min={0.3}
            max={1.4}
            step={0.05}
            value={vadSettings.minCueSec}
            onChange={(e) =>
              onChangeVadSettings((s) => ({ ...s, minCueSec: Number(e.target.value) }))
            }
            className="w-full accent-amber-400"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between text-[11px] text-[#9BA4B5]">
            <span>Голосов (ролей)</span>
            <span className="font-mono-tabular text-[#E6EAF2]">{vadSettings.speakerCount}</span>
          </div>
          <input
            type="range"
            min={1}
            max={6}
            step={1}
            value={vadSettings.speakerCount}
            onChange={(e) =>
              onChangeVadSettings((s) => ({ ...s, speakerCount: Number(e.target.value) }))
            }
            className="w-full accent-amber-400"
          />
        </label>
      </div>
    ) : (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded bg-[#0D0F13] border border-[#252A35]">
        <label className="space-y-1">
          <span className="text-[11px] text-[#9BA4B5]">Язык распознавания</span>
          <select
            value={aiLang}
            onChange={(e) => onChangeAiLang(e.target.value as 'auto' | 'ru' | 'en')}
            className="w-full bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2]"
          >
            <option value="ru">Русский (приоритет RU)</option>
            <option value="en">Английский (EN)</option>
            <option value="auto">Автоопределение</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#9BA4B5]">Начало фрагмента (сек)</span>
          <input
            type="number"
            min={0}
            step={5}
            value={rangeStartSec}
            onChange={(e) => onChangeRangeStartSec(Math.max(0, Number(e.target.value) || 0))}
            className="w-full bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] font-mono-tabular"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#9BA4B5]">Конец (макс. +240с)</span>
          <input
            type="number"
            min={rangeStartSec + 5}
            max={rangeStartSec + 240}
            step={5}
            value={rangeEndSec}
            onChange={(e) =>
              onChangeRangeEndSec(
                Math.min(
                  rangeStartSec + 240,
                  Math.max(rangeStartSec + 5, Number(e.target.value) || 60)
                )
              )
            }
            className="w-full bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] font-mono-tabular"
          />
        </label>
      </div>
    )}

    {showMountCheckbox && (
      <label className="flex items-center gap-2 text-[11px] text-[#C8D0E0] cursor-pointer">
        <input
          type="checkbox"
          checked={mountExtractedAudio}
          onChange={(e) => onChangeMountExtractedAudio(e.target.checked)}
          className="accent-amber-400"
        />
        <span>Также добавить извлечённую аудиодорожку (с волной) на таймлайн</span>
      </label>
    )}

    <div className="flex items-center gap-2 pt-1">
      <button
        type="button"
        disabled={busy}
        onClick={onRunExtraction}
        className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0D0F13] font-semibold rounded transition-colors flex items-center gap-1.5"
      >
        <AudioWaveform className="w-3.5 h-3.5" />
        {hasPreview ? 'Пересчитать тайминги' : 'Извлечь тайминги'}
      </button>
    </div>
  </div>
);
