# friends feed (prototype)

Live: https://maxkaufman.github.io/friends-feed/

Phase 1 of a social app where your profile builds itself from your interests and data.
Each friend publishes one `feed.json` on their own site; this page combines them into:

- **Feed**: everyone's moments (PRs, milestones, streaks, new places), newest first, filterable.
- **People**: a profile per friend, built from their feed.
- **Matches**: what any two friends have in common across interests, with a score and reasons.
- **Recap**: the week (or last 30 days) at a glance.

The question this prototype answers: **do friends open it without being reminded?**

## How it works

```
friends.json ──> scripts/sync.mjs ──> feeds/<handle>.json + feeds/index.json ──> index.html + app.js
   (who)          (hourly GitHub Action)        (cached copies)                     (static page)
```

- `friends.json`: the list of friends. `url` entries are fetched; `file` entries are local (demo data).
- `scripts/sync.mjs`: fetches every feed server-side (no CORS trouble), validates it, keeps the last good
  copy if a site is down, and writes `feeds/index.json`.
- `match.js`: the matching logic, a pure function (30% shared interests, 30% how close your numbers are,
  40% shared taste).
- `scripts/add-friend.mjs`: `node scripts/add-friend.mjs <feed-url>` validates a feed, adds it to `friends.json` and syncs.
- `builder.html` + `importers/`: a page where friends without a site build their feed.json from Letterboxd, Goodreads, Hevy, Strava or Spotify exports, entirely in the browser. `importers/feedcheck.js` mirrors `scripts/validate.mjs` for the browser (a test keeps them in sync).
- `docs/FEED_FORMAT.md`: the feed.json format. `docs/ONBOARDING.md`: how a friend joins.

## Run locally

```bash
node scripts/sync.mjs
```

```bash
python3 -m http.server 8010
```

Then open http://localhost:8010.

## Add a friend

1. They publish a `feed.json` (see `docs/ONBOARDING.md`).
2. Check it: `node scripts/validate.mjs https://their-site.com/feed.json`
3. Add `{ "handle": "their-handle", "url": "https://their-site.com/feed.json" }` to `friends.json` and push.
   The sync-and-deploy job runs on that push and every hour after.

Demo friends (`demo: true`) can be hidden with the checkbox at the bottom of the page.
