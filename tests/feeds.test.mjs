// Every feed the app ships (demo data, synced copies, the template) must pass the validator,
// and the validator must reject the obvious mistakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { validateFeed } from '../scripts/validate.mjs';

const root = new URL('../', import.meta.url);
const read = async p => JSON.parse(await readFile(new URL(p, root), 'utf8'));

test('every feed in feeds/ and the template is valid', async () => {
  const files = (await readdir(new URL('feeds/', root))).filter(f => f.endsWith('.json') && f !== 'index.json');
  assert.ok(files.length >= 2);
  for (const f of [...files.map(f => `feeds/${f}`), 'docs/feed-template.json']) {
    const { errors } = validateFeed(await read(f));
    assert.deepEqual(errors, [], f);
  }
});

test('feeds/index.json lists files that exist', async () => {
  const idx = await read('feeds/index.json');
  for (const f of idx.friends) await assert.doesNotReject(readFile(new URL(f.file, root)), f.file);
});

test('friends.json handles are unique and each has a url or a file', async () => {
  const { friends } = await read('friends.json');
  const handles = friends.map(f => f.handle);
  assert.equal(new Set(handles).size, handles.length);
  for (const f of friends) assert.ok(f.url || f.file, f.handle);
});

test('validator catches common mistakes', () => {
  const bad = {
    version: '0.1', person: { handle: 'Bad Handle', name: 'X' }, updated: '2026-13-01',
    moments: [
      { id: 'a', date: '2026-02-30', kind: 'pr', title: 't' },
      { id: 'a', date: '2026-01-01', kind: 'brag', title: 't' },
      { id: 'b', date: '2026-01-01', title: 't' },
    ],
    interests: { running: { stats: { mile_pr_s: '5:48' } } },
    taste: { places: [{ city: 'X', kind: 'home' }] },
  };
  const { errors } = validateFeed(bad);
  const all = errors.join('\n');
  for (const pattern of [/handle/i, /updated/i, /2026-02-30/, /duplicate|unique/i, /brag/, /kind/i, /mile_pr_s/, /home/])
    assert.match(all, pattern);
});

test('a minimal feed is valid', () => {
  const { errors } = validateFeed({ version: '0.1', person: { handle: 'x', name: 'X' }, updated: '2026-01-01', moments: [] });
  assert.deepEqual(errors, []);
});
