import React from 'react';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';
import { SUBTITLE_FONT_OPTIONS, SubtitlePreset, SubtitleStyle } from '../types/studio';
import {
  StyleSlider,
  StyleToggle,
  SubtitleEffectsSection,
  SubtitlePresetsSection,
} from './subtitle/SubtitleStylePrimitives';

interface SubtitleStylerProps {
  style: SubtitleStyle;
  presets: SubtitlePreset[];
  onChange: (next: SubtitleStyle) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
}

export const SubtitleStyler: React.FC<SubtitleStylerProps> = React.memo(
  ({ style, presets, onChange, onSavePreset, onDeletePreset }) => {
    const patch = <K extends keyof SubtitleStyle>(key: K, value: SubtitleStyle[K]) => {
      onChange({ ...style, [key]: value });
    };

    return (
      <div className="flex flex-col divide-y divide-[#252A35] text-xs">
        <SubtitlePresetsSection
          style={style}
          presets={presets}
          onChange={onChange}
          onSavePreset={onSavePreset}
          onDeletePreset={onDeletePreset}
        />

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

        <SubtitleEffectsSection style={style} onChange={onChange} patch={patch} />
      </div>
    );
  }
);
