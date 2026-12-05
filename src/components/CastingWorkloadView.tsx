import React from 'react';
import {
  ActorConflict,
  ActorWorkload,
  Character,
  CueLine,
  VoiceActor,
  VoiceGender,
} from '../types/studio';
import { RoleAssignmentList } from './casting/RoleAssignmentList';
import { ActorWorkloadPanel } from './casting/ActorWorkloadPanel';

interface CastingWorkloadViewProps {
  compact?: boolean;
  malId?: number;
  anidbId?: number;
  characters: Character[];
  actors: VoiceActor[];
  cues: CueLine[];
  workloads: ActorWorkload[];
  conflicts: ActorConflict[];
  unassignedCueCount: number;
  onAssignActor: (characterId: string, actorId: string | null) => void;
  onCycleCharacterColor: (characterId: string) => void;
  onUpdateCharacter: (characterId: string, patch: Partial<Pick<Character, 'gender'>>) => void;
  onAddCharacter: (
    name: string,
    note: string,
    gender?: VoiceGender,
    extra?: { role?: 'Main' | 'Supporting'; avatar?: string; aliases?: string[] }
  ) => void;
  onDeleteCharacter: (characterId: string) => void;
  onAddActor: (name: string, voiceType: string, gender?: VoiceGender) => void;
  onUpdateActor: (
    actorId: string,
    patch: Partial<Pick<VoiceActor, 'name' | 'voiceType' | 'color' | 'gender'>>
  ) => void;
  onDeleteActor: (actorId: string) => void;
  onAutoBalanceCast: () => void;
  onAutoClassifyGenders?: () => void;
  onJumpToTime: (timeSec: number) => void;
}

export const CastingWorkloadView: React.FC<CastingWorkloadViewProps> = React.memo(
  ({
    compact = false,
    malId,
    anidbId,
    characters,
    actors,
    cues,
    workloads,
    conflicts,
    unassignedCueCount,
    onAssignActor,
    onCycleCharacterColor,
    onUpdateCharacter,
    onAddCharacter,
    onDeleteCharacter,
    onAddActor,
    onUpdateActor,
    onDeleteActor,
    onAutoBalanceCast,
    onAutoClassifyGenders,
    onJumpToTime,
  }) => (
    <div
      className={
        compact
          ? 'flex flex-col divide-y divide-[#252A35] text-xs'
          : 'grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 max-w-[1440px] mx-auto w-full'
      }
    >
      <RoleAssignmentList
        compact={compact}
        malId={malId}
        anidbId={anidbId}
        characters={characters}
        actors={actors}
        cues={cues}
        unassignedCueCount={unassignedCueCount}
        onAssignActor={onAssignActor}
        onCycleCharacterColor={onCycleCharacterColor}
        onUpdateCharacter={onUpdateCharacter}
        onAddCharacter={onAddCharacter}
        onDeleteCharacter={onDeleteCharacter}
        onAutoBalanceCast={onAutoBalanceCast}
        onAutoClassifyGenders={onAutoClassifyGenders}
      />

      <ActorWorkloadPanel
        compact={compact}
        actors={actors}
        workloads={workloads}
        conflicts={conflicts}
        onAddActor={onAddActor}
        onUpdateActor={onUpdateActor}
        onDeleteActor={onDeleteActor}
        onJumpToTime={onJumpToTime}
      />
    </div>
  )
);
