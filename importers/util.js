// Shared helpers for importers: dates, ids, number formatting. Browser + Node, no imports.

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const monthNum = (word) => MONTHS[String(word).toLowerCase().slice(0, 3)];

function validYMD(y, m, d) {
  if (!(y > 1900 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function hour24(h, ampm) {
  let hh = Number(h || 0);
  if (ampm) {
    const pm = /p/i.test(ampm);
    if (hh === 12) hh = pm ? 12 : 0;
    else if (pm) hh += 12;
  }
  return hh;
}

const TIME = '(?:,? (?:at )?(\\d{1,2}):(\\d{2})(?::(\\d{2}))? ?([AP]\\.?M\\.?)?)?(?: ?(?:UTC|GMT|Z))?';
const DAY_FIRST = new RegExp(`^(\\d{1,2}) ([A-Za-z]{3,9})\\.?,? (\\d{4})${TIME}$`, 'i');
const MONTH_FIRST = new RegExp(`^([A-Za-z]{3,9})\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})${TIME}$`, 'i');

/**
 * Parse the many date formats found in exports. Returns
 * { date: 'YYYY-MM-DD' (local), ms: sortable number } or null.
 * - ISO-ish: 2026-12-20, 2026/12/20, 2026-12-20 18:30, 2026-12-20T18:30:00Z (Z/offset -> converted to local)
 * - Day-first words: "20 Dec 2026, 18:30", "20 December 2026"
 * - Month-first words: "Dec 20, 2026, 6:30:00 PM", "December 20 2026"
 * - Slashes: 12/20/2026 (month-first unless the first number is > 12)
 */
export function parseDateLoose(input) {
  if (input === null || input === undefined) return null;
  const s = String(input).trim().replace(/\s+/g, ' ');
  if (!s) return null;
  let m;

  m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|UTC|[+-]\d{2}:?\d{2})?$/i);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validYMD(y, mo, d)) return null;
    const h = Number(m[4] || 0), mi = Number(m[5] || 0), sec = Number(m[6] || 0);
    if (m[7]) {
      let off = 0;
      if (!/^(Z|UTC)$/i.test(m[7])) {
        const t = m[7].replace(':', '');
        off = (t[0] === '-' ? -1 : 1) * (Number(t.slice(1, 3)) * 60 + Number(t.slice(3, 5)));
      }
      const ms = Date.UTC(y, mo - 1, d, h, mi, sec) - off * 60000;
      const dt = new Date(ms);
      return { date: ymdOf(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()), ms };
    }
    return { date: ymdOf(y, mo, d), ms: Date.UTC(y, mo - 1, d, h, mi, sec) };
  }

  let y, mo, d;
  if ((m = s.match(DAY_FIRST))) { d = Number(m[1]); mo = monthNum(m[2]); y = Number(m[3]); }
  else if ((m = s.match(MONTH_FIRST))) { mo = monthNum(m[1]); d = Number(m[2]); y = Number(m[3]); }
  if (m) {
    if (!mo || !validYMD(y, mo, d)) return null;
    return { date: ymdOf(y, mo, d), ms: Date.UTC(y, mo - 1, d, hour24(m[4], m[7]), Number(m[5] || 0), Number(m[6] || 0)) };
  }

  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,? (\d{1,2}):(\d{2})(?::(\d{2}))? ?([AP]M)?)?$/i);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    y = Number(m[3]);
    [mo, d] = a > 12 ? [b, a] : [a, b];
    if (!validYMD(y, mo, d)) return null;
    return { date: ymdOf(y, mo, d), ms: Date.UTC(y, mo - 1, d, hour24(m[4], m[7]), Number(m[5] || 0), Number(m[6] || 0)) };
  }
  return null;
}

/** Normalise an injectable "today" (Date, 'YYYY-MM-DD' or undefined) to a local YYYY-MM-DD string. */
export function todayYMD(today) {
  if (typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today)) return today;
  const d = today instanceof Date ? today : new Date();
  return ymdOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** Days since epoch for a YYYY-MM-DD string (timezone-free). */
export function dayNum(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}
export function fromDayNum(n) {
  const dt = new Date(n * 86400000);
  return ymdOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}
export const addDays = (ymd, n) => fromDayNum(dayNum(ymd) + n);
/** True if ymd is within the last `days` days, counting today: (today - days, today]. */
export const withinLastDays = (ymd, today, days) => {
  const diff = dayNum(today) - dayNum(ymd);
  return diff >= 0 && diff < days;
};
/** Monday of the week containing ymd, as a day number. */
export function weekStart(ymd) {
  const n = dayNum(ymd);
  const wd = new Date(n * 86400000).getUTCDay(); // 0 = Sunday
  return n - ((wd + 6) % 7);
}
export const yearOf = (ymd) => Number(ymd.slice(0, 4));
export const monthKey = (ymd) => ymd.slice(0, 7);
export function lastDayOfMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return fromDayNum(Math.round(Date.UTC(y, m, 1) / 86400000) - 1);
}
export const monthName = (key) => MONTH_NAMES[Number(key.slice(5, 7)) - 1];

/** Short human date: "Jul 29, 2023". */
export function fmtDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}, ${y}`;
}

/** URL-safe slug, ascii only, max 40 chars. */
export function slug(s, max = 40) {
  const out = String(s ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, max).replace(/-+$/g, '');
  return out || 'x';
}

export const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
/** "1 film", "2 films", "1,234 films". */
export const plural = (n, one, many = `${one}s`) => `${fmtInt(n)} ${Math.round(n) === 1 ? one : many}`;
export const round1 = (n) => Math.round(n * 10) / 10;
export function ordinal(n) {
  const v = n % 100;
  const suf = v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${fmtInt(n)}${suf}`;
}
/** Seconds -> "24:10" or "1:52:00". */
export function fmtDuration(sec) {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}
export function fmtStars(r) {
  if (!(r > 0)) return '';
  return r === 1 ? '1 star' : `${r} stars`;
}

/** Parse a number from an export cell: "5.01", "5,01", "1,234.5", "" -> NaN. */
export function num(v) {
  if (v === null || v === undefined) return NaN;
  if (typeof v === 'number') return v;
  let s = String(v).trim();
  if (!s) return NaN;
  if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export const KM_TO_MI = 0.621371;
export const KG_TO_LB = 2.20462;

/** Date to use for a yearly recap: Dec 31 for completed years, today for the current year once it
 * is December, otherwise null (too early to recap). */
export function recapDate(year, today) {
  const ty = yearOf(today);
  if (year < ty) return `${year}-12-31`;
  if (year === ty && Number(today.slice(5, 7)) === 12) return today;
  return null;
}

/** Remove our private (underscore) keys and empty values from a moment. */
export function cleanMoment(m) {
  const out = {};
  for (const [k, v] of Object.entries(m)) {
    if (k.startsWith('_') || v === undefined || v === null || v === '') continue;
    if (k === 'stats' && (typeof v !== 'object' || !Object.keys(v).length)) continue;
    out[k] = v;
  }
  return out;
}

/** Sort moments newest first, stable on id. */
export const byDateDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
