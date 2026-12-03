import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Character, CueLine, VoiceActor } from '../../types/studio';
import { formatTimecode } from '../../utils/subtitles';
import type { EditorLayoutPreset } from '../VideoMonitor';

interface VideoScrubberProps {
  editorLayout: EditorLayoutPreset;
  currentTime: number;
  durationSec: number;
  cues: CueLine[];
  characters: Character[];
  actors: VoiceActor[];
  charMap: Map<string, Character>;
  actorMap: Map<string, VoiceActor>;
  onSeek: (timeSec: number) => void;
}

export const VideoScrubber: React.FC<VideoScrubberProps> = ({
  editorLayout,
  currentTime,
  durationSec,
  cues,
  characters,
  actors,
  charMap,
  actorMap,
  onSeek,
}) => {
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const watchHoverTimerRef = useRef<number | null>(null);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [watchScrubExpanded, setWatchScrubExpanded] = useState(false);
  const [watchGroupBy, setWatchGroupBy] = useState<'actor' | 'character'>('actor');
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState<number>(0);

  useEffect(() => {
    if (editorLayout !== 'watch') {
      if (watchHoverTimerRef.current) {
        window.clearTimeout(watchHoverTimerRef.current);
        watchHoverTimerRef.current = null;
      }
      setWatchScrubExpanded(false);
    }
    return () => {
      if (watchHoverTimerRef.current) {
        window.clearTimeout(watchHoverTimerRef.current);
        watchHoverTimerRef.current = null;
      }
    };
  }, [editorLayout]);

  const hoveredCues = useMemo(() => {
    if (hoverTime === null) return [];
    const out: CueLine[] = [];
    for (const c of cues) {
      if (hoverTime >= c.startTime && hoverTime <= c.endTime) {
        out.push(c);
        if (out.length === 3) break;
      }
    }
    return out;
  }, [hoverTime, cues]);

  // Single-pass cue grouping avoids O(lanes * cues) filtering
  const watchLanes = useMemo(() => {
    const lanes: Array<{ id: string; name: string; color: string; cues: CueLine[] }> = [];

    if (watchGroupBy === 'actor') {
      const cuesByActor = new Map<string, CueLine[]>();
      const unassignedCues: CueLine[] = [];
      for (const cue of cues) {
        const actorId = charMap.get(cue.characterId)?.actorId;
        if (actorId && actorMap.has(actorId)) {
          const list = cuesByActor.get(actorId);
          if (list) list.push(cue);
          else cuesByActor.set(actorId, [cue]);
        } else {
          unassignedCues.push(cue);
        }
      }
      for (const actor of actors) {
        const actorCues = cuesByActor.get(actor.id);
        if (actorCues && actorCues.length > 0) {
          lanes.push({ id: actor.id, name: actor.name, color: actor.color, cues: actorCues });
        }
      }
      if (unassignedCues.length > 0) {
        lanes.push({
          id: 'lane-unassigned',
          name: 'Без актёра',
          color: '#6C7486',
          cues: unassignedCues,
        });
      }
    } else {
      const cuesByChar = new Map<string, CueLine[]>();
      const orphanCues: CueLine[] = [];
      for (const cue of cues) {
        if (charMap.has(cue.characterId)) {
          const list = cuesByChar.get(cue.characterId);
          if (list) list.push(cue);
          else cuesByChar.set(cue.characterId, [cue]);
        } else {
          orphanCues.push(cue);
        }
      }
      for (const ch of characters) {
        const charCues = cuesByChar.get(ch.id);
        if (charCues && charCues.length > 0) {
          lanes.push({ id: ch.id, name: ch.name, color: ch.color, cues: charCues });
        }
      }
      if (orphanCues.length > 0) {
        lanes.push({ id: 'lane-other', name: 'Прочие', color: '#9BA4B5', cues: orphanCues });
      }
    }

    if (lanes.length === 0) {
      lanes.push({
        id: 'lane-empty',
        name: watchGroupBy === 'actor' ? 'Актёры' : 'Роли',
        color: '#9BA4B5',
        cues: [],
      });
    }
    return lanes;
  }, [watchGroupBy, actors, characters, cues, charMap, actorMap]);

  const safeDuration = Math.max(1, durationSec);
  const progressPercent = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));

  const computeTimeFromPointer = useCallback(
    (clientX: number) => {
      const rect = scrubRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return { time: 0, pct: 0 };
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return { time: ratio * safeDuration, pct: ratio * 100 };
    },
    [safeDuration]
  );

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    const { time, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(time);
    setHoverPercent(pct);
    onSeek(time);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { time, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(time);
    setHoverPercent(pct);
    if (isScrubbing) {
      onSeek(time);
    }
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbing(false);
  };

  const isWatchExpanded = editorLayout === 'watch' && (watchScrubExpanded || isScrubbing);
  const expandedRailHeight = Math.min(160, Math.max(36, watchLanes.length * 20));
  const expandedContainerHeight = expandedRailHeight + 8;

  return (
    <div
      onMouseEnter={() => {
        if (editorLayout !== 'watch') return;
        if (watchHoverTimerRef.current) window.clearTimeout(watchHoverTimerRef.current);
        watchHoverTimerRef.current = window.setTimeout(() => {
          setWatchScrubExpanded(true);
        }, 160);
      }}
      onMouseLeave={() => {
        if (watchHoverTimerRef.current) {
          window.clearTimeout(watchHoverTimerRef.current);
          watchHoverTimerRef.current = null;
        }
        if (!isScrubbing) {
          setWatchScrubExpanded(false);
        }
      }}
      className="relative bg-[#14171D] border-t border-[#252A35] px-4 pt-2 pb-0.5 shrink-0"
    >
      {isWatchExpanded && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="flex items-center justify-between gap-2 pb-1.5 text-[10px]"
        >
          <span className="text-[#9BA4B5] font-medium whitespace-nowrap">
            {watchGroupBy === 'actor'
              ? `Таймлайн актёров (${watchLanes.length})`
              : `Таймлайн ролей (${watchLanes.length})`}
          </span>
          <div className="flex items-center p-0.5 bg-[#0D0F13] border border-[#252A35] rounded">
            <button
              type="button"
              onClick={() => setWatchGroupBy('actor')}
              className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                watchGroupBy === 'actor'
                  ? 'bg-[#252A35] text-amber-400'
                  : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              По актёрам
            </button>
            <button
              type="button"
              onClick={() => setWatchGroupBy('character')}
              className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                watchGroupBy === 'character'
                  ? 'bg-[#252A35] text-amber-400'
                  : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              По ролям
            </button>
          </div>
        </div>
      )}

      <div
        ref={scrubRef}
        role="slider"
        aria-label="Перемотка видео"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(currentTime)}
        onPointerDown={(e) => {
          if (editorLayout === 'watch') setWatchScrubExpanded(true);
          handleScrubPointerDown(e);
        }}
        onPointerMove={handleScrubPointerMove}
        onPointerUp={(e) => {
          handleScrubPointerUp(e);
          if (editorLayout === 'watch' && !e.currentTarget.matches(':hover')) {
            setWatchScrubExpanded(false);
          }
        }}
        onPointerCancel={handleScrubPointerUp}
        onPointerLeave={() => {
          if (!isScrubbing) setHoverTime(null);
        }}
        className="group/scrub relative flex items-center cursor-pointer touch-none transition-[height] duration-200 ease-out"
        style={{ height: isWatchExpanded ? `${expandedContainerHeight}px` : '16px' }}
      >
        {/* Floating Hover Timestamp & Multi-Cue Preview Tooltip */}
        {hoverTime !== null && (
          <div
            className="absolute bottom-full mb-1.5 -translate-x-1/2 pointer-events-none z-30 px-2.5 py-1 bg-[#0D0F13] border border-[#323948] rounded shadow-xl max-w-[300px]"
            style={{
              left: `${Math.max(4, Math.min(96, hoverPercent))}%`,
            }}
          >
            <div className="font-mono-tabular text-[11px] font-semibold text-amber-400 text-center">
              {formatTimecode(hoverTime)}
            </div>
            {hoveredCues.map((hc) => {
              const ch = charMap.get(hc.characterId);
              const actor = ch?.actorId ? actorMap.get(ch.actorId) : null;
              const badgeColor =
                watchGroupBy === 'actor' && actor ? actor.color : ch?.color || '#9BA4B5';
              return (
                <div key={hc.id} className="text-[10px] text-[#CBD5E1] truncate mt-0.5">
                  {(actor || ch) && (
                    <span className="font-semibold mr-1" style={{ color: badgeColor }}>
                      {watchGroupBy === 'actor'
                        ? actor
                          ? `${actor.name}${ch ? ` (${ch.name})` : ''}:`
                          : `${ch?.name || 'Без актёра'}:`
                        : `${ch?.name}:`}
                    </span>
                  )}
                  {hc.text}
                </div>
              );
            })}
          </div>
        )}

        {/* Base Rail */}
        <div
          className={`relative w-full overflow-hidden transition-all duration-200 ease-out ${
            isWatchExpanded
              ? 'bg-[#0D0F13] border border-[#252A35] rounded-[4px] overflow-y-auto'
              : 'h-1 group-hover/scrub:h-1.5 bg-[#252A35] rounded-full'
          }`}
          style={isWatchExpanded ? { height: `${expandedRailHeight}px` } : undefined}
        >
          {isWatchExpanded ? (
            <div className="relative w-full">
              {watchLanes.map((lane) => (
                <div
                  key={lane.id}
                  className="relative h-5 border-b border-[#1A1E27] last:border-b-0"
                >
                  <div className="absolute left-1.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none flex items-center gap-1 px-1.5 py-0.5 bg-[#0D0F13]/85 border border-[#252A35]/80 rounded-[2px] max-w-[130px]">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: lane.color }}
                    />
                    <span className="text-[9px] font-medium text-[#E6EAF2] truncate leading-none">
                      {lane.name}
                    </span>
                  </div>

                  {lane.cues.map((cue) => {
                    const leftPct = Math.max(0, Math.min(100, (cue.startTime / safeDuration) * 100));
                    const widthPct = Math.max(
                      0.35,
                      Math.min(100 - leftPct, ((cue.endTime - cue.startTime) / safeDuration) * 100)
                    );
                    const ch = charMap.get(cue.characterId);
                    const clipColor =
                      watchGroupBy === 'actor' ? lane.color : ch?.color || lane.color;
                    const hasTake = cue.takes.length > 0 || cue.status !== 'pending';
                    return (
                      <div
                        key={cue.id}
                        className="absolute top-0.5 bottom-0.5 rounded-[2px] flex items-center px-1 overflow-hidden pointer-events-none"
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          backgroundColor: `${clipColor}B3`,
                          border: `1px solid ${clipColor}`,
                        }}
                      >
                        {widthPct >= 2.8 && (
                          <span className="text-[9px] font-medium text-white truncate leading-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]">
                            {hasTake ? '● ' : ''}
                            {watchGroupBy === 'actor' && ch?.name ? `${ch.name}: ` : ''}
                            {cue.text}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}

              {hoverTime !== null && (
                <div
                  className="absolute inset-y-0 left-0 bg-white/10 pointer-events-none"
                  style={{ width: `${hoverPercent}%` }}
                />
              )}

              <div
                className="absolute inset-y-0 left-0 bg-[#F59E0B]/15 border-r-2 border-[#F59E0B] pointer-events-none z-20"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          ) : (
            <>
              {cues.map((cue) => {
                const leftPct = Math.max(0, Math.min(100, (cue.startTime / safeDuration) * 100));
                const widthPct = Math.max(
                  0.35,
                  Math.min(100 - leftPct, ((cue.endTime - cue.startTime) / safeDuration) * 100)
                );
                const cueChar = charMap.get(cue.characterId);
                const actor = cueChar?.actorId ? actorMap.get(cueChar.actorId) : null;
                const color =
                  watchGroupBy === 'actor' && actor
                    ? actor.color
                    : cueChar?.color || '#9BA4B5';
                return (
                  <div
                    key={cue.id}
                    className="absolute inset-y-0 opacity-45 pointer-events-none"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: color,
                    }}
                  />
                );
              })}

              {hoverTime !== null && (
                <div
                  className="absolute inset-y-0 left-0 bg-white/15 pointer-events-none"
                  style={{ width: `${hoverPercent}%` }}
                />
              )}

              <div
                className="absolute inset-y-0 left-0 bg-[#F59E0B] pointer-events-none"
                style={{ width: `${progressPercent}%` }}
              />
            </>
          )}
        </div>

        {/* Scrub Thumb */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 bg-[#F59E0B] border border-[#0D0F13] shadow transition-all pointer-events-none z-30 ${
            isWatchExpanded
              ? 'w-1.5 rounded-[1px] scale-100'
              : 'w-2.5 h-2.5 rounded-full scale-90 group-hover/scrub:scale-115'
          }`}
          style={{
            left: `${progressPercent}%`,
            ...(isWatchExpanded ? { height: `${expandedRailHeight + 4}px` } : {}),
          }}
        />
      </div>
    </div>
  );
};
