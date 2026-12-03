import assert from 'node:assert/strict';
import { createInitialFallbackProject } from '../types/studio';
import {
  computeActorWorkloads,
  detectActorConflicts,
  inferActorGender,
  inferCharacterGender,
  smartAutoBalanceCast,
} from './workload';

// 1. Actor gender inference & explicit override
assert.equal(inferActorGender({ name: 'Алексей В.', voiceType: 'Баритон' }), 'male');
assert.equal(inferActorGender({ name: 'Мария К.', voiceType: 'Меццо-сопрано' }), 'female');
assert.equal(inferActorGender({ name: 'Саша П.', voiceType: 'Универсальный тембр' }), 'neutral');
assert.equal(inferActorGender({ name: 'Алексей В.', voiceType: 'Баритон', gender: 'female' }), 'female');

// 2. Character gender inference (name, Russian cue verb endings, neutral)
assert.equal(inferCharacterGender({ name: 'Faye Valentine' }), 'female');
assert.equal(inferCharacterGender({ name: 'Spike Spiegel' }), 'male');
assert.equal(inferCharacterGender({ name: 'Диктор эфира' }), 'neutral');
assert.equal(
  inferCharacterGender(
    { id: 'c-fem', name: 'Гостья' },
    [{ id: 'q1', characterId: 'c-fem', startTime: 0, endTime: 2, text: 'Я подумала и сама пришла.', status: 'pending', takes: [] }]
  ),
  'female'
);

// 3. Smart auto-balance respects male/female matching & avoids opposite gender when compatible exists
const base = createInitialFallbackProject();
const res = smartAutoBalanceCast(base.cues, base.characters, base.actors);
assert.equal(res.crossGenderMismatches, 0);

const byChar = new Map(res.characters.map((c) => [c.id, c.actorId]));
assert.equal(byChar.get('char-3'), 'actor-2'); // Faye -> Мария К.
assert.equal(byChar.get('char-5'), 'actor-2'); // Katerina -> Мария К.
assert.notEqual(byChar.get('char-1'), 'actor-2'); // Spike -> male actor
assert.notEqual(byChar.get('char-2'), 'actor-2'); // Jet -> male actor

// 4. Incremental conflict scoring separates overlapping male roles (Spike & Asimov) onto distinct male actors
const overlapConflicts = detectActorConflicts(base.cues, res.characters, base.actors);
assert.notEqual(byChar.get('char-1'), byChar.get('char-4'));
assert.equal(
  overlapConflicts.filter((c) => c.actorId !== 'actor-2').length,
  0
);

// 5. Single-pass computeActorWorkloads matches total cues & conflicts
const stats = computeActorWorkloads(base.cues, res.characters, base.actors);
assert.equal(stats.unassignedCueCount, 0);
assert.equal(
  stats.workloads.reduce((sum, w) => sum + w.cueCount, 0),
  base.cues.length
);

// 6. Universal actor fallback vs cross-gender fallback
const fallbackRes = smartAutoBalanceCast(
  [{ id: 'q1', characterId: 'f1', startTime: 0, endTime: 3, text: 'Привет', status: 'pending', takes: [] }],
  [{ id: 'f1', name: 'Анна', role: 'Main', gender: 'female', color: '#fff', actorId: null, muted: false, solo: false }],
  [
    { id: 'm1', name: 'Иван', voiceType: 'Баритон', gender: 'male', color: '#00f' },
    { id: 'u1', name: 'Женя', voiceType: 'Универсальный тембр', gender: 'neutral', color: '#0f0' },
  ]
);
assert.equal(fallbackRes.characters[0].actorId, 'u1');
assert.equal(fallbackRes.crossGenderMismatches, 0);

console.log('workload.check.ts: all assertions passed');

