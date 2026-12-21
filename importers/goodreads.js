// Goodreads export: goodreads_library_export.csv (My Books > Import and export > Export library).
import { csvHeaders, parseCSVObjects } from './csv.js';
import { parseDateLoose, todayYMD, yearOf, slug, ordinal, fmtInt, num, recapDate, fmtStars, plural } from './util.js';

const MILESTONES = [50, 100, 250, 500, 1000];

/** "Leviathan Wakes (The Expanse, #1)" -> "Leviathan Wakes" (series suffix only). */
export function cleanBookTitle(t) {
  return String(t || '').replace(/\s*\([^()]*#\s*\d+(?:\.\d+)?\)\s*$/, '').trim();
}

export default {
  id: 'goodreads',
  label: 'Goodreads',
  files: ['goodreads_library_export.csv'],
  help: 'goodreads.com > My Books > Import and export > Export library',

  detect(name, text) {
    const h = csvHeaders(text);
    return h.includes('Book Id') && h.includes('Title') && h.includes('My Rating') ? 'library' : null;
  },

  build(files, opts = {}) {
    const today = todayYMD(opts.today);
    const thisYear = yearOf(today);
    const out = { interests: {}, taste: {}, moments: [], notes: [] };

    const seen = new Set();
    const books = [];
    files.flatMap((f) => parseCSVObjects(f.text).rows).forEach((r, i) => {
      const shelf = (r['Exclusive Shelf'] || '').trim().toLowerCase();
      if (shelf !== 'read' || !r.Title) return;
      const key = r['Book Id'] || `${r.Title}|${r.Author}`;
      if (seen.has(key)) return;
      seen.add(key);
      books.push({
        i,
        id: r['Book Id'],
        title: cleanBookTitle(r.Title),
        author: (r.Author || '').replace(/\s+/g, ' ').trim(),
        rating: num(r['My Rating']) || 0,
        date: parseDateLoose(r['Date Read'])?.date || null,
      });
    });

    if (!books.length) {
      out.notes.push('Goodreads: no books on the "read" shelf.');
      return out;
    }

    const dated = books.filter((b) => b.date)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i));
    const undated = books.length - dated.length;
    const byYear = new Map();
    for (const b of dated) byYear.set(yearOf(b.date), (byYear.get(yearOf(b.date)) || 0) + 1);
    const countThisYear = byYear.get(thisYear) || 0;

    const top = books.filter((b) => b.rating >= 4)
      .sort((a, b) => b.rating - a.rating || ((a.date || '') < (b.date || '') ? 1 : (a.date || '') > (b.date || '') ? -1 : 0))
      .slice(0, 50)
      .map((b) => ({ title: b.title, ...(b.author ? { author: b.author } : {}), rating: b.rating }));
    if (top.length) out.taste.books = top;

    const highlights = [];
    if (countThisYear) highlights.push(`${plural(countThisYear, 'book')} in ${thisYear}`);
    const fiveStars = dated.filter((b) => b.rating === 5);
    if (fiveStars.length) highlights.push(plural(fiveStars.length, 'five-star read'));
    out.interests.books = {
      label: 'Books',
      source: 'goodreads',
      ...(dated[0] ? { since: dated[0].date } : {}),
      stats: { count_this_year: countThisYear, count_all_time: books.length },
      ...(highlights.length ? { highlights } : {}),
    };

    const url = (b) => (/^\d+$/.test(b.id || '') ? `https://www.goodreads.com/book/show/${b.id}` : undefined);

    // Milestones count undated books as read before the dated ones (they are usually old imports).
    for (const n of MILESTONES) {
      const b = dated[n - 1 - undated];
      if (n <= undated) continue;
      if (!b) break;
      out.moments.push({
        id: `book-count-${n}`,
        date: b.date,
        interest: 'books',
        kind: 'milestone',
        title: `Finished a ${ordinal(n)} book`,
        detail: `${b.title}${b.author ? ` by ${b.author}` : ''}`,
        stats: { count: n },
        source: 'goodreads',
        url: url(b),
        _group: 'Milestones',
      });
    }

    for (const b of fiveStars) {
      out.moments.push({
        id: `book-5star-${b.date}-${slug(b.title)}`,
        date: b.date,
        interest: 'books',
        kind: 'log',
        title: `Finished ${b.title}`,
        detail: `${b.author ? `by ${b.author}, ` : ''}${fmtStars(5)}`,
        stats: { rating: 5 },
        source: 'goodreads',
        url: url(b),
        _group: 'Five-star books',
      });
    }

    for (const [y, count] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
      const date = recapDate(y, today);
      if (!date) continue;
      const soFar = date === today && y === thisYear;
      out.moments.push({
        id: `book-recap-${y}`,
        date,
        interest: 'books',
        kind: 'recap',
        title: `Read ${plural(count, 'book')} ${soFar ? 'so far in' : 'in'} ${y}`,
        stats: { count },
        source: 'goodreads',
        _group: 'Yearly recaps',
      });
    }

    out.notes.push(`Goodreads: ${plural(books.length, 'book')} read${undated ? ` (${fmtInt(undated)} without a read date)` : ''}.`);
    return out;
  },
};
