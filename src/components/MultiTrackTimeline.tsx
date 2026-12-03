import React, { useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  AlertTriangle,
  Volume2,
  Trash2,
  Mic,
  Radio,
  Plus,
  AudioWaveform,
  Globe,
} from 'lucide-react';
import {
  ActorConflict,
  Character,
  CueLine,
  SessionAudioTrack,
  VoiceActor,
} from '../types/studio';
import { formatTimecode } from '../utils/subtitles';

interface MultiTrackTimelineProps {
  durationSec: number;
  currentTime: number;
  characters: Character[];
  actors: VoiceActor[];
  cues: CueLine[];
  audioTracks: SessionAudioTrack[];
  conflicts: ActorConflict[];
  selectedCueId: string | null;
  onSeek: (timeSec: number) => void;
  onSelectCue: (cue: CueLine) => void;
  onUpdateCueTiming: (cueId: string, startTime: number, endTime: number) => void;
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
  characters,
  actors,
  cues,
  audioTracks,
  conflicts,
  selectedCueId,
  onSeek,
  onSelectCue,
  onUpdateCueTiming,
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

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

  // Build lanes according to selected grouping mode
  const lanes = useMemo(() => {
    if (groupBy === 'character') {
      return characters.map((char) => {
        const actor = char.actorId ? actorMap.get(char.actorId) : null;
        const laneCues = cues.filter((c) => c.characterId === char.id);
        return {
          id: char.id,
          title: char.name,
          subtitle: actor ? actor.name : 'Не назначен',
          color: char.color,
          muted: char.muted,
          solo: char.solo,
          canMuteSolo: true,
          cues: laneCues,
        };
      });
    }

    // Group by Voice Actor
    const actorLanes = actors.map((actor) => {
      const charIds = new Set(characters.filter((c) => c.actorId === actor.id).map((c) => c.id));
      const laneCues = cues.filter((c) => charIds.has(c.characterId));
      return {
        id: actor.id,
        title: actor.name,
        subtitle: `Ролей: ${charIds.size} · Реплик: ${laneCues.length}`,
        color: actor.color,
        muted: false,
        solo: false,
        canMuteSolo: false,
        cues: laneCues,
      };
    });

    const unassignedCharIds = new Set(characters.filter((c) => !c.actorId).map((c) => c.id));
    const unassignedCues = cues.filter((c) => unassignedCharIds.has(c.characterId));
    if (unassignedCues.length > 0) {
      actorLanes.push({
        id: 'lane-unassigned',
        title: 'Без актёра',
        subtitle: `Реплик: ${unassignedCues.length}`,
        color: '#6C7486',
        muted: false,
        solo: false,
        canMuteSolo: false,
        cues: unassignedCues,
      });
    }

    return actorLanes;
  }, [groupBy, characters, actors, cues, actorMap]);

  // Ruler tick spacing based on zoom
  const tickStepSec = pxPerSec >= 48 ? 2 : pxPerSec >= 24 ? 5 : pxPerSec >= 12 ? 10 : 30;
  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= safeDuration; t += tickStepSec) {
      arr.push(t);
    }
    return arr;
  }, [safeDuration, tickStepSec]);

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

  const startClipResize = (
    e: React.MouseEvent,
    cue: CueLine,
    edge: 'start' | 'end'
  ) => {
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
        const nextEnd = Math.max(origStart + 0.3, Math.min(safeDuration + 60, origEnd + deltaSec));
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

  const playheadLeft = currentTime * pxPerSec;
  const headerWidth = compact ? 168 : 220;

  return (
    <div className="flex flex-col h-full bg-[#111318] border-t border-[#252A35] select-none">
      {/* Timeline Toolbar */}
      <div
        className={`flex items-center justify-between gap-3 bg-[#14171D] border-b border-[#252A35] text-xs ${
          compact ? 'px-3 py-1' : 'px-4 py-1.5'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-display font-semibold text-[#E6EAF2] whitespace-nowrap text-[11px] sm:text-xs">
            {compact ? 'Таймлайн' : 'Таймлайн озвучки'}
          </span>

          <div className="flex items-center p-0.5 bg-[#0D0F13] border border-[#252A35] rounded">
            <button
              type="button"
              onClick={() => setGroupBy('character')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                groupBy === 'character'
                  ? 'bg-[#252A35] text-amber-400'
                  : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              {compact ? `Персонажи (${characters.length})` : `По персонажам (${characters.length})`}
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('actor')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                groupBy === 'actor'
                  ? 'bg-[#252A35] text-amber-400'
                  : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              {compact ? `Актёры (${actors.length})` : `По актёрам (${actors.length})`}
            </button>
          </div>

          {conflicts.length > 0 && (
            <button
              type="button"
              onClick={() => onSeek(conflicts[0].timeSec)}
              className="flex items-center gap-1.5 text-[11px] text-red-400 hover:text-red-300 transition-colors whitespace-nowrap"
              title="Перейти к первому конфликту ролей одного актёра"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{compact ? `Конфликты: ${conflicts.length}` : `Конфликты актёров: ${conflicts.length}`}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,.wav,.ogg,.mp3,.flac,.webm"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onImportAudioTracks(e.target.files);
              }
              e.target.value = '';
            }}
          />
          {!compact && (
            <>
              <button
                type="button"
                onClick={() => onOpenAudioTimingsModal('extract')}
                className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-medium transition-colors whitespace-nowrap"
                title="Вытащить тайминги озвучки и аудиодорожку из видео или файла"
              >
                <AudioWaveform className="w-3.5 h-3.5" />
                <span>Тайминги из видео</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenAudioTimingsModal('online')}
                className="flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300 font-medium transition-colors whitespace-nowrap"
                title="Загрузить онлайн-аудиодорожку и расставить по таймлайну"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Онлайн-аудио</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className="flex items-center gap-1 text-[11px] text-[#9BA4B5] hover:text-[#E6EAF2] transition-colors whitespace-nowrap"
            title="Импортировать локальные аудиодорожки (WAV/OGG из Discord или Craig Bot)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{compact ? 'Аудио' : 'Локальное аудио'}</span>
          </button>

          <div className="flex items-center gap-1.5 pl-3 border-l border-[#252A35]">
            <button
              type="button"
              onClick={() => setPxPerSec((p) => Math.max(8, p - 6))}
              className="p-1 text-[#9BA4B5] hover:text-[#E6EAF2] rounded"
              title="Отдалить масштаб"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={8}
              max={85}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              className="w-20 studio-slider"
              aria-label="Масштаб таймлайна"
            />
            <button
              type="button"
              onClick={() => setPxPerSec((p) => Math.min(85, p + 6))}
              className="p-1 text-[#9BA4B5] hover:text-[#E6EAF2] rounded"
              title="Приблизить масштаб"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div ref={scrollRef} className="flex-1 overflow-auto relative">
        <div className="flex min-h-full" style={{ width: `${timelineWidth + headerWidth}px` }}>
          {/* Sticky Left Track Headers */}
          <div
            className="sticky left-0 z-20 shrink-0 bg-[#14171D] border-r border-[#252A35]"
            style={{ width: `${headerWidth}px` }}
          >
            {/* Ruler Corner */}
            <div
              className={`${
                compact ? 'h-6 px-2.5' : 'h-7 px-3'
              } flex items-center justify-between border-b border-[#252A35] text-[11px] text-[#6C7486]`}
            >
              <span>Дорожка</span>
              <span className="font-mono-tabular text-amber-400">{formatTimecode(currentTime)}</span>
            </div>

            {/* Dialogue Track Headers */}
            {lanes.map((lane) => (
              <div
                key={lane.id}
                className={`${
                  compact ? 'h-8 px-2.5' : 'h-11 px-3'
                } flex items-center justify-between gap-2 border-b border-[#252A35]/70 hover:bg-[#1B1F28]/60`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`${compact ? 'w-2 h-4' : 'w-2.5 h-6'} rounded-[2px] shrink-0`}
                    style={{ backgroundColor: lane.color }}
                  />
                  <div className="min-w-0">
                    <div
                      className={`${
                        compact ? 'text-[11px]' : 'text-xs'
                      } font-medium text-[#E6EAF2] truncate`}
                    >
                      {lane.title}
                    </div>
                    {!compact && (
                      <div className="text-[10px] text-[#6C7486] truncate">{lane.subtitle}</div>
                    )}
                  </div>
                </div>

                {lane.canMuteSolo && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleCharacterMute(lane.id)}
                      className={`${
                        compact ? 'w-4 h-4 text-[9px]' : 'w-5 h-5 text-[10px]'
                      } font-mono-tabular font-semibold rounded border transition-colors ${
                        lane.muted
                          ? 'bg-red-500/20 border-red-500/60 text-red-300'
                          : 'bg-[#0D0F13] border-[#252A35] text-[#6C7486] hover:text-[#E6EAF2]'
                      }`}
                      title="Выключить дорожку (Mute)"
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleCharacterSolo(lane.id)}
                      className={`${
                        compact ? 'w-4 h-4 text-[9px]' : 'w-5 h-5 text-[10px]'
                      } font-mono-tabular font-semibold rounded border transition-colors ${
                        lane.solo
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                          : 'bg-[#0D0F13] border-[#252A35] text-[#6C7486] hover:text-[#E6EAF2]'
                      }`}
                      title="Соло дорожка (Solo)"
                    >
                      S
                    </button>
                  </div>
                )}
              </div>
            ))}

            {/* Discord / Online / Extracted Audio Track Headers */}
            {audioTracks.length > 0 && (
              <>
                <div className="px-2.5 py-0.5 bg-[#0D0F13] border-b border-[#252A35] text-[10px] font-medium text-[#9BA4B5] flex items-center justify-between">
                  <span className="truncate">{compact ? 'Аудиодорожки' : 'Аудиодорожки (Онлайн / Discord)'}</span>
                  <span className="font-mono-tabular text-[#6C7486]">{audioTracks.length}</span>
                </div>
                {audioTracks.map((track) => (
                  <div
                    key={track.id}
                    className={`${
                      compact ? 'h-9 px-2 py-1 justify-center' : 'h-14 px-2.5 py-1.5 justify-between'
                    } flex flex-col border-b border-[#252A35]/70 bg-[#12151C]`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {track.source === 'discord' ? (
                          <Radio className="w-3 h-3 shrink-0" style={{ color: track.color }} />
                        ) : track.source === 'online' ? (
                          <Globe className="w-3 h-3 shrink-0" style={{ color: track.color }} />
                        ) : track.source === 'video-extract' ? (
                          <AudioWaveform className="w-3 h-3 shrink-0" style={{ color: track.color }} />
                        ) : (
                          <Mic className="w-3 h-3 shrink-0" style={{ color: track.color }} />
                        )}
                        <span className="text-[11px] font-medium text-[#E6EAF2] truncate">
                          {track.speakerName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateAudioTrack(track.id, { muted: !track.muted })}
                          className={`w-4 h-4 text-[9px] font-mono-tabular rounded border ${
                            track.muted
                              ? 'bg-red-500/20 border-red-500/60 text-red-300'
                              : 'bg-[#0D0F13] border-[#252A35] text-[#6C7486]'
                          }`}
                          title="Mute"
                        >
                          M
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateAudioTrack(track.id, { solo: !track.solo })}
                          className={`w-4 h-4 text-[9px] font-mono-tabular rounded border ${
                            track.solo
                              ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                              : 'bg-[#0D0F13] border-[#252A35] text-[#6C7486]'
                          }`}
                          title="Solo"
                        >
                          S
                        </button>
                        {!compact && (
                          <button
                            type="button"
                            onClick={() => onDeleteAudioTrack(track.id)}
                            className="text-[#6C7486] hover:text-red-400"
                            title="Удалить дорожку"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {!compact && (
                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#9BA4B5]">
                        <div className="flex items-center gap-1">
                          <Volume2 className="w-3 h-3 text-[#6C7486]" />
                          <input
                            type="range"
                            min={0}
                            max={1.5}
                            step={0.05}
                            value={track.volume}
                            onChange={(e) =>
                              onUpdateAudioTrack(track.id, { volume: Number(e.target.value) })
                            }
                            className="w-14 studio-slider"
                            title="Громкость участника"
                          />
                        </div>
                        <span className="font-mono-tabular text-[10px] text-[#6C7486]">
                          {track.offsetMs >= 0 ? `+${track.offsetMs}` : track.offsetMs}ms
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>

          {/* Right Track Grid & Clips */}
          <div className="relative flex-1 bg-[#0D0F13]">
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

              {/* Conflict Markers on Ruler */}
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
            {lanes.map((lane) => (
              <div
                key={lane.id}
                className={`${compact ? 'h-8' : 'h-11'} relative border-b border-[#252A35]/60`}
                style={{ width: `${timelineWidth}px` }}
              >
                {/* Vertical Grid Guides */}
                {ticks.map((sec) => (
                  <div
                    key={sec}
                    className="absolute top-0 bottom-0 border-l border-[#1A1E27] pointer-events-none"
                    style={{ left: `${sec * pxPerSec}px` }}
                  />
                ))}

                {/* Colored Cue Clips */}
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
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectCue(cue);
                      }}
                      className={`group absolute ${
                        compact ? 'top-1 bottom-1 px-1.5' : 'top-1.5 bottom-1.5 px-2'
                      } rounded-[3px] cursor-pointer overflow-hidden flex items-center transition-shadow ${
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
                      {/* Left trim handle */}
                      <div
                        onMouseDown={(e) => startClipResize(e, cue, 'start')}
                        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-white/40"
                      />

                      <div
                        className={`flex items-center gap-1 min-w-0 ${
                          compact ? 'text-[10px]' : 'text-[11px]'
                        } font-medium text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]`}
                      >
                        {hasTake && (
                          <Mic className="w-2.5 h-2.5 shrink-0 text-emerald-200" />
                        )}
                        <span className="truncate">{cue.text}</span>
                      </div>

                      {/* Right trim handle */}
                      <div
                        onMouseDown={(e) => startClipResize(e, cue, 'end')}
                        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-white/40"
                      />
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Discord / Multi-Track Audio Lanes with Real Waveform Peaks */}
            {audioTracks.length > 0 && (
              <>
                <div className="h-[19px] bg-[#0D0F13] border-b border-[#252A35]" />
                {audioTracks.map((track) => {
                  const effectiveStart = Math.max(0, track.startTime + track.offsetMs / 1000);
                  const left = effectiveStart * pxPerSec;
                  const width = Math.max(30, track.durationSec * pxPerSec);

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
                        {/* Waveform Bars */}
                        <div className="w-full h-full flex items-center gap-[1px]">
                          {(track.waveformPeaks.length > 0
                            ? track.waveformPeaks
                            : Array.from({ length: 40 }, () => 0.25)
                          ).map((peak, i) => (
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

            {/* Vertical Amber Playhead Needle */}
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-amber-400 pointer-events-none z-20"
              style={{ left: `${playheadLeft}px` }}
            >
              <div className="w-2.5 h-2.5 bg-amber-400 -ml-[4.5px] rotate-45 -mt-1" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
