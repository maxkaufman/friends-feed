// Hevy workout export: workouts.csv (Profile > Settings > Export & Import Data > Export Workouts).
import { csvHeaders, parseCSVObjects } from './csv.js';
import {
  parseDateLoose, todayYMD, ordinal, fmtInt, num, withinLastDays, weekStart, fromDayNum, fmtDate, KG_TO_LB, plural,
} from './util.js';

export const LIFTS = {
  bench: { name: 'bench', verb: 'Benched', stat: 'bench_1rm_lb', rounds: [135, 185, 225, 275, 315] },
  squat: { name: 'squat', verb: 'Squatted', stat: 'squat_1rm_lb', rounds: [225, 315, 405, 495] },
  deadlift: { name: 'deadlift', verb: 'Deadlifted', stat: 'deadlift_1rm_lb', rounds: [225, 315, 405, 495] },
};
const SESSION_MILESTONES = [50, 100, 250, 500, 1000, 2000];
const STREAK_THRESHOLDS = [8, 12, 26, 52, 104];
const PRS_PER_LIFT = 3;
const MAX_REPS_FOR_E1RM = 12;

/** Map a Hevy exercise title to a main lift id, or null. Barbell/standard variants only. */
export function classifyLift(title) {
  const t = String(title || '').toLowerCase();
  if (/bench press/.test(t) && !/incline|decline|dumbbell|close|machine|smith|floor|guillotine|single/.test(t)) return 'bench';
  if (/squat/.test(t) && !/front|split|bulgarian|goblet|hack|box|pause|overhead|jump|sissy|zercher|smith|machine|dumbbell|pistol|belt|wall|cossack|leg press/.test(t)
    && (/barbell|back squat|high bar|low bar/.test(t) || /^squat$/.test(t.trim()))) return 'squat';
  if (/deadlift/.test(t) && !/romanian|rdl|stiff|single|straight|dumbbell|kettlebell|trap|hex|smith|deficit|rack|block|snatch/.test(t)) return 'deadlift';
  return null;
}
const isPullup = (title) => /\b(pull[- ]?ups?|chin[- ]?ups?)\b/i.test(title || '') && !/assisted|band|negative|lat pulldown/i.test(title || '');

/** Epley estimated 1RM. */
export const epley = (w, reps) => (reps <= 1 ? w : w * (1 + reps / 30));

export default {
  id: 'hevy',
  label: 'Hevy',
  files: ['workouts.csv'],
  help: 'Hevy app > Profile > Settings > Export & Import Data > Export Workouts',

  detect(name, text) {
    const h = csvHeaders(text);
    return h.includes('exercise_title') && h.includes('start_time') && h.includes('set_type') ? 'workouts' : null;
  },

  build(files, opts = {}) {
    const today = todayYMD(opts.today);
    const out = { interests: {}, taste: {}, moments: [], notes: [] };

    const workouts = new Map(); // key -> { date, ms, title }
    const sets = [];
    let badDates = 0;
    for (const f of files) {
      for (const r of parseCSVObjects(f.text).rows) {
        const d = parseDateLoose(r.start_time);
        if (!d) { badDates++; continue; }
        const key = `${r.title}|${r.start_time}`;
        if (!workouts.has(key)) workouts.set(key, { key, date: d.date, ms: d.ms, title: r.title });
        const type = (r.set_type || 'normal').toLowerCase();
        if (type === 'warmup' || type === 'warm up') continue;
        let w = num(r.weight_lbs);
        if (!Number.isFinite(w)) w = num(r.weight_kg) * KG_TO_LB;
        const reps = num(r.reps);
        sets.push({ date: d.date, exercise: r.exercise_title, weight: Number.isFinite(w) ? w : 0, reps: Number.isFinite(reps) ? reps : 0 });
      }
    }
    const sessions = [...workouts.values()].sort((a, b) => a.ms - b.ms || (a.key < b.key ? -1 : 1));
    if (!sessions.length) {
      out.notes.push('Hevy: no workouts found.');
      return out;
    }

    const stats = {};
    const highlights = [];
    for (const lift of Object.values(LIFTS)) {
      // Best set per day for this lift (real sets only, 1-12 reps, some weight).
      const days = new Map();
      for (const s of sets) {
        if (classifyLift(s.exercise) !== lift.name || !(s.weight > 0) || !(s.reps >= 1)) continue;
        const day = days.get(s.date) || { date: s.date, best: null, maxWeight: 0 };
        day.maxWeight = Math.max(day.maxWeight, s.weight);
        if (s.reps <= MAX_REPS_FOR_E1RM) {
          const e1 = epley(s.weight, s.reps);
          if (!day.best || e1 > day.best.e1) day.best = { e1, weight: s.weight, reps: s.reps };
        }
        days.set(s.date, day);
      }
      const ordered = [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
      if (!ordered.length) continue;

      let best = null;
      let heaviest = null;
      const prs = [];
      ordered.forEach((day, idx) => {
        if (day.best) {
          if (best && day.best.e1 > best.e1 + 0.5) prs.push({ ...day.best, date: day.date, prev: best.e1 });
          if (!best || day.best.e1 > best.e1) best = day.best;
        }
        // Round-number milestones: thresholds already met on the first logged day don't count.
        const crossed = lift.rounds.filter((t) => day.maxWeight >= t - 0.5 && (heaviest === null || heaviest < t - 0.5));
        if (idx > 0 && crossed.length) {
          const t = crossed[crossed.length - 1];
          out.moments.push({
            id: `lift-${lift.name}-${t}`,
            date: day.date,
            interest: 'lifting',
            kind: 'milestone',
            title: `${lift.verb} ${t} lb for the first time`,
            detail: `Heaviest ${lift.name} so far: ${Math.round(day.maxWeight)} lb`,
            stats: { weight_lb: t },
            source: 'hevy',
            _group: 'Lifting milestones',
          });
        }
        heaviest = Math.max(heaviest ?? 0, day.maxWeight);
      });

      if (best) {
        stats[lift.stat] = Math.round(best.e1);
        highlights.push(`${lift.name[0].toUpperCase()}${lift.name.slice(1)} ~${Math.round(best.e1)} lb estimated 1RM`);
      }
      for (const pr of prs.slice(-PRS_PER_LIFT)) {
        const w = Math.round(pr.weight);
        out.moments.push({
          id: `lift-pr-${lift.name}-${pr.date}`,
          date: pr.date,
          interest: 'lifting',
          kind: 'pr',
          title: `${lift.verb} ${w} lb × ${pr.reps}, a new best`,
          detail: `Estimated 1RM ${Math.round(pr.e1)} lb, up from ${Math.round(pr.prev)} lb`,
          stats: { weight_lb: w, reps: pr.reps, e1rm_lb: Math.round(pr.e1) },
          source: 'hevy',
          _group: 'Lift PRs',
        });
      }
    }

    const pullups = sets.filter((s) => isPullup(s.exercise) && !(s.weight > 0) && s.reps > 0);
    if (pullups.length) stats.pullups_max = Math.max(...pullups.map((s) => s.reps));
    stats.sessions_last_90d = sessions.filter((s) => withinLastDays(s.date, today, 90)).length;

    out.interests.lifting = {
      label: 'Lifting',
      source: 'hevy',
      since: sessions[0].date,
      stats,
      ...(highlights.length ? { highlights } : {}),
    };

    for (const n of SESSION_MILESTONES) {
      const s = sessions[n - 1];
      if (!s) break;
      out.moments.push({
        id: `lift-count-${n}`,
        date: s.date,
        interest: 'lifting',
        kind: 'milestone',
        title: `Logged a ${ordinal(n)} workout`,
        detail: s.title || undefined,
        stats: { sessions: n },
        source: 'hevy',
        _group: 'Workout milestones',
      });
    }

    // Weekly streaks: consecutive Monday-based weeks with at least one workout.
    const weeks = [...new Set(sessions.map((s) => weekStart(s.date)))].sort((a, b) => a - b);
    const firstDateInWeek = new Map();
    for (const s of sessions) {
      const w = weekStart(s.date);
      if (!firstDateInWeek.has(w)) firstDateInWeek.set(w, s.date);
    }
    const runs = [];
    for (const w of weeks) {
      const run = runs[runs.length - 1];
      if (run && w - run.end === 7) run.end = w;
      else runs.push({ start: w, end: w });
    }
    const thisWeek = weekStart(today);
    const lastDate = sessions[sessions.length - 1].date;
    for (const run of runs) {
      const len = (run.end - run.start) / 7 + 1;
      const startYmd = fromDayNum(run.start);
      const ongoing = thisWeek - run.end <= 7;
      if (ongoing && len >= 4) {
        out.moments.push({
          id: `fitness-streak-current-${startYmd}`,
          date: lastDate,
          interest: 'fitness',
          kind: 'streak',
          title: `Worked out every week for ${len} weeks straight`,
          detail: `Since the week of ${fmtDate(startYmd)}, still going`,
          stats: { weeks: len },
          source: 'hevy',
          _group: 'Streaks',
        });
        continue;
      }
      const t = STREAK_THRESHOLDS.filter((x) => len >= x).pop();
      if (!t) continue;
      out.moments.push({
        id: `fitness-streak-${t}w-${startYmd}`,
        date: firstDateInWeek.get(run.start + (t - 1) * 7),
        interest: 'fitness',
        kind: 'streak',
        title: `Worked out every week for ${t} weeks straight`,
        detail: len > t ? `The streak ran ${len} weeks in all` : undefined,
        stats: { weeks: t },
        source: 'hevy',
        _group: 'Streaks',
      });
    }

    out.notes.push(`Hevy: ${plural(sessions.length, 'workout')}, ${plural(sets.length, 'working set')}${badDates ? `, ${plural(badDates, 'row')} with unreadable dates skipped` : ''}.`);
    return out;
  },
};
