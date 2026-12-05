// Runs the app's real listings code against GGG's trade API: signed out, with about 6 requests and no windows. It
// stops at the first refusal. Don't run it repeatedly. Run with Electron: npm run trade-live
import { app } from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

app.setName('Exile Toolbelt 2');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'toolbelt-trade-')));
const load = (name) => import(`file://${path.resolve('dist', name).replaceAll('\\', '/')}`);

async function main() {
  const { currentLeagues, moreListings, searchListings } = await load('test-trade.mjs');
  const { searchBuilder, searchQuery } = await load('test-search.mjs');
  const build = searchBuilder(JSON.parse(fs.readFileSync('static/trade-data.json', 'utf8')));
  const show = (page) => page.listings.slice(0, 4).forEach((l) => console.log('  ', JSON.stringify(l)));

  const leagues = await currentLeagues();
  console.log('ok: leagues:', leagues.join(', '));
  const [league] = leagues;

  const items = await import(`file://${path.resolve('dist', 'test-items.mjs').replaceAll('\\', '/')}`);
  // A rare bow: similar bows with its mods.
  const bow = build(items.bow).presets[0];
  for (const f of bow.filters) if (!f.chip) f.on = /Lightning Damage|Fire Damage/.test(f.label); // two mods, so something is found
  const request = { kind: 'items', league, query: searchQuery(bow, 'any') };
  const found = await searchListings(request);
  assert.ok(found.total > 0 && found.listings.length > 0);
  console.log(`ok: ${found.total} bows with that lightning and fire damage, ${found.listings.length} rows`);
  show(found);
  assert.equal(await searchListings(request), found);
  console.log('ok: the same search again uses the first answer');
  if (found.more) console.log(`ok: More found ${(await moreListings(found.id)).listings.length} more rows`);

  // A waystone: same tier, with at least its drop chance.
  const waystone = build(items.waystone).presets[0];
  const maps = await searchListings({ kind: 'items', league, query: searchQuery(waystone, 'any') });
  assert.ok(maps.total > 0 && maps.listings.length > 0);
  console.log(`ok: ${maps.total} tier 14 waystones with 75% or more drop chance, ${maps.listings.length} rows`);
  show(maps);

  // A crafting base: rings with two open prefixes.
  const [, ringBase] = build(items.ring).presets;
  const room = { ...ringBase, filters: ringBase.filters.map((f) => ({ ...f, on: f.label.startsWith('Open prefixes') })), type: undefined, category: 'accessory.ring' };
  const rings = await searchListings({ kind: 'items', league, query: searchQuery(room, 'any') });
  assert.ok(rings.total > 0);
  console.log(`ok: ${rings.total} rings with two or more open prefixes`);

  const { bulk } = build('Item Class: Stackable Currency\nRarity: Currency\nDivine Orb\n--------\nStack Size: 1/20');
  const offers = await searchListings({ kind: 'bulk', league, want: bulk, have: 'exalted', status: 'any' }); // before launch, few sellers are online
  assert.ok(offers.listings.length > 0);
  console.log(`ok: ${offers.total} offers for Divine Orbs paid in exalts, ${offers.listings.length} rows`);
  show(offers);
}

setTimeout(() => {
  console.error('This took longer than 60 seconds');
  app.exit(1);
}, 60_000);

// Electron isn't ready until this file has finished loading, so don't await this.
app.whenReady().then(main).then(() => app.exit(0), (err) => {
  console.error(err.message);
  app.exit(1);
});
