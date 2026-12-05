// Rebuilds static/areas.json: every PoE 2 area's name, act, area level, and the areas it leads to, for the leveling
// companion. Source: RePoE's PoE 2 export (https://github.com/repoe-fork/repoe, MIT code; the game data belongs to
// Grinding Gear Games). Usage: npm run update-area-data. Run it after a patch adds areas, such as new acts.
import fs from 'node:fs';

const REPOE = 'https://repoe-fork.github.io/poe2';
async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: error ${res.status}`);
  return res.text();
}
const [version, raw] = await Promise.all([get(`${REPOE}/version.txt`), get(`${REPOE}/world_areas.min.json`)]);
const list = Object.values(JSON.parse(raw));

const areas = {};
for (const a of list) {
  if (!a.id || !a.name) continue;
  areas[a.id] = {
    name: a.name, act: a.act, level: a.area_level,
    ...(a.is_town && { town: true }), ...(a.has_waypoint && { waypoint: true }),
    ...(a.bosses?.length && { boss: true }),
    // Side areas such as Expedition camps aren't part of the route.
    ...(a.connections?.length && { next: [...new Set(a.connections)].filter((id) => id !== a.id) }),
  };
}
fs.writeFileSync('static/areas.json', JSON.stringify({ source: `repoe-fork/repoe PoE 2 ${version.trim()}`, areas }));
const acts = [...new Set(Object.values(areas).map((a) => a.act))].sort((a, b) => a - b);
console.log(`PoE 2 ${version.trim()}: ${Object.keys(areas).length} areas, acts ${acts.join(', ')}`);
