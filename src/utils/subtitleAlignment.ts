import { Character, CueLine, STUDIO_TRACK_COLORS } from '../types/studio';
import { ParsedSubtitleLine } from './subtitleParser';
import { inferCharacterGender } from './workload';

// --- Smart Transliteration & Character Name Matching ---

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

interface CharacterMatchKeys {
  exact: Set<string>;
  tokens: Set<string>;
  phoneticTokens: Set<string>;
}

function toPhoneticLatin(input: string): string {
  const lower = (input || '').toLowerCase().trim();
  let out = '';
  for (const ch of lower) {
    out += CYR_TO_LAT[ch] ?? ch;
  }
  return out
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/ou/g, 'o')
    .replace(/oo/g, 'u')
    .replace(/j/g, 'dzh')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCharacterMatchKeys(char: Pick<Character, 'name' | 'aliases'>): CharacterMatchKeys {
  const exact = new Set<string>();
  const tokens = new Set<string>();
  const phoneticTokens = new Set<string>();
  const allNames = [char.name, ...(char.aliases || [])];
  for (const raw of allNames) {
    const norm = (raw || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N} ]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!norm) continue;
    exact.add(norm);
    const phon = toPhoneticLatin(norm);
    if (phon) exact.add(phon);
    for (const tok of norm.split(' ')) {
      if (tok.length >= 3) {
        tokens.add(tok);
        const pt = toPhoneticLatin(tok);
        if (pt.length >= 3) phoneticTokens.add(pt);
      }
    }
  }
  return { exact, tokens, phoneticTokens };
}

function matchSpeakerToCharacter(
  speakerName: string,
  chars: Character[],
  keysById: Map<string, CharacterMatchKeys>
): Character | undefined {
  const norm = speakerName
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return undefined;
  const phon = toPhoneticLatin(norm);
  const spTokens = norm.split(' ').filter((t) => t.length >= 3);
  const spPhonTokens = spTokens.map((t) => toPhoneticLatin(t)).filter((t) => t.length >= 3);

  // 1. Exact full name or alias match
  for (const ch of chars) {
    const keys = keysById.get(ch.id);
    if (keys && (keys.exact.has(norm) || (phon && keys.exact.has(phon)))) {
      return ch;
    }
  }

  // 2. First/last name token or phonetic transliteration match (e.g. "Spike" -> "Спайк Шпигель")
  let bestChar: Character | undefined;
  let bestScore = 0;
  for (const ch of chars) {
    const keys = keysById.get(ch.id);
    if (!keys) continue;
    let score = 0;
    for (const t of spTokens) {
      if (keys.tokens.has(t)) score += 2;
    }
    for (const pt of spPhonTokens) {
      if (keys.phoneticTokens.has(pt)) score += 1.5;
      else {
        for (const kt of keys.phoneticTokens) {
          if (pt.length >= 4 && kt.length >= 4 && (kt.startsWith(pt) || pt.startsWith(kt))) {
            score += 1;
            break;
          }
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestChar = ch;
    }
  }
  return bestScore >= 1.5 ? bestChar : undefined;
}

function detectAddressedCharacter(
  text: string,
  pool: Character[],
  keysById: Map<string, CharacterMatchKeys>
): Character | undefined {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 3);
  if (words.length === 0) return undefined;

  const headTail = new Set([...words.slice(0, 3), ...words.slice(-2)]);
  for (const ch of pool) {
    const keys = keysById.get(ch.id);
    if (!keys) continue;
    for (const w of headTail) {
      if (keys.tokens.has(w)) return ch;
      const pw = toPhoneticLatin(w);
      if (pw.length >= 4 && keys.phoneticTokens.has(pw)) return ch;
    }
  }
  return undefined;
}

const FEM_CUE_RE =
  /(?:^|[^\p{L}])(?:я\s+(?:была|сказала|подумала|решила|видела|хотела|могла|пошла|пришла|сделала|знала|ждала|боялась|устала|готова|должна|уверена|рада|сама|одна|поняла|нашла|смогла|стала)|мне\s+самой)(?:$|[^\p{L}])/iu;
const MALE_CUE_RE =
  /(?:^|[^\p{L}])(?:я\s+(?:был|сказал|подумал|решил|видел|хотел|мог|пошёл|пошел|пришёл|пришел|сделал|знал|ждал|боялся|устал|готов|должен|уверен|рад|сам|один|понял|нашёл|нашел|смог|стал)|мне\s+самому)(?:$|[^\p{L}])/iu;

function estimateSecondaryTimeOffset(
  primary: ParsedSubtitleLine[],
  secondary: ParsedSubtitleLine[]
): number {
  if (primary.length < 3 || secondary.length < 3) return 0;
  const sample = primary.slice(0, Math.min(45, primary.length));
  const bins = new Map<number, number[]>();

  for (const p of sample) {
    const pMid = (p.startTime + p.endTime) / 2;
    for (const s of secondary) {
      const sMid = (s.startTime + s.endTime) / 2;
      const delta = sMid - pMid;
      if (delta < -6.0) continue;
      if (delta > 6.0) break;
      const bin = Math.round(delta * 4) / 4; // 0.25s quantization
      const list = bins.get(bin);
      if (list) list.push(delta);
      else bins.set(bin, [delta]);
    }
  }

  let bestBin = 0;
  let bestCount = 0;
  for (const [bin, vals] of bins.entries()) {
    const neighborCount =
      vals.length +
      (bins.get(bin - 0.25)?.length || 0) +
      (bins.get(bin + 0.25)?.length || 0);
    if (
      neighborCount > bestCount ||
      (neighborCount === bestCount && Math.abs(bin) < Math.abs(bestBin))
    ) {
      bestCount = neighborCount;
      bestBin = bin;
    }
  }

  if (bestCount < Math.min(3, sample.length)) return 0;
  const inliers = [
    ...(bins.get(bestBin - 0.25) || []),
    ...(bins.get(bestBin) || []),
    ...(bins.get(bestBin + 0.25) || []),
  ].sort((a, b) => a - b);
  if (inliers.length === 0) return 0;
  const median = inliers[Math.floor(inliers.length / 2)];
  return Math.abs(median) >= 0.25 && Math.abs(median) <= 5.5 ? median : 0;
}

/** Shifts every cue on the timeline by deltaSec (clamped at 0s) and recalculates total duration. */
export function shiftCuesTiming(
  cues: CueLine[],
  deltaSec: number
): { cues: CueLine[]; durationSec: number } {
  const shifted = cues.map((cue) => {
    const dur = Math.max(0.35, cue.endTime - cue.startTime);
    const nextStart = Math.max(0, Number((cue.startTime + deltaSec).toFixed(2)));
    const nextEnd = Number((nextStart + dur).toFixed(2));
    return { ...cue, startTime: nextStart, endTime: nextEnd };
  });
  const lastEnd = shifted.reduce((max, c) => Math.max(max, c.endTime), 60);
  return { cues: shifted, durationSec: Math.ceil(lastEnd + 5) };
}

/**
 * Converts parsed subtitle lines into project cues & characters.
 * Pre-indexes character match keys once per import to avoid O(lines * chars) regex recomputation.
 */
export function buildCuesFromParsedSubtitles(
  primaryLines: ParsedSubtitleLine[],
  existingCharacters: Character[],
  secondaryLines?: ParsedSubtitleLine[]
): { characters: Character[]; cues: CueLine[]; durationSec: number } {
  const chars: Character[] = existingCharacters.map((c) => ({ ...c }));

  if (chars.length === 0) {
    chars.push(
      {
        id: 'char-main-1',
        name: 'Главный герой',
        role: 'Main',
        gender: 'male',
        color: STUDIO_TRACK_COLORS[0],
        actorId: null,
        muted: false,
        solo: false,
      },
      {
        id: 'char-main-2',
        name: 'Героиня',
        role: 'Main',
        gender: 'female',
        color: STUDIO_TRACK_COLORS[3],
        actorId: null,
        muted: false,
        solo: false,
      },
      {
        id: 'char-main-3',
        name: 'Собеседник',
        role: 'Supporting',
        gender: 'neutral',
        color: STUDIO_TRACK_COLORS[2],
        actorId: null,
        muted: false,
        solo: false,
      }
    );
  }

  // Pre-compute match keys once and update incrementally only when aliases/characters are added
  const keysById = new Map<string, CharacterMatchKeys>(
    chars.map((c) => [c.id, buildCharacterMatchKeys(c)])
  );

  const findOrCreateCharacter = (name: string): Character => {
    const clean = name.trim();
    const matched = matchSpeakerToCharacter(clean, chars, keysById);
    if (matched) {
      const existingAliases = matched.aliases || [];
      if (
        matched.name.toLowerCase() !== clean.toLowerCase() &&
        !existingAliases.some((a) => a.toLowerCase() === clean.toLowerCase())
      ) {
        matched.aliases = [...existingAliases, clean];
        keysById.set(matched.id, buildCharacterMatchKeys(matched));
      }
      return matched;
    }
    const created: Character = {
      id: `char-${Date.now()}-${chars.length + 1}`,
      name: clean,
      role: chars.length < 4 ? 'Main' : 'Supporting',
      gender: inferCharacterGender({ name: clean }),
      color: STUDIO_TRACK_COLORS[chars.length % STUDIO_TRACK_COLORS.length],
      actorId: null,
      muted: false,
      solo: false,
    };
    chars.push(created);
    keysById.set(created.id, buildCharacterMatchKeys(created));
    return created;
  };

  // Cap huge feature-length files to 800 cues so full 24–45 min episodes stay intact without UI lag
  const usableLines = primaryLines.slice(0, 800);
  const explicitSpeakerCount = usableLines.filter((l) => Boolean(l.speaker)).length;

  const secondaryOffset =
    secondaryLines && secondaryLines.length > 0
      ? estimateSecondaryTimeOffset(usableLines, secondaryLines)
      : 0;

  let secCursor = 0;
  const findSecondaryText = (start: number, end: number): string | undefined => {
    if (!secondaryLines || secondaryLines.length === 0) return undefined;
    const targetMid = (start + end) / 2 + secondaryOffset;
    while (
      secCursor + 1 < secondaryLines.length &&
      (secondaryLines[secCursor].startTime + secondaryLines[secCursor].endTime) / 2 <
        targetMid - 2.5
    ) {
      secCursor++;
    }
    let best: ParsedSubtitleLine | null = null;
    let bestDiff = 2.0;
    for (
      let j = Math.max(0, secCursor - 2);
      j < Math.min(secondaryLines.length, secCursor + 10);
      j++
    ) {
      const s = secondaryLines[j];
      const sMid = (s.startTime + s.endTime) / 2;
      const diff = Math.abs(sMid - targetMid);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = s;
      }
    }
    return best?.text;
  };

  const mainPool = chars.slice(0, Math.min(chars.length, 6));
  const poolGenders = new Map<string, 'male' | 'female' | 'neutral'>(
    mainPool.map((c) => [c.id, inferCharacterGender(c)])
  );
  let currentSpeakerId = mainPool[0].id;
  let expectedNextSpeakerId: string | null = null;
  let recentPartnerId = mainPool[1]?.id || mainPool[0].id;

  const pickByGenderOrAlternate = (
    preferredGender: 'male' | 'female' | null,
    excludeId?: string
  ): string => {
    if (preferredGender) {
      const exact = mainPool.find(
        (c) => c.id !== excludeId && poolGenders.get(c.id) === preferredGender
      );
      if (exact) return exact.id;
      const anyMatch = mainPool.find((c) => poolGenders.get(c.id) === preferredGender);
      if (anyMatch) return anyMatch.id;
    }
    if (recentPartnerId && recentPartnerId !== currentSpeakerId && recentPartnerId !== excludeId) {
      return recentPartnerId;
    }
    const idx = mainPool.findIndex((c) => c.id === currentSpeakerId);
    for (let step = 1; step <= mainPool.length; step++) {
      const cand = mainPool[(idx + step) % mainPool.length];
      if (cand.id !== excludeId) return cand.id;
    }
    return mainPool[0].id;
  };

  const cues: CueLine[] = usableLines.map((line, idx) => {
    let charId: string;
    if (line.speaker) {
      charId = findOrCreateCharacter(line.speaker).id;
      if (charId !== currentSpeakerId) recentPartnerId = currentSpeakerId;
      currentSpeakerId = charId;
      expectedNextSpeakerId = null;
    } else {
      const prev = idx > 0 ? usableLines[idx - 1] : null;
      const gap = prev ? line.startTime - prev.endTime : 0;
      const prevText = prev?.text.trim() || '';
      const isContinuation =
        Boolean(prev) &&
        gap < 0.35 &&
        (/[,…]$|\.\.\.$/.test(prevText) || /^[a-zа-яё]/.test(line.text.trim()));
      const isDialogueTurn =
        line.text.startsWith('-') ||
        line.text.startsWith('—') ||
        (prevText.endsWith('?') && gap >= 0.25) ||
        gap > 1.35;

      const lineGender: 'male' | 'female' | null = FEM_CUE_RE.test(line.text)
        ? 'female'
        : MALE_CUE_RE.test(line.text)
          ? 'male'
          : null;
      const addressed = detectAddressedCharacter(line.text, mainPool, keysById);

      if (idx === 0) {
        if (lineGender) {
          charId = pickByGenderOrAlternate(lineGender, addressed?.id);
        } else if (addressed && addressed.id === currentSpeakerId && mainPool.length > 1) {
          charId = mainPool[1].id;
        } else {
          charId = currentSpeakerId;
        }
      } else if (lineGender && poolGenders.get(currentSpeakerId) !== lineGender) {
        charId = pickByGenderOrAlternate(lineGender, addressed?.id);
      } else if (
        expectedNextSpeakerId &&
        !isContinuation &&
        addressed?.id !== expectedNextSpeakerId
      ) {
        charId = expectedNextSpeakerId;
      } else if (!isContinuation && isDialogueTurn) {
        charId = pickByGenderOrAlternate(lineGender, addressed?.id);
      } else if (addressed && addressed.id === currentSpeakerId && mainPool.length > 1) {
        charId = pickByGenderOrAlternate(lineGender, addressed.id);
      } else {
        charId = currentSpeakerId;
      }

      if (charId !== currentSpeakerId) {
        recentPartnerId = currentSpeakerId;
        currentSpeakerId = charId;
      }
      expectedNextSpeakerId = addressed && addressed.id !== charId ? addressed.id : null;
    }

    return {
      id: `cue-${Date.now()}-${idx}`,
      characterId: charId,
      startTime: Number(Math.max(0, line.startTime).toFixed(2)),
      endTime: Number(Math.max(line.startTime + 0.45, line.endTime).toFixed(2)),
      text: line.text.replace(/^[-–—]\s*/, ''),
      secondaryText: findSecondaryText(line.startTime, line.endTime),
      status: 'pending',
      takes: [],
    };
  });

  // Prevent same-character overlapping blocks on the timeline
  const lastCueByChar = new Map<string, CueLine>();
  for (const cue of cues) {
    const prev = lastCueByChar.get(cue.characterId);
    if (prev && prev.endTime > cue.startTime - 0.04) {
      prev.endTime = Number(Math.max(prev.startTime + 0.35, cue.startTime - 0.04).toFixed(2));
    }
    lastCueByChar.set(cue.characterId, cue);
  }

  const cueCountByChar = new Map<string, number>();
  for (const cue of cues) {
    cueCountByChar.set(cue.characterId, (cueCountByChar.get(cue.characterId) || 0) + 1);
  }

  const mostlyExplicit = usableLines.length > 0 && explicitSpeakerCount / usableLines.length >= 0.45;
  const filteredChars = mostlyExplicit
    ? chars.filter((c) => (cueCountByChar.get(c.id) || 0) > 0)
    : chars;

  const finalChars = (filteredChars.length > 0 ? filteredChars : chars)
    .map((ch) => ({
      ...ch,
      gender: ch.gender || inferCharacterGender(ch, cues),
    }))
    .sort((a, b) => (cueCountByChar.get(b.id) || 0) - (cueCountByChar.get(a.id) || 0));

  const lastEnd = cues.reduce((max, c) => Math.max(max, c.endTime), 60);
  return {
    characters: finalChars,
    cues,
    durationSec: Math.ceil(lastEnd + 5),
  };
}
