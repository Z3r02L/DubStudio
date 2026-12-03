import React, { useCallback, useRef, useState } from 'react';
import { Headphones, Volume1, Volume2, VolumeX } from 'lucide-react';

export interface VerticalVolumeControlProps {
  label: string;
  shortLabel: string;
  value: number;
  max: number;
  accentHex: string;
  iconKind: 'original' | 'dub';
  shortcutHint: string;
  onChange: (value: number) => void;
  onToggleMute: () => void;
}

export const VerticalVolumeControl: React.FC<VerticalVolumeControlProps> = ({
  label,
  shortLabel,
  value,
  max,
  accentHex,
  iconKind,
  shortcutHint,
  onChange,
  onToggleMute,
}) => {
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const isOpen = hovered || dragging;
  const percent = Math.round(value * 100);
  const fillPercent = Math.max(0, Math.min(100, (value / max) * 100));
  const unityPercent = max > 1 ? (1 / max) * 100 : null;

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      const ratio = 1 - (clientY - rect.top) / rect.height;
      const clamped = Math.max(0, Math.min(1, ratio));
      const stepped = Math.round((clamped * max) / 0.05) * 0.05;
      onChange(Number(Math.max(0, Math.min(max, stepped)).toFixed(2)));
    },
    [max, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientY(e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    const next = Math.max(0, Math.min(max, Number((value + delta).toFixed(2))));
    onChange(next);
  };

  const renderIcon = () => {
    if (value <= 0.001) {
      return <VolumeX className="w-3.5 h-3.5 text-red-400 shrink-0" />;
    }
    if (iconKind === 'dub') {
      return <Headphones className="w-3.5 h-3.5 shrink-0" style={{ color: accentHex }} />;
    }
    if (value < 0.45) {
      return <Volume1 className="w-3.5 h-3.5 shrink-0" style={{ color: accentHex }} />;
    }
    return <Volume2 className="w-3.5 h-3.5 shrink-0" style={{ color: accentHex }} />;
  };

  return (
    <div
      className="relative flex items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onWheel={handleWheel}
    >
      {/* Floating Vertical Fader Popover (with seamless bottom hover bridge) */}
      <div
        className={`absolute bottom-full left-1/2 -translate-x-1/2 pb-2 z-40 transition-all duration-150 ${
          isOpen
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-1 pointer-events-none'
        }`}
      >
        <div className="w-12 py-2.5 px-2 bg-[#14171D] border border-[#323948] rounded shadow-2xl flex flex-col items-center gap-2">
          <span
            className="font-mono-tabular text-[10px] font-semibold leading-none"
            style={{ color: value <= 0.001 ? '#F87171' : accentHex }}
          >
            {percent}%
          </span>

          {/* Interactive Vertical Rail */}
          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={Math.round(max * 100)}
            aria-valuenow={percent}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                onChange(Number(Math.min(max, value + 0.05).toFixed(2)));
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                onChange(Number(Math.max(0, value - 0.05).toFixed(2)));
              }
            }}
            className="relative w-6 h-28 flex items-center justify-center cursor-ns-resize touch-none focus:outline-none"
          >
            <div className="relative w-1.5 h-full bg-[#252A35] rounded-full overflow-hidden">
              {unityPercent !== null && (
                <div
                  className="absolute inset-x-0 h-[1px] bg-[#6C7486] z-10 pointer-events-none"
                  style={{ bottom: `${unityPercent}%` }}
                />
              )}
              <div
                className="absolute bottom-0 inset-x-0 rounded-full"
                style={{
                  height: `${fillPercent}%`,
                  backgroundColor: value <= 0.001 ? '#EF4444' : accentHex,
                }}
              />
            </div>

            <div
              className="absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-3.5 h-2 rounded-[2px] border border-[#0D0F13] shadow pointer-events-none"
              style={{
                bottom: `${fillPercent}%`,
                backgroundColor: value <= 0.001 ? '#EF4444' : accentHex,
              }}
            />
          </div>

          <span className="text-[9px] text-[#6C7486] whitespace-nowrap leading-none">
            {shortLabel}
          </span>
        </div>
      </div>

      {/* Compact Trigger Button */}
      <button
        type="button"
        onClick={onToggleMute}
        className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] transition-colors whitespace-nowrap ${
          isOpen
            ? 'bg-[#1B1F28] border-[#3B4354] text-[#E6EAF2]'
            : 'bg-transparent border-transparent hover:bg-[#1B1F28] hover:border-[#252A35] text-[#9BA4B5] hover:text-[#E6EAF2]'
        }`}
        title={`${label} (${percent}%) · Клик: вкл/выкл (${shortcutHint}), наведение или колесо: громкость`}
      >
        {renderIcon()}
        <span className="hidden sm:inline">{shortLabel}</span>
        <span
          className={`font-mono-tabular text-[10px] w-[30px] text-right ${
            value <= 0.001 ? 'text-red-400' : 'text-[#9BA4B5]'
          }`}
        >
          {percent}%
        </span>
      </button>
    </div>
  );
};
