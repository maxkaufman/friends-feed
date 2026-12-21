// Collects every friend's feed.json into feeds/ and writes feeds/index.json for the app.
// Usage: node scripts/sync.mjs
// Friends with a `url` are fetched (a failed fetch keeps the last good copy).
// Friends with a `file` are local (demo data, or someone who sends their JSON directly).
import { readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { friends } = JSON.parse(await readFile(join(root, 'friends.json'), 'utf8'));

let validateFeed = null;
try { ({ validateFeed } = await import('./validate.mjs')); } catch { /* validator optional */ }

const exists = p => access(p).then(() => true, () => false);
const index = [];
let failed = 0;

for (const f of friends) {
  const file = f.file || `feeds/${f.handle}.json`;
  const path = join(root, file);
  if (f.url) {
    try {
      const res = await fetch(f.url, { headers: { 'user-agent': 'friends-feed-sync' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const feed = await res.json();
      if (validateFeed) {
        const { errors, warnings } = validateFeed(feed);
        warnings.forEach(w => console.warn(`  ${f.handle}: warning: ${w}`));
        if (errors.length) throw new Error(`invalid feed: ${errors.join('; ')}`);
      }
      await writeFile(path, JSON.stringify(feed, null, 1) + '\n');
      console.log(`ok    ${f.handle}  ${feed.moments?.length ?? 0} moments`);
    } catch (e) {
      failed++;
      console.error(`FAIL  ${f.handle}  ${f.url}: ${e.message}${await exists(path) ? ' (keeping last copy)' : ''}`);
      if (!(await exists(path))) continue;
    }
  } else if (!(await exists(path))) {
    console.error(`MISS  ${f.handle}  ${file} not found`);
    continue;
  } else {
    console.log(`local ${f.handle}  ${file}`);
  }
  index.push({ handle: f.handle, file, demo: !!f.demo, source: f.url || 'local' });
}

await writeFile(join(root, 'feeds/index.json'),
  JSON.stringify({ synced: new Date().toISOString(), friends: index }, null, 1) + '\n');
console.log(`\n${index.length} feeds in feeds/index.json${failed ? `, ${failed} fetch failures` : ''}`);
