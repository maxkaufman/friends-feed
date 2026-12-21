# feed.json — format v0.1

Each friend publishes one file, `feed.json`, at a public URL on their own site
(for example `https://max-kaufman.com/feed.json`). The friends feed reads these files.

Rules:

- **Publish only what is already public on your site.** Nothing secret, no exact home location,
  no heart rate unless you show it already.
- Plain JSON, UTF-8. Dates are `YYYY-MM-DD` (local date). Durations are seconds, distances are miles,
  weights are pounds.
- Every field is optional except `version` (`"0.1"`), `person.handle`, `person.name`, `updated` and `moments`.
  Inside each moment, `id`, `date`, `kind` and `title` are required; `interest` is strongly recommended.
- Unknown fields are ignored, so you can add your own.
- Serve it with `Access-Control-Allow-Origin: *` if you can (Cloudflare Pages: a `_headers` file;
  GitHub Pages does this already). The feed's sync job fetches server-side, so this is a nice-to-have.

## Top level

```json
{
  "version": "0.1",
  "person": { ... },
  "updated": "2026-12-20",
  "interests": { "running": { ... }, "lifting": { ... } },
  "taste": { ... },
  "moments": [ ... ]
}
```

## person

| field | type | example |
|---|---|---|
| `handle` | string, `[a-z0-9-]` | `"max"` |
| `name` | string | `"Max Kaufman"` |
| `site` | URL | `"https://max-kaufman.com"` |
| `tagline` | string | `"Runner, lifter, gamer"` |
| `avatar` | URL (square image) | optional |
| `home_city` | string | `"New York"` (city level only) |

## interests

An object keyed by interest id. Known ids (use these when they fit, so matching works):
`running`, `cycling`, `swimming`, `lifting`, `sleep`, `films`, `tv`, `books`, `music`, `gaming`,
`travel`, `food`, `places`, `fitness` (general training: workout streaks). Any other id is fine too; it just won't be compared across people.

Each interest:

```json
"running": {
  "label": "Running",
  "source": "garmin+strava",
  "since": "2023-07-29",
  "stats": { "mile_pr_s": 348, "half_pr_s": 6530, "miles_last_90d": 112.4, "runs_last_90d": 31 },
  "highlights": ["Half marathon 1:48:50 (Oct 20, 2024)"]
}
```

`stats` keys the matcher understands (all optional):

| interest | keys |
|---|---|
| running | `mile_pr_s`, `5k_pr_s`, `10k_pr_s`, `half_pr_s`, `marathon_pr_s`, `miles_last_90d`, `runs_last_90d`, `longest_run_mi` |
| cycling | `miles_last_90d`, `rides_last_90d`, `longest_ride_mi` |
| lifting | `bench_1rm_lb`, `squat_1rm_lb`, `deadlift_1rm_lb`, `pullups_max`, `sessions_last_90d` |
| sleep | `avg_sleep_min_90d`, `avg_bedtime` (`"HH:MM"`, 24h), `avg_score_90d` |
| films / books / tv | `count_this_year`, `count_all_time` |
| gaming | `hours_last_90d`, `games_played` |
| travel | `countries`, `cities`, `us_states` (all-time totals) |

## taste

Lists used to find overlap between people. Lowercase is not required; matching normalises names.

```json
"taste": {
  "films":  [{ "title": "Past Lives", "year": 2023, "rating": 4.5 }],
  "books":  [{ "title": "Project Hail Mary", "author": "Andy Weir", "rating": 5 }],
  "music":  [{ "artist": "Fred again.." }],
  "games":  [{ "title": "Rocket League", "hours": 420 }],
  "places": [{ "city": "Madrid", "country": "Spain", "kind": "lived" },
             { "city": "Tokyo", "country": "Japan", "kind": "visited" }],
  "food":   [{ "name": "Joe's Pizza", "city": "New York", "rank": 1 }],
  "countries": [{ "country": "Japan" }],
  "us_states": [{ "state": "Colorado" }]
}
```

`places[].kind` is `lived` or `visited`. Ratings are 0 to 5 (halves allowed).
The `gaming` interest's titles go in `taste.games`; places you've been go in `taste.places` (a `places` interest is optional, for stats about where you've lived).

## moments

The feed's posts. Newest first is nice but not required. 20 to 200 items is a good size.

```json
{
  "id": "run-pr-mile-2024-06-10",
  "date": "2024-06-10",
  "interest": "running",
  "kind": "pr",
  "title": "New 1 mile PR",
  "detail": "5:48",
  "stats": { "time_s": 348 },
  "source": "garmin",
  "url": "https://max-kaufman.com/#running"
}
```

| field | notes |
|---|---|
| `id` | stable and unique within your feed (used for reactions) |
| `kind` | `pr` (personal record), `milestone` (a round number: 100th run, 1,000 miles), `streak`, `new_place` (use interest `travel`), `activity` (a notable single session), `recap` (a period summary), `log` (finished a film, book, game) |
| `title` | short, past tense, written for friends: "Ran a 5:48 mile" |
| `detail` | optional one line of context |
| `stats` | optional, numbers only (put text in `detail`) |
| `url` | optional deep link back to your own site |

## Validation

`node scripts/validate.mjs path/or/url/to/feed.json` checks a feed against this format.
