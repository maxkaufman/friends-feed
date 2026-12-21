// Importer registry + feed assembly. Pure functions; used by builder.js and the tests.
import letterboxd from './letterboxd.js';
import goodreads from './goodreads.js';
import hevy from './hevy.js';
import strava from './strava.js';
import spotify from './spotify.js';
import { todayYMD, cleanMoment, byDateDesc, slug } from './util.js';

export const IMPORTERS = [letterboxd, goodreads, hevy, strava, spotify];

/** Interests that are off by default (none of the current importers make them, but future ones may). */
export const SENSITIVE_INTERESTS = ['sleep', 'health', 'weight', 'body', 'places', 'travel'];
/** Default-on cap so the feed stays within the suggested 20 to 200 moments. */
export const DEFAULT_ON_LIMIT = 150;

export function supportedFilesText() {
  return IMPORTERS.map((im) => `${im.label}: ${im.files.join(', ')}`).join('; ');
}

/**
 * Work out which importer handles each file.
 * files: [{ name, text }] -> { matched: [{ name, text, importer, kind }], unknown: [{ name, reason }] }
 */
export function classifyFiles(files) {
  const matched = [];
  const unknown = [];
  for (const f of files) {
    let hit = null;
    for (const im of IMPORTERS) {
      let kind = null;
      try { kind = im.detect(f.name, f.text); } catch { kind = null; }
      if (kind) { hit = { ...f, importer: im.id, kind }; break; }
    }
    if (hit) matched.push(hit);
    else unknown.push({ name: f.name, reason: 'not recognised' });
  }
  return { matched, unknown };
}

/**
 * Run every importer that has files. Returns
 * { interests, taste, moments (with _source/_group/_sensitive), notes, sources: [ids], unknown }.
 */
export function runImporters(files, opts = {}) {
  const today = todayYMD(opts.today);
  const { matched, unknown } = classifyFiles(files);
  const result = { interests: {}, taste: {}, moments: [], notes: [], sources: [], unknown };
  for (const im of IMPORTERS) {
    const mine = matched.filter((f) => f.importer === im.id);
    if (!mine.length) continue;
    let r;
    try {
      r = im.build(mine, { today });
    } catch (e) {
      result.notes.push(`${im.label}: could not read these files (${e.message}).`);
      continue;
    }
    result.sources.push(im.id);
    Object.assign(result.interests, r.interests);
    for (const [k, list] of Object.entries(r.taste || {})) result.taste[k] = [...(result.taste[k] || []), ...list];
    for (const m of r.moments) result.moments.push({ ...m, _source: im.label });
    result.notes.push(...r.notes);
  }
  // Stable, unique ids (suffix -2, -3 on collisions, in a deterministic order).
  result.moments.sort(byDateDesc);
  const used = new Map();
  for (const m of result.moments) {
    m.id = slug(m.id, 90);
    const n = used.get(m.id) || 0;
    used.set(m.id, n + 1);
    if (n) m.id = `${m.id}-${n + 1}`;
  }
  return result;
}

const isSensitiveMoment = (m) => !!m._sensitive || SENSITIVE_INTERESTS.includes(m.interest);

/** Default checkbox state: sensitive things off, and only the newest DEFAULT_ON_LIMIT moments on. */
export function defaultSelection(result) {
  const interests = new Set(Object.keys(result.interests).filter((k) => !SENSITIVE_INTERESTS.includes(k)));
  const taste = new Set(Object.keys(result.taste));
  const moments = new Set();
  for (const m of [...result.moments].sort(byDateDesc)) {
    if (isSensitiveMoment(m)) continue;
    if (moments.size >= DEFAULT_ON_LIMIT) break;
    moments.add(m.id);
  }
  return { interests, taste, moments };
}

export function suggestHandle(name) {
  return slug(name || '', 30);
}

/** Build the final feed object from a person, importer result and selection. */
export function buildFeed({ person = {}, result, selection, today } = {}) {
  const sel = selection || defaultSelection(result);
  const p = { handle: String(person.handle || '').trim(), name: String(person.name || '').trim() };
  for (const k of ['tagline', 'home_city', 'site']) {
    const v = String(person[k] || '').trim();
    if (v) p[k] = v;
  }
  const feed = { version: '0.1', person: p, updated: todayYMD(today) };
  const interests = {};
  for (const [k, v] of Object.entries(result?.interests || {})) if (sel.interests.has(k)) interests[k] = v;
  if (Object.keys(interests).length) feed.interests = interests;
  const taste = {};
  for (const [k, v] of Object.entries(result?.taste || {})) if (sel.taste.has(k) && v.length) taste[k] = v;
  if (Object.keys(taste).length) feed.taste = taste;
  feed.moments = (result?.moments || []).filter((m) => sel.moments.has(m.id)).sort(byDateDesc).map(cleanMoment);
  return feed;
}
