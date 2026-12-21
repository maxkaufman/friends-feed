// Friends feed prototype: reads feeds/index.json (written by scripts/sync.mjs) and every feed it lists.
// Views (hash routes): #/ feed, #/people, #/p/<handle>, #/matches, #/m/<a>/<b>, #/recap
import { matchPeople } from './match.js';
import { matchImage, recapImage, shareCanvas } from './share.js';
import config from './config.js';

const INTERESTS = {
  running: ['🏃', 'Running'], cycling: ['🚴', 'Cycling'], swimming: ['🏊', 'Swimming'], lifting: ['🏋️', 'Lifting'],
  sleep: ['😴', 'Sleep'], films: ['🎬', 'Films'], tv: ['📺', 'TV'], books: ['📚', 'Books'], music: ['🎧', 'Music'],
  gaming: ['🎮', 'Gaming'], travel: ['✈️', 'Travel'], food: ['🍜', 'Food'], places: ['📍', 'Places'], fitness: ['💪', 'Fitness'],
};
const KINDS = { pr: 'PR', milestone: 'Milestone', streak: 'Streak', new_place: 'New place', activity: 'Session', recap: 'Recap', log: 'Logged' };
const COLORS = ['#e4572e', '#2e86ab', '#3a9d5d', '#8e5ccf', '#d4a017', '#c2417a', '#1f9e9e', '#6b7a2e'];
const STAT_LABELS = {
  mile_pr_s: ['Mile PR', 'time'], '5k_pr_s': ['5K PR', 'time'], '10k_pr_s': ['10K PR', 'time'], half_pr_s: ['Half PR', 'time'],
  marathon_pr_s: ['Marathon PR', 'time'], miles_last_90d: ['Miles, 90 days', 'num'], runs_last_90d: ['Runs, 90 days', 'num'],
  longest_run_mi: ['Longest run', 'mi'], rides_last_90d: ['Rides, 90 days', 'num'], longest_ride_mi: ['Longest ride', 'mi'],
  bench_1rm_lb: ['Bench', 'lb'], squat_1rm_lb: ['Squat', 'lb'], deadlift_1rm_lb: ['Deadlift', 'lb'], pullups_max: ['Max pull-ups', 'num'],
  sessions_last_90d: ['Sessions, 90 days', 'num'], avg_sleep_min_90d: ['Avg sleep', 'mins'], avg_bedtime: ['Avg bedtime', 'raw'],
  avg_score_90d: ['Avg sleep score', 'num'], count_this_year: ['This year', 'num'], count_all_time: ['All time', 'num'],
  hours_last_90d: ['Hours, 90 days', 'num'], games_played: ['Games played', 'num'], countries: ['Countries', 'num'],
  cities: ['Cities', 'num'], us_states: ['US states', 'num'],
};

const state = { people: [], byHandle: {}, moments: [], synced: null, me: localStorage.getItem('ff-me'),
  showDemo: localStorage.getItem('ff-demo') !== '0', filter: { interest: null, person: null }, limit: 40 };

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : null;
export const fmtTime = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
function fmtStat(key, v) {
  const kind = STAT_LABELS[key]?.[1];
  if (kind === 'time') return fmtTime(v);
  if (kind === 'mi') return `${(+v).toFixed(1)} mi`;
  if (kind === 'lb') return `${v} lb`;
  if (kind === 'mins') return `${Math.floor(v / 60)}h ${Math.round(v % 60)}m`;
  if (typeof v === 'number') return v.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return esc(v);
}
const label = id => INTERESTS[id] || ['•', id.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())];
const today = () => new Date(new Date().toDateString());
const parseDate = d => new Date(d + 'T12:00:00');
function ago(d) {
  const days = Math.round((today() - parseDate(d)) / 864e5);
  if (days <= 0) return 'today'; if (days === 1) return 'yesterday'; if (days < 7) return `${days} days ago`;
  const dt = parseDate(d);
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(dt.getFullYear() !== today().getFullYear() && { year: 'numeric' }) });
}
function avatar(p, big = false, link = true) {
  const img = safeUrl(p.person.avatar), tag = link ? 'a' : 'span';
  return `<${tag} class="av${big ? ' big' : ''}"${link ? ` href="#/p/${esc(p.handle)}"` : ''} title="${esc(p.person.name)}"
    style="background-color:${p.color};${img ? `background-image:url('${esc(img)}')` : ''}">${img ? '' : esc(p.person.name[0])}</${tag}>`;
}
const visible = () => state.people.filter(p => state.showDemo || !p.demo);
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 1800); }

// ---------- load ----------
async function load() {
  const idx = await fetch('feeds/index.json', { cache: 'no-cache' }).then(r => r.json());
  state.synced = idx.synced;
  const feeds = await Promise.all(idx.friends.map(f =>
    fetch(f.file, { cache: 'no-cache' }).then(r => r.json()).then(feed => ({ ...f, feed })).catch(() => null)));
  feeds.filter(Boolean).forEach((f, i) => {
    const feed = f.feed;
    const p = { handle: f.handle, demo: f.demo, color: COLORS[i % COLORS.length], person: { ...feed.person, name: feed.person?.name || f.handle },
      interests: feed.interests || {}, taste: feed.taste || {}, updated: feed.updated, moments: [] };
    p.moments = (feed.moments || []).filter(m => m && m.date && m.title).map(m => ({ ...m, who: p }))
      .sort((a, b) => b.date.localeCompare(a.date));
    state.people.push(p); state.byHandle[p.handle] = p;
  });
  state.joinPrompt = await fetch('docs/ONBOARDING.md').then(r => r.ok ? r.text() : '').then(md => {
    const block = md.match(/```text\n([\s\S]*?)```/);
    const base = new URL('.', location.href).href;
    return block ? block[1].replaceAll('<FORMAT_URL>', base + 'docs/FEED_FORMAT.md')
      .replace('download `scripts/validate.mjs` from the same friends-feed repo as the spec', `download ${base}scripts/validate.mjs`) : '';
  }).catch(() => '');
  if (!state.byHandle[state.me]) state.me = state.people.find(p => !p.demo)?.handle || state.people[0]?.handle;
}

// ---------- views ----------
function viewFeed() {
  const people = visible();
  const interestsInUse = [...new Set(people.flatMap(p => p.moments.map(m => m.interest)))].filter(Boolean);
  let ms = people.flatMap(p => p.moments);
  if (state.filter.interest) ms = ms.filter(m => m.interest === state.filter.interest);
  if (state.filter.person) ms = ms.filter(m => m.who.handle === state.filter.person);
  ms.sort((a, b) => b.date.localeCompare(a.date) || a.who.handle.localeCompare(b.who.handle));
  const chip = (type, val, text) => `<button class="chip${state.filter[type] === val ? ' on' : ''}" aria-pressed="${state.filter[type] === val}" data-f="${type}" data-v="${esc(val ?? '')}">${text}</button>`;
  return `
    <div class="chips">${chip('interest', null, 'Everything')}${interestsInUse.map(i => chip('interest', i, label(i).join(' '))).join('')}</div>
    ${people.length > 1 ? `<div class="chips">${chip('person', null, 'Everyone')}${people.map(p => chip('person', p.handle, esc(p.person.name))).join('')}</div>` : ''}
    ${ms.slice(0, state.limit).map(momentCard).join('') || '<p class="empty">No moments yet.</p>'}
    ${ms.length > state.limit ? `<button class="btn ghost more" data-more>Show more (${ms.length - state.limit})</button>` : ''}`;
}
function momentCard(m, opts = {}) {
  const [emoji, name] = label(m.interest || 'other');
  const link = safeUrl(m.url);
  return `<article class="card moment">${avatar(m.who)}<div>
    <div class="meta">${opts.hideWho ? '' : `<a href="#/p/${esc(m.who.handle)}">${esc(m.who.person.name)}</a> ·`}
      <span>${emoji} ${esc(name)}</span> · <span>${ago(m.date)}</span>
      ${KINDS[m.kind] ? `<span class="kind">${KINDS[m.kind]}</span>` : ''}</div>
    <div class="title">${esc(m.title)}</div>
    ${m.detail ? `<div class="detail">${esc(m.detail)}</div>` : ''}
    ${link ? `<div class="detail"><a href="${esc(link)}" target="_blank" rel="noopener">See it on their site ↗</a></div>` : ''}
  </div></article>`;
}

function viewJoin() {
  return `<h2>Join the feed</h2>
    <p class="detail">Everyone publishes one file, <code>feed.json</code>, and this page turns it into moments, a profile and matches. Pick whichever fits you.</p>
    <div class="card"><div class="title">1. I have a personal site</div>
      <p class="detail">Paste this into a Claude Code session in your site's repo. It builds and publishes your feed.json.</p>
      <div class="row" style="justify-content:flex-start"><button class="btn" data-copy-prompt ${state.joinPrompt ? '' : 'disabled'}>Copy the prompt</button></div>
      <details><summary class="detail">Show the prompt</summary><pre class="prompt">${esc(state.joinPrompt)}</pre></details></div>
    <div class="card"><div class="title">2. No site: build it from your exports</div>
      <p class="detail">Drop in your Letterboxd, Goodreads, Hevy, Strava or Spotify export files. Everything stays in your browser.</p>
      <div class="row" style="justify-content:flex-start"><a class="btn" href="builder.html">Open the feed builder</a></div></div>
    <div class="card"><div class="title">3. Send it to Max</div>
      <p class="detail">Text Max the link to your feed.json (or the file itself). Only publish what you're happy to be public: city-level places, no heart rate, no addresses.</p></div>`;
}

function viewPeople() {
  return `<h2>People</h2>${visible().map(p => `
    <a class="card match" href="#/p/${esc(p.handle)}">${avatar(p, false, false)}
      <div><div class="title">${esc(p.person.name)} ${p.demo ? '<span class="demo-badge">demo</span>' : ''}</div>
        <div class="detail">${Object.keys(p.interests).map(i => label(i)[0]).join(' ')} · ${p.moments.length} moments</div></div>
      <span class="detail">›</span></a>`).join('')}
    <p class="detail">Want in? <a href="#/join">Here's how to join</a>.</p>`;
}

function viewPerson(handle) {
  const p = state.byHandle[handle];
  if (!p) return '<p class="empty">Nobody here by that name.</p>';
  const site = safeUrl(p.person.site);
  const taste = Object.entries(p.taste).filter(([, list]) => list?.length);
  const tasteName = t => t.title || t.artist || t.name || [t.city, t.country].filter(Boolean).join(', ');
  return `
    <div class="person-head">${avatar(p, true)}<div>
      <div class="name">${esc(p.person.name)} ${p.demo ? '<span class="demo-badge">demo</span>' : ''}</div>
      <div class="detail">${[p.person.tagline, p.person.home_city].filter(Boolean).map(esc).join(' · ')}</div>
      ${site ? `<div class="detail"><a href="${esc(site)}" target="_blank" rel="noopener">${esc(site.replace(/^https?:\/\//, ''))} ↗</a></div>` : ''}
    </div></div>
    ${state.me && state.me !== handle ? `<div class="row" style="justify-content:flex-start"><a class="btn" href="#/m/${esc(state.me)}/${esc(handle)}">Compare with ${esc(state.byHandle[state.me]?.person.name || 'me')}</a></div>` : ''}
    <h3>Interests</h3>
    <div class="grid">${Object.entries(p.interests).map(([id, it]) => `
      <div class="card interest-card"><h4>${label(id)[0]} ${esc(it.label || label(id)[1])}</h4>
        ${Object.entries(it.stats || {}).slice(0, 4).map(([k, v]) => `<div class="stat"><b>${fmtStat(k, v)}</b>${esc(STAT_LABELS[k]?.[0] || k.replace(/_/g, ' '))}</div>`).join('')}
        ${it.highlights?.length ? `<ul>${it.highlights.slice(0, 3).map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
        ${it.source ? `<div class="detail" style="margin-top:6px">via ${esc(it.source)}</div>` : ''}
      </div>`).join('') || '<p class="empty">No interests listed.</p>'}</div>
    ${taste.map(([k, list]) => `<h3>${label(k)[0]} ${esc(label(k)[1])}</h3>
      <div class="tags">${list.slice(0, 30).map(t => `<span class="tag">${esc(tasteName(t))}${t.kind === 'lived' ? ' · lived' : ''}</span>`).join('')}</div>`).join('')}
    <h3>Moments</h3>
    ${p.moments.slice(0, 30).map(m => momentCard(m, { hideWho: true })).join('')}`;
}

function viewMatches() {
  const people = visible();
  const me = state.byHandle[state.me];
  if (!me) return '<p class="empty">No feeds yet.</p>';
  const others = people.filter(p => p.handle !== me.handle).map(p => ({ p, m: matchPeople(me, p) })).sort((a, b) => b.m.score - a.m.score);
  return `<h2>Matches</h2>
    <p class="detail">Seeing matches as <select id="meSelect">${people.map(p => `<option value="${esc(p.handle)}"${p.handle === me.handle ? ' selected' : ''}>${esc(p.person.name)}</option>`).join('')}</select></p>
    ${others.map(({ p, m }) => `
      <a class="card match" href="#/m/${esc(me.handle)}/${esc(p.handle)}">
        <div class="pair">${avatar(me, false, false)}${avatar(p, false, false)}</div>
        <div><div class="title">${esc(me.person.name)} & ${esc(p.person.name)}</div>
          <div class="detail">${esc(m.reasons[0]?.text || 'Not much in common yet')}</div></div>
        <div class="score" aria-label="${m.score} percent match">${m.score}%</div></a>`).join('') || '<p class="empty">Add a friend to see matches.</p>'}`;
}

function viewMatch(a, b) {
  const A = state.byHandle[a], B = state.byHandle[b];
  if (!A || !B) return '<p class="empty">Match not found.</p>';
  const m = matchPeople(A, B);
  return `<div class="card match-big">
      <div class="pair">${avatar(A, true)}${avatar(B, true)}</div>
      <div class="title">${esc(A.person.name)} & ${esc(B.person.name)}</div>
      <div class="score">${m.score}%</div>
      <div class="detail">match across ${m.sharedInterests.length} shared interest${m.sharedInterests.length === 1 ? '' : 's'}</div>
      <ul class="reasons">${m.reasons.map(r => `<li>${r.emoji} ${esc(r.text)}</li>`).join('') || '<li>Nothing in common yet. Add more to your feeds!</li>'}</ul>
      ${m.parts.length ? `<h3>Breakdown</h3>${m.parts.map(x => `<div class="stat" style="text-align:left;margin:8px 0">${esc(x.label)}<div class="bar"><i style="width:${Math.round(x.value * 100)}%"></i></div></div>`).join('')}` : ''}
      <div class="row"><button class="btn" data-share-img="${esc(a)}/${esc(b)}">Share image</button><button class="btn ghost" data-share="${esc(a)}/${esc(b)}">Copy text</button><a class="btn ghost" href="#/matches">All matches</a></div>
    </div>`;
}

function recapData() {
  const end = today(), start = new Date(end - 6 * 864e5);
  const inRange = (m, s, e) => { const d = parseDate(m.date); return d >= s && d <= new Date(+e + 864e5); };
  const people = visible();
  let s = start, title = 'This week';
  if (!people.some(p => p.moments.some(m => inRange(m, s, end)))) { s = new Date(end - 29 * 864e5); title = 'Last 30 days'; }
  const blocks = people.map(p => ({ p, ms: p.moments.filter(m => inRange(m, s, end)) })).filter(x => x.ms.length).sort((x, y) => y.ms.length - x.ms.length);
  const fmt = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return { title, range: `${fmt(s)} – ${fmt(end)}`, blocks };
}

function viewRecap() {
  const { title, range, blocks } = recapData();
  return `<h2>${title}</h2><p class="detail">${range} · ${(n => `${n} moment${n === 1 ? '' : 's'}`)(blocks.reduce((n, x) => n + x.ms.length, 0))} from ${blocks.length} friend${blocks.length === 1 ? '' : 's'}</p>
    ${blocks.map(({ p, ms }) => `<div class="card recap-person"><div class="person-head">${avatar(p)}<div class="title">${esc(p.person.name)}</div></div>
      <ul>${ms.slice(0, 8).map(m => `<li>${label(m.interest || '')[0]} ${esc(m.title)}</li>`).join('')}</ul>
      ${ms.length > 8 ? `<div class="detail">+${ms.length - 8} more</div>` : ''}</div>`).join('') || '<p class="empty">Quiet stretch. Nobody posted anything new.</p>'}
    ${blocks.length ? '<div class="row"><button class="btn" data-share-recap>Share recap image</button></div>' : ''}`;
}

// ---------- router ----------
function render() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const tab = { '': 'feed', people: 'people', p: 'people', matches: 'matches', m: 'matches', recap: 'recap', join: 'join' }[parts[0]] || 'feed';
  document.querySelectorAll('.tabs a').forEach(a => { a.classList.toggle('on', a.dataset.tab === tab); a.toggleAttribute('aria-current', a.dataset.tab === tab); });
  const app = document.getElementById('app');
  app.innerHTML = parts[0] === 'people' ? viewPeople() : parts[0] === 'p' ? viewPerson(parts[1])
    : parts[0] === 'matches' ? viewMatches() : parts[0] === 'm' ? viewMatch(parts[1], parts[2])
    : parts[0] === 'recap' ? viewRecap() : parts[0] === 'join' ? viewJoin() : viewFeed();
  document.getElementById('synced').textContent = state.synced ? `Feeds synced ${new Date(state.synced).toLocaleString()}` : '';
}

document.addEventListener('click', async e => {
  const f = e.target.closest('[data-f]');
  if (f) { state.filter[f.dataset.f] = f.dataset.v || null; state.limit = 40; render(); return; }
  if (e.target.closest('[data-more]')) { state.limit += 40; render(); return; }
  const img = e.target.closest('[data-share-img]');
  if (img) {
    const [a, b] = img.dataset.shareImg.split('/'); const A = state.byHandle[a], B = state.byHandle[b];
    const how = await shareCanvas(matchImage(A, B, matchPeople(A, B)), `match-${a}-${b}.png`, `${A.person.name} & ${B.person.name}`);
    if (how === 'downloaded') toast('Image saved'); return;
  }
  if (e.target.closest('[data-copy-prompt]')) {
    try { await navigator.clipboard.writeText(state.joinPrompt); toast('Prompt copied'); } catch { prompt('Copy this:', state.joinPrompt); }
    return;
  }
  if (e.target.closest('[data-share-recap]')) {
    const r = recapData();
    const how = await shareCanvas(recapImage(r.title, r.range, r.blocks, i => label(i || '')[0]), 'recap.png', `${r.title} on friends feed`);
    if (how === 'downloaded') toast('Image saved'); return;
  }
  const share = e.target.closest('[data-share]');
  if (share) {
    const [a, b] = share.dataset.share.split('/'); const m = matchPeople(state.byHandle[a], state.byHandle[b]);
    const text = `${state.byHandle[a].person.name} & ${state.byHandle[b].person.name}: ${m.score}% match\n${m.reasons.slice(0, 3).map(r => `${r.emoji} ${r.text}`).join('\n')}\n${location.href}`;
    try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { prompt('Copy this:', text); }
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'meSelect') { state.me = e.target.value; localStorage.setItem('ff-me', state.me); render(); }
  if (e.target.id === 'showDemo') { state.showDemo = e.target.checked; localStorage.setItem('ff-demo', state.showDemo ? '1' : '0'); render(); }
});
window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });

try { await load(); } catch (err) {
  document.getElementById('app').innerHTML = `<p class="empty">Couldn't load feeds (${esc(err.message)}). Run <code>node scripts/sync.mjs</code> and serve this folder.</p>`;
  throw err;
}
document.getElementById('showDemo').checked = state.showDemo;
setupAnalytics();
render();

// ---------- optional analytics (GoatCounter), see config.js ----------
function setupAnalytics() {
  const me = new URLSearchParams(location.search).get('me');
  if (me && /^[a-z0-9-]+$/.test(me)) { localStorage.setItem('ff-visitor', me); if (state.byHandle[me]) { state.me = me; localStorage.setItem('ff-me', me); } }
  const code = config.analytics?.goatcounter;
  if (!code || !/^[a-z0-9-]+$/.test(code)) return;
  window.goatcounter = { no_onload: true };
  const s = document.createElement('script');
  s.async = true; s.src = 'https://gc.zgo.at/count.js'; s.dataset.goatcounter = `https://${code}.goatcounter.com/count`;
  s.onload = () => {
    const count = () => window.goatcounter.count({ path: '/' + (location.hash.replace(/^#\/?/, '').split('/')[0] || 'feed') });
    const who = localStorage.getItem('ff-visitor');
    if (who) window.goatcounter.count({ path: `/who/${who}`, title: 'visit', event: true });
    count(); window.addEventListener('hashchange', count);
  };
  document.head.append(s);
}
