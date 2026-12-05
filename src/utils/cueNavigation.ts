import { CueLine } from '../types/studio';

/**
 * Amortized O(1) active/next cue resolution during sequential playback,
 * falling back to linear scan on seeks/jumps.
 */
export function resolveActiveAndNextCue(
  cues: CueLine[],
  currentTime: number,
  hintIdx: number,
  isPlaying: boolean,
  selectedCue: CueLine | null
): { activeCue: CueLine | null; nextCue: CueLine | null; nextHintIdx: number } {
  const len = cues.length;
  if (len === 0) return { activeCue: null, nextCue: null, nextHintIdx: 0 };

  let idx = Math.min(Math.max(0, hintIdx), len - 1);
  const prev = idx > 0 ? cues[idx - 1] : null;
  const cur = cues[idx];

  let exact: CueLine | null = null;
  if (
    cur &&
    currentTime >= cur.startTime &&
    currentTime <= cur.endTime &&
    (!prev || currentTime > prev.endTime)
  ) {
    exact = cur;
  } else if (
    idx + 1 < len &&
    currentTime >= cues[idx + 1].startTime &&
    currentTime <= cues[idx + 1].endTime &&
    currentTime > cur.endTime
  ) {
    idx = idx + 1;
    exact = cues[idx];
  } else {
    for (let i = 0; i < len; i++) {
      const c = cues[i];
      if (currentTime >= c.startTime && currentTime <= c.endTime) {
        exact = c;
        idx = i;
        break;
      }
      if (c.startTime > currentTime) {
        idx = Math.max(0, i - 1);
        break;
      }
    }
  }

  let next: CueLine | null = null;
  for (let i = Math.max(0, idx); i < len; i++) {
    if (cues[i].startTime > currentTime) {
      next = cues[i];
      break;
    }
  }
  if (!next && idx > 0 && cues[0].startTime > currentTime) {
    next = cues[0];
  }

  return {
    activeCue: exact || (!isPlaying ? selectedCue : null),
    nextCue: next,
    nextHintIdx: idx,
  };
}
