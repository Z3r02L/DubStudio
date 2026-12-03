import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActorConflict,
  Character,
  CueLine,
  SessionAudioTrack,
  VoiceActor,
} from '../types/studio';
import { formatTimecode } from '../utils/subtitles';
import { TimelineToolbar } from './timeline/TimelineToolbar';
import { TimelineLane, TimelineTrackHeaders } from './timeline/TimelineTrackHeaders';
import { TimelineTrackGrid } from './timeline/TimelineTrackGrid';

interface MultiTrackTimelineProps {
  durationSec: number;
  currentTime: number;
  isPlaying?: boolean;
  characters: Character[];
  actors: VoiceActor[];
  cues: CueLine[];
  audioTracks: SessionAudioTrack[];
  conflicts: ActorConflict[];
  selectedCueId: string | null;
  onSeek: (timeSec: number) => void;
  onSelectCue: (cue: CueLine) => void;
  onUpdateCueTiming: (cueId: string, startTime: number, endTime: number) => void;
  onShiftAllCues?: (deltaSec: number) => void;
  onSyncCuesToPlayhead?: () => void;
  onToggleCharacterMute: (charId: string) => void;
  onToggleCharacterSolo: (charId: string) => void;
  onUpdateAudioTrack: (trackId: string, patch: Partial<SessionAudioTrack>) => void;
  onDeleteAudioTrack: (trackId: string) => void;
  onImportAudioTracks: (files: FileList) => void;
  onOpenAudioTimingsModal: (initialTab: 'extract' | 'online') => void;
  compact?: boolean;
}

export const MultiTrackTimeline: React.FC<MultiTrackTimelineProps> = ({
  durationSec,
  currentTime,
  isPlaying = false,
  characters,
  actors,
  cues,
  audioTracks,
  conflicts,
  selectedCueId,
  onSeek,
  onSelectCue,
  onUpdateCueTiming,
  onShiftAllCues,
  onSyncCuesToPlayhead,
  onToggleCharacterMute,
  onToggleCharacterSolo,
  onUpdateAudioTrack,
  onDeleteAudioTrack,
  onImportAudioTracks,
  onOpenAudioTimingsModal,
  compact = false,
}) => {
  const [groupBy, setGroupBy] = useState<'character' | 'actor'>('character');
  const [pxPerSec, setPxPerSec] = useState<number>(26);
  const [followPlayhead, setFollowPlayhead] = useState<boolean>(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const safeDuration = Math.max(durationSec, 30);
  const timelineWidth = Math.max(900, Math.ceil(safeDuration * pxPerSec) + 120);

  const charMap = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
  const actorMap = useMemo(() => new Map(actors.map((a) => [a.id, a])), [actors]);

  const conflictCueIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of conflicts) {
      set.add(c.cueA.id);
      set.add(c.cueB.id);
    }
    return set;
  }, [conflicts]);

  const lanes = useMemo<TimelineLane[]>(() => {
    if (groupBy === 'character') {
      const cuesByChar = new Map<string, CueLine[]>();
      for (const cue of cues) {
        const list = cuesByChar.get(cue.characterId);
        if (list) list.push(cue);
        else cuesByChar.set(cue.characterId, [cue]);
      }
      return characters.map((char) => {
        const actor = char.actorId ? actorMap.get(char.actorId) : null;
        return {
          id: char.id,
          title: char.name,
          subtitle: actor ? actor.name : 'Не назначен',
          gender: char.gender,
          color: char.color,
          muted: char.muted,
          solo: char.solo,
          canMuteSolo: true,
          cues: cuesByChar.get(char.id) || [],
        };
      });
    }

    const charCountByActor = new Map<string, number>();
    for (const ch of characters) {
      if (ch.actorId) {
        charCountByActor.set(ch.actorId, (charCountByActor.get(ch.actorId) || 0) + 1);
      }
    }

    const cuesByActor = new Map<string, CueLine[]>();
    const unassignedCues: CueLine[] = [];
    for (const cue of cues) {
      const actorId = charMap.get(cue.characterId)?.actorId;
      if (actorId) {
        const list = cuesByActor.get(actorId);
        if (list) list.push(cue);
        else cuesByActor.set(actorId, [cue]);
      } else {
        unassignedCues.push(cue);
      }
    }

    const actorLanes: TimelineLane[] = actors.map((actor) => {
      const laneCues = cuesByActor.get(actor.id) || [];
      return {
        id: actor.id,
        title: actor.name,
        subtitle: `Ролей: ${charCountByActor.get(actor.id) || 0} · Реплик: ${laneCues.length}`,
        gender: actor.gender,
        color: actor.color,
        muted: false,
        solo: false,
        canMuteSolo: false,
        cues: laneCues,
      };
    });

    if (unassignedCues.length > 0) {
      actorLanes.push({
        id: 'lane-unassigned',
        title: 'Без актёра',
        subtitle: `Реплик: ${unassignedCues.length}`,
        gender: undefined,
        color: '#6C7486',
        muted: false,
        solo: false,
        canMuteSolo: false,
        cues: unassignedCues,
      });
    }

    return actorLanes;
  }, [groupBy, characters, actors, cues, actorMap, charMap]);

  const tickStepSec = pxPerSec >= 48 ? 2 : pxPerSec >= 24 ? 5 : pxPerSec >= 12 ? 10 : 30;
  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= safeDuration; t += tickStepSec) {
      arr.push(t);
    }
    return arr;
  }, [safeDuration, tickStepSec]);

  const playheadLeft = currentTime * pxPerSec;
  const headerWidth = compact ? 168 : 220;

  // Keep playhead in viewport during playback when followPlayhead is enabled
  useEffect(() => {
    if (!followPlayhead || !isPlaying) return;
    const container = scrollRef.current;
    if (!container) return;
    const visibleTrackWidth = Math.max(120, container.clientWidth - headerWidth);
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + visibleTrackWidth;
    if (playheadLeft > viewRight - 64 || playheadLeft < viewLeft) {
      container.scrollLeft = Math.max(0, playheadLeft - visibleTrackWidth * 0.2);
    }
  }, [playheadLeft, followPlayhead, isPlaying, headerWidth]);

  const handleToggleFollowPlayhead = useCallback(() => {
    setFollowPlayhead((v) => !v);
  }, []);

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.altKey) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -4 : 4;
    setPxPerSec((prev) => Math.max(8, Math.min(85, prev + delta)));
  };

  return (
    <div className="flex flex-col h-full bg-[#111318] border-t border-[#252A35] select-none">
      <TimelineToolbar
        compact={compact}
        groupBy={groupBy}
        onChangeGroupBy={setGroupBy}
        followPlayhead={followPlayhead}
        onToggleFollowPlayhead={handleToggleFollowPlayhead}
        charactersCount={characters.length}
        actorsCount={actors.length}
        cuesCount={cues.length}
        conflicts={conflicts}
        pxPerSec={pxPerSec}
        onChangePxPerSec={setPxPerSec}
        onSeek={onSeek}
        onShiftAllCues={onShiftAllCues}
        onSyncCuesToPlayhead={onSyncCuesToPlayhead}
        onImportAudioTracks={onImportAudioTracks}
        onOpenAudioTimingsModal={onOpenAudioTimingsModal}
      />

      <div ref={scrollRef} onWheel={handleWheelZoom} className="flex-1 overflow-auto relative">
        <div className="flex min-h-full" style={{ width: `${timelineWidth + headerWidth}px` }}>
          <div
            className="sticky left-0 z-20 shrink-0 bg-[#14171D] border-r border-[#252A35]"
            style={{ width: `${headerWidth}px` }}
          >
            <div
              className={`${
                compact ? 'h-6 px-2.5' : 'h-7 px-3'
              } flex items-center justify-between border-b border-[#252A35] text-[11px] text-[#6C7486]`}
            >
              <span>Дорожка</span>
              <span className="font-mono-tabular text-amber-400">
                {formatTimecode(currentTime)}
              </span>
            </div>

            <TimelineTrackHeaders
              compact={compact}
              lanes={lanes}
              audioTracks={audioTracks}
              onToggleCharacterMute={onToggleCharacterMute}
              onToggleCharacterSolo={onToggleCharacterSolo}
              onUpdateAudioTrack={onUpdateAudioTrack}
              onDeleteAudioTrack={onDeleteAudioTrack}
            />
          </div>

          <div className="relative flex-1 bg-[#0D0F13]">
            <TimelineTrackGrid
              compact={compact}
              timelineWidth={timelineWidth}
              safeDuration={safeDuration}
              pxPerSec={pxPerSec}
              tickStepSec={tickStepSec}
              ticks={ticks}
              lanes={lanes}
              audioTracks={audioTracks}
              conflicts={conflicts}
              conflictCueIds={conflictCueIds}
              charMap={charMap}
              selectedCueId={selectedCueId}
              onSeek={onSeek}
              onSelectCue={onSelectCue}
              onUpdateCueTiming={onUpdateCueTiming}
            />

            {/* GPU-composited Amber Playhead Needle */}
            <div
              className="absolute top-0 bottom-0 left-0 w-[1.5px] bg-amber-400 pointer-events-none z-20 will-change-transform"
              style={{ transform: `translateX(${playheadLeft}px)` }}
            >
              <div className="w-2.5 h-2.5 bg-amber-400 -ml-[4.5px] rotate-45 -mt-1" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
