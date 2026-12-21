// RFC 4180-style CSV parsing: quoted fields may contain commas, newlines and "" (escaped quote).
// Works in the browser and in Node (no imports).

/** Parse CSV text into an array of rows (arrays of strings). Blank lines are dropped. */
export function parseCSV(text) {
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r' || c === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
      if (c === '\r' && s[i + 1] === '\n') i++;
      i++; continue;
    }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

/**
 * Parse CSV with a header row into objects. Duplicate header names keep the FIRST column under the
 * plain name and later ones as "Name (2)", "Name (3)" (Strava exports repeat "Distance" etc.).
 */
export function parseCSVObjects(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { headers: [], rows: [] };
  const seen = new Map();
  const headers = rows[0].map((h) => {
    const name = h.trim();
    const k = seen.get(name) || 0;
    seen.set(name, k + 1);
    return k ? `${name} (${k + 1})` : name;
  });
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (rows[r][idx] ?? '').trim(); });
    out.push(obj);
  }
  return { headers, rows: out };
}

/** Header names of a CSV (first record only), cheap enough for detection. */
export function csvHeaders(text) {
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  // Headers never contain newlines in the exports we support, but parse properly anyway.
  const first = parseCSV(s.slice(0, 4000))[0] || [];
  return first.map((h) => h.trim());
}
