// Spotify data export: extended streaming history (Streaming_History_Audio_*.json) or the basic
// account data (StreamingHistory_music_*.json / StreamingHistory*.json).
import { parseDateLoose, todayYMD, yearOf, fmtInt, withinLastDays, recapDate, round1, plural } from './util.js';

const HOUR_MILESTONES = [500, 1000, 2500, 5000, 10000];
const TOP_ARTISTS = 15;
const H = 3600000;

function sniff(text) {
  const head = String(text || '').replace(/^\uFEFF/, '').trimStart().slice(0, 4000);
  if (!head.startsWith('[')) return null;
  if (head.includes('"master_metadata_album_artist_name"') || head.includes('"ms_played"')) return 'extended';
  if (head.includes('"artistName"') && head.includes('"msPlayed"')) return 'basic';
  return null;
}

export default {
  id: 'spotify',
  label: 'Spotify',
  files: ['Streaming_History_Audio_*.json (extended history)', 'StreamingHistory_music_*.json (account data)'],
  help: 'spotify.com > Account > Privacy settings > Download your data (extended streaming history is best)',

  detect(name, text) {
    if (/Streaming_History_Video/i.test(name)) return null;
    if (/podcast/i.test(name)) return null;
    return sniff(text);
  },

  build(files, opts = {}) {
    const today = todayYMD(opts.today);
    const thisYear = yearOf(today);
    const out = { interests: {}, taste: {}, moments: [], notes: [] };

    const extended = files.some((f) => f.kind === 'extended');
    const use = files.filter((f) => f.kind === (extended ? 'extended' : 'basic'));
    if (extended && use.length < files.length) {
      out.notes.push('Spotify: used the extended history and ignored the basic StreamingHistory files (they overlap).');
    }

    const plays = [];
    const seen = new Set();
    for (const f of use) {
      let arr;
      try { arr = JSON.parse(String(f.text).replace(/^\uFEFF/, '')); } catch { out.notes.push(`Spotify: ${f.name} is not valid JSON, skipped.`); continue; }
      if (!Array.isArray(arr)) continue;
      for (const p of arr) {
        if (!p || typeof p !== 'object') continue;
        const artist = extended ? p.master_metadata_album_artist_name : p.artistName;
        const track = extended ? p.master_metadata_track_name : p.trackName;
        const ms = Number(extended ? p.ms_played : p.msPlayed);
        const rawTs = extended ? p.ts : p.endTime;
        if (!artist || !(ms > 0) || !rawTs) continue; // podcasts/audiobooks have no artist
        // Basic history times are UTC without a marker.
        const d = parseDateLoose(extended || /Z|[+-]\d{2}:?\d{2}$/.test(rawTs) ? rawTs : `${rawTs}Z`);
        if (!d) continue;
        const key = `${rawTs}|${artist}|${track}|${ms}`; // same file uploaded twice
        if (seen.has(key)) continue;
        seen.add(key);
        plays.push({ artist: String(artist).trim(), ms, date: d.date, t: d.ms });
      }
    }
    if (!plays.length) {
      out.notes.push('Spotify: no music plays found.');
      return out;
    }
    plays.sort((a, b) => a.t - b.t);

    const totalMs = plays.reduce((s, p) => s + p.ms, 0);
    const byArtist = new Map();
    const byYear = new Map();
    for (const p of plays) {
      byArtist.set(p.artist, (byArtist.get(p.artist) || 0) + p.ms);
      const y = yearOf(p.date);
      const ym = byYear.get(y) || { total: 0, artists: new Map() };
      ym.total += p.ms;
      ym.artists.set(p.artist, (ym.artists.get(p.artist) || 0) + p.ms);
      byYear.set(y, ym);
    }
    const ranked = [...byArtist.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    out.taste.music = ranked.slice(0, TOP_ARTISTS).map(([artist, ms]) => ({ artist, hours: Math.round(ms / H) }));

    const stats = {
      hours_all_time: Math.round(totalMs / H),
      hours_this_year: Math.round((byYear.get(thisYear)?.total || 0) / H),
      hours_last_90d: Math.round(plays.filter((p) => withinLastDays(p.date, today, 90)).reduce((s, p) => s + p.ms, 0) / H),
      artists: byArtist.size,
    };
    out.interests.music = {
      label: 'Music',
      source: 'spotify',
      since: plays[0].date,
      stats,
      highlights: [
        `Most played: ${ranked.slice(0, 3).map(([a]) => a).join(', ')}`,
        `${plural(stats.hours_all_time, 'hour')} on Spotify${extended ? '' : ' (last year of history)'}`,
      ],
    };

    for (const [y, ym] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
      const date = recapDate(y, today);
      if (!date) continue;
      const [artist, ms] = [...ym.artists.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      const soFar = date === today && y === thisYear;
      out.moments.push({
        id: `music-top-artist-${y}`,
        date,
        interest: 'music',
        kind: 'recap',
        title: `Listened to ${artist} most ${soFar ? 'so far in' : 'in'} ${y}`,
        detail: `${fmtInt(ms / H)} of ${plural(ym.total / H, 'hour')} of music that year`,
        stats: { artist_hours: round1(ms / H), hours: Math.round(ym.total / H) },
        source: 'spotify',
        _group: 'Yearly recaps',
      });
    }

    // Lifetime hour milestones only make sense with the full (extended) history.
    if (extended) {
      let cum = 0;
      let next = 0;
      for (const p of plays) {
        cum += p.ms;
        while (next < HOUR_MILESTONES.length && cum >= HOUR_MILESTONES[next] * H) {
          const t = HOUR_MILESTONES[next++];
          out.moments.push({
            id: `music-hours-${t}`,
            date: p.date,
            interest: 'music',
            kind: 'milestone',
            title: `Passed ${fmtInt(t)} hours of music on Spotify`,
            detail: `Since ${plays[0].date.slice(0, 4)}`,
            stats: { hours: t },
            source: 'spotify',
            _group: 'Milestones',
          });
        }
      }
    }

    out.notes.push(`Spotify: ${plural(plays.length, 'play')}, ${plural(totalMs / H, 'hour')}, ${plural(byArtist.size, 'artist')}${extended ? '' : ' (basic history covers about a year; request the extended history for lifetime stats)'}.`);
    return out;
  },
};
