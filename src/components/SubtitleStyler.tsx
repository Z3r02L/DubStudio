import React, { useState } from 'react';
import { AlignLeft, AlignCenter, AlignRight, Plus, Trash2, RotateCcw } from 'lucide-react';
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

const StyleSlider: React.FC<{
  label: string;
  valueText: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, valueText, min, max, step = 1, value, onChange }) => (
  <div className="space-y-1">
    <div className="flex justify-between text-[#9BA4B5]">
      <span>{label}</span>
      <span className="font-mono-tabular text-[#E6EAF2]">{valueText}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full studio-slider"
    />
  </div>
);

const StyleToggle: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <label className="flex items-center justify-between gap-2 cursor-pointer text-[#9BA4B5] hover:text-[#E6EAF2]">
    <span>{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="accent-amber-500 shrink-0"
    />
  </label>
);

function isPresetActive(a: SubtitleStyle, b: SubtitleStyle): boolean {
  return (
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.fontWeight === b.fontWeight &&
    a.bgMode === b.bgMode &&
    a.outlineEnabled === b.outlineEnabled &&
    a.shadowEnabled === b.shadowEnabled &&
    a.textColor === b.textColor
  );
}

export const SubtitleStyler: React.FC<SubtitleStylerProps> = React.memo(
  ({ style, presets, onChange, onSavePreset, onDeletePreset }) => {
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
            <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
              Пресеты оформления
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChange(BUILTIN_SUBTITLE_PRESETS[0].style)}
                className="text-[#9BA4B5] hover:text-[#E6EAF2] transition-colors flex items-center gap-1 whitespace-nowrap"
                title="Сбросить стиль"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Сброс</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPresetForm((v) => !v)}
                className="text-amber-400 hover:text-amber-300 transition-colors flex items-center gap-1 whitespace-nowrap"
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
                autoFocus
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
            {presets.map((preset) => {
              const active = isPresetActive(style, preset.style);
              return (
                <div
                  key={preset.id}
                  className={`group flex items-center rounded overflow-hidden border transition-colors ${
                    active
                      ? 'bg-[#252A35] border-amber-500/60'
                      : 'bg-[#1B1F28] border-[#252A35] hover:border-[#323948]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onChange({ ...preset.style })}
                    className={`flex-1 px-2.5 py-1.5 text-left transition-colors truncate ${
                      active ? 'text-amber-300 font-medium' : 'text-[#E6EAF2] hover:bg-[#222733]'
                    }`}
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
              );
            })}
          </div>
        </div>

        {/* Typography & Font */}
        <div className="p-4 space-y-3">
          <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
            Шрифт и типографика
          </h3>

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
            <StyleSlider
              label="Размер"
              valueText={`${style.fontSize}px`}
              min={16}
              max={54}
              value={style.fontSize}
              onChange={(v) => patch('fontSize', v)}
            />
            <div className="space-y-1">
              <label className="text-[#9BA4B5] block">Насыщенность</label>
              <select
                value={style.fontWeight}
                onChange={(e) =>
                  patch('fontWeight', Number(e.target.value) as SubtitleStyle['fontWeight'])
                }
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
            <StyleSlider
              label="Интервал букв"
              valueText={`${style.letterSpacing}px`}
              min={-1}
              max={6}
              step={0.2}
              value={style.letterSpacing}
              onChange={(v) => patch('letterSpacing', v)}
            />
            <StyleSlider
              label="Межстрочный"
              valueText={style.lineHeight.toFixed(2)}
              min={1}
              max={1.8}
              step={0.04}
              value={style.lineHeight}
              onChange={(v) => patch('lineHeight', v)}
            />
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
              {(
                [
                  ['left', AlignLeft],
                  ['center', AlignCenter],
                  ['right', AlignRight],
                ] as const
              ).map(([align, Icon]) => (
                <button
                  key={align}
                  type="button"
                  onClick={() => patch('textAlign', align)}
                  className={`p-1.5 rounded transition-colors ${
                    style.textAlign === align
                      ? 'bg-[#252A35] text-amber-400'
                      : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
                  }`}
                  title={`Выравнивание: ${align}`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <StyleSlider
              label="Отступ снизу"
              valueText={`${style.bottomOffset}%`}
              min={2}
              max={35}
              value={style.bottomOffset}
              onChange={(v) => patch('bottomOffset', v)}
            />
            <StyleSlider
              label="Ширина блока"
              valueText={`${style.maxWidthPercent}%`}
              min={45}
              max={96}
              value={style.maxWidthPercent}
              onChange={(v) => patch('maxWidthPercent', v)}
            />
          </div>

          <div className="space-y-1.5 pt-1">
            <StyleToggle
              label="Цвет субтитров по актёру"
              checked={style.textColorFromActor ?? true}
              onChange={(checked) => patch('textColorFromActor', checked)}
            />
            <StyleToggle
              label="Цвет тени по актёру"
              checked={style.shadowColorFromActor ?? false}
              onChange={(checked) =>
                onChange({
                  ...style,
                  shadowColorFromActor: checked,
                  shadowEnabled: checked ? true : style.shadowEnabled,
                })
              }
            />
            <StyleToggle
              label="Показывать имя персонажа над строкой"
              checked={style.showSpeakerName}
              onChange={(checked) => patch('showSpeakerName', checked)}
            />
            {style.showSpeakerName && (
              <StyleToggle
                label="Окрашивать имя цветом актёра / роли"
                checked={style.speakerColorFromTrack}
                onChange={(checked) => patch('speakerColorFromTrack', checked)}
              />
            )}
            <StyleToggle
              label="Двуязычный режим (оригинал EN/RU сверху)"
              checked={style.showSecondaryLang}
              onChange={(checked) => patch('showSecondaryLang', checked)}
            />
          </div>
        </div>

        {/* Shadow & Outline */}
        <div className="p-4 space-y-3">
          <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
            Тень и контур (Outline)
          </h3>

          <StyleToggle
            label="Обводка текста"
            checked={style.outlineEnabled}
            onChange={(checked) => patch('outlineEnabled', checked)}
          />

          {style.outlineEnabled && (
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={style.outlineColor}
                onChange={(e) => patch('outlineColor', e.target.value)}
                className="w-7 h-6 bg-transparent border border-[#323948] rounded cursor-pointer shrink-0"
              />
              <div className="flex-1">
                <StyleSlider
                  label="Толщина контура"
                  valueText={`${style.outlineWidth.toFixed(1)}px`}
                  min={0.5}
                  max={6}
                  step={0.5}
                  value={style.outlineWidth}
                  onChange={(v) => patch('outlineWidth', v)}
                />
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-[#252A35]/70 space-y-2.5">
            <StyleToggle
              label="Тень текста"
              checked={style.shadowEnabled}
              onChange={(checked) => patch('shadowEnabled', checked)}
            />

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
                  <div className="flex-1">
                    <StyleSlider
                      label="Прозрачность тени"
                      valueText={`${Math.round(style.shadowOpacity * 100)}%`}
                      min={0}
                      max={1}
                      step={0.05}
                      value={style.shadowOpacity}
                      onChange={(v) => patch('shadowOpacity', v)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <StyleSlider
                    label="Сдвиг X"
                    valueText={String(style.shadowOffsetX)}
                    min={-12}
                    max={12}
                    value={style.shadowOffsetX}
                    onChange={(v) => patch('shadowOffsetX', v)}
                  />
                  <StyleSlider
                    label="Сдвиг Y"
                    valueText={String(style.shadowOffsetY)}
                    min={-12}
                    max={12}
                    value={style.shadowOffsetY}
                    onChange={(v) => patch('shadowOffsetY', v)}
                  />
                  <StyleSlider
                    label="Размытие"
                    valueText={String(style.shadowBlur)}
                    min={0}
                    max={24}
                    value={style.shadowBlur}
                    onChange={(v) => patch('shadowBlur', v)}
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {/* Background / Backdrop */}
        <div className="p-4 space-y-3">
          <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
            Бэкграунд (подложка)
          </h3>

          <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0D0F13] border border-[#252A35] rounded">
            {(
              [
                ['none', 'Без фона'],
                ['box', 'Блок'],
                ['per-line', 'Построчно'],
              ] as Array<[SubtitleBgMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => patch('bgMode', mode)}
                className={`py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  style.bgMode === mode
                    ? 'bg-[#252A35] text-amber-400'
                    : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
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
                <div className="flex-1">
                  <StyleSlider
                    label="Плотность фона"
                    valueText={`${Math.round(style.bgOpacity * 100)}%`}
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={style.bgOpacity}
                    onChange={(v) => patch('bgOpacity', v)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <StyleSlider
                  label="Отступ X"
                  valueText={`${style.bgPaddingX}px`}
                  min={4}
                  max={32}
                  value={style.bgPaddingX}
                  onChange={(v) => patch('bgPaddingX', v)}
                />
                <StyleSlider
                  label="Отступ Y"
                  valueText={`${style.bgPaddingY}px`}
                  min={2}
                  max={20}
                  value={style.bgPaddingY}
                  onChange={(v) => patch('bgPaddingY', v)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <StyleSlider
                  label="Скругление"
                  valueText={`${style.bgRadius}px`}
                  min={0}
                  max={20}
                  value={style.bgRadius}
                  onChange={(v) => patch('bgRadius', v)}
                />
                <StyleSlider
                  label="Размытие фона"
                  valueText={`${style.bgBlur}px`}
                  min={0}
                  max={16}
                  value={style.bgBlur}
                  onChange={(v) => patch('bgBlur', v)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
);
