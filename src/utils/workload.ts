import {
  ActorConflict,
  ActorWorkload,
  Character,
  CueLine,
  VoiceActor,
  VoiceGender,
} from '../types/studio';

export const CONFLICT_MIN_GAP_SEC = 0.8;

const FEMALE_NAMES = new Set([
  'мария', 'маша', 'анна', 'аня', 'елена', 'лена', 'ольга', 'оля',
  'наталья', 'наташа', 'татьяна', 'таня', 'ирина', 'ира', 'светлана', 'света',
  'екатерина', 'катерина', 'катя', 'дарья', 'даша', 'алиса', 'виктория', 'вика',
  'полина', 'ксения', 'ксюша', 'юлия', 'юля', 'софья', 'софия', 'соня',
  'валерия', 'лера', 'марина', 'анастасия', 'настя', 'кристина', 'лиза', 'елизавета',
  'арина', 'милана', 'варвара', 'кира', 'яна', 'эмилия', 'вероника', 'диана',
  'алена', 'алёна', 'любовь', 'вера', 'надежда', 'галина', 'галя', 'тамара',
  'maria', 'anna', 'elena', 'olga', 'natalia', 'tatyana', 'irina', 'kate',
  'katerina', 'alice', 'victoria', 'julia', 'sophia', 'valeria', 'marina',
  'faye', 'frieren', 'fern', 'sakura', 'hinata', 'asuna', 'rem', 'ram',
  'mikasa', 'nami', 'robin', 'nezuko', 'shinobu', 'yor', 'anya', 'makima',
  'power', 'misa', 'winry', 'rika', 'rei', 'asuka', 'misato', 'ed',
]);

const MALE_NAMES = new Set([
  'алексей', 'леша', 'лёша', 'дмитрий', 'дима', 'иван', 'ваня', 'сергей',
  'сережа', 'серёжа', 'андрей', 'александр', 'михаил', 'миша', 'максим', 'макс',
  'артем', 'артём', 'никита', 'илья', 'егор', 'кирилл', 'павел', 'паша',
  'роман', 'рома', 'владимир', 'вова', 'денис', 'виктор', 'витя', 'николай',
  'коля', 'антон', 'евгений', 'олег', 'тимур', 'влад', 'владислав', 'руслан',
  'артур', 'глеб', 'борис', 'вадим', 'игорь', 'константин', 'костя', 'григорий',
  'гриша', 'федор', 'фёдор', 'станислав', 'стас', 'юрий', 'юра', 'степан',
  'alexey', 'alex', 'dmitry', 'ivan', 'sergey', 'andrey', 'alexander', 'michael',
  'mike', 'max', 'nikita', 'ilya', 'roman', 'denis', 'viktor', 'anton', 'oleg',
  'spike', 'jet', 'asimov', 'stark', 'himmel', 'eisen', 'naruto', 'sasuke',
  'luffy', 'zoro', 'sanji', 'eren', 'levi', 'tanjiro', 'gojo', 'itadori',
  'megumi', 'loid', 'denji', 'goku', 'vegeta', 'light', 'edward', 'alphonse',
  'shinji', 'kaworu', 'gendo', 'vicious',
]);

function tokenizeWords(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
}

export function inferActorGender(
  actor: Pick<VoiceActor, 'name' | 'voiceType' | 'gender'>
): VoiceGender {
  if (actor.gender) return actor.gender;

  const voice = actor.voiceType.toLowerCase();
  if (/универсал|любой|любые|neutral|any/i.test(voice)) return 'neutral';
  if (/жен|девуш|сопрано|меццо|контральто|female|woman|girl/i.test(voice)) return 'female';
  if (/муж|парен|юнош|баритон|тенор|male|man|boy/i.test(voice) || tokenizeWords(voice).includes('бас')) {
    return 'male';
  }

  for (const token of tokenizeWords(actor.name)) {
    if (FEMALE_NAMES.has(token)) return 'female';
    if (MALE_NAMES.has(token)) return 'male';
  }
  return 'neutral';
}

export function inferCharacterGender(
  char: Pick<Character, 'id' | 'name' | 'note' | 'gender'> | Pick<Character, 'name' | 'note' | 'gender'>,
  cues?: CueLine[]
): VoiceGender {
  if (char.gender) return char.gender;

  const note = (char.note || '').toLowerCase();
  if (/женск|героиня|девушк|девочк|женщин|мать|мама|сестра|дочь|принцесс|королева|ведьма|богиня|female|woman|girl/i.test(note)) {
    return 'female';
  }
  if (/мужск|парень|юнош|мужчин|отец|папа|брат|сын|король|принц|рыцарь|male|man|boy/i.test(note)) {
    return 'male';
  }

  const nameTokens = tokenizeWords(char.name);
  if (/^(диктор|рассказчик|narrator|announcer)/i.test(char.name.trim())) return 'neutral';
  if (/мисс|миссис|леди|госпожа|королева|принцесса|девочка|девушка|женщина|бабушка|мама|mrs|miss|lady|queen|princess/i.test(char.name)) {
    return 'female';
  }
  if (/мистер|сэр|господин|король|принц|дедушка|отец|mr|sir|king|prince|lord/i.test(char.name)) {
    return 'male';
  }
  for (const token of nameTokens) {
    if (FEMALE_NAMES.has(token)) return 'female';
    if (MALE_NAMES.has(token)) return 'male';
  }

  if (cues && 'id' in char && char.id) {
    let femHits = 0;
    let maleHits = 0;
    const femRe = /(?:^|[^\p{L}])я\s+(?:была|сказала|подумала|решила|видела|хотела|могла|пошла|пришла|сделала|знала|ждала|боялась|устала|готова|должна|уверена|рада|сама)(?:$|[^\p{L}])/iu;
    const maleRe = /(?:^|[^\p{L}])я\s+(?:был|сказал|подумал|решил|видел|хотел|мог|пошёл|пошел|пришёл|пришел|сделал|знал|ждал|боялся|устал|готов|должен|уверен|рад|сам)(?:$|[^\p{L}])/iu;
    for (const q of cues) {
      if (q.characterId !== char.id) continue;
      if (femRe.test(q.text)) femHits++;
      if (maleRe.test(q.text)) maleHits++;
    }
    if (femHits > maleHits) return 'female';
    if (maleHits > femHits) return 'male';
  }

  return 'neutral';
}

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

export function smartAutoBalanceCast(
  cues: CueLine[],
  characters: Character[],
  actors: VoiceActor[]
): {
  characters: Character[];
  exactGenderMatches: number;
  universalMatches: number;
  crossGenderMismatches: number;
} {
  if (actors.length === 0) {
    return {
      characters,
      exactGenderMatches: 0,
      universalMatches: 0,
      crossGenderMismatches: 0,
    };
  }

  const charDurations = new Map<string, number>();
  for (const c of characters) {
    const sec = cues
      .filter((cue) => cue.characterId === c.id)
      .reduce((s, cue) => s + Math.max(0.1, cue.endTime - cue.startTime), 0);
    charDurations.set(c.id, sec);
  }

  const actorGenders = new Map<string, VoiceGender>(
    actors.map((a) => [a.id, inferActorGender(a)])
  );
  const charGenders = new Map<string, VoiceGender>(
    characters.map((c) => [c.id, inferCharacterGender(c, cues)])
  );

  // Assign gendered roles with higher speech duration first so they claim compatible actors cleanly
  const sortedChars = [...characters].sort((a, b) => {
    const aSpecific = charGenders.get(a.id) !== 'neutral' ? 1 : 0;
    const bSpecific = charGenders.get(b.id) !== 'neutral' ? 1 : 0;
    if (aSpecific !== bSpecific) return bSpecific - aSpecific;
    return (charDurations.get(b.id) || 0) - (charDurations.get(a.id) || 0);
  });

  const assignedChars: Character[] = characters.map((c) => ({ ...c, actorId: null }));
  const actorLoad = new Map<string, number>(actors.map((a) => [a.id, 0]));

  for (const ch of sortedChars) {
    const target = assignedChars.find((x) => x.id === ch.id)!;
    const cGender = charGenders.get(ch.id) || 'neutral';
    let bestActorId = actors[0].id;
    let bestScore = Infinity;

    for (const actor of actors) {
      const aGender = actorGenders.get(actor.id) || 'neutral';
      let genderPenalty = 0;
      if (cGender !== 'neutral') {
        if (aGender === cGender) {
          genderPenalty = 0;
        } else if (aGender === 'neutral') {
          genderPenalty = 40;
        } else {
          genderPenalty = 100000;
        }
      }

      target.actorId = actor.id;
      const conflicts = detectActorConflicts(cues, assignedChars, actors);
      const conflictPenalty = conflicts.filter((cf) => cf.actorId === actor.id).length * 500;
      const score = genderPenalty + conflictPenalty + (actorLoad.get(actor.id) || 0);

      if (score < bestScore) {
        bestScore = score;
        bestActorId = actor.id;
      }
    }

    target.actorId = bestActorId;
    actorLoad.set(bestActorId, (actorLoad.get(bestActorId) || 0) + (charDurations.get(ch.id) || 0));
  }

  let exactGenderMatches = 0;
  let universalMatches = 0;
  let crossGenderMismatches = 0;

  for (const ch of assignedChars) {
    const cGender = charGenders.get(ch.id) || 'neutral';
    const aGender = ch.actorId ? actorGenders.get(ch.actorId) || 'neutral' : 'neutral';
    if (cGender === 'neutral' || aGender === 'neutral') {
      universalMatches++;
    } else if (cGender === aGender) {
      exactGenderMatches++;
    } else {
      crossGenderMismatches++;
    }
  }

  return {
    characters: assignedChars,
    exactGenderMatches,
    universalMatches,
    crossGenderMismatches,
  };
}

