// Strava bulk export: activities.csv (Settings > My Account > Download or Delete Your Account > Request archive).
import { csvHeaders, parseCSVObjects } from './csv.js';
import {
  parseDateLoose, todayYMD, ordinal, fmtInt, num, withinLastDays, round1, monthKey, monthName,
  lastDayOfMonth, fmtDuration, KM_TO_MI, plural,
} from './util.js';

const SPORTS = {
  running: {
    label: 'Running', noun: 'run', plural: 'runs', verb: 'Ran', prefix: 'run',
    types: ['run', 'trail run', 'virtual run', 'treadmill run'],
    counts: [50, 100, 250, 500, 1000], miles: [100, 250, 500, 1000, 2500, 5000],
    longestMin: 3, statCount: 'runs_last_90d', statLongest: 'longest_run_mi',
  },
  cycling: {
    label: 'Cycling', noun: 'ride', plural: 'rides', verb: 'Rode', prefix: 'ride',
    types: ['ride', 'virtual ride', 'gravel ride', 'mountain bike ride', 'e-bike ride', 'e-mountain bike ride', 'velomobile', 'handcycle'],
    counts: [50, 100, 250, 500, 1000], miles: [500, 1000, 2500, 5000, 10000],
    longestMin: 10, statCount: 'rides_last_90d', statLongest: 'longest_ride_mi',
  },
  swimming: {
    label: 'Swimming', noun: 'swim', plural: 'swims', verb: 'Swam', prefix: 'swim',
    types: ['swim', 'open water swim'],
    counts: [10, 50, 100, 250, 500], miles: [50, 100, 250],
    longestMin: Infinity, statCount: 'swims_last_90d', statLongest: 'longest_swim_mi',
  },
};
const KEEP_LONGEST = 3;
const KEEP_MONTH_BESTS = 3;

/** Distance in km, guarding against exports where the first Distance column is in metres. */
export function stravaKm(row, sport) {
  const d1 = num(row.Distance);
  const d2 = num(row['Distance (2)']); // metres in Strava exports
  if (Number.isFinite(d1) && Number.isFinite(d2) && d2 > 0 && Math.abs(d1 - d2) / d2 < 0.02) return d1 / 1000;
  if (Number.isFinite(d1)) return sport === 'swimming' && d1 > 30 ? d1 / 1000 : d1;
  if (Number.isFinite(d2)) return d2 / 1000;
  return NaN;
}

export default {
  id: 'strava',
  label: 'Strava',
  files: ['activities.csv'],
  help: 'strava.com > Settings > My Account > Download or Delete Your Account > Request your archive',

  detect(name, text) {
    const h = csvHeaders(text);
    return h.includes('Activity ID') && h.includes('Activity Date') && h.includes('Activity Type') ? 'activities' : null;
  },

  build(files, opts = {}) {
    const today = todayYMD(opts.today);
    const out = { interests: {}, taste: {}, moments: [], notes: [] };

    const seen = new Set();
    const acts = [];
    for (const f of files) {
      for (const r of parseCSVObjects(f.text).rows) {
        if (seen.has(r['Activity ID'])) continue;
        seen.add(r['Activity ID']);
        const type = (r['Activity Type'] || '').trim().toLowerCase();
        const sport = Object.keys(SPORTS).find((k) => SPORTS[k].types.includes(type));
        if (!sport) continue;
        const d = parseDateLoose(r['Activity Date']);
        if (!d) continue;
        // Strava's Activity Date is UTC; show the local date.
        const local = new Date(d.ms);
        const date = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
        const km = stravaKm(r, sport);
        if (!(km > 0)) continue;
        const moving = num(r['Moving Time']);
        const elapsed = num(r['Elapsed Time']);
        acts.push({ id: r['Activity ID'], sport, date, ms: d.ms, km, mi: km * KM_TO_MI,
          time: moving > 0 ? moving : elapsed > 0 ? elapsed : NaN, timeKind: moving > 0 ? 'moving time' : 'elapsed time' });
      }
    }
    acts.sort((a, b) => a.ms - b.ms);
    if (!acts.length) {
      out.notes.push('Strava: no runs, rides or swims with a distance found.');
      return out;
    }

    const thisMonth = monthKey(today);
    for (const [sportId, sp] of Object.entries(SPORTS)) {
      const list = acts.filter((a) => a.sport === sportId);
      if (!list.length) continue;
      const recent = list.filter((a) => withinLastDays(a.date, today, 90));
      const longest = list.reduce((m, a) => (a.mi > m.mi ? a : m), list[0]);
      const stats = {
        miles_last_90d: round1(recent.reduce((s, a) => s + a.mi, 0)),
        [sp.statCount]: recent.length,
        [sp.statLongest]: round1(longest.mi),
      };
      const total = list.reduce((s, a) => s + a.mi, 0);
      out.interests[sportId] = {
        label: sp.label,
        source: 'strava',
        since: list[0].date,
        stats,
        highlights: [
          `Longest ${sp.noun}: ${round1(longest.mi)} mi`,
          `${plural(list.length, sp.noun, sp.plural)}, ${plural(total, 'mile')} on Strava`,
        ],
      };

      // Count and distance milestones.
      let cum = 0;
      const milesHit = new Set();
      list.forEach((a, i) => {
        const n = i + 1;
        if (sp.counts.includes(n)) {
          out.moments.push({
            id: `${sp.prefix}-count-${n}`, date: a.date, interest: sportId, kind: 'milestone',
            title: `Logged a ${ordinal(n)} ${sp.noun}`, detail: `${round1(a.mi)} mi that day`,
            stats: { [sp.plural]: n }, source: 'strava', _group: `${sp.label} milestones`,
          });
        }
        cum += a.mi;
        for (const t of sp.miles) {
          if (cum >= t && !milesHit.has(t)) {
            milesHit.add(t);
            out.moments.push({
              id: `${sp.prefix}-miles-${t}`, date: a.date, interest: sportId, kind: 'milestone',
              title: `Passed ${fmtInt(t)} miles ${sportId === 'running' ? 'run' : sportId === 'cycling' ? 'ridden' : 'swum'}`,
              detail: `Since ${list[0].date.slice(0, 4)} on Strava`,
              stats: { total_mi: t }, source: 'strava', _group: `${sp.label} milestones`,
            });
          }
        }
      });

      // Longest-yet progression (latest few only).
      let best = 0;
      const longestYet = [];
      list.forEach((a, i) => {
        if (a.mi > best + 0.05) {
          if (i > 0 && a.mi >= sp.longestMin) longestYet.push(a);
          best = a.mi;
        }
      });
      for (const a of longestYet.slice(-KEEP_LONGEST)) {
        out.moments.push({
          id: `${sp.prefix}-longest-${a.date}`, date: a.date, interest: sportId, kind: 'activity',
          title: `${sp.verb} ${round1(a.mi)} miles, a longest ${sp.noun} yet`,
          detail: Number.isFinite(a.time) ? `${fmtDuration(a.time)} ${a.timeKind}` : undefined,
          stats: { distance_mi: round1(a.mi), ...(Number.isFinite(a.time) ? { time_s: Math.round(a.time) } : {}) },
          source: 'strava', _group: 'Longest efforts',
        });
      }

      // Best-month recaps (completed months that beat every earlier month; latest few only).
      if (sportId !== 'swimming') {
        const months = new Map();
        for (const a of list) {
          const k = monthKey(a.date);
          const m = months.get(k) || { mi: 0, n: 0 };
          m.mi += a.mi; m.n += 1;
          months.set(k, m);
        }
        let bestMonth = 0;
        let seenMonths = 0;
        const bests = [];
        for (const [k, m] of [...months.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
          if (k >= thisMonth) break;
          if (seenMonths >= 2 && m.mi > bestMonth) bests.push([k, m]);
          bestMonth = Math.max(bestMonth, m.mi);
          seenMonths++;
        }
        for (const [k, m] of bests.slice(-KEEP_MONTH_BESTS)) {
          out.moments.push({
            id: `${sp.prefix}-month-best-${k}`, date: lastDayOfMonth(k), interest: sportId, kind: 'recap',
            title: `${sp.verb} ${plural(m.mi, 'mile')} in ${monthName(k)}, a best month yet`,
            detail: `${m.n} ${m.n === 1 ? sp.noun : sp.plural} in ${monthName(k)} ${k.slice(0, 4)}`,
            stats: { distance_mi: round1(m.mi), [sp.plural]: m.n }, source: 'strava', _group: 'Best months',
          });
        }
      }

      // Fastest 5K-ish run: a whole activity of 4.9-5.3 km. Not a real 5K PR, labelled as such.
      if (sportId === 'running') {
        const fives = list.filter((a) => a.km >= 4.9 && a.km <= 5.3 && Number.isFinite(a.time));
        if (fives.length) {
          const f = fives.reduce((m, a) => (a.time < m.time ? a : m), fives[0]);
          out.moments.push({
            id: `run-fastest-5k-ish-${f.date}`, date: f.date, interest: 'running', kind: 'activity',
            title: `Ran a 5K-ish in ${fmtDuration(f.time)}, fastest yet`,
            detail: `Whole run of ${f.km.toFixed(2)} km (${f.timeKind}), not a timed 5K`,
            stats: { time_s: Math.round(f.time), distance_mi: round1(f.mi) }, source: 'strava', _group: 'Longest efforts',
          });
        }
      }
    }

    const counts = Object.keys(SPORTS).map((k) => [k, acts.filter((a) => a.sport === k).length]).filter(([, n]) => n);
    out.notes.push(`Strava: ${counts.map(([k, n]) => plural(n, SPORTS[k].noun, SPORTS[k].plural)).join(', ')}.`);
    return out;
  },
};
