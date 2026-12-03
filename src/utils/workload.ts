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
  'faye', 'frieren', 'fern', 'flamme', 'aura', 'ubel', 'kanna', 'sakura', 'hinata',
  'asuna', 'rem', 'ram', 'mikasa', 'historia', 'annie', 'sasha', 'hange',
  'nami', 'robin', 'nezuko', 'shinobu', 'kanao', 'mitsuri', 'yor', 'anya',
  'makima', 'power', 'kobeni', 'himeno', 'misa', 'winry', 'riza', 'lust', 'mei',
  'rika', 'rei', 'asuka', 'misato', 'ritsuko', 'nobara', 'maki', 'mai', 'shoko',
  'kurisu', 'mayuri', 'suzuha', 'faris', 'moeka', 'lucy', 'rebecca', 'kiwi',
  'maomao', 'gyokuyou', 'loulan', 'momo', 'aira', 'seiko', 'chihiro', 'yubaba',
  'zero', 'violet', 'zerotwo', 'emilia', 'megumin', 'aqua', 'darkness', 'yumeko',
  'фэй', 'фрирен', 'ферн', 'фламме', 'аура', 'юбель', 'сакура', 'хината',
  'асуна', 'рем', 'рам', 'микаса', 'хистория', 'энни', 'нами', 'робин',
  'незуко', 'нэдзуко', 'синобу', 'шинобу', 'мицури', 'йор', 'аня', 'макима',
  'пауэр', 'кобэни', 'химэно', 'миса', 'уинри', 'риза', 'рей', 'аска', 'мисато',
  'нобара', 'маки', 'курису', 'маюри', 'судзуха', 'люси', 'ребекка', 'маомао',
  'момо', 'тихиро', 'виолетта', 'эмилия', 'мегумин', 'аква', 'юки', 'юи', 'аой',
  'рико', 'хана', 'мио', 'рин', 'мику', 'нана', 'ай', 'кагуя', 'тика', 'тисато',
  'такина', 'руби', 'кана', 'акане', 'аканэ', 'хори', 'тоору', 'марин', 'боччи',
]);

const MALE_NAMES = new Set([
  'алексей', 'леша', 'лёша', 'дмитрий', 'дима', 'иван', 'ваня', 'сергей',
  'сережа', 'серёжа', 'андрей', 'александр', 'михаил', 'миша', 'максим', 'макс',
  'артем', 'артём', 'никита', 'илья', 'егор', 'кирилл', 'павел', 'паша',
  'роман', 'рома', 'владимир', 'вова', 'денис', 'виктор', 'витя', 'николай',
  'коля', 'антон', 'евгений', 'олег', 'тимур', 'влад', 'владислав', 'руслан',
  'артур', 'глеб', 'борис', 'вадим', 'игорь', 'константин', 'костя', 'григорий',
  'гриша', 'федор', 'фёдор', 'станислав', 'стас', 'юрий', 'юра', 'степан',
  'саша', 'женя', 'петя', 'петр', 'пётр', 'слава', 'стёпа', 'толя', 'боря',
  'гена', 'фома', 'кузьма', 'лука', 'вася', 'василий', 'сеня', 'тима', 'даня',
  'alexey', 'alex', 'dmitry', 'ivan', 'sergey', 'andrey', 'alexander', 'michael',
  'mike', 'max', 'nikita', 'ilya', 'roman', 'denis', 'viktor', 'anton', 'oleg',
  'spike', 'jet', 'asimov', 'vicious', 'stark', 'himmel', 'eisen', 'heiter', 'sein',
  'naruto', 'sasuke', 'kakashi', 'itachi', 'jiraiya', 'gaara', 'shikamaru',
  'luffy', 'zoro', 'sanji', 'usopp', 'chopper', 'franky', 'brook', 'shanks', 'ace',
  'eren', 'armin', 'levi', 'erwin', 'jean', 'reiner', 'zeke', 'tanjiro', 'zenitsu',
  'inosuke', 'giyu', 'rengoku', 'muzan', 'gojo', 'itadori', 'yuji', 'megumi',
  'sukuna', 'nanami', 'geto', 'toji', 'yuta', 'loid', 'denji', 'aki', 'kishibe',
  'goku', 'vegeta', 'gohan', 'piccolo', 'light', 'ryuk', 'near', 'mello', 'soichiro',
  'edward', 'alphonse', 'roy', 'mustang', 'hughes', 'scar', 'greed', 'bradley',
  'shinji', 'kaworu', 'gendo', 'kaji', 'okabe', 'rintaro', 'daru', 'itaru',
  'david', 'maine', 'faraday', 'jinwoo', 'sung', 'okarun', 'ken', 'jiji', 'jinshi',
  'gaoshun', 'saitama', 'genos', 'king', 'garou', 'ichigo', 'aizen', 'renji',
  'спайк', 'джет', 'асимов', 'вишез', 'штарк', 'старк', 'химмель', 'айзен', 'хайтер',
  'зайн', 'наруто', 'саске', 'какаши', 'итачи', 'джирайя', 'гаара', 'луффи', 'зоро',
  'сандзи', 'санджи', 'усопп', 'эрен', 'армин', 'леви', 'эрвин', 'жан', 'райнер',
  'тандзиро', 'танджиро', 'зеницу', 'дзэницу', 'иноске', 'иносукэ', 'гию', 'ренгоку',
  'мудзан', 'годжо', 'годзё', 'итадори', 'юдзи', 'мегуми', 'мэгуми', 'сукуна',
  'нанами', 'гэто', 'тодзи', 'юта', 'лойд', 'дэндзи', 'денджи', 'аки', 'кисибэ',
  'гоку', 'вегета', 'лайт', 'рюк', 'ниа', 'мелло', 'эдвард', 'альфонс', 'рой',
  'мустанг', 'синдзи', 'каору', 'гэндо', 'окабэ', 'ринтаро', 'дару', 'дэвид',
  'мэйн', 'джинву', 'дзину', 'окарун', 'дзинси', 'джинши', 'сайтама', 'генос',
  'итиго', 'ичиго', 'айдзэн', 'рэндзи', 'кирито', 'субару', 'казума', 'кадзума',
  'лелуш', 'гинтама', 'гинтоки', 'гон', 'киллуа', 'курапика', 'леорио', 'хисока',
]);

const MALE_A_ENDINGS = new Set([
  'илья', 'никита', 'саша', 'женя', 'ваня', 'дима', 'петя', 'коля', 'миша',
  'паша', 'рома', 'сережа', 'серёжа', 'леша', 'лёша', 'вова', 'костя', 'гриша',
  'слава', 'степа', 'стёпа', 'юра', 'толя', 'боря', 'гена', 'фома', 'кузьма',
  'лука', 'вася', 'сеня', 'даня', 'тима', 'витя', 'гоша', 'жёра', 'жора',
  'акира', 'сора', 'харука', 'юта', 'кадзума', 'казума', 'сукуна', 'мустанг',
  'самурай', 'ниндзя', 'якудза', 'судья', 'мужчина', 'юноша', 'староста',
  'дедушка', 'папа', 'дядя', 'воевода', 'вельможа', 'слуга', 'коллега',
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
  char:
    | Pick<Character, 'id' | 'name' | 'note' | 'gender' | 'aliases'>
    | Pick<Character, 'name' | 'note' | 'gender' | 'aliases'>,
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

  const allNames = [char.name, ...(char.aliases || [])].filter(Boolean);
  const combinedName = allNames.join(' ');
  const trimmedPrimary = char.name.trim();

  if (/^(диктор|рассказчик|narrator|announcer|голос|система|system|хор|толпа|crowd)/i.test(trimmedPrimary)) {
    return 'neutral';
  }

  if (
    /(?:^|[^\p{L}])(мисс|миссис|леди|госпожа|королева|принцесса|девочка|девушка|женщина|бабушка|старуха|мама|мать|сестра|дочь|жена|невеста|тётя|тетя|ученица|учительница|официантка|медсестра|продавщица|служанка|горничная|ведьма|богиня|монахиня|подруга|mrs|miss|ms|lady|queen|princess|mother|mom|sister|daughter|girl|woman|waitress|nurse|maid|witch)(?:$|[^\p{L}])|(?:-|\s)(?:тян|чан|chan|онээ|onee)/iu.test(
      combinedName
    )
  ) {
    return 'female';
  }
  if (
    /(?:^|[^\p{L}])(мистер|сэр|господин|король|принц|лорд|дедушка|старик|отец|папа|брат|сын|муж|жених|дядя|мальчик|парень|юноша|мужчина|ученик|учитель|охранник|солдат|рыцарь|доктор|профессор|капитан|детектив|инспектор|офицер|священник|монах|командир|босс|шеф|mr|sir|king|prince|lord|father|dad|brother|son|boy|man|guard|soldier|knight|captain|boss)(?:$|[^\p{L}])|(?:-|\s)(?:кун|kun|онии|onii)/iu.test(
      combinedName
    )
  ) {
    return 'male';
  }

  for (const candidate of allNames) {
    for (const token of tokenizeWords(candidate)) {
      if (FEMALE_NAMES.has(token)) return 'female';
      if (MALE_NAMES.has(token)) return 'male';
    }
  }

  // Cue dialogue grammar analysis (Russian first-person gendered forms + English self-references)
  if (cues && 'id' in char && char.id) {
    let femHits = 0;
    let maleHits = 0;
    const femRe =
      /(?:^|[^\p{L}])(?:я\s+(?:была|сказала|подумала|решила|видела|хотела|могла|пошла|пришла|сделала|знала|ждала|боялась|устала|готова|должна|уверена|рада|сама|одна|жива|права|поняла|нашла|смогла|стала|слышала|забыла|обещала|пыталась|надеялась|ошиблась|испугалась|вернулась|родилась)|мне\s+самой|со\s+мной\s+самой)(?:$|[^\p{L}])/iu;
    const maleRe =
      /(?:^|[^\p{L}])(?:я\s+(?:был|сказал|подумал|решил|видел|хотел|мог|пошёл|пошел|пришёл|пришел|сделал|знал|ждал|боялся|устал|готов|должен|уверен|рад|сам|один|жив|прав|понял|нашёл|нашел|смог|стал|слышал|забыл|обещал|пытался|надеялся|ошибся|испугался|вернулся|родился)|мне\s+самому|со\s+мной\s+самим)(?:$|[^\p{L}])/iu;
    for (const q of cues) {
      if (q.characterId !== char.id) continue;
      if (femRe.test(q.text)) femHits++;
      if (maleRe.test(q.text)) maleHits++;
    }
    if (femHits > maleHits) return 'female';
    if (maleHits > femHits) return 'male';
  }

  // Light Russian / Japanese given-name suffix heuristic when name is a real personal name (not "Персонаж 1")
  const primaryTokens = tokenizeWords(trimmedPrimary);
  const firstToken = primaryTokens[0];
  if (
    firstToken &&
    firstToken.length >= 3 &&
    !/^(персонаж|герой|собеседник|голос|speaker|character|unknown|extra|npc)$/i.test(firstToken)
  ) {
    if (/[а-яё]/i.test(firstToken)) {
      if (/(?:а|я)$/.test(firstToken) && !MALE_A_ENDINGS.has(firstToken) && !/(?:ова|ева|ина|ская)$/.test(firstToken)) {
        return 'female';
      }
      if (/(?:ко|ми|ка|на|не|ри|ли)$/.test(firstToken) && primaryTokens.length <= 2 && firstToken.length >= 4) {
        // Common Japanese female name endings transliterated to Russian (Юко, Аями, Мика, Хана, Аканэ)
        if (/(?:ко|ми|ка|на)$/.test(firstToken) && !/(?:акира|макото|кирито|наруто|саске)$/.test(firstToken)) {
          return 'female';
        }
      }
    } else if (/^[a-z]+$/.test(firstToken)) {
      if (/(?:ko|mi|na|ka|ne|ri|ia|ya|la|ra|sa|ta|da|ma|ha|wa)$/.test(firstToken) && !/(?:akira|sora|yuta|kazuma|sukuna|sasuke|naruto|kira)$/.test(firstToken)) {
        if (/(?:ko|ia|ya|ina|ana|ela|isa|ika|uko|iko|ako|emi|umi|ami|omi)$/.test(firstToken)) {
          return 'female';
        }
      }
    }
  }

  return 'neutral';
}

export function autoClassifyCharactersGender(
  characters: Character[],
  cues: CueLine[],
  forceRedetect = false
): {
  characters: Character[];
  maleCount: number;
  femaleCount: number;
  neutralCount: number;
} {
  let maleCount = 0;
  let femaleCount = 0;
  let neutralCount = 0;

  const updated = characters.map((char) => {
    const baseChar = forceRedetect ? { ...char, gender: undefined } : char;
    const resolved = inferCharacterGender(baseChar, cues);
    if (resolved === 'male') maleCount++;
    else if (resolved === 'female') femaleCount++;
    else neutralCount++;
    return { ...char, gender: resolved };
  });

  return { characters: updated, maleCount, femaleCount, neutralCount };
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

function countSortedActorConflicts(
  sortedA: CueLine[],
  sortedB: CueLine[],
  minGapSec = CONFLICT_MIN_GAP_SEC
): number {
  let i = 0;
  let j = 0;
  let prev: CueLine | null = null;
  let conflicts = 0;

  while (i < sortedA.length || j < sortedB.length) {
    let curr: CueLine;
    if (j >= sortedB.length || (i < sortedA.length && sortedA[i].startTime <= sortedB[j].startTime)) {
      curr = sortedA[i++];
    } else {
      curr = sortedB[j++];
    }
    if (prev && prev.characterId !== curr.characterId && curr.startTime - prev.endTime < minGapSec) {
      conflicts++;
    }
    prev = curr;
  }

  return conflicts;
}

function mergeSortedCues(sortedA: CueLine[], sortedB: CueLine[]): CueLine[] {
  const merged: CueLine[] = [];
  let i = 0;
  let j = 0;
  while (i < sortedA.length && j < sortedB.length) {
    if (sortedA[i].startTime <= sortedB[j].startTime) {
      merged.push(sortedA[i++]);
    } else {
      merged.push(sortedB[j++]);
    }
  }
  while (i < sortedA.length) merged.push(sortedA[i++]);
  while (j < sortedB.length) merged.push(sortedB[j++]);
  return merged;
}

export function computeActorWorkloads(
  cues: CueLine[],
  characters: Character[],
  actors: VoiceActor[]
): { workloads: ActorWorkload[]; allConflicts: ActorConflict[]; unassignedCueCount: number } {
  const allConflicts = detectActorConflicts(cues, characters, actors);
  const charMap = new Map(characters.map((c) => [c.id, c]));

  const charsByActor = new Map<string, Character[]>();
  for (const ch of characters) {
    if (!ch.actorId) continue;
    const list = charsByActor.get(ch.actorId);
    if (list) list.push(ch);
    else charsByActor.set(ch.actorId, [ch]);
  }

  const conflictsByActor = new Map<string, ActorConflict[]>();
  for (const cf of allConflicts) {
    const list = conflictsByActor.get(cf.actorId);
    if (list) list.push(cf);
    else conflictsByActor.set(cf.actorId, [cf]);
  }

  const cueStatsByActor = new Map<
    string,
    { cueCount: number; recordedCount: number; totalDurationSec: number }
  >();
  let totalSpeechSec = 0;
  let unassignedCueCount = 0;

  for (const cue of cues) {
    const dur = Math.max(0.1, cue.endTime - cue.startTime);
    totalSpeechSec += dur;
    const actorId = charMap.get(cue.characterId)?.actorId;
    if (!actorId) {
      unassignedCueCount++;
      continue;
    }
    let st = cueStatsByActor.get(actorId);
    if (!st) {
      st = { cueCount: 0, recordedCount: 0, totalDurationSec: 0 };
      cueStatsByActor.set(actorId, st);
    }
    st.cueCount++;
    if (cue.status !== 'pending' || cue.takes.length > 0) st.recordedCount++;
    st.totalDurationSec += dur;
  }

  const safeTotalSpeechSec = totalSpeechSec || 1;
  const avgFairShare = actors.length > 0 ? 100 / actors.length : 100;

  const workloads: ActorWorkload[] = actors.map((actor) => {
    const actorChars = charsByActor.get(actor.id) || [];
    const st = cueStatsByActor.get(actor.id);
    const cueCount = st?.cueCount || 0;
    const recordedCount = st?.recordedCount || 0;
    const totalDurationSec = st?.totalDurationSec || 0;
    const sharePercent = Number(((totalDurationSec / safeTotalSpeechSec) * 100).toFixed(1));
    const conflicts = conflictsByActor.get(actor.id) || [];

    let loadStatus: 'free' | 'balanced' | 'heavy' = 'balanced';
    if (cueCount === 0) {
      loadStatus = 'free';
    } else if (sharePercent > Math.min(60, avgFairShare * 1.45) || conflicts.length > 0) {
      loadStatus = 'heavy';
    }

    return {
      actor,
      characterCount: actorChars.length,
      characters: actorChars,
      cueCount,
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

  // Pre-group cues by character once and sort each character's cues by startTime
  const cuesByChar = new Map<string, CueLine[]>();
  const charDurations = new Map<string, number>();
  for (const cue of cues) {
    const list = cuesByChar.get(cue.characterId);
    if (list) list.push(cue);
    else cuesByChar.set(cue.characterId, [cue]);
    charDurations.set(
      cue.characterId,
      (charDurations.get(cue.characterId) || 0) + Math.max(0.1, cue.endTime - cue.startTime)
    );
  }
  for (const list of cuesByChar.values()) {
    list.sort((a, b) => a.startTime - b.startTime);
  }

  const actorGenders = new Map<string, VoiceGender>(
    actors.map((a) => [a.id, inferActorGender(a)])
  );
  const charGenders = new Map<string, VoiceGender>(
    characters.map((c) => [c.id, inferCharacterGender(c, cuesByChar.get(c.id))])
  );

  // Assign gendered roles with higher speech duration first so they claim compatible actors cleanly
  const sortedChars = [...characters].sort((a, b) => {
    const aSpecific = charGenders.get(a.id) !== 'neutral' ? 1 : 0;
    const bSpecific = charGenders.get(b.id) !== 'neutral' ? 1 : 0;
    if (aSpecific !== bSpecific) return bSpecific - aSpecific;
    return (charDurations.get(b.id) || 0) - (charDurations.get(a.id) || 0);
  });

  const assignedChars: Character[] = characters.map((c) => ({ ...c, actorId: null }));
  const assignedCharMap = new Map(assignedChars.map((c) => [c.id, c]));
  const actorLoad = new Map<string, number>(actors.map((a) => [a.id, 0]));
  const actorSortedCues = new Map<string, CueLine[]>(actors.map((a) => [a.id, []]));

  for (const ch of sortedChars) {
    const target = assignedCharMap.get(ch.id)!;
    const chCues = cuesByChar.get(ch.id) || [];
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

      const existingCues = actorSortedCues.get(actor.id)!;
      const conflictCount =
        chCues.length > 0 && existingCues.length > 0
          ? countSortedActorConflicts(existingCues, chCues)
          : 0;
      const score = genderPenalty + conflictCount * 500 + (actorLoad.get(actor.id) || 0);

      if (score < bestScore) {
        bestScore = score;
        bestActorId = actor.id;
      }
    }

    target.actorId = bestActorId;
    actorLoad.set(bestActorId, (actorLoad.get(bestActorId) || 0) + (charDurations.get(ch.id) || 0));
    if (chCues.length > 0) {
      actorSortedCues.set(
        bestActorId,
        mergeSortedCues(actorSortedCues.get(bestActorId)!, chCues)
      );
    }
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


