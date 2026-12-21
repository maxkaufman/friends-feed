# Joining the friends feed

The friends feed is a small site that reads one file from each friend, `feed.json`, and turns it into a shared feed: PRs, milestones, streaks, new places, plus "you both love X" cards between friends.

All you need to do is publish that one file at a public URL. Pick the path that fits you.

## Path A: you already have a personal site (built with Claude Code or similar)

Open a Claude Code session in your site's repo and paste this prompt:

```text
I'm joining my friends' "friends feed". It reads one public JSON file from each person's site.

1. Fetch the format spec from <FORMAT_URL> and follow it exactly (version "0.1").
2. Look through this repo for the data my site already shows publicly (workouts, runs,
   lifts, sleep, films, books, games, travel, anything else). Use only data that is already
   public on my site or that I confirm is OK to share.
3. Write a build step or script that generates `feed.json` from that data, so it stays
   up to date whenever the site rebuilds. Include:
   - `person` with a lowercase `handle` (letters, digits, dashes), my name, my site URL,
     a short tagline, and my home city (city level only).
   - `interests` using the known ids from the spec where they fit, with `stats` using the
     stat keys the spec lists (seconds, miles, pounds).
   - `taste` lists (films, books, music, games, places, food) where I have the data.
   - 20 to 200 `moments`: personal records, round-number milestones, streaks, first visits
     to new cities, notable sessions, period recaps, and finished films/books/games.
     Give each a stable unique `id`, a `YYYY-MM-DD` date, and a short past-tense title
     written for friends.
4. Publish it at `/feed.json` on my site and serve it with the header
   `Access-Control-Allow-Origin: *` (on Cloudflare Pages add a `_headers` file; GitHub Pages
   already does this; on Vercel/Netlify use their headers config).
5. Validate it: download `scripts/validate.mjs` from the same friends-feed repo as the spec
   and run `node validate.mjs feed.json`, then again against the live URL after deploying.
   Fix every error.
6. Do not include heart rate, exact addresses or GPS coordinates, or anything private.
   Show me the final file before deploying.
```

When it's live, check `https://your-site.com/feed.json` in a browser.

## Path B: no site yet

You can hand-write a small file. Start from this template (also in [`feed-template.json`](feed-template.json)) and replace everything with your own stuff:

```json
{
  "version": "0.1",
  "person": {
    "handle": "your-name",
    "name": "Your Name",
    "tagline": "Runner, reader, occasional gamer",
    "home_city": "New York"
  },
  "updated": "2026-12-20",
  "interests": {
    "running": {
      "label": "Running",
      "source": "strava",
      "stats": { "5k_pr_s": 1500, "half_pr_s": 7200 },
      "highlights": ["First half marathon in 2026"]
    },
    "books": {
      "label": "Books",
      "source": "goodreads",
      "stats": { "count_this_year": 12 }
    }
  },
  "taste": {
    "books": [{ "title": "Project Hail Mary", "author": "Andy Weir", "rating": 5 }],
    "places": [{ "city": "New York", "country": "United States", "kind": "lived" }]
  },
  "moments": [
    {
      "id": "run-pr-half-2026-10-11",
      "date": "2026-10-11",
      "interest": "running",
      "kind": "pr",
      "title": "Ran a 2:00:00 half marathon",
      "detail": "First one!",
      "stats": { "time_s": 7200 }
    },
    {
      "id": "book-2026-11-02-project-hail-mary",
      "date": "2026-11-02",
      "interest": "books",
      "kind": "log",
      "title": "Finished Project Hail Mary",
      "detail": "5 stars"
    }
  ]
}
```

Tips:

- Times are in seconds (a 25:00 5K is `1500`), distances in miles, weights in pounds.
- Moment `kind` is one of `pr`, `milestone`, `streak`, `new_place`, `activity`, `recap`, `log`.
- Every moment `id` must be unique. Something like `run-pr-5k-2026-06-07` works.
- Use the interest ids from the spec (`running`, `lifting`, `films`, `books`, `gaming`, `travel` and so on) so the feed can match you with friends.

Then host it, either way works:

- **GitHub Gist (easiest):** go to gist.github.com, name the file `feed.json`, paste, and create a public gist. Click **Raw** and copy that URL. (Drop the commit hash from the URL so it always points at the latest version: `https://gist.githubusercontent.com/<you>/<gist-id>/raw/feed.json`.)
- **GitHub Pages:** put `feed.json` in a repo, turn on Pages in the repo settings, and your URL is `https://<you>.github.io/<repo>/feed.json`.

If you have Node installed, check it with `node scripts/validate.mjs <your-url>` from the friends-feed repo.

## Last step

Send your feed URL to Max.

## Privacy

- Only publish what you're comfortable being public. Anyone with the URL can read it.
- Places are city level only. No home address, gym address or GPS routes.
- No heart rate, health readings or anything medical.
- You can edit or delete the file at any time; the feed picks up changes on its next sync.
