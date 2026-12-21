// Run: node --test "tests/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, parseCSVObjects } from '../importers/csv.js';
import { parseDateLoose, slug, addDays } from '../importers/util.js';
import letterboxd from '../importers/letterboxd.js';
import goodreads, { cleanBookTitle } from '../importers/goodreads.js';
import hevy, { classifyLift, epley } from '../importers/hevy.js';
import strava from '../importers/strava.js';
import spotify from '../importers/spotify.js';
import { runImporters, buildFeed, defaultSelection, classifyFiles, DEFAULT_ON_LIMIT } from '../importers/index.js';
import { validateFeed as browserValidate } from '../importers/feedcheck.js';
import { validateFeed } from '../scripts/validate.mjs';

const TODAY = '2026-12-20';
const run = (im, name, text) => im.build([{ name, text, kind: im.detect(name, text) }], { today: TODAY });
const ids = (r) => r.moments.map((m) => m.id);
const byId = (r, id) => r.moments.find((m) => m.id === id);
// Strava and Spotify times are UTC; importers convert them to the local date, so expectations do too.
const localDate = (ymd, utcTime = '12:00:00') => parseDateLoose(`${ymd}T${utcTime}Z`).date;

// ---------------- fixtures ----------------
export const LETTERBOXD_DIARY = `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date
2026-03-02,Past Lives,2023,https://boxd.it/aaa1,5,,,2026-03-01
2026-05-10,"Crouching Tiger, Hidden Dragon",2000,https://boxd.it/aaa2,4.5,Yes,"wuxia, favourites",2026-05-09
2025-07-04,"The ""Burbs""",1989,https://boxd.it/aaa3,3,,"note with
a newline",2025-07-04
2025-12-31,Perfect Days,2023,https://boxd.it/aaa4,5,Yes,,2025-12-30
`;
const LETTERBOXD_RATINGS = `Date,Name,Year,Letterboxd URI,Rating
2026-03-02,Past Lives,2023,https://boxd.it/f1,5
2026-05-10,"Crouching Tiger, Hidden Dragon",2000,https://boxd.it/f2,4.5
2024-01-01,Old Favourite,1999,https://boxd.it/f5,4
2024-01-01,Meh Film,2010,https://boxd.it/f6,2.5
`;
const LETTERBOXD_WATCHED = `Date,Name,Year,Letterboxd URI
2024-01-01,Old Favourite,1999,https://boxd.it/f5
2024-01-01,Meh Film,2010,https://boxd.it/f6
2026-03-02,Past Lives,2023,https://boxd.it/f1
`;

export const GOODREADS = `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies
1001,"Leviathan Wakes (The Expanse, #1)",James S.A. Corey,"Corey, James S.A.",,"=""0316129089""","=""9780316129084""",5,4.27,Orbit,Paperback,561,2011,2011,2026/02/14,2026/01/02,,,read,"Loved it, ""truly""
loved it",,,1,0
1002,Project Hail Mary,Andy Weir,"Weir, Andy",,,,4,4.5,Ballantine,Hardcover,476,2021,2021,2025/08/01,2025/07/01,,,read,,,,1,0
1003,Some Meh Book,A. Writer,"Writer, A.",,,,2,3.1,X,Paperback,200,2019,2019,2025/03/03,2025/03/01,,,read,,,,1,0
1004,Want To Read,B. Writer,"Writer, B.",,,,0,4.0,X,Paperback,200,2019,2019,,2025/03/01,to-read,,to-read,,,,0,0
1005,Old Undated Read,C. Writer,"Writer, C.",,,,3,3.5,X,Paperback,200,2005,2005,,2015/01/01,,,read,,,,1,0
`;

// Hevy: header with weight_lbs; start_time in "20 Dec 2026, 18:30" format.
const HEVY_HEADER = 'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps,distance_miles,duration_seconds,rpe';
function hevyRow(date, exercise, setIndex, type, w, reps, title = 'Push') {
  const [y, m, d] = date.split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  const st = `"${d} ${mon} ${y}, 18:30"`;
  const et = `"${d} ${mon} ${y}, 19:30"`;
  return `${title},${st},${et},"Felt good, ""strong""",${exercise},,,${setIndex},${type},${w},${reps},,,`;
}

// Strava: duplicate Distance / Elapsed Time columns, first Distance in km, second in metres.
const STRAVA_HEADER = 'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Relative Effort,Commute,Elapsed Time,Moving Time,Distance,Max Speed';
function stravaRow(id, date, type, km, movingS, name = 'Morning Run') {
  const [y, m, d] = date.split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${id},"${mon} ${d}, ${y}, 12:00:00 PM","${name.replace(/"/g, '""')}",${type},"Easy, with friends",${movingS + 60},${km.toFixed(2)},170,40,false,${movingS + 60}.0,${movingS}.0,${(km * 1000).toFixed(1)},4.2`;
}

// ---------------- CSV + dates ----------------
test('parseCSV handles quoted commas, newlines, escaped quotes, CRLF and BOM', () => {
  const rows = parseCSV('\uFEFFa,b,c\r\n"x, y","line1\nline2","say ""hi"""\r\n,,\r\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'line1\nline2', 'say "hi"'], ['', '', '']]);
  const { headers } = parseCSVObjects('Distance,Distance,X\n1,2,3\n');
  assert.deepEqual(headers, ['Distance', 'Distance (2)', 'X']);
});

test('parseDateLoose reads the export date formats', () => {
  assert.equal(parseDateLoose('20 Dec 2026, 18:30').date, '2026-12-20');
  assert.equal(parseDateLoose('5 Sept 2026 07:05').date, '2026-09-05');
  assert.equal(parseDateLoose('Dec 20, 2026, 6:30:00 PM').date, '2026-12-20');
  assert.equal(parseDateLoose('2026/02/14').date, '2026-02-14');
  assert.equal(parseDateLoose('2026-12-20 18:30:00').date, '2026-12-20');
  assert.equal(parseDateLoose('25/12/2026').date, '2026-12-25');
  assert.ok(parseDateLoose('2026-12-20T12:00:00Z'));
  assert.ok(parseDateLoose('Dec 20, 2026, 6:30:00 PM').ms > parseDateLoose('Dec 20, 2026, 6:30:00 AM').ms);
  assert.equal(parseDateLoose('2026-02-30'), null);
  assert.equal(parseDateLoose('not a date'), null);
  assert.equal(slug('Crouching Tiger, Hidden Dragon!'), 'crouching-tiger-hidden-dragon');
  assert.equal(slug('Amélie'), 'amelie');
});

// ---------------- Letterboxd ----------------
test('letterboxd: detects the three files', () => {
  assert.equal(letterboxd.detect('diary.csv', LETTERBOXD_DIARY), 'diary');
  assert.equal(letterboxd.detect('ratings.csv', LETTERBOXD_RATINGS), 'ratings');
  assert.equal(letterboxd.detect('watched.csv', LETTERBOXD_WATCHED), 'watched');
  assert.equal(letterboxd.detect('x.csv', GOODREADS), null);
});

test('letterboxd: interest, taste, 5-star logs and recaps', () => {
  const files = [
    { name: 'diary.csv', text: LETTERBOXD_DIARY, kind: 'diary' },
    { name: 'ratings.csv', text: LETTERBOXD_RATINGS, kind: 'ratings' },
    { name: 'watched.csv', text: LETTERBOXD_WATCHED, kind: 'watched' },
  ];
  const r = letterboxd.build(files, { today: TODAY });
  assert.deepEqual(r.interests.films.stats, { count_this_year: 2, count_all_time: 6 });
  assert.equal(r.interests.films.since, '2025-07-04');
  assert.deepEqual(r.taste.films.map((f) => f.title), ['Past Lives', 'Perfect Days', 'Crouching Tiger, Hidden Dragon', 'Old Favourite']);
  assert.ok(r.taste.films.every((f) => f.rating >= 4));
  const five = r.moments.filter((m) => m.kind === 'log');
  assert.deepEqual(five.map((m) => m.id).sort(), ['film-5star-2025-12-30-perfect-days', 'film-5star-2026-03-01-past-lives']);
  assert.equal(byId(r, 'film-5star-2025-12-30-perfect-days').detail, '2023, 5 stars, rewatch');
  assert.equal(byId(r, 'film-recap-2025').title, 'Watched 2 films in 2025');
  assert.equal(byId(r, 'film-recap-2026').title, 'Watched 2 films so far in 2026');
  assert.equal(byId(r, 'film-recap-2026').date, TODAY);
  // Tags and notes never leak.
  assert.ok(!JSON.stringify(r).includes('wuxia'));
});

test('letterboxd: milestones at the 100th and 250th logged film', () => {
  let csv = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n';
  for (let i = 0; i < 260; i++) csv += `x,Film ${i},2000,https://boxd.it/z${i},3,,,${addDays('2024-01-01', i)}\n`;
  const r = run(letterboxd, 'diary.csv', csv);
  assert.equal(byId(r, 'film-count-100').date, addDays('2024-01-01', 99));
  assert.equal(byId(r, 'film-count-100').title, 'Logged a 100th film on Letterboxd');
  assert.equal(byId(r, 'film-count-250').date, addDays('2024-01-01', 249));
  assert.equal(byId(r, 'film-count-500'), undefined);
});

// ---------------- Goodreads ----------------
test('goodreads: read shelf only, taste, 5-star logs, recaps', () => {
  assert.equal(goodreads.detect('goodreads_library_export.csv', GOODREADS), 'library');
  const r = run(goodreads, 'goodreads_library_export.csv', GOODREADS);
  assert.deepEqual(r.interests.books.stats, { count_this_year: 1, count_all_time: 4 });
  assert.deepEqual(r.taste.books, [
    { title: 'Leviathan Wakes', author: 'James S.A. Corey', rating: 5 },
    { title: 'Project Hail Mary', author: 'Andy Weir', rating: 4 },
  ]);
  const log = byId(r, 'book-5star-2026-02-14-leviathan-wakes');
  assert.equal(log.title, 'Finished Leviathan Wakes');
  assert.equal(log.url, 'https://www.goodreads.com/book/show/1001');
  assert.equal(byId(r, 'book-recap-2025').title, 'Read 2 books in 2025');
  assert.ok(!JSON.stringify(r).includes('truly'), 'review text must not leak');
  assert.equal(cleanBookTitle('Dune (Dune, #1)'), 'Dune');
  assert.equal(cleanBookTitle('Foo (A Novel)'), 'Foo (A Novel)');
});

test('goodreads: 50th and 100th book milestones', () => {
  let csv = 'Book Id,Title,Author,My Rating,Date Read,Exclusive Shelf\n';
  for (let i = 0; i < 120; i++) csv += `${i},Book ${i},Someone,3,${addDays('2020-01-01', i * 7).replace(/-/g, '/')},read\n`;
  const r = run(goodreads, 'goodreads_library_export.csv', csv);
  assert.equal(byId(r, 'book-count-50').date, addDays('2020-01-01', 49 * 7));
  assert.equal(byId(r, 'book-count-100').title, 'Finished a 100th book');
  assert.equal(byId(r, 'book-count-250'), undefined);
});

// ---------------- Hevy ----------------
test('hevy: lift classification and Epley', () => {
  assert.equal(classifyLift('Bench Press (Barbell)'), 'bench');
  assert.equal(classifyLift('Incline Bench Press (Barbell)'), null);
  assert.equal(classifyLift('Squat (Barbell)'), 'squat');
  assert.equal(classifyLift('Front Squat'), null);
  assert.equal(classifyLift('Deadlift (Barbell)'), 'deadlift');
  assert.equal(classifyLift('Sumo Deadlift'), 'deadlift');
  assert.equal(classifyLift('Romanian Deadlift (Barbell)'), null);
  assert.equal(epley(200, 1), 200);
  assert.equal(Math.round(epley(200, 5)), 233);
});

test('hevy: e1RM stats skip warmups, PRs capped, round-number milestones, sessions', () => {
  const rows = [HEVY_HEADER];
  // 10 weekly bench sessions; weight climbs 5 lb a week from 185 x5. Warmup at 400 must be ignored.
  for (let i = 0; i < 10; i++) {
    const date = addDays('2026-09-07', i * 7); // Mondays
    rows.push(hevyRow(date, 'Bench Press (Barbell)', 0, 'warmup', 400, 1));
    rows.push(hevyRow(date, 'Bench Press (Barbell)', 1, 'normal', 185 + 5 * i, 5));
    rows.push(hevyRow(date, 'Pull Up', 2, 'normal', '', 8 + (i % 3)));
  }
  // An old squat session (outside 90 days) and a recent heavier one crossing 315.
  rows.push(hevyRow('2026-01-10', 'Squat (Barbell)', 0, 'normal', 275, 3, 'Legs'));
  rows.push(hevyRow('2026-11-30', 'Squat (Barbell)', 0, 'normal', 320, 1, 'Legs'));
  const text = rows.join('\n');
  assert.equal(hevy.detect('workouts.csv', text), 'workouts');
  const r = run(hevy, 'workouts.csv', text);
  const s = r.interests.lifting.stats;
  assert.equal(s.bench_1rm_lb, Math.round(epley(230, 5))); // 268
  assert.equal(s.squat_1rm_lb, 320);
  assert.equal(s.pullups_max, 10);
  assert.equal(s.sessions_last_90d, 8); // bench Sep 28..Nov 9 (7) + squat Nov 30; Sep 21 is 90 days back, outside
  assert.equal(r.interests.lifting.since, '2026-01-10');
  const benchPrs = r.moments.filter((m) => m.id.startsWith('lift-pr-bench-'));
  assert.equal(benchPrs.length, 3, 'only the latest 3 PRs per lift');
  assert.ok(benchPrs.some((m) => m.id === 'lift-pr-bench-2026-11-09'));
  assert.equal(byId(r, 'lift-pr-bench-2026-11-09').title, 'Benched 230 lb × 5, a new best');
  assert.ok(byId(r, 'lift-pr-squat-2026-11-30'));
  // 185 was met on day one (no milestone); 225 crossed on week 9.
  assert.equal(byId(r, 'lift-bench-185'), undefined);
  assert.equal(byId(r, 'lift-bench-225').date, addDays('2026-09-07', 8 * 7));
  assert.equal(byId(r, 'lift-squat-315').title, 'Squatted 315 lb for the first time');
  // Weekly streak: 10 consecutive weeks Sep 7..Nov 9, then a gap, so it is a finished 8-week threshold.
  const streaks = r.moments.filter((m) => m.kind === 'streak');
  assert.deepEqual(streaks.map((m) => m.id), ['fitness-streak-8w-2026-09-07']);
  assert.equal(streaks[0].date, '2026-10-26');
  assert.equal(streaks[0].detail, 'The streak ran 10 weeks in all');
  assert.ok(!JSON.stringify(r).includes('strong'), 'workout descriptions must not leak');
});

test('hevy: kg weights and session milestones', () => {
  const rows = ['title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe'];
  for (let i = 0; i < 101; i++) {
    const date = addDays('2025-01-01', i * 3);
    rows.push(`Full body,${date} 07:00:00,${date} 08:00:00,,Deadlift (Barbell),,,0,normal,${i < 100 ? 140 : 145},3,,,8`);
  }
  const r = run(hevy, 'workouts.csv', rows.join('\n'));
  assert.equal(byId(r, 'lift-count-100').date, addDays('2025-01-01', 99 * 3));
  assert.equal(byId(r, 'lift-count-50').title, 'Logged a 50th workout');
  assert.equal(r.interests.lifting.stats.deadlift_1rm_lb, Math.round(epley(145 * 2.20462, 3)));
  assert.equal(byId(r, 'lift-deadlift-315').date, addDays('2025-01-01', 100 * 3)); // 145 kg = 319.7 lb
});

// ---------------- Strava ----------------
test('strava: stats, milestones, longest, best month, 5K-ish', () => {
  const rows = [STRAVA_HEADER];
  let id = 1;
  // 110 runs every 3 days from 2026-01-01, 8 km each, except a few specials.
  for (let i = 0; i < 110; i++) {
    const date = addDays('2026-01-01', i * 3);
    let km = 8;
    if (i === 40) km = 16;
    if (i === 90) km = 21.1;
    if (i === 100) km = 5.02;
    rows.push(stravaRow(id++, date, 'Run', km, Math.round(km * 330), 'Run past "my house", NYC'));
  }
  rows.push(stravaRow(id++, '2026-12-01', 'Ride', 64.5, 9000, 'Hill loop'));
  rows.push(stravaRow(id++, '2026-12-05', 'Walk', 3, 2000));
  const text = rows.join('\n');
  assert.equal(strava.detect('activities.csv', text), 'activities');
  const r = run(strava, 'activities.csv', text);
  const s = r.interests.running.stats;
  assert.equal(s.longest_run_mi, 13.1);
  assert.equal(s.runs_last_90d, 22); // runs every 3 days, last one Nov 24; window starts Sep 22
  assert.equal(r.interests.cycling.stats.rides_last_90d, 1);
  assert.equal(r.interests.cycling.stats.longest_ride_mi, 40.1);
  assert.equal(byId(r, 'run-count-100').title, 'Logged a 100th run');
  assert.ok(byId(r, 'run-miles-500'));
  assert.equal(byId(r, 'run-miles-1000'), undefined);
  assert.equal(byId(r, `run-longest-${localDate(addDays('2026-01-01', 270))}`).title, 'Ran 13.1 miles, a longest run yet');
  const fast = r.moments.find((m) => m.id.startsWith('run-fastest-5k-ish-'));
  assert.match(fast.title, /5K-ish/);
  assert.match(fast.detail, /not a timed 5K/);
  assert.equal(r.interests.running.stats['5k_pr_s'], undefined, 'no invented 5K PR');
  assert.ok(r.moments.some((m) => m.id.startsWith('run-month-best-')));
  assert.ok(!JSON.stringify(r).includes('my house'), 'activity names must not leak');
  assert.ok(!r.interests.walking);
});

test('strava: metres in the first Distance column are detected', () => {
  const header = 'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Moving Time,Distance';
  const text = `${header}\n1,"Nov 1, 2026, 12:00:00 PM",Swim,Swim,1800,1500,1700,1500.0\n`;
  const r = run(strava, 'activities.csv', text);
  assert.equal(r.interests.swimming.stats.miles_last_90d, 0.9);
});

// ---------------- Spotify ----------------
const SPOTIFY_EXT = JSON.stringify([
  { ts: '2025-06-01T12:00:00Z', ms_played: 3600000 * 300, master_metadata_track_name: 'Delilah', master_metadata_album_artist_name: 'Fred again..' },
  { ts: '2025-06-02T12:00:00Z', ms_played: 3600000 * 100, master_metadata_track_name: 'A', master_metadata_album_artist_name: 'Caribou' },
  { ts: '2025-06-03T12:00:00Z', ms_played: 1000, master_metadata_track_name: null, master_metadata_album_artist_name: null, episode_name: 'Podcast' },
  { ts: '2026-11-01T12:00:00Z', ms_played: 3600000 * 700, master_metadata_track_name: 'B', master_metadata_album_artist_name: 'Caribou' },
]);
const SPOTIFY_BASIC = JSON.stringify([
  { endTime: '2026-11-01 12:00', artistName: 'Fred again..', trackName: 'Delilah', msPlayed: 7200000 },
  { endTime: '2026-11-02 12:00', artistName: 'Bonobo', trackName: 'Kerala', msPlayed: 3600000 },
]);

test('spotify: extended history hours, taste, recaps, milestones', () => {
  assert.equal(spotify.detect('Streaming_History_Audio_2025.json', SPOTIFY_EXT), 'extended');
  assert.equal(spotify.detect('StreamingHistory_music_0.json', SPOTIFY_BASIC), 'basic');
  assert.equal(spotify.detect('Streaming_History_Video_2025.json', SPOTIFY_EXT), null);
  const r = spotify.build([
    { name: 'Streaming_History_Audio_2025.json', text: SPOTIFY_EXT, kind: 'extended' },
    { name: 'StreamingHistory_music_0.json', text: SPOTIFY_BASIC, kind: 'basic' },
  ], { today: TODAY });
  assert.equal(r.interests.music.stats.hours_all_time, 1100);
  assert.equal(r.interests.music.stats.hours_last_90d, 700);
  assert.deepEqual(r.taste.music, [{ artist: 'Caribou', hours: 800 }, { artist: 'Fred again..', hours: 300 }]);
  assert.equal(byId(r, 'music-top-artist-2025').title, 'Listened to Fred again.. most in 2025');
  assert.equal(byId(r, 'music-top-artist-2026').title, 'Listened to Caribou most so far in 2026');
  assert.equal(byId(r, 'music-hours-1000').date, localDate('2026-11-01'));
  assert.ok(byId(r, 'music-hours-500'));
  assert.ok(r.notes.some((n) => /ignored the basic/.test(n)));
});

test('spotify: basic history only, no lifetime milestones', () => {
  const r = run(spotify, 'StreamingHistory_music_0.json', SPOTIFY_BASIC);
  assert.equal(r.interests.music.stats.hours_all_time, 3);
  assert.equal(r.taste.music[0].artist, 'Fred again..');
  assert.ok(!r.moments.some((m) => m.kind === 'milestone'));
});

// ---------------- registry + whole feed ----------------
export function allFixtureFiles() {
  return [
    { name: 'diary.csv', text: LETTERBOXD_DIARY },
    { name: 'ratings.csv', text: LETTERBOXD_RATINGS },
    { name: 'goodreads_library_export.csv', text: GOODREADS },
    { name: 'workouts.csv', text: [HEVY_HEADER, ...Array.from({ length: 6 }, (_, i) => hevyRow(addDays('2026-11-02', i * 7), 'Bench Press (Barbell)', 0, 'normal', 135 + 20 * i, 3))].join('\n') },
    { name: 'activities.csv', text: [STRAVA_HEADER, ...Array.from({ length: 12 }, (_, i) => stravaRow(i + 1, addDays('2026-08-01', i * 10), 'Run', 6 + i, 2000 + i * 300))].join('\n') },
    { name: 'Streaming_History_Audio_2025.json', text: SPOTIFY_EXT },
    { name: 'notes.txt', text: 'hello' },
    { name: 'random.csv', text: 'a,b\n1,2\n' },
  ];
}

test('registry: unknown files are reported, ids unique and stable', () => {
  const files = allFixtureFiles();
  const { unknown } = classifyFiles(files);
  assert.deepEqual(unknown.map((u) => u.name), ['notes.txt', 'random.csv']);
  const a = runImporters(files, { today: TODAY });
  const b = runImporters(files, { today: TODAY });
  assert.deepEqual(ids(a), ids(b), 'ids are deterministic');
  assert.equal(new Set(ids(a)).size, a.moments.length, 'ids are unique');
  assert.deepEqual(a.sources, ['letterboxd', 'goodreads', 'hevy', 'strava', 'spotify']);
});

test('feed built from all fixtures passes both validators', () => {
  const result = runImporters(allFixtureFiles(), { today: TODAY });
  const feed = buildFeed({ person: { name: 'Test Friend', handle: 'test-friend', tagline: 'Fixtures', home_city: 'Chicago' }, result, today: TODAY });
  const node = validateFeed(feed);
  assert.deepEqual(node.errors, []);
  assert.deepEqual(browserValidate(feed, { today: TODAY }), node, 'browser copy agrees with scripts/validate.mjs');
  assert.ok(feed.moments.length > 10);
  for (const m of feed.moments) assert.ok(!Object.keys(m).some((k) => k.startsWith('_')), 'private keys stripped');
  assert.deepEqual(Object.keys(feed.interests).sort(), ['books', 'films', 'lifting', 'music', 'running']);
});

test('selection: sensitive interests off by default, default-on cap, exclusions respected', () => {
  const result = runImporters(allFixtureFiles(), { today: TODAY });
  result.interests.sleep = { label: 'Sleep', stats: { avg_sleep_min_90d: 420 } };
  result.moments.push({ id: 'sleep-x', date: '2026-12-01', interest: 'sleep', kind: 'pr', title: 'Slept 10 hours', _source: 'Test' });
  const sel = defaultSelection(result);
  assert.ok(!sel.interests.has('sleep'));
  assert.ok(!sel.moments.has('sleep-x'));
  sel.interests.delete('films');
  sel.taste.delete('books');
  const firstId = result.moments[0].id;
  sel.moments.delete(firstId);
  const feed = buildFeed({ person: { name: 'T', handle: 't' }, result, selection: sel, today: TODAY });
  assert.ok(!feed.interests.films && !feed.interests.sleep);
  assert.ok(!feed.taste.books && feed.taste.films);
  assert.ok(!feed.moments.some((m) => m.id === firstId || m.id === 'sleep-x'));

  const many = { interests: {}, taste: {}, moments: Array.from({ length: 300 }, (_, i) => ({ id: `m-${i}`, date: addDays('2020-01-01', i), interest: 'films', kind: 'log', title: 'x' })) };
  assert.equal(defaultSelection(many).moments.size, DEFAULT_ON_LIMIT);
  assert.ok(defaultSelection(many).moments.has('m-299'), 'newest kept');
});

test('validator catches a bad handle', () => {
  const result = runImporters(allFixtureFiles(), { today: TODAY });
  const feed = buildFeed({ person: { name: 'X', handle: 'Bad Handle' }, result, today: TODAY });
  assert.ok(browserValidate(feed, { today: TODAY }).errors.some((e) => e.startsWith('person.handle')));
});
