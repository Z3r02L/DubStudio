import React, { useState } from 'react';
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Plus,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import {
  BUILTIN_SUBTITLE_PRESETS,
  SUBTITLE_FONT_OPTIONS,
  SubtitleBgMode,
  SubtitlePreset,
  SubtitleStyle,
} from '../types/studio';

interface SubtitleStylerProps {
  style: SubtitleStyle;
  presets: SubtitlePreset[];
  onChange: (next: SubtitleStyle) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
}

export const SubtitleStyler: React.FC<SubtitleStylerProps> = ({
  style,
  presets,
  onChange,
  onSavePreset,
  onDeletePreset,
}) => {
  const [presetName, setPresetName] = useState('');
  const [showPresetForm, setShowPresetForm] = useState(false);

  const patch = <K extends keyof SubtitleStyle>(key: K, value: SubtitleStyle[K]) => {
    onChange({ ...style, [key]: value });
  };

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) return;
    onSavePreset(presetName.trim());
    setPresetName('');
    setShowPresetForm(false);
  };

  return (
    <div className="flex flex-col divide-y divide-[#252A35] text-xs">
      {/* Presets Section */}
      <div className="p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">Пресеты оформления</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange(BUILTIN_SUBTITLE_PRESETS[0].style)}
              className="text-[#9BA4B5] hover:text-[#E6EAF2] transition-colors flex items-center gap-1"
              title="Сбросить стиль"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Сброс</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPresetForm((v) => !v)}
              className="text-amber-400 hover:text-amber-300 transition-colors flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Сохранить</span>
            </button>
          </div>
        </div>

        {showPresetForm && (
          <form onSubmit={handleSavePreset} className="flex gap-1.5">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Название пресета..."
              className="flex-1 bg-[#0D0F13] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 bg-amber-500 text-[#0D0F13] font-semibold rounded hover:bg-amber-400 transition-colors"
            >
              Ок
            </button>
          </form>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          {presets.map((preset) => (
            <div key={preset.id} className="group flex items-center bg-[#1B1F28] border border-[#252A35] rounded overflow-hidden">
              <button
                type="button"
                onClick={() => onChange({ ...preset.style })}
                className="flex-1 px-2.5 py-1.5 text-left text-[#E6EAF2] hover:bg-[#222733] transition-colors truncate"
              >
                {preset.name}
              </button>
              {!preset.builtIn && (
                <button
                  type="button"
                  onClick={() => onDeletePreset(preset.id)}
                  className="px-1.5 py-1.5 text-[#6C7486] hover:text-red-400 transition-colors"
                  title="Удалить пресет"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Typography & Font */}
      <div className="p-4 space-y-3">
        <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">Шрифт и типографика</h3>

        <div className="space-y-1">
          <label className="text-[#9BA4B5] block">Гарнитура</label>
          <select
            value={style.fontFamily}
            onChange={(e) => patch('fontFamily', e.target.value)}
            className="w-full bg-[#0D0F13] border border-[#323948] rounded px-2.5 py-1.5 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
          >
            {SUBTITLE_FONT_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="flex justify-between text-[#9BA4B5]">
              <span>Размер</span>
              <span className="font-mono-tabular text-[#E6EAF2]">{style.fontSize}px</span>
            </div>
            <input
              type="range"
              min={16}
              max={54}
              value={style.fontSize}
              onChange={(e) => patch('fontSize', Number(e.target.value))}
              className="w-full studio-slider"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[#9BA4B5] block">Насыщенность</label>
            <select
              value={style.fontWeight}
              onChange={(e) => patch('fontWeight', Number(e.target.value) as SubtitleStyle['fontWeight'])}
              className="w-full bg-[#0D0F13] border border-[#323948] rounded px-2 py-1 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
            >
              <option value={400}>Regular (400)</option>
              <option value={500}>Medium (500)</option>
              <option value={600}>SemiBold (600)</option>
              <option value={700}>Bold (700)</option>
              <option value={800}>ExtraBold (800)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="flex justify-between text-[#9BA4B5]">
              <span>Интервал букв</span>
              <span className="font-mono-tabular text-[#E6EAF2]">{style.letterSpacing}px</span>
            </div>
            <input
              type="range"
              min={-1}
              max={6}
              step={0.2}
              value={style.letterSpacing}
              onChange={(e) => patch('letterSpacing', Number(e.target.value))}
              className="w-full studio-slider"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[#9BA4B5]">
              <span>Межстрочный</span>
              <span className="font-mono-tabular text-[#E6EAF2]">{style.lineHeight.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={1}
              max={1.8}
              step={0.04}
              value={style.lineHeight}
              onChange={(e) => patch('lineHeight', Number(e.target.value))}
              className="w-full studio-slider"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-[#9BA4B5]">
            <span>Цвет текста</span>
            <input
              type="color"
              value={style.textColor}
              onChange={(e) =>
                onChange({ ...style, textColor: e.target.value, textColorFromActor: false })
              }
              className="w-7 h-6 bg-transparent border border-[#323948] rounded cursor-pointer"
              title="Базовый цвет текста (для ролей без актёра или при отключённой привязке)"
            />
          </label>

          <div className="flex items-center bg-[#0D0F13] border border-[#252A35] rounded p-0.5">
            {([
              ['left', AlignLeft],
              ['center', AlignCenter],
              ['right', AlignRight],
            ] as const).map(([align, Icon]) => (
              <button
                key={align}
                type="button"
                onClick={() => patch('textAlign', align)}
                className={`p-1.5 rounded transition-colors ${
                  style.textAlign === align ? 'bg-[#252A35] text-amber-400' : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
                }`}
                title={`Выравнивание: ${align}`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="flex justify-between text-[#9BA4B5]">
              <span>Отступ снизу</span>
              <span className="font-mono-tabular text-[#E6EAF2]">{style.bottomOffset}%</span>
            </div>
            <input
              type="range"
              min={2}
              max={35}
              value={style.bottomOffset}
              onChange={(e) => patch('bottomOffset', Number(e.target.value))}
              className="w-full studio-slider"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[#9BA4B5]">
              <span>Ширина блока</span>
              <span className="font-mono-tabular text-[#E6EAF2]">{style.maxWidthPercent}%</span>
            </div>
            <input
              type="range"
              min={45}
              max={96}
              value={style.maxWidthPercent}
              onChange={(e) => patch('maxWidthPercent', Number(e.target.value))}
              className="w-full studio-slider"
            />
          </div>
        </div>

        <div className="space-y-1.5 pt-1">
          <label className="flex items-center justify-between cursor-pointer text-[#9BA4B5] hover:text-[#E6EAF2]">
            <span>Цвет субтитров по актёру</span>
            <input
              type="checkbox"
              checked={style.textColorFromActor ?? true}
              onChange={(e) => patch('textColorFromActor', e.target.checked)}
              className="accent-amber-500"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-[#9BA4B5] hover:text-[#E6EAF2]">
            <span>Цвет тени по актёру</span>
            <input
              type="checkbox"
              checked={style.shadowColorFromActor ?? false}
              onChange={(e) =>
                onChange({
                  ...style,
                  shadowColorFromActor: e.target.checked,
                  shadowEnabled: e.target.checked ? true : style.shadowEnabled,
                })
              }
              className="accent-amber-500"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-[#9BA4B5] hover:text-[#E6EAF2]">
            <span>Показывать имя персонажа над строкой</span>
            <input
              type="checkbox"
              checked={style.showSpeakerName}
              onChange={(e) => patch('showSpeakerName', e.target.checked)}
              className="accent-amber-500"
            />
          </label>
          {style.showSpeakerName && (
            <label className="flex items-center justify-between cursor-pointer text-[#9BA4B5] hover:text-[#E6EAF2]">
              <span>Окрашивать имя цветом актёра / роли</span>
              <input
                type="checkbox"
                checked={style.speakerColorFromTrack}
                onChange={(e) => patch('speakerColorFromTrack', e.target.checked)}
                className="accent-amber-500"
              />
            </label>
          )}
          <label className="flex items-center justify-between cursor-pointer text-[#9BA4B5] hover:text-[#E6EAF2]">
            <span>Двуязычный режим (оригинал EN/RU сверху)</span>
            <input
              type="checkbox"
              checked={style.showSecondaryLang}
              onChange={(e) => patch('showSecondaryLang', e.target.checked)}
              className="accent-amber-500"
            />
          </label>
        </div>
      </div>

      {/* Shadow & Outline */}
      <div className="p-4 space-y-3">
        <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">Тень и контур (Outline)</h3>

        <label className="flex items-center justify-between cursor-pointer text-[#9BA4B5]">
          <span>Обводка текста</span>
          <input
            type="checkbox"
            checked={style.outlineEnabled}
            onChange={(e) => patch('outlineEnabled', e.target.checked)}
            className="accent-amber-500"
          />
        </label>

        {style.outlineEnabled && (
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={style.outlineColor}
              onChange={(e) => patch('outlineColor', e.target.value)}
              className="w-7 h-6 bg-transparent border border-[#323948] rounded cursor-pointer shrink-0"
            />
            <div className="flex-1 space-y-1">
              <div className="flex justify-between text-[#9BA4B5]">
                <span>Толщина контура</span>
                <span className="font-mono-tabular text-[#E6EAF2]">{style.outlineWidth.toFixed(1)}px</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={6}
                step={0.5}
                value={style.outlineWidth}
                onChange={(e) => patch('outlineWidth', Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>
          </div>
        )}

        <div className="pt-1 border-t border-[#252A35]/70 space-y-2.5">
          <label className="flex items-center justify-between cursor-pointer text-[#9BA4B5]">
            <span>Тень текста</span>
            <input
              type="checkbox"
              checked={style.shadowEnabled}
              onChange={(e) => patch('shadowEnabled', e.target.checked)}
              className="accent-amber-500"
            />
          </label>

          {style.shadowEnabled && (
            <>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={style.shadowColor}
                  onChange={(e) =>
                    onChange({ ...style, shadowColor: e.target.value, shadowColorFromActor: false })
                  }
                  className="w-7 h-6 bg-transparent border border-[#323948] rounded cursor-pointer shrink-0"
                  title="Базовый цвет тени (для ролей без актёра или при отключённой привязке)"
                />
                <div className="flex-1 space-y-1">
                  <div className="flex justify-between text-[#9BA4B5]">
                    <span>Прозрачность тени</span>
                    <span className="font-mono-tabular text-[#E6EAF2]">{Math.round(style.shadowOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={style.shadowOpacity}
                    onChange={(e) => patch('shadowOpacity', Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-[#9BA4B5]">
                    <span>Сдвиг X</span>
                    <span className="font-mono-tabular text-[#E6EAF2]">{style.shadowOffsetX}</span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    value={style.shadowOffsetX}
                    onChange={(e) => patch('shadowOffsetX', Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[#9BA4B5]">
                    <span>Сдвиг Y</span>
                    <span className="font-mono-tabular text-[#E6EAF2]">{style.shadowOffsetY}</span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    value={style.shadowOffsetY}
                    onChange={(e) => patch('shadowOffsetY', Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[#9BA4B5]">
                    <span>Размытие</span>
                    <span className="font-mono-tabular text-[#E6EAF2]">{style.shadowBlur}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={style.shadowBlur}
                    onChange={(e) => patch('shadowBlur', Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Background / Backdrop */}
      <div className="p-4 space-y-3">
        <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">Бэкграунд (подложка)</h3>

        <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0D0F13] border border-[#252A35] rounded">
          {([
            ['none', 'Без фона'],
            ['box', 'Блок'],
            ['per-line', 'Построчно'],
          ] as Array<[SubtitleBgMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => patch('bgMode', mode)}
              className={`py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                style.bgMode === mode ? 'bg-[#252A35] text-amber-400' : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {style.bgMode !== 'none' && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={style.bgColor}
                onChange={(e) => patch('bgColor', e.target.value)}
                className="w-7 h-6 bg-transparent border border-[#323948] rounded cursor-pointer shrink-0"
              />
              <div className="flex-1 space-y-1">
                <div className="flex justify-between text-[#9BA4B5]">
                  <span>Плотность фона</span>
                  <span className="font-mono-tabular text-[#E6EAF2]">{Math.round(style.bgOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={style.bgOpacity}
                  onChange={(e) => patch('bgOpacity', Number(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex justify-between text-[#9BA4B5]">
                  <span>Отступ X</span>
                  <span className="font-mono-tabular text-[#E6EAF2]">{style.bgPaddingX}px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={32}
                  value={style.bgPaddingX}
                  onChange={(e) => patch('bgPaddingX', Number(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[#9BA4B5]">
                  <span>Отступ Y</span>
                  <span className="font-mono-tabular text-[#E6EAF2]">{style.bgPaddingY}px</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={20}
                  value={style.bgPaddingY}
                  onChange={(e) => patch('bgPaddingY', Number(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex justify-between text-[#9BA4B5]">
                  <span>Скругление</span>
                  <span className="font-mono-tabular text-[#E6EAF2]">{style.bgRadius}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={style.bgRadius}
                  onChange={(e) => patch('bgRadius', Number(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[#9BA4B5]">
                  <span>Размытие фона</span>
                  <span className="font-mono-tabular text-[#E6EAF2]">{style.bgBlur}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={16}
                  value={style.bgBlur}
                  onChange={(e) => patch('bgBlur', Number(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
