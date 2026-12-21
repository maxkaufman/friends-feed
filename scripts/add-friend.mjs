// Adds a friend after checking their feed: node scripts/add-friend.mjs <feed-url-or-file>
// Reads the handle from the feed itself, validates it, adds it to friends.json and syncs.
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { validateFeed } from './validate.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src) { console.error('Usage: node scripts/add-friend.mjs <https://their-site/feed.json | path/to/feed.json>'); process.exit(1); }

const isUrl = /^https?:\/\//.test(src);
const feed = isUrl ? await fetch(src).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
                   : JSON.parse(await readFile(src, 'utf8'));
const { errors, warnings } = validateFeed(feed);
warnings.forEach(w => console.warn(`warning: ${w}`));
if (errors.length) { errors.forEach(e => console.error(`error: ${e}`)); console.error('\nNot added: fix the errors above first.'); process.exit(1); }

const handle = feed.person.handle;
const listPath = join(root, 'friends.json');
const list = JSON.parse(await readFile(listPath, 'utf8'));
const entry = isUrl ? { handle, url: src } : { handle, file: `feeds/${handle}.json` };
if (!isUrl) await copyFile(src, join(root, entry.file));
const i = list.friends.findIndex(f => f.handle === handle);
if (i >= 0) { list.friends[i] = entry; console.log(`Updated ${handle}.`); } else { list.friends.push(entry); console.log(`Added ${handle}.`); }
await writeFile(listPath, `{\n  "friends": [\n${list.friends.map(f => `    ${JSON.stringify(f).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }')}`).join(',\n')}\n  ]\n}\n`);
console.log(`${feed.person.name}: ${Object.keys(feed.interests || {}).length} interests, ${feed.moments.length} moments.\n`);
execFileSync(process.execPath, [join(root, 'scripts/sync.mjs')], { stdio: 'inherit' });
console.log(`\nCommit and push friends.json${isUrl ? '' : ` and ${entry.file}`} to publish.`);
