// Rebuilds static/trade-data.json: the PoE2 trade site's stat ids, plus base types, bulk trade tags and every unique with its base and art.
// Source: Exiled Exchange 2 by Kvan7, a fork of Awakened PoE Trade (MIT licence, kept in static/trade-data-LICENSE.txt).
// The unique list comes from the PoE 2 trade site, with art from Exiled Exchange 2. So do bases Exiled Exchange 2 doesn't have yet.
// Usage: npm run update-data [-- <commit or branch>]. Run it after a new league, then run npm test.
import fs from 'node:fs';

const ref = process.argv[2] ?? 'master';
const root = `https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/${ref}`;
async function get(file) {
  const res = await fetch(`${root}/${file}`);
  if (!res.ok) throw new Error(`${file}: error ${res.status}`);
  return res.text();
}
const rows = async (file) => (await get(file)).trim().split('\n').map((l) => JSON.parse(l));

const TYPES = ['explicit', 'implicit', 'fractured', 'crafted', 'enchant', 'rune', 'desecrated'];
function slim(stat) {
  const ids = Object.fromEntries(TYPES.filter((t) => stat.trade?.ids?.[t]).map((t) => [t, stat.trade.ids[t]]));
  return {
    ref: stat.ref, better: stat.better, ids,
    ...(stat.trade?.inverted && { inverted: true }),
    matchers: stat.matchers.map((m) => ({
      text: m.string, ...(m.advanced && { advanced: m.advanced }), ...(m.negate && { negate: true }),
      ...(m.value !== undefined && { value: m.value }),
    })),
  };
}

const stats = (await rows('renderer/public/data/en/stats.ndjson')).map((entry) => (entry.resolve
  ? { strat: entry.resolve.strat, test: entry.resolve.test, stats: entry.stats.map(slim) }
  : slim(entry))).filter((e) => (e.stats ?? [e]).some((s) => Object.keys(s.ids).length));

const items = await rows('renderer/public/data/en/items.ndjson');
const bases = {};
const tags = {};
/** Exiled Exchange 2's uniques as [name, base, art], leaving out its placeholders for uniques it has no name for yet. */
const known = [];
for (const i of items) {
  if (i.namespace === 'ITEM' && i.craftable) bases[i.refName] = i.craftable.category;
  if (i.tradeTag && (i.namespace === 'ITEM' || i.namespace === 'DIVINATION_CARD')) tags[i.refName] = i.tradeTag;
  if (i.namespace === 'UNIQUE' && i.unique?.base && i.refName) known.push([i.refName, i.unique.base, /^https:/.test(i.icon) ? i.icon : '']);
}

/**
 * Which uniques exist on which base comes from the PoE 2 trade site's own list, the uniques it can search for. It has a
 * new league's uniques on launch day, while Exiled Exchange 2 can take days. Exiled Exchange 2 still gives the art: by
 * name, or for a unique it calls something else, the picture left over on the same base if it's named after it.
 */
async function tradeSite() {
  const res = await fetch('https://www.pathofexile.com/api/trade2/data/items', {
    headers: { 'User-Agent': 'ExileToolbelt2-data/1.0 (+https://github.com/Physii/exile-toolbelt-2)' },
  });
  if (!res.ok) throw new Error(`error ${res.status}`);
  const { result } = await res.json();
  // INCOMPLETE stands in for a unique the trade site doesn't name yet, which can't be searched for.
  const uniques = result.flatMap((c) => c.entries).filter((e) => e.flags?.unique && e.name && e.type && e.name !== 'INCOMPLETE')
    .map((e) => [e.name, e.type]);
  // Bases of gear, flasks, jewels and waystones. The list doesn't say their class.
  const gear = result.filter((c) => GEAR.includes(c.id)).flatMap((c) => c.entries)
    .filter((e) => e.type && !e.name && !e.flags?.unique).map((e) => e.type);
  return { uniques, gear };
}
const GEAR = ['accessory', 'armour', 'flask', 'jewel', 'map', 'weapon'];
/** Whether a picture's file is named after this unique, like Byrnabas.png, so it isn't another unique's picture. */
const pictureOf = (name, icon) => decodeURIComponent(icon.split('/').pop() ?? '').replace(/\.png$/, '').toLowerCase()
  === name.replace(/[^a-z]/gi, '').toLowerCase();
let listed;
let newBases = 0;
try {
  const site = await tradeSite();
  listed = site.uniques;
  // A base too new for Exiled Exchange 2 has no class here. Toolbelt takes it from the item's "Item Class:" line.
  for (const type of site.gear) {
    if (Object.hasOwn(bases, type)) continue;
    bases[type] = '';
    newBases++;
  }
} catch (err) {
  console.warn(`The trade site's item list didn't load (${err.message}), so uniques and bases are Exiled Exchange 2's alone.`);
}
const art = (name, base) => {
  const same = known.find(([n, b]) => n === name && b === base) ?? known.find(([n, , icon]) => n === name && icon);
  if (same) return same[2];
  const names = new Set(listed.map(([n]) => n));
  const left = known.filter(([n, b, icon]) => b === base && icon && !names.has(n));
  const renamed = listed.filter(([n, b]) => b === base && !known.some(([k]) => k === n));
  return left.length === 1 && renamed.length === 1 && pictureOf(name, left[0][2]) ? left[0][2] : '';
};
/** Base type to its uniques, as [name, art]. Art is empty for a unique with no picture yet. */
const uniques = {};
for (const [name, base, icon] of listed ? listed.map(([n, b]) => [n, b, art(n, b)]) : known) {
  if (!uniques[base]?.some(([n]) => n === name)) (uniques[base] ??= []).push([name, icon]);
}

const source = `Kvan7/Exiled-Exchange-2@${ref}${listed ? ' and the PoE 2 trade site' : ''}`;
fs.writeFileSync('static/trade-data.json', JSON.stringify({ source, stats, bases, tags, uniques }));
fs.writeFileSync('static/trade-data-LICENSE.txt', `static/trade-data.json is adapted from Exiled Exchange 2\nhttps://github.com/Kvan7/Exiled-Exchange-2\n\n${await get('LICENSE')}`);
console.log(`${stats.length} stats, ${Object.keys(bases).length} bases (${newBases} from the trade site), ${Object.keys(tags).length} bulk tags, ${Object.values(uniques).flat().length} uniques`);
