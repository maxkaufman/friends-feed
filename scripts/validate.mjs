#!/usr/bin/env node
// Validate a feed.json against docs/FEED_FORMAT.md (v0.1).
// Usage: node scripts/validate.mjs <path-or-https-url>
// Library: import { validateFeed } from './validate.mjs'  ->  { errors, warnings }

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const KNOWN_INTERESTS = [
  'running', 'cycling', 'swimming', 'lifting', 'sleep', 'films', 'tv', 'books',
  'music', 'gaming', 'travel', 'food', 'places', 'fitness',
];
export const MOMENT_KINDS = ['pr', 'milestone', 'streak', 'new_place', 'activity', 'recap', 'log'];
export const PLACE_KINDS = ['lived', 'visited'];
const SUPPORTED_VERSIONS = ['0.1'];

const HANDLE_RE = /^[a-z0-9-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isUrl(s) {
  if (typeof s !== 'string') return false;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function todayLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function checkStats(stats, where, errors) {
  if (stats === undefined) return;
  if (!isObj(stats)) {
    errors.push(`${where}: must be an object`);
    return;
  }
  for (const [k, v] of Object.entries(stats)) {
    if (k === 'avg_bedtime') {
      if (typeof v !== 'string' || !HHMM_RE.test(v)) {
        errors.push(`${where}.avg_bedtime: must be "HH:MM" (24h), got ${JSON.stringify(v)}`);
      }
    } else if (!isNum(v)) {
      errors.push(`${where}.${k}: must be a number, got ${JSON.stringify(v)}`);
    }
  }
}

export function validateFeed(feed) {
  const errors = [];
  const warnings = [];
  const today = todayLocal();

  const checkDate = (v, where, { required = false, future = true } = {}) => {
    if (v === undefined) {
      if (required) errors.push(`${where}: required`);
      return;
    }
    if (!isValidDate(v)) {
      errors.push(`${where}: must be a real date YYYY-MM-DD, got ${JSON.stringify(v)}`);
    } else if (future && v > today) {
      warnings.push(`${where}: ${v} is in the future`);
    }
  };

  if (!isObj(feed)) {
    errors.push('top level: must be a JSON object');
    return { errors, warnings };
  }

  // version
  if (feed.version === undefined) errors.push('version: required');
  else if (typeof feed.version !== 'string') errors.push(`version: must be a string like "0.1"`);
  else if (!SUPPORTED_VERSIONS.includes(feed.version)) {
    warnings.push(`version: "${feed.version}" is not a known version (${SUPPORTED_VERSIONS.join(', ')})`);
  }

  // person
  const person = feed.person;
  if (person === undefined) errors.push('person: required');
  else if (!isObj(person)) errors.push('person: must be an object');
  else {
    if (person.handle === undefined) errors.push('person.handle: required');
    else if (typeof person.handle !== 'string' || !HANDLE_RE.test(person.handle)) {
      errors.push(`person.handle: must match [a-z0-9-]+, got ${JSON.stringify(person.handle)}`);
    }
    if (person.name === undefined) errors.push('person.name: required');
    else if (typeof person.name !== 'string' || !person.name.trim()) {
      errors.push('person.name: must be a non-empty string');
    }
    for (const f of ['site', 'avatar']) {
      if (person[f] !== undefined && !isUrl(person[f])) {
        errors.push(`person.${f}: must be an http(s) URL, got ${JSON.stringify(person[f])}`);
      }
    }
    for (const f of ['tagline', 'home_city']) {
      if (person[f] !== undefined && typeof person[f] !== 'string') {
        errors.push(`person.${f}: must be a string`);
      }
    }
  }

  // updated
  checkDate(feed.updated, 'updated', { required: true });

  // interests
  if (feed.interests !== undefined) {
    if (!isObj(feed.interests)) errors.push('interests: must be an object keyed by interest id');
    else {
      for (const [id, it] of Object.entries(feed.interests)) {
        const w = `interests.${id}`;
        if (!KNOWN_INTERESTS.includes(id)) {
          warnings.push(`${w}: "${id}" is not a known interest id; it will not be matched across people`);
        }
        if (!isObj(it)) {
          errors.push(`${w}: must be an object`);
          continue;
        }
        if (it.label !== undefined && typeof it.label !== 'string') errors.push(`${w}.label: must be a string`);
        if (it.source !== undefined && typeof it.source !== 'string') errors.push(`${w}.source: must be a string`);
        checkDate(it.since, `${w}.since`);
        checkStats(it.stats, `${w}.stats`, errors);
        if (it.highlights !== undefined) {
          if (!Array.isArray(it.highlights) || !it.highlights.every((h) => typeof h === 'string')) {
            errors.push(`${w}.highlights: must be an array of strings`);
          }
        }
      }
    }
  }

  // taste
  if (feed.taste !== undefined) {
    if (!isObj(feed.taste)) errors.push('taste: must be an object');
    else {
      for (const [list, items] of Object.entries(feed.taste)) {
        if (!Array.isArray(items)) {
          errors.push(`taste.${list}: must be an array`);
          continue;
        }
        items.forEach((item, i) => {
          const w = `taste.${list}[${i}]`;
          if (!isObj(item)) {
            errors.push(`${w}: must be an object`);
            return;
          }
          for (const nk of ['rating', 'hours', 'rank', 'year']) {
            if (item[nk] !== undefined && !isNum(item[nk])) errors.push(`${w}.${nk}: must be a number`);
          }
          if (list === 'places') {
            if (typeof item.city !== 'string') errors.push(`${w}.city: required string`);
            if (!PLACE_KINDS.includes(item.kind)) {
              errors.push(`${w}.kind: must be "lived" or "visited", got ${JSON.stringify(item.kind)}`);
            }
          }
          if ((list === 'films' || list === 'books' || list === 'games') && typeof item.title !== 'string') {
            errors.push(`${w}.title: required string`);
          }
          if (list === 'music' && typeof item.artist !== 'string') errors.push(`${w}.artist: required string`);
          if (list === 'food' && typeof item.name !== 'string') errors.push(`${w}.name: required string`);
        });
      }
    }
  }

  // moments
  if (feed.moments === undefined) errors.push('moments: required (use [] if you have none yet)');
  else if (!Array.isArray(feed.moments)) errors.push('moments: must be an array');
  else {
    const seen = new Map();
    feed.moments.forEach((m, i) => {
      const w = `moments[${i}]`;
      if (!isObj(m)) {
        errors.push(`${w}: must be an object`);
        return;
      }
      const label = typeof m.id === 'string' ? `${w} (${m.id})` : w;
      if (typeof m.id !== 'string' || !m.id) errors.push(`${w}.id: required non-empty string`);
      else if (seen.has(m.id)) errors.push(`${label}: duplicate id (also moments[${seen.get(m.id)}])`);
      else seen.set(m.id, i);

      checkDate(m.date, `${label}.date`, { required: true });
      if (m.kind === undefined) errors.push(`${label}.kind: required`);
      else if (!MOMENT_KINDS.includes(m.kind)) {
        errors.push(`${label}.kind: must be one of ${MOMENT_KINDS.join(', ')}, got ${JSON.stringify(m.kind)}`);
      }
      if (typeof m.title !== 'string' || !m.title.trim()) errors.push(`${label}.title: required non-empty string`);
      if (m.interest !== undefined) {
        if (typeof m.interest !== 'string') errors.push(`${label}.interest: must be a string`);
        else if (!KNOWN_INTERESTS.includes(m.interest)) {
          warnings.push(`${label}.interest: "${m.interest}" is not a known interest id`);
        }
      } else {
        warnings.push(`${label}.interest: missing; the feed can't group or match this moment`);
      }
      if (m.detail !== undefined && typeof m.detail !== 'string') errors.push(`${label}.detail: must be a string`);
      if (m.source !== undefined && typeof m.source !== 'string') errors.push(`${label}.source: must be a string`);
      if (m.url !== undefined && !isUrl(m.url)) errors.push(`${label}.url: must be an http(s) URL`);
      checkStats(m.stats, `${label}.stats`, errors);
    });
    const n = feed.moments.length;
    if (n === 0) warnings.push('moments: empty; your friends will not see anything yet');
    else if (n > 200) warnings.push(`moments: ${n} items; 20 to 200 is the suggested size`);
  }

  return { errors, warnings };
}

async function load(src) {
  let text;
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${src}`);
    const cors = res.headers.get('access-control-allow-origin');
    text = await res.text();
    return { text, cors, remote: true };
  }
  text = await readFile(src, 'utf8');
  return { text, cors: null, remote: false };
}

async function main() {
  const src = process.argv[2];
  if (!src) {
    console.error('Usage: node scripts/validate.mjs <path-or-https-url>');
    process.exit(2);
  }
  let loaded;
  try {
    loaded = await load(src);
  } catch (e) {
    console.error(`ERROR: could not load ${src}: ${e.message}`);
    process.exit(1);
  }
  let feed;
  try {
    feed = JSON.parse(loaded.text.replace(/^\uFEFF/, ''));
  } catch (e) {
    console.error(`ERROR: ${src} is not valid JSON: ${e.message}`);
    process.exit(1);
  }
  const { errors, warnings } = validateFeed(feed);
  if (loaded.remote && loaded.cors !== '*') {
    warnings.push(`CORS: Access-Control-Allow-Origin is ${loaded.cors ? JSON.stringify(loaded.cors) : 'not set'}; "*" is recommended`);
  }

  console.log(`Validating ${src}`);
  if (isObj(feed) && isObj(feed.person)) {
    const n = Array.isArray(feed.moments) ? feed.moments.length : 0;
    const ni = isObj(feed.interests) ? Object.keys(feed.interests).length : 0;
    console.log(`  ${feed.person.name ?? '?'} (@${feed.person.handle ?? '?'}): ${ni} interests, ${n} moments`);
  }
  for (const e of errors) console.log(`  ERROR    ${e}`);
  for (const w of warnings) console.log(`  warning  ${w}`);
  if (errors.length) {
    console.log(`FAIL: ${errors.length} error(s), ${warnings.length} warning(s)`);
    process.exit(1);
  }
  console.log(`OK: 0 errors, ${warnings.length} warning(s)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
