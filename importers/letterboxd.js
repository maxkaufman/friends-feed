// Letterboxd export: diary.csv, ratings.csv, watched.csv (Settings > Import & Export > Export your data).
import { csvHeaders, parseCSVObjects } from './csv.js';
import { parseDateLoose, todayYMD, yearOf, slug, ordinal, fmtInt, num, recapDate, fmtStars, plural } from './util.js';

const MILESTONES = [100, 250, 500, 1000, 2000, 3000];
const filmKey = (r) => `${(r.Name || '').trim().toLowerCase()}|${(r.Year || '').trim()}`;
const isUrl = (s) => /^https?:\/\//i.test(s || '');

export default {
  id: 'letterboxd',
  label: 'Letterboxd',
  files: ['diary.csv', 'ratings.csv', 'watched.csv'],
  help: 'letterboxd.com > Settings > Data > Export your data (unzip it)',

  detect(name, text) {
    const h = csvHeaders(text);
    if (!h.includes('Letterboxd URI') || !h.includes('Name')) return null;
    if (h.includes('Review')) return null; // reviews.csv duplicates diary.csv; skip it
    if (h.includes('Watched Date')) return 'diary';
    if (h.includes('Rating')) return 'ratings';
    return 'watched';
  },

  build(files, opts = {}) {
    const today = todayYMD(opts.today);
    const thisYear = yearOf(today);
    const out = { interests: {}, taste: {}, moments: [], notes: [] };

    const rowsOf = (kind) => files.filter((f) => f.kind === kind).flatMap((f) => parseCSVObjects(f.text).rows);
    const diary = rowsOf('diary')
      .map((r, i) => ({ r, i, d: parseDateLoose(r['Watched Date']) || parseDateLoose(r.Date) }))
      .filter((x) => x.d && x.r.Name)
      .sort((a, b) => (a.d.date < b.d.date ? -1 : a.d.date > b.d.date ? 1 : a.i - b.i));
    const ratings = rowsOf('ratings');
    const watched = rowsOf('watched')
      .map((r, i) => ({ r, i, d: parseDateLoose(r.Date) }))
      .filter((x) => x.r.Name)
      .sort((a, b) => ((a.d?.date || '') < (b.d?.date || '') ? -1 : (a.d?.date || '') > (b.d?.date || '') ? 1 : a.i - b.i));

    if (!diary.length && !watched.length && !ratings.length) {
      out.notes.push('Letterboxd: no films found in these files.');
      return out;
    }

    // Logs used for "this year", milestones and recaps: diary if present, else watched.csv dates.
    const logs = diary.length ? diary : watched.filter((x) => x.d);
    const logWord = diary.length ? 'logged' : 'marked watched';
    const uniqueFilms = new Set([...diary, ...watched].map((x) => filmKey(x.r)));
    for (const r of ratings) uniqueFilms.add(filmKey(r));

    const byYear = new Map();
    for (const x of logs) {
      const y = yearOf(x.d.date);
      byYear.set(y, (byYear.get(y) || 0) + 1);
    }
    const countThisYear = byYear.get(thisYear) || 0;

    // Ratings: ratings.csv is the latest rating per film; fall back to diary ratings.
    const rated = new Map();
    for (const x of diary) {
      const rt = num(x.r.Rating);
      if (rt > 0) rated.set(filmKey(x.r), { title: x.r.Name, year: num(x.r.Year), rating: rt, date: x.d.date });
    }
    for (const r of ratings) {
      const rt = num(r.Rating);
      if (rt > 0) rated.set(filmKey(r), { title: r.Name, year: num(r.Year), rating: rt, date: parseDateLoose(r.Date)?.date || '' });
    }
    const top = [...rated.values()].filter((f) => f.rating >= 4)
      .sort((a, b) => b.rating - a.rating || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, 50)
      .map((f) => ({ title: f.title, ...(Number.isFinite(f.year) ? { year: f.year } : {}), rating: f.rating }));
    if (top.length) out.taste.films = top;

    const fiveStars = diary.filter((x) => num(x.r.Rating) === 5);
    const since = logs[0]?.d.date;
    const highlights = [];
    if (countThisYear) highlights.push(`${plural(countThisYear, 'film')} in ${thisYear}`);
    if (fiveStars.length) highlights.push(plural(fiveStars.length, 'five-star log'));
    out.interests.films = {
      label: 'Films',
      source: 'letterboxd',
      ...(since ? { since } : {}),
      stats: { count_this_year: countThisYear, count_all_time: uniqueFilms.size },
      ...(highlights.length ? { highlights } : {}),
    };

    // Milestones: Nth film logged.
    for (const n of MILESTONES) {
      const x = logs[n - 1];
      if (!x) break;
      out.moments.push({
        id: `film-count-${n}`,
        date: x.d.date,
        interest: 'films',
        kind: 'milestone',
        title: `Logged a ${ordinal(n)} film on Letterboxd`,
        detail: `${x.r.Name}${x.r.Year ? ` (${x.r.Year})` : ''}`,
        stats: { count: n },
        source: 'letterboxd',
        _group: 'Milestones',
      });
    }

    // Five-star logs.
    for (const x of fiveStars) {
      const rewatch = /^yes$/i.test(x.r.Rewatch || '');
      out.moments.push({
        id: `film-5star-${x.d.date}-${slug(x.r.Name)}`,
        date: x.d.date,
        interest: 'films',
        kind: 'log',
        title: `Watched ${x.r.Name}`,
        detail: `${x.r.Year ? `${x.r.Year}, ` : ''}${fmtStars(5)}${rewatch ? ', rewatch' : ''}`,
        stats: { rating: 5 },
        source: 'letterboxd',
        url: isUrl(x.r['Letterboxd URI']) ? x.r['Letterboxd URI'] : undefined,
        _group: 'Five-star films',
      });
    }

    // Yearly recaps.
    for (const [y, count] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
      const date = recapDate(y, today);
      if (!date) continue;
      const soFar = date === today && y === thisYear;
      out.moments.push({
        id: `film-recap-${y}`,
        date,
        interest: 'films',
        kind: 'recap',
        title: `Watched ${plural(count, 'film')} ${soFar ? 'so far in' : 'in'} ${y}`,
        detail: `${fmtInt(count)} ${logWord} on Letterboxd`,
        stats: { count },
        source: 'letterboxd',
        _group: 'Yearly recaps',
      });
    }

    out.notes.push(`Letterboxd: ${diary.length ? plural(logs.length, 'diary entry', 'diary entries') : plural(logs.length, 'watched film')}, ${plural(uniqueFilms.size, 'film')}, ${fmtInt(rated.size)} rated.`);
    return out;
  },
};
