import React from 'react';
import { AudioWaveform, Globe, Mic, Radio, Trash2, Volume2 } from 'lucide-react';
import { CueLine, SessionAudioTrack, VoiceGender } from '../../types/studio';

export interface TimelineLane {
  id: string;
  title: string;
  subtitle: string;
  gender?: VoiceGender;
  color: string;
  muted: boolean;
  solo: boolean;
  canMuteSolo: boolean;
  cues: CueLine[];
}

interface TimelineTrackHeadersProps {
  compact: boolean;
  lanes: TimelineLane[];
  audioTracks: SessionAudioTrack[];
  onToggleCharacterMute: (charId: string) => void;
  onToggleCharacterSolo: (charId: string) => void;
  onUpdateAudioTrack: (trackId: string, patch: Partial<SessionAudioTrack>) => void;
  onDeleteAudioTrack: (trackId: string) => void;
}

export const TimelineTrackHeaders: React.FC<TimelineTrackHeadersProps> = React.memo(
  ({
    compact,
    lanes,
    audioTracks,
    onToggleCharacterMute,
    onToggleCharacterSolo,
    onUpdateAudioTrack,
    onDeleteAudioTrack,
  }) => (
    <>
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
              <div className="flex items-center gap-1 min-w-0">
                <span
                  className={`${
                    compact ? 'text-[11px]' : 'text-xs'
                  } font-medium text-[#E6EAF2] truncate`}
                >
                  {lane.title}
                </span>
                {!compact && (lane.gender === 'male' || lane.gender === 'female') && (
                  <span
                    className={`text-[9px] font-semibold px-1 rounded border shrink-0 ${
                      lane.gender === 'male'
                        ? 'text-sky-400 border-sky-500/35 bg-sky-500/10'
                        : 'text-pink-400 border-pink-500/35 bg-pink-500/10'
                    }`}
                  >
                    {lane.gender === 'male' ? 'М' : 'Ж'}
                  </span>
                )}
              </div>
              {!compact && <div className="text-[10px] text-[#6C7486] truncate">{lane.subtitle}</div>}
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

      {audioTracks.length > 0 && (
        <>
          <div className="px-2.5 py-0.5 bg-[#0D0F13] border-b border-[#252A35] text-[10px] font-medium text-[#9BA4B5] flex items-center justify-between">
            <span className="truncate">
              {compact ? 'Аудиодорожки' : 'Аудиодорожки (Онлайн / Discord)'}
            </span>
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
    </>
  )
);
