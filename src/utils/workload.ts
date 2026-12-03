import { ActorConflict, ActorWorkload, Character, CueLine, VoiceActor } from '../types/studio';

export const CONFLICT_MIN_GAP_SEC = 0.8;

export function detectActorConflicts(
  cues: CueLine[],
  characters: Character[],
  actors: VoiceActor[],
  minGapSec = CONFLICT_MIN_GAP_SEC
): ActorConflict[] {
  const charMap = new Map(characters.map((c) => [c.id, c]));
  const actorMap = new Map(actors.map((a) => [a.id, a]));

  // Group cues by assigned actor
  const cuesByActor = new Map<string, CueLine[]>();
  for (const cue of cues) {
    const char = charMap.get(cue.characterId);
    if (!char?.actorId) continue;
    const list = cuesByActor.get(char.actorId) || [];
    list.push(cue);
    cuesByActor.set(char.actorId, list);
  }

  const conflicts: ActorConflict[] = [];

  for (const [actorId, actorCues] of cuesByActor.entries()) {
    const actor = actorMap.get(actorId);
    if (!actor) continue;
    const sorted = [...actorCues].sort((a, b) => a.startTime - b.startTime);

    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      // Conflict only when the SAME actor voices TWO DIFFERENT characters back-to-back or overlapping
      if (a.characterId === b.characterId) continue;
      const gap = b.startTime - a.endTime;
      if (gap < minGapSec) {
        const charA = charMap.get(a.characterId);
        const charB = charMap.get(b.characterId);
        conflicts.push({
          id: `conflict-${actorId}-${a.id}-${b.id}`,
          actorId,
          actorName: actor.name,
          cueA: a,
          cueB: b,
          charAName: charA?.name || 'Персонаж 1',
          charBName: charB?.name || 'Персонаж 2',
          gapSec: Number(gap.toFixed(2)),
          timeSec: Number(Math.max(a.startTime, b.startTime - 0.5).toFixed(2)),
        });
      }
    }
  }

  return conflicts.sort((x, y) => x.timeSec - y.timeSec);
}

export function computeActorWorkloads(
  cues: CueLine[],
  characters: Character[],
  actors: VoiceActor[]
): { workloads: ActorWorkload[]; allConflicts: ActorConflict[]; unassignedCueCount: number } {
  const allConflicts = detectActorConflicts(cues, characters, actors);
  const charMap = new Map(characters.map((c) => [c.id, c]));

  const totalSpeechSec = cues.reduce((sum, c) => sum + Math.max(0.1, c.endTime - c.startTime), 0) || 1;
  const avgFairShare = actors.length > 0 ? 100 / actors.length : 100;

  let unassignedCueCount = 0;
  for (const cue of cues) {
    const char = charMap.get(cue.characterId);
    if (!char?.actorId) unassignedCueCount++;
  }

  const workloads: ActorWorkload[] = actors.map((actor) => {
    const actorChars = characters.filter((c) => c.actorId === actor.id);
    const charIdSet = new Set(actorChars.map((c) => c.id));
    const actorCues = cues.filter((c) => charIdSet.has(c.characterId));
    const recordedCount = actorCues.filter((c) => c.status !== 'pending' || c.takes.length > 0).length;
    const totalDurationSec = actorCues.reduce((sum, c) => sum + Math.max(0.1, c.endTime - c.startTime), 0);
    const sharePercent = Number(((totalDurationSec / totalSpeechSec) * 100).toFixed(1));
    const conflicts = allConflicts.filter((cf) => cf.actorId === actor.id);

    let loadStatus: 'free' | 'balanced' | 'heavy' = 'balanced';
    if (actorCues.length === 0) {
      loadStatus = 'free';
    } else if (sharePercent > Math.min(60, avgFairShare * 1.45) || conflicts.length > 0) {
      loadStatus = 'heavy';
    }

    return {
      actor,
      characterCount: actorChars.length,
      characters: actorChars,
      cueCount: actorCues.length,
      recordedCount,
      totalDurationSec: Number(totalDurationSec.toFixed(1)),
      sharePercent,
      conflicts,
      loadStatus,
    };
  });

  return { workloads, allConflicts, unassignedCueCount };
}
