import React, { useRef } from 'react';
import { AlertTriangle, Mic } from 'lucide-react';
import {
  ActorConflict,
  Character,
  CueLine,
  SessionAudioTrack,
} from '../../types/studio';
import { formatTimecode } from '../../utils/subtitles';
import type { TimelineLane } from './TimelineTrackHeaders';

const FALLBACK_WAVEFORM_PEAKS = Array.from({ length: 40 }, () => 0.25);

interface TimelineTrackGridProps {
  compact: boolean;
  timelineWidth: number;
  safeDuration: number;
  pxPerSec: number;
  tickStepSec: number;
  ticks: number[];
  lanes: TimelineLane[];
  audioTracks: SessionAudioTrack[];
  conflicts: ActorConflict[];
  conflictCueIds: Set<string>;
  charMap: Map<string, Character>;
  selectedCueId: string | null;
  onSeek: (timeSec: number) => void;
  onSelectCue: (cue: CueLine) => void;
  onUpdateCueTiming: (cueId: string, startTime: number, endTime: number) => void;
}

/**
 * Memoized timeline grid isolated from 60fps currentTime updates.
 * Uses CSS repeating-linear-gradient for vertical grid guides instead of rendering
 * thousands of empty tick <div> elements across lanes.
 */
export const TimelineTrackGrid: React.FC<TimelineTrackGridProps> = React.memo(
  ({
    compact,
    timelineWidth,
    safeDuration,
    pxPerSec,
    tickStepSec,
    ticks,
    lanes,
    audioTracks,
    conflicts,
    conflictCueIds,
    charMap,
    selectedCueId,
    onSeek,
    onSelectCue,
    onUpdateCueTiming,
  }) => {
    const skipNextCueClickRef = useRef<boolean>(false);

    const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const updateFromClientX = (clientX: number) => {
        const x = Math.max(0, clientX - rect.left);
        onSeek(Math.min(safeDuration, x / pxPerSec));
      };
      updateFromClientX(e.clientX);

      const onMove = (ev: MouseEvent) => updateFromClientX(ev.clientX);
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const startClipResize = (e: React.MouseEvent, cue: CueLine, edge: 'start' | 'end') => {
      e.stopPropagation();
      const startX = e.clientX;
      const origStart = cue.startTime;
      const origEnd = cue.endTime;

      const onMove = (ev: MouseEvent) => {
        const deltaSec = (ev.clientX - startX) / pxPerSec;
        if (edge === 'start') {
          const nextStart = Math.max(0, Math.min(origEnd - 0.3, origStart + deltaSec));
          onUpdateCueTiming(cue.id, Number(nextStart.toFixed(2)), origEnd);
        } else {
          const nextEnd = Math.max(
            origStart + 0.3,
            Math.min(safeDuration + 60, origEnd + deltaSec)
          );
          onUpdateCueTiming(cue.id, origStart, Number(nextEnd.toFixed(2)));
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const startClipMove = (e: React.MouseEvent, cue: CueLine) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const startX = e.clientX;
      const origStart = cue.startTime;
      const dur = Math.max(0.3, cue.endTime - cue.startTime);
      let moved = false;

      const onMove = (ev: MouseEvent) => {
        const dx = ev.clientX - startX;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        const nextStart = Math.max(0, Math.min(safeDuration + 60, origStart + dx / pxPerSec));
        const nextEnd = nextStart + dur;
        onUpdateCueTiming(cue.id, Number(nextStart.toFixed(2)), Number(nextEnd.toFixed(2)));
      };

      const onUp = () => {
        if (moved) skipNextCueClickRef.current = true;
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const gridStepPx = Math.max(4, tickStepSec * pxPerSec);
    const gridBackground = `repeating-linear-gradient(to right, #1A1E27 0px, #1A1E27 1px, transparent 1px, transparent ${gridStepPx}px)`;

    return (
      <>
        {/* Timecode Ruler */}
        <div
          onMouseDown={handleRulerMouseDown}
          className={`sticky top-0 z-10 ${
            compact ? 'h-6' : 'h-7'
          } bg-[#14171D] border-b border-[#252A35] cursor-ew-resize relative`}
          style={{ width: `${timelineWidth}px` }}
        >
          {ticks.map((sec) => (
            <div
              key={sec}
              className="absolute top-0 bottom-0 border-l border-[#252A35] pl-1 text-[10px] font-mono-tabular text-[#6C7486] flex items-center"
              style={{ left: `${sec * pxPerSec}px` }}
            >
              {formatTimecode(sec).slice(0, 5)}
            </div>
          ))}

          {conflicts.map((cf) => (
            <button
              key={cf.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSeek(cf.timeSec);
              }}
              className="absolute top-0.5 w-3.5 h-3.5 -ml-1.5 flex items-center justify-center text-red-500 hover:scale-125 transition-transform"
              style={{ left: `${cf.timeSec * pxPerSec}px` }}
              title={`Конфликт (${cf.actorName}): ${cf.charAName} и ${cf.charBName}`}
            >
              <AlertTriangle className="w-3 h-3 fill-red-500/20" />
            </button>
          ))}
        </div>

        {/* Dialogue Tracks */}
        <div style={{ width: `${timelineWidth}px`, backgroundImage: gridBackground }}>
          {lanes.map((lane) => (
            <div
              key={lane.id}
              className={`${compact ? 'h-8' : 'h-11'} relative border-b border-[#252A35]/60`}
            >
              {lane.cues.map((cue) => {
                const char = charMap.get(cue.characterId);
                const clipColor = char?.color || lane.color;
                const left = cue.startTime * pxPerSec;
                const width = Math.max(18, (cue.endTime - cue.startTime) * pxPerSec);
                const isSelected = cue.id === selectedCueId;
                const hasConflict = conflictCueIds.has(cue.id);
                const hasTake = cue.takes.length > 0 || cue.status !== 'pending';

                return (
                  <div
                    key={cue.id}
                    onMouseDown={(e) => startClipMove(e, cue)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (skipNextCueClickRef.current) {
                        skipNextCueClickRef.current = false;
                        return;
                      }
                      onSelectCue(cue);
                    }}
                    className={`group absolute ${
                      compact ? 'top-1 bottom-1 px-1.5' : 'top-1.5 bottom-1.5 px-2'
                    } rounded-[3px] cursor-grab active:cursor-grabbing overflow-hidden flex items-center transition-shadow ${
                      isSelected
                        ? 'ring-2 ring-amber-400 z-10'
                        : hasConflict
                          ? 'ring-1 ring-red-500'
                          : 'hover:brightness-110'
                    }`}
                    style={{
                      left: `${left}px`,
                      width: `${width}px`,
                      backgroundColor: `${clipColor}CC`,
                      border: `1px solid ${clipColor}`,
                      opacity: lane.muted ? 0.35 : 1,
                    }}
                    title={`${char?.name || ''}: ${cue.text} (${formatTimecode(cue.startTime)} – ${formatTimecode(cue.endTime)})`}
                  >
                    <div
                      onMouseDown={(e) => startClipResize(e, cue, 'start')}
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-white/40"
                    />

                    <div
                      className={`flex items-center gap-1 min-w-0 ${
                        compact ? 'text-[10px]' : 'text-[11px]'
                      } font-medium text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]`}
                    >
                      {hasTake && <Mic className="w-2.5 h-2.5 shrink-0 text-emerald-200" />}
                      <span className="truncate">{cue.text}</span>
                    </div>

                    <div
                      onMouseDown={(e) => startClipResize(e, cue, 'end')}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-white/40"
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Multi-Track Audio Lanes with Real Waveform Peaks */}
        {audioTracks.length > 0 && (
          <>
            <div className="h-[19px] bg-[#0D0F13] border-b border-[#252A35]" />
            {audioTracks.map((track) => {
              const effectiveStart = Math.max(0, track.startTime + track.offsetMs / 1000);
              const left = effectiveStart * pxPerSec;
              const width = Math.max(30, track.durationSec * pxPerSec);
              const peaks =
                track.waveformPeaks.length > 0 ? track.waveformPeaks : FALLBACK_WAVEFORM_PEAKS;

              return (
                <div
                  key={track.id}
                  className={`${
                    compact ? 'h-9' : 'h-14'
                  } relative border-b border-[#252A35]/60 bg-[#0B0D11]`}
                  style={{ width: `${timelineWidth}px` }}
                >
                  <div
                    className={`absolute ${
                      compact ? 'top-1 bottom-1' : 'top-1.5 bottom-1.5'
                    } rounded-[3px] overflow-hidden flex items-center px-1`}
                    style={{
                      left: `${left}px`,
                      width: `${width}px`,
                      backgroundColor: `${track.color}24`,
                      border: `1px solid ${track.color}99`,
                      opacity: track.muted ? 0.3 : 1,
                    }}
                    title={`${track.speakerName} · ${track.durationSec}с · сдвиг ${track.offsetMs}мс`}
                  >
                    <div className="w-full h-full flex items-center gap-[1px]">
                      {peaks.map((peak, i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-[1px]"
                          style={{
                            height: `${Math.max(10, Math.round(peak * 92))}%`,
                            backgroundColor: track.color,
                            opacity: 0.85,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </>
    );
  }
);
