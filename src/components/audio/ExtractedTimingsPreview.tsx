import React from 'react';
import { Check } from 'lucide-react';
import { STUDIO_TRACK_COLORS } from '../../types/studio';
import { DetectedSpeechSegment } from '../../utils/speechExtractor';
import { formatTimecode } from '../../utils/subtitles';

interface ExtractedTimingsPreviewProps {
  segments: DetectedSpeechSegment[];
  peaks: number[];
  durationSec: number;
  busy: boolean;
  onApply: (mode: 'replace' | 'append') => void;
}

export const ExtractedTimingsPreview: React.FC<ExtractedTimingsPreviewProps> = ({
  segments,
  peaks,
  durationSec,
  busy,
  onApply,
}) => {
  if (segments.length === 0) return null;

  const speakerCount = new Set(segments.map((s) => s.speaker)).size;
  const safeDuration = Math.max(1, durationSec);

  return (
    <div className="space-y-3 p-3.5 rounded bg-[#0D0F13] border border-[#252A35]">
      <div className="flex items-center justify-between">
        <div className="text-[#E6EAF2] font-medium">
          Найдено реплик:{' '}
          <span className="text-amber-400 font-mono-tabular">{segments.length}</span>
          <span className="text-[#9BA4B5] ml-2 font-mono-tabular">
            ({formatTimecode(durationSec)})
          </span>
        </div>
        <div className="text-[11px] text-[#9BA4B5]">Голосов: {speakerCount}</div>
      </div>

      <div className="relative h-14 bg-[#14171D] rounded border border-[#252A35] overflow-hidden px-1">
        <div className="absolute inset-0 flex items-center gap-px opacity-35 px-1">
          {peaks.map((p, idx) => (
            <div
              key={idx}
              className="flex-1 bg-[#7C879E] rounded-xs"
              style={{ height: `${Math.max(8, Math.round(p * 90))}%` }}
            />
          ))}
        </div>
        <div className="absolute inset-0">
          {segments.map((seg, idx) => {
            const leftPct = (seg.startTime / safeDuration) * 100;
            const widthPct = Math.max(0.5, ((seg.endTime - seg.startTime) / safeDuration) * 100);
            const color = STUDIO_TRACK_COLORS[seg.speakerIndex % STUDIO_TRACK_COLORS.length];
            return (
              <div
                key={idx}
                title={`${seg.speaker}: ${formatTimecode(seg.startTime)}–${formatTimecode(seg.endTime)}`}
                className="absolute top-2 bottom-2 rounded-xs opacity-85"
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  backgroundColor: color,
                }}
              />
            );
          })}
        </div>
      </div>

      <div className="max-h-36 overflow-y-auto divide-y divide-[#1E232E] text-[11px]">
        {segments.slice(0, 12).map((seg, idx) => {
          const color = STUDIO_TRACK_COLORS[seg.speakerIndex % STUDIO_TRACK_COLORS.length];
          return (
            <div key={idx} className="py-1.5 flex items-center gap-2.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: color }}
              />
              <span className="font-mono-tabular text-[#9BA4B5] shrink-0">
                {formatTimecode(seg.startTime)}–{formatTimecode(seg.endTime)}
              </span>
              <span className="font-medium text-[#E6EAF2] shrink-0 max-w-[120px] truncate">
                {seg.speaker}
              </span>
              <span className="text-[#9BA4B5] truncate">{seg.text}</span>
            </div>
          );
        })}
        {segments.length > 12 && (
          <div className="py-1.5 text-center text-[#6C7486]">
            …и ещё {segments.length - 12} реплик
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#252A35]">
        <button
          type="button"
          disabled={busy}
          onClick={() => onApply('append')}
          className="px-3.5 py-1.5 bg-[#252A35] hover:bg-[#323948] text-[#E6EAF2] font-medium rounded transition-colors"
        >
          Добавить к текущим репликам
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onApply('replace')}
          className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] font-semibold rounded transition-colors flex items-center gap-1.5"
        >
          <Check className="w-3.5 h-3.5" />
          Заменить таймлайн озвучки
        </button>
      </div>
    </div>
  );
};
