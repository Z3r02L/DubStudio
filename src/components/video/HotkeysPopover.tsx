import React from 'react';
import { Keyboard, X } from 'lucide-react';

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

interface HotkeysPopoverProps {
  onClose: () => void;
}

export const HotkeysPopover: React.FC<HotkeysPopoverProps> = ({ onClose }) => (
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
          onClick={onClose}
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
);
