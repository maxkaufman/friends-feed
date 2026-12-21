import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPeople } from '../match.js';

const person = (interests = {}, taste = {}) => ({ interests, taste });

test('nothing in common scores 0 with no reasons', () => {
  const m = matchPeople(person({ running: {} }), person({ films: {} }));
  assert.equal(m.score, 0);
  assert.equal(m.reasons.length, 0);
});

test('empty people do not crash', () => {
  assert.equal(matchPeople(person(), person()).score, 0);
  assert.equal(matchPeople({}, {}).score, 0);
});

test('close mile PRs explain themselves in seconds', () => {
  const m = matchPeople(person({ running: { stats: { mile_pr_s: 348 } } }), person({ running: { stats: { mile_pr_s: 370 } } }));
  assert.match(m.reasons[0].text, /Mile PRs 22 sec apart \(5:48 vs 6:10\)/);
  assert.ok(m.score > 50);
});

test('identical PRs say "basically the same"', () => {
  const m = matchPeople(person({ running: { stats: { half_pr_s: 6530 } } }), person({ running: { stats: { half_pr_s: 6532 } } }));
  assert.match(m.reasons[0].text, /Basically the same half marathon PR/);
});

test('long gaps use h:mm:ss', () => {
  const m = matchPeople(person({ running: { stats: { marathon_pr_s: 15492 } } }), person({ running: { stats: { marathon_pr_s: 11000 } } }));
  assert.match(m.reasons[0].text, /1:14:52 apart/);
});

test('bedtimes wrap around midnight', () => {
  const m = matchPeople(person({ sleep: { stats: { avg_bedtime: '23:50' } } }), person({ sleep: { stats: { avg_bedtime: '00:20' } } }));
  assert.match(m.reasons[0].text, /30 min apart/);
});

test('night owls are called out', () => {
  const m = matchPeople(person({ sleep: { stats: { avg_bedtime: '01:00' } } }), person({ sleep: { stats: { avg_bedtime: '01:30' } } }));
  assert.match(m.reasons[0].text, /^Both night owls: bedtimes 30 min apart/);
});

test('taste matching ignores case, accents and leading articles', () => {
  const m = matchPeople(
    person({}, { games: [{ title: 'Rocket League' }], films: [{ title: 'The Matrix' }], places: [{ city: 'Bogotá', country: 'Colombia', kind: 'visited' }] }),
    person({}, { games: [{ title: 'rocket league' }], films: [{ title: 'Matrix' }], places: [{ city: 'Bogota', country: 'Colombia', kind: 'visited' }] }));
  const text = m.reasons.map(r => r.text).join(' | ');
  assert.match(text, /Both play Rocket League/);   // keeps the first person's spelling
  assert.match(text, /Both loved The Matrix/);
  assert.match(text, /Both have been to Bogotá/);
  assert.ok(m.score > 0);
});

test('both lived somewhere beats both visited', () => {
  const m = matchPeople(
    person({}, { places: [{ city: 'Madrid', country: 'Spain', kind: 'lived' }] }),
    person({}, { places: [{ city: 'Madrid', country: 'Spain', kind: 'lived' }] }));
  assert.equal(m.reasons[0].text, 'Both lived in Madrid');
});

test('shared countries skip ones already covered by a shared city, and the US', () => {
  const m = matchPeople(
    person({}, { places: [{ city: 'Madrid', country: 'Spain', kind: 'visited' }], countries: [{ country: 'Japan' }, { country: 'United States' }] }),
    person({}, { places: [{ city: 'Madrid', country: 'Spain', kind: 'visited' }], countries: [{ country: 'Japan' }, { country: 'United States' }] }));
  const text = m.reasons.map(r => r.text);
  assert.ok(text.includes('Both have been to Japan'));
  assert.ok(!text.some(t => /Spain|United States/.test(t)));
});

test('long lists are truncated with a count', () => {
  const games = ['A', 'B', 'C', 'D', 'E'].map(title => ({ title }));
  const m = matchPeople(person({}, { games }), person({}, { games }));
  assert.match(m.reasons[0].text, /Both play A, B, C \+2 more/);
});

test('score stays within 5..99 and parts are 0..1', () => {
  const full = person({ running: { stats: { mile_pr_s: 300 } }, lifting: { stats: { bench_1rm_lb: 300 } } },
    { games: [1, 2, 3, 4, 5, 6].map(i => ({ title: `g${i}` })) });
  const m = matchPeople(full, full);
  assert.ok(m.score <= 99 && m.score >= 5);
  for (const p of m.parts) assert.ok(p.value >= 0 && p.value <= 1, p.label);
});

test('reasons are sorted strongest first', () => {
  const m = matchPeople(
    person({ travel: { stats: { countries: 30 } } }, { places: [{ city: 'Lima', country: 'Peru', kind: 'lived' }] }),
    person({ travel: { stats: { countries: 3 } } }, { places: [{ city: 'Lima', country: 'Peru', kind: 'lived' }] }));
  const w = m.reasons.map(r => r.weight);
  assert.deepEqual(w, [...w].sort((a, b) => b - a));
});
