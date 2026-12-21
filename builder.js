// Feed builder page: reads export files locally, previews, lets you pick, validates, downloads.
// Nothing is sent over the network.
import { IMPORTERS, runImporters, defaultSelection, buildFeed, suggestHandle, SENSITIVE_INTERESTS } from './importers/index.js';
import { validateFeed } from './importers/feedcheck.js';
import { fmtDate, plural } from './importers/util.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_BYTES = 300 * 1024 * 1024;
const READABLE = /\.(csv|json)$/i;

const state = {
  files: new Map(), // key -> { name, text }
  skipped: [],      // { name, reason }
  result: null,
  overrides: { interests: new Map(), taste: new Map(), moments: new Map() },
  handleTouched: false,
};

// ---------- step 1: person ----------
$('name').addEventListener('input', () => {
  if (!state.handleTouched) $('handle').value = suggestHandle($('name').value);
  refreshOutput();
});
$('handle').addEventListener('input', () => {
  state.handleTouched = true;
  const v = $('handle').value;
  const clean = v.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  if (clean !== v) $('handle').value = clean;
  refreshOutput();
});
for (const id of ['tagline', 'city']) $(id).addEventListener('input', refreshOutput);

// ---------- step 2: files ----------
$('supportedList').innerHTML = IMPORTERS.map((im) =>
  `<li><b>${esc(im.label)}</b>: ${im.files.map((f) => `<code>${esc(f)}</code>`).join(', ')}<br>${esc(im.help)}</li>`).join('');

const drop = $('drop');
drop.addEventListener('click', () => $('picker').click());
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('picker').click(); } });
$('picker').addEventListener('change', async (e) => {
  await addFiles([...e.target.files].map((f) => ({ file: f, direct: true })));
  e.target.value = '';
});
for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
drop.addEventListener('drop', async (e) => {
  e.preventDefault();
  const items = [...(e.dataTransfer.items || [])];
  const entries = items.map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null));
  if (entries.length && entries.every(Boolean)) {
    const out = [];
    for (const en of entries) await walkEntry(en, out, true);
    await addFiles(out);
  } else {
    await addFiles([...e.dataTransfer.files].map((f) => ({ file: f, direct: true })));
  }
});
// Stop the browser from opening a file dropped next to the drop zone.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

async function walkEntry(entry, out, direct) {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej)).catch(() => null);
    if (file) out.push({ file, direct });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((res) => reader.readEntries(res, () => res([])));
      if (!batch.length) break;
      for (const child of batch) await walkEntry(child, out, false);
    }
  }
}

async function addFiles(list) {
  for (const { file, direct } of list) {
    if (!READABLE.test(file.name)) {
      // Files inside dropped folders that aren't CSV/JSON (PDFs, images) are skipped quietly.
      if (direct) state.skipped.push({ name: file.name, reason: 'not recognised' });
      continue;
    }
    if (file.size > MAX_BYTES) { state.skipped.push({ name: file.name, reason: 'too large' }); continue; }
    const key = `${file.name}|${file.size}|${file.lastModified}`;
    if (state.files.has(key)) continue;
    state.files.set(key, { name: file.name, text: await file.text() });
  }
  recompute();
}

function removeFile(key) {
  state.files.delete(key);
  recompute();
}

function recompute() {
  const files = [...state.files.values()];
  state.result = files.length ? runImporters(files) : null;
  renderFiles();
  renderPreview();
  refreshOutput();
}

function renderFiles() {
  const r = state.result;
  const supported = IMPORTERS.flatMap((im) => im.files).join(', ');
  const known = new Set((r?.unknown || []).map((u) => u.name));
  const rows = [];
  for (const [key, f] of state.files) {
    const bad = known.has(f.name);
    const im = bad ? null : IMPORTERS.find((i) => { try { return i.detect(f.name, f.text); } catch { return false; } });
    rows.push(`<li><span>${esc(f.name)}</span><span>${bad
      ? `<span class="bad" title="Supported: ${esc(supported)}">not recognised</span>`
      : `<span class="ok">${esc(im?.label || '')}</span>`}
      <button class="linkbtn" data-remove="${esc(key)}" aria-label="Remove ${esc(f.name)}">remove</button></span></li>`);
  }
  for (const s of state.skipped) rows.push(`<li><span>${esc(s.name)}</span><span class="bad">${esc(s.reason)}</span></li>`);
  $('fileList').innerHTML = rows.join('');
  $('fileList').querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => removeFile(b.dataset.remove)));

  const notes = [...(r?.notes || [])];
  if ((r?.unknown.length || state.skipped.some((s) => s.reason === 'not recognised'))) {
    notes.push(`Some files were not recognised. Supported: ${supported}.`);
    $('supported').open = true;
  }
  $('notes').innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join('');
}

// ---------- step 3: preview + selection ----------
function selection() {
  const r = state.result;
  const sel = defaultSelection(r);
  for (const kind of ['interests', 'taste', 'moments']) {
    for (const [k, on] of state.overrides[kind]) {
      if (on) sel[kind].add(k); else sel[kind].delete(k);
    }
  }
  return sel;
}

function pick(kind, key, on, title, sub) {
  return `<label class="pick"><input type="checkbox" data-kind="${kind}" data-key="${esc(key)}"${on ? ' checked' : ''}>
    <span><span class="t">${esc(title)}</span>${sub ? `<br><span class="s">${esc(sub)}</span>` : ''}</span></label>`;
}

function statLine(stats) {
  return Object.entries(stats || {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ');
}

function renderPreview() {
  const r = state.result;
  const has = r && (Object.keys(r.interests).length || r.moments.length);
  $('step-preview').hidden = !has;
  $('step-download').hidden = !has;
  if (!has) return;
  const sel = selection();

  $('interests').innerHTML = Object.entries(r.interests).map(([k, it]) =>
    pick('interests', k, sel.interests.has(k), `${it.label || k}${SENSITIVE_INTERESTS.includes(k) ? ' (sensitive)' : ''}`,
      `${statLine(it.stats)}${it.highlights?.length ? ` — ${it.highlights.join('; ')}` : ''}`)).join('') || '<p class="count">None.</p>';

  $('taste').innerHTML = Object.entries(r.taste).map(([k, list]) => {
    const names = list.slice(0, 8).map((t) => t.title || t.artist || t.name).join(', ');
    return pick('taste', k, sel.taste.has(k), `${k[0].toUpperCase()}${k.slice(1)}: ${list.length}`, `${names}${list.length > 8 ? ', …' : ''}`);
  }).join('') || '<p class="count">None.</p>';

  const groups = new Map();
  for (const m of r.moments) {
    const g = `${m._source} · ${m._group || 'Other'}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(m);
  }
  $('moments').innerHTML = [...groups.entries()].map(([g, list]) => `
    <div class="group-head"><h4>${esc(g)} <span class="count">(${list.length})</span></h4>
      <span><button class="linkbtn" data-all="${esc(g)}">all</button><button class="linkbtn" data-none="${esc(g)}">none</button></span></div>
    ${list.map((m) => pick('moments', m.id, sel.moments.has(m.id), m.title,
      `${fmtDate(m.date)} · ${m.kind}${m.detail ? ` · ${m.detail}` : ''}${m._sensitive ? ' · sensitive' : ''}`)).join('')}`).join('');

  for (const box of document.querySelectorAll('#step-preview input[type=checkbox]')) {
    box.addEventListener('change', () => {
      const { kind, key } = box.dataset;
      state.overrides[kind].set(key, box.checked);
      if (kind === 'interests') {
        // An interest switches its taste list and moments with it (each can still be re-ticked).
        if (r.taste[key]) state.overrides.taste.set(key, box.checked);
        for (const m of r.moments) if (m.interest === key) state.overrides.moments.set(m.id, box.checked);
        renderPreview();
      }
      refreshOutput();
    });
  }
  for (const b of document.querySelectorAll('[data-all],[data-none]')) {
    b.addEventListener('click', () => {
      const g = b.dataset.all ?? b.dataset.none;
      for (const m of groups.get(g)) state.overrides.moments.set(m.id, b.dataset.all !== undefined);
      renderPreview();
      refreshOutput();
    });
  }
}

// ---------- step 4: output ----------
let currentJson = '';

function currentFeed() {
  return buildFeed({
    person: { name: $('name').value, handle: $('handle').value, tagline: $('tagline').value, home_city: $('city').value },
    result: state.result || { interests: {}, taste: {}, moments: [] },
    selection: state.result ? selection() : { interests: new Set(), taste: new Set(), moments: new Set() },
  });
}

function refreshOutput() {
  if (!state.result) return;
  const feed = currentFeed();
  const { errors, warnings } = validateFeed(feed);
  currentJson = `${JSON.stringify(feed, null, 2)}\n`;
  $('out').textContent = currentJson;
  $('momentCount').textContent = `(${feed.moments.length} of ${state.result.moments.length} ticked)`;
  const list = (arr, cls) => (arr.length ? `<ul>${arr.map((x) => `<li class="${cls}">${esc(x)}</li>`).join('')}</ul>` : '');
  $('check').innerHTML = errors.length
    ? `<b class="err">${errors.length} problem${errors.length === 1 ? '' : 's'} to fix before downloading:</b>${list(errors, 'err')}${list(warnings, '')}`
    : `<b>Looks good:</b> ${plural(Object.keys(feed.interests || {}).length, 'interest')}, ${plural(feed.moments.length, 'moment')}, passes the feed validator.${warnings.length ? ` Warnings:${list(warnings, '')}` : ''}`;
  $('download').disabled = !!errors.length;
  $('copy').disabled = !!errors.length;
}

$('download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([currentJson], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'feed.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(currentJson);
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: currentJson });
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('Copied feed.json to the clipboard');
});

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2200);
}
