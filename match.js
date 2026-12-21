// Cross-interest matching between two people. Pure function, no DOM, so it can be tested in Node.
// Score = 30% shared interests + 30% how close your numbers are + 40% shared taste (films, games, places...).
// Shared interests use the overlap coefficient (shared / the smaller set), so someone with few interests isn't punished.
// Every point of the score comes with a human reason, so the card can explain itself.

const EMOJI = { running: '🏃', cycling: '🚴', swimming: '🏊', lifting: '🏋️', sleep: '😴', films: '🎬', tv: '📺',
  books: '📚', music: '🎧', gaming: '🎮', travel: '✈️', food: '🍜', places: '📍', fitness: '💪' };
const NAMES = { running: 'running', cycling: 'cycling', swimming: 'swimming', lifting: 'lifting', sleep: 'sleep',
  films: 'films', tv: 'TV', books: 'books', music: 'music', gaming: 'gaming', travel: 'travel', food: 'food', places: 'places' };

const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, ' ').trim();
const fmtTime = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const closeness = (a, b, tolerance) => Math.max(0, 1 - Math.abs(a - b) / (tolerance * (a + b) / 2));
const toMin = hhmm => { const [h, m] = String(hhmm).split(':').map(Number); return ((h < 12 ? h + 24 : h) * 60) + (m || 0); }; // 01:00 sorts after 23:00
const num = v => typeof v === 'number' && isFinite(v) ? v : null;

function sharedList(A, B, key, nameOf) {
  const a = new Map((A.taste?.[key] || []).map(t => [norm(nameOf(t)), t]).filter(([k]) => k));
  return (B.taste?.[key] || []).filter(t => a.has(norm(nameOf(t)))).map(t => ({ a: a.get(norm(nameOf(t))), b: t, name: nameOf(a.get(norm(nameOf(t)))) }));
}

// Per-interest comparisons: return { value 0..1, text } or null if there's nothing to compare.
const COMPARE = {
  running(a, b, A, B) {
    for (const [k, what] of [['mile_pr_s', 'mile'], ['5k_pr_s', '5K'], ['10k_pr_s', '10K'], ['half_pr_s', 'half marathon'], ['marathon_pr_s', 'marathon']]) {
      const x = num(a[k]), y = num(b[k]);
      if (x && y) {
        const d = Math.abs(x - y);
        return { value: closeness(x, y, 0.25), text: d < 5 ? `Basically the same ${what} PR (${fmtTime(x)} vs ${fmtTime(y)})`
          : `${what[0].toUpperCase() + what.slice(1)} PRs ${d < 60 ? `${Math.round(d)} sec` : fmtTime(d)} apart (${fmtTime(x)} vs ${fmtTime(y)})` };
      }
    }
    const x = num(a.miles_last_90d), y = num(b.miles_last_90d);
    return x != null && y != null ? { value: closeness(x || 1, y || 1, 1), text: `Both running: ${Math.round(x)} vs ${Math.round(y)} miles in the last 90 days` } : null;
  },
  lifting(a, b) {
    for (const [k, what] of [['bench_1rm_lb', 'Bench'], ['squat_1rm_lb', 'Squat'], ['deadlift_1rm_lb', 'Deadlift']]) {
      const x = num(a[k]), y = num(b[k]);
      if (x && y) return { value: closeness(x, y, 0.3), text: `${what} maxes within ${Math.abs(x - y)} lb (${x} vs ${y})` };
    }
    return null;
  },
  cycling(a, b) {
    const x = num(a.miles_last_90d), y = num(b.miles_last_90d);
    return x != null && y != null ? { value: closeness(x || 1, y || 1, 1), text: `Both ride: ${Math.round(x)} vs ${Math.round(y)} miles in 90 days` } : null;
  },
  sleep(a, b) {
    if (a.avg_bedtime && b.avg_bedtime) {
      const d = Math.abs(toMin(a.avg_bedtime) - toMin(b.avg_bedtime));
      const owl = toMin(a.avg_bedtime) >= 24 * 60 && toMin(b.avg_bedtime) >= 24 * 60;
      return { value: Math.max(0, 1 - d / 150), text: `${owl ? 'Both night owls: b' : 'B'}edtimes ${d} min apart (${a.avg_bedtime} vs ${b.avg_bedtime})` };
    }
    const x = num(a.avg_sleep_min_90d), y = num(b.avg_sleep_min_90d);
    return x && y ? { value: closeness(x, y, 0.3), text: `Similar sleep: ${(x / 60).toFixed(1)} vs ${(y / 60).toFixed(1)} hours a night` } : null;
  },
  travel(a, b) {
    const x = num(a.countries), y = num(b.countries);
    return x && y ? { value: closeness(x, y, 1.5), text: `${x} vs ${y} countries visited` } : null;
  },
};

export function matchPeople(A, B) {
  const ia = new Set(Object.keys(A.interests || {})), ib = new Set(Object.keys(B.interests || {}));
  const shared = [...ia].filter(i => ib.has(i));
  const union = new Set([...ia, ...ib]);
  const jaccard = Math.min(ia.size, ib.size) ? shared.length / Math.min(ia.size, ib.size) : 0;
  const reasons = [];

  // How close are the numbers in each shared interest?
  const closes = [];
  for (const id of shared) {
    const cmp = COMPARE[id]?.(A.interests[id].stats || {}, B.interests[id].stats || {}, A, B);
    if (cmp) { closes.push(cmp.value); reasons.push({ weight: 1 + cmp.value, emoji: EMOJI[id] || '•', text: cmp.text }); }
  }

  // Shared taste.
  const games = sharedList(A, B, 'games', t => t.title);
  const films = sharedList(A, B, 'films', t => t.title);
  const books = sharedList(A, B, 'books', t => t.title);
  const music = sharedList(A, B, 'music', t => t.artist || t.name);
  const food = sharedList(A, B, 'food', t => t.name);
  const places = sharedList(A, B, 'places', t => t.city);
  const list = (xs, n = 3) => xs.slice(0, n).map(x => x.name).join(', ') + (xs.length > n ? ` +${xs.length - n} more` : '');
  if (games.length) reasons.push({ weight: 1.6, emoji: '🎮', text: `Both play ${list(games)}` });
  if (films.length) reasons.push({ weight: 1.4, emoji: '🎬', text: `Both loved ${list(films)}` });
  if (books.length) reasons.push({ weight: 1.4, emoji: '📚', text: `Both read ${list(books)}` });
  if (music.length) reasons.push({ weight: 1.4, emoji: '🎧', text: `Both listen to ${list(music)}` });
  if (food.length) reasons.push({ weight: 1.3, emoji: '🍜', text: `Both rank ${list(food)}` });
  const bothLived = places.filter(p => p.a.kind === 'lived' && p.b.kind === 'lived');
  const otherPlaces = places.filter(p => !bothLived.includes(p));
  if (bothLived.length) reasons.push({ weight: 1.8, emoji: '🏠', text: `Both lived in ${list(bothLived)}` });
  if (otherPlaces.length) reasons.push({ weight: 1.2, emoji: '📍', text: `Both have been to ${list(otherPlaces)}` });
  // Countries: from taste.countries and from the country of every place.
  const countriesOf = P => new Map([...(P.taste?.countries || []).map(c => c.country), ...(P.taste?.places || []).map(c => c.country)]
    .filter(Boolean).map(c => [norm(c), c]));
  const ca = countriesOf(A), cb = countriesOf(B);
  const placeCountries = new Set(places.map(p => norm(p.a.country)));
  const countries = [...ca.keys()].filter(k => cb.has(k) && k !== 'united states' && !placeCountries.has(k)).map(k => ({ name: ca.get(k) }));
  if (countries.length) reasons.push({ weight: 1.1, emoji: '🌍', text: `Both have been to ${list(countries)}` });
  const tasteCount = Math.ceil(countries.length / 2) + games.length + films.length + books.length + music.length + food.length + places.length + bothLived.length;
  const taste = Math.min(1, tasteCount / 5);

  // Shared interests with nothing numeric to compare still count.
  for (const id of shared) if (!COMPARE[id] && !['films', 'books', 'music', 'gaming', 'food', 'places'].includes(id))
    reasons.push({ weight: 0.8, emoji: EMOJI[id] || '•', text: `Both into ${NAMES[id] || id}` });
  if (shared.length && !reasons.length) reasons.push({ weight: 0.5, emoji: '🤝', text: `Both into ${shared.map(i => NAMES[i] || i).join(', ')}` });

  const close = closes.length ? closes.reduce((s, x) => s + x, 0) / closes.length : jaccard;
  const raw = 0.30 * jaccard + 0.30 * close + 0.40 * taste;
  const score = shared.length || tasteCount ? Math.max(5, Math.min(99, Math.round(raw * 100))) : 0;
  return {
    score, sharedInterests: shared,
    reasons: reasons.sort((x, y) => y.weight - x.weight),
    parts: [
      { label: `Shared interests (${shared.length} of ${Math.min(ia.size, ib.size)})`, value: jaccard },
      { label: 'How close your numbers are', value: close },
      { label: `Shared taste (${tasteCount} in common)`, value: taste },
    ],
  };
}
