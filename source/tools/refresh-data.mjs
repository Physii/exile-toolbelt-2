// Refreshes all game data after a patch, then says what changed: npm run refresh-data
// Runs update-data (trade stats, bases, uniques), update-regex-data and update-area-data, in that order, since the regex
// data reads the trade data. Then run npm test.
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const read = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined);
const summary = () => {
  const trade = read('static/trade-data.json');
  const areas = read('static/areas.json');
  const regex = read('static/regex-data.json');
  return {
    source: [trade?.source, regex?.source, areas?.source].join(' | '),
    uniques: new Set(Object.values(trade?.uniques ?? {}).flat().map(([name]) => name)),
    bases: new Set(Object.keys(trade?.bases ?? {})),
    stats: new Set((trade?.stats ?? []).flatMap((s) => (s.stats ?? [s]).map((x) => x.ref))),
    areas: new Map(Object.entries(areas?.areas ?? {})),
    waystoneMods: new Set((regex?.pools?.waystones?.options ?? []).map((o) => o.key)),
  };
};
const added = (before, after) => [...after].filter((x) => !before.has(x));

const before = summary();
for (const script of ['update-data', 'update-regex-data', 'update-area-data']) {
  console.log(`\n> npm run ${script}`);
  execSync(`npm run --silent ${script}`, { stdio: 'inherit' });
}
const after = summary();

const list = (label, items, show = 15) => {
  console.log(`${label}: ${items.length}${items.length ? ` (${items.slice(0, show).join(', ')}${items.length > show ? ', ...' : ''})` : ''}`);
};
console.log(`\nWas: ${before.source}\nNow: ${after.source}\n`);
list('New uniques', added(before.uniques, after.uniques));
list('New bases', added(before.bases, after.bases));
list('New trade stats', added(before.stats, after.stats), 8);
list('New waystone modifiers', added(before.waystoneMods, after.waystoneMods), 8);
const newAreas = [...after.areas].filter(([id]) => !before.areas.has(id)).map(([, a]) => a);
const acts = [...new Set(newAreas.map((a) => a.act))].sort((a, b) => a - b);
list(`New areas${acts.length ? ` in acts ${acts.join(', ')}` : ''}`, newAreas.map((a) => a.name));
console.log('\nNext: npm test, then npm run background and npm run panel.');
