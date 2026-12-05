import assert from 'node:assert/strict';
import { Character } from '../types/studio';
import {
  buildCuesFromParsedSubtitles,
  parseSubtitleFile,
  shiftCuesTiming,
} from './subtitles';
import { autoClassifyCharactersGender } from './workload';
import { resolveActiveAndNextCue } from './cueNavigation';

// 1. ASS parsing skips signs, drawings (\p1), OP/ED karaoke, and keeps dialogue + speakers
const sampleAss = `[Script Info]
Title: Test
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.00,Signs,,0,0,0,,{\\pos(100,100)}ТЮРЬМА
Dialogue: 0,0:00:01.50,0:00:02.50,Default,,0,0,0,,{\\p1}m 0 0 l 100 100{\\p0}
Dialogue: 0,0:00:02.00,0:00:04.00,OP_Romaji,,0,0,0,,Tank! Opening song
Dialogue: 0,0:00:05.00,0:00:08.00,Default,Spike,0,0,0,,Привет, Фэй. Как дела?
Dialogue: 0,0:00:08.10,0:00:11.00,Default,Faye,0,0,0,,Я сама справлюсь, не мешай.
Dialogue: 0,0:00:12.00,0:00:14.50,Default,Spike,0,0,0,,Ладно, я пошёл на корабль.
Dialogue: 0,0:00:15.00,0:00:17.50,Default,Faye,0,0,0,,Увидимся позже.
`;

const parsedAss = parseSubtitleFile(sampleAss);
assert.equal(parsedAss.length, 4, 'Should skip signs, vector drawings, and OP lyrics');
assert.equal(parsedAss[0].speaker, 'Spike');
assert.equal(parsedAss[1].speaker, 'Faye');

// 2. Dual-speaker dash blocks split into two consecutive dialogue cues
const dualSrt = `1
00:00:10,000 --> 00:00:14,000
- Спайк: Пойдём уже!
- Фэй: Подожди меня, я ещё не готова.
`;
const parsedDual = parseSubtitleFile(dualSrt);
assert.equal(parsedDual.length, 2, 'Dual-speaker dash block should split into two lines');
assert.equal(parsedDual[0].speaker, 'Спайк');
assert.equal(parsedDual[1].speaker, 'Фэй');
assert.ok(parsedDual[0].endTime <= parsedDual[1].startTime + 0.05);

// 3. Cyrillic/Latin alias matching + pruning unused catalog lanes + auto gender classification
const catalogChars: Character[] = [
  {
    id: 'c-spike',
    name: 'Спайк Шпигель',
    aliases: ['Spike Spiegel'],
    role: 'Main',
    color: '#F59E0B',
    actorId: null,
    muted: false,
    solo: false,
  },
  {
    id: 'c-faye',
    name: 'Фэй Валентайн',
    aliases: ['Faye Valentine'],
    role: 'Main',
    color: '#EC4899',
    actorId: null,
    muted: false,
    solo: false,
  },
  {
    id: 'c-unused',
    name: 'Эд Вонг',
    aliases: ['Edward'],
    role: 'Supporting',
    color: '#22C55E',
    actorId: null,
    muted: false,
    solo: false,
  },
];

// Secondary EN track shifted by +2.0s to verify median-offset alignment
const secondaryEn = [
  { startTime: 7.0, endTime: 10.0, text: 'Hey Faye. How are you?' },
  { startTime: 10.1, endTime: 13.0, text: 'I can handle it myself, stay out of it.' },
  { startTime: 14.0, endTime: 16.5, text: 'Fine, I am heading back to the ship.' },
  { startTime: 17.0, endTime: 19.5, text: 'See you later.' },
];

const built = buildCuesFromParsedSubtitles(parsedAss, catalogChars, secondaryEn);
assert.equal(built.cues.length, 4);
assert.equal(built.cues[0].characterId, 'c-spike');
assert.equal(built.cues[1].characterId, 'c-faye');
assert.equal(built.cues[0].secondaryText, 'Hey Faye. How are you?');
assert.equal(built.cues[1].secondaryText, 'I can handle it myself, stay out of it.');
assert.equal(built.characters.length, 2, 'Unused catalog character should be pruned when speakers are explicit');

// 4. Auto male/female classification
const classified = autoClassifyCharactersGender(built.characters, built.cues, true);
assert.equal(classified.maleCount, 1);
assert.equal(classified.femaleCount, 1);
assert.equal(classified.characters.find((c) => c.id === 'c-spike')?.gender, 'male');
assert.equal(classified.characters.find((c) => c.id === 'c-faye')?.gender, 'female');

// 5. Global timeline timing shift preserves durations and clamps >= 0
const shiftedDown = shiftCuesTiming(built.cues, -6);
assert.equal(shiftedDown.cues[0].startTime, 0);
assert.ok(shiftedDown.cues[0].endTime > shiftedDown.cues[0].startTime);
const shiftedUp = shiftCuesTiming(built.cues, 1.5);
assert.equal(shiftedUp.cues[0].startTime, 6.5);
assert.equal(shiftedUp.cues[0].endTime, 9.5);

// 6. Cue navigation hint advancement, seek fallback, overlap precedence, and paused fallback
const navEmpty = resolveActiveAndNextCue([], 10, 0, true, null);
assert.equal(navEmpty.activeCue, null);
assert.equal(navEmpty.nextCue, null);

const navFirst = resolveActiveAndNextCue(built.cues, 6.0, 0, true, null);
assert.equal(navFirst.activeCue?.id, built.cues[0].id);
assert.equal(navFirst.nextCue?.id, built.cues[1].id);
assert.equal(navFirst.nextHintIdx, 0);

const navAdvance = resolveActiveAndNextCue(built.cues, 9.0, navFirst.nextHintIdx, true, null);
assert.equal(navAdvance.activeCue?.id, built.cues[1].id);
assert.equal(navAdvance.nextCue?.id, built.cues[2].id);
assert.equal(navAdvance.nextHintIdx, 1);

const navSeekBack = resolveActiveAndNextCue(built.cues, 2.0, 3, true, built.cues[2]);
assert.equal(navSeekBack.activeCue, null, 'Playing gap should not fall back to selectedCue');
assert.equal(navSeekBack.nextCue?.id, built.cues[0].id);

const navPausedGap = resolveActiveAndNextCue(built.cues, 2.0, 3, false, built.cues[2]);
assert.equal(navPausedGap.activeCue?.id, built.cues[2].id, 'Paused gap should show selectedCue');
assert.equal(navPausedGap.nextCue?.id, built.cues[0].id);

console.log('subtitles.check.ts: all assertions passed');
