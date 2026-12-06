// Tests the in-game price panel's page in a hidden window, with a stand-in for the rest of the app. Safe to run
// while playing: it never shows a window, presses a key, takes focus or opens the trade site.
// Run with Electron: npm run panel
import { app, BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'toolbelt-panel-')));
app.disableHardwareAcceleration();
const { searchBuilder } = await import(`file://${path.resolve('dist/test-search.mjs').replaceAll('\\', '/')}`);
const build = searchBuilder(JSON.parse(fs.readFileSync('static/trade-data.json', 'utf8')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { judge } = await import(`file://${path.resolve('dist/test-compare.mjs').replaceAll('\\', '/')}`);
const [ringAnswer, , bowAnswer] = JSON.parse(fs.readFileSync('tests/fixtures/pob-compare.json', 'utf8'));
const { bow: BOW, bodyArmour: ARMOUR } = await import(`file://${path.resolve('dist/test-items.mjs').replaceAll('\\', '/')}`);

async function main() {
  const preload = path.join(app.getPath('userData'), 'preload.cjs');
  fs.writeFileSync(preload, `
    const { contextBridge } = require('electron');
    const calls = []; const on = {};
    let settings = { readListingsNote: false };
    const log = (name) => async (value) => { calls.push([name, value]); };
    let answer;
    contextBridge.exposeInMainWorld('toolbelt', {
      popupSize: log('size'), copy: log('copy'), openTool: log('tool'), lookUp: log('lookup'), hide: log('hide'),
      getSettings: async () => ({ settings, failedHotkeys: [] }),
      saveSettings: async (p) => { calls.push(['save', p]); settings = { ...settings, ...p }; return { settings, failedHotkeys: [] }; },
      searchListings: (r) => { calls.push(['search', r]); return new Promise((done, fail) => { answer = { done, fail }; }); },
      moreListings: async (id) => { calls.push(['more', id]); return { id, total: 2387, more: false, listings: [
        { price: '9 ex', detail: '84', corrupted: false, listed: new Date().toISOString(), seller: 'Offline', count: 1 }] }; },
      onCheck: (f) => { on.check = f; },
    });
    contextBridge.exposeInMainWorld('fake', {
      check: (r) => on.check(r), answer: (page) => answer.done(page), refuse: (text) => answer.fail(new Error(text)), calls: (name) => calls.filter((c) => c[0] === name).map((c) => c[1]),
    });`);
  const win = new BrowserWindow({
    show: false, width: 560, height: 1440, frame: false, useContentSize: true,
    webPreferences: { preload, offscreen: true, contextIsolation: true, sandbox: true },
  });
  win.setContentSize(560, 1440);
  const problems = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') problems.push(e.message); });
  await win.loadFile(path.resolve('dist/index.html'), { hash: 'check' });
  await sleep(300);

  const run = (code) => win.webContents.executeJavaScript(code);
  const send = (r) => run(`fake.check(${JSON.stringify(r)})`);
  const calls = (name) => run(`fake.calls(${JSON.stringify(name)})`);
  const lastQuery = async () => (await calls('search')).at(-1).query;
  const shot = async (name) => {
    await sleep(400);
    fs.mkdirSync('tests/shots', { recursive: true });
    fs.writeFileSync(`tests/shots/${name}.png`, (await win.webContents.capturePage()).toPNG());
  };

  const item = { itemClass: 'Body Armours', rarity: 'Rare', name: 'Hate Pelt', baseType: 'Soldier Cuirass', itemLevel: 80,
    links: 0, quality: 20, stack: 1, corrupted: false, identified: true };
  const search = build(ARMOUR);
  const links = { wikiUrl: 'https://www.poe2wiki.net/', tradeUrl: 'https://www.pathofexile.com/trade2' };
  await send({ id: 1, item, search, loading: true, exact: [], other: [] });
  await sleep(100);
  assert.equal((await calls('search')).length, 0);
  const first = (await calls('size')).at(-1);
  assert.ok(first > 250 && first < 800, `the panel asked to be ${first}px tall`);
  assert.equal(await run(`document.querySelector('.listings').hidden`), true);
  console.log(`ok: it opens ${Math.round(first)}px tall with only the price and filters`);

  win.setContentSize(560, Math.ceil(first));
  await sleep(300);
  const fits = `(() => { const f = document.querySelector('.filters'); const last = [...popup.children].filter((c) => !c.hidden).at(-1);
    return f.scrollHeight <= f.clientHeight + 1 && last.getBoundingClientRect().bottom <= innerHeight - 8; })()`;
  assert.equal(await run(fits), true);
  await shot('panel-filters');
  console.log('ok: everything fits in that window without scrolling');

  await run(`document.querySelector('.about-listings button').click()`);
  await sleep(50);
  assert.deepEqual(await calls('save'), [{ readListingsNote: true }]);
  assert.ok((await calls('size')).at(-1) < first);
  console.log('ok: the note about live listings can be turned off');

  await run(`(() => { const i = [...document.querySelectorAll('.filter')].find((r) => r.innerText.includes('Armour: 3075')).querySelector('.limit'); i.value = '3000'; i.dispatchEvent(new Event('input')); })()`);
  const ticked = () => run(`[...document.querySelectorAll('.filter')].map((r) => [r.querySelector('label').innerText.split('\\n')[0], r.querySelector('input').checked, r.querySelector('.limit')?.value])`);
  // The socketed rune starts unticked, because runes can be swapped.
  assert.deepEqual(await ticked(), [['54% increased Armour, Evasion and Energy Shield', false, '54'], ['144% increased Armour', true, '144'],
    ['+70 to Armour', true, '70'], ['+256 to Armour', true, '256'], ['+32 to Strength', true, '32'],
    ['48% reduced Duration of Bleeding on You', true, '48'], ['Hits against you have 44% reduced Critical Damage Bonus', true, '44'],
    ['Armour: 3075', true, '3000']]);
  const press = (label) => run(`[...document.querySelectorAll('.ticks button')].find((b) => b.innerText === '${label}').click()`);
  await press('Untick all');
  assert.ok((await ticked()).every((row) => !row[1]));
  await press('Tick all');
  assert.ok((await ticked()).every((row) => row[1]));
  console.log('ok: every number is the one on the item, and Tick all and Untick all work');

  await send({ id: 1, item, search, league: 'Forbidden Rites', exact: [], other: [], ...links });
  await sleep(100);
  assert.equal((await calls('search')).length, 0);
  await run(`(() => { const s = document.querySelector('select[aria-label="Which listings to show"]'); s.value = 'available'; s.dispatchEvent(new Event('change')); })()`);
  assert.equal((await calls('search')).length, 0);
  await run(`document.querySelector('.search-bar .primary').click()`);
  win.setContentSize(560, 1440);
  await sleep(300);
  assert.equal((await calls('search')).length, 1);
  assert.equal((await calls('size')).at(-1), null);
  assert.equal((await lastQuery()).status.option, 'available');
  assert.equal((await lastQuery()).filters.equipment_filters.filters.ar.min, 3000);
  console.log('ok: nothing is searched until Search is pressed, and it uses the edited filters');

  assert.equal(await run(`document.querySelector('.search-bar .primary').disabled`), true);
  const listing = (price, more = {}) => ({ price, detail: '85', corrupted: false, listed: new Date(Date.now() - 5 * 3600_000).toISOString(), seller: 'Instant', count: 1, ...more });
  const page = { id: 'abc', total: 2387, more: true, listings: [listing('2 ex', { count: 3 }), listing('1.5 div', { corrupted: true, seller: 'Online' }),
    ...Array.from({ length: 38 }, (_, i) => listing(`${i + 3} div`, { seller: i % 2 ? 'AFK' : 'Offline' }))] };
  await run(`fake.answer(${JSON.stringify(page)})`);
  await sleep(100);
  const shown = () => run(`document.querySelector('.listings').innerText`);
  for (const words of ['2,387 found', '2 ex ×3', '1.5 div', 'Corrupted', '5h ago', 'Instant', 'Item level']) assert.ok((await shown()).includes(words), words);
  assert.equal(await run(`document.querySelector('.search-bar .primary').disabled`), false);
  await shot('panel-rare');
  await run(`document.querySelector('.more-listings').click()`);
  await sleep(100);
  assert.deepEqual(await calls('more'), ['abc']);
  assert.equal(await run(`document.querySelectorAll('.listing-table tbody tr').length`), 41);
  assert.equal(await run(`document.querySelector('.more-listings').hidden`), true);
  console.log('ok: listings show in a table, and More adds to it');
  const [slot, height, sideways] = await run(`[document.querySelector('.listings').getBoundingClientRect().height, innerHeight,
    document.documentElement.scrollWidth > innerWidth || document.querySelector('.filters').scrollWidth > document.querySelector('.filters').clientWidth]`);
  assert.ok(slot > height * 0.35, `listings are only ${slot}px of ${height}px tall`);
  assert.equal(sideways, false);
  assert.equal(await run(`document.querySelector('.listing-table').scrollHeight > document.querySelector('.listing-table').clientHeight`), true);
  console.log(`ok: listings get ${Math.round(slot)} of ${height}px, and nothing scrolls sideways`);

  await run(`[...document.querySelectorAll('.filter')].find((r) => r.innerText.includes('+32 to Strength')).querySelector('input').click()`);
  await run(`document.querySelector('.search-bar .primary').click()`);
  assert.ok(!(await lastQuery()).stats[0].filters.some((f) => f.id.endsWith('stat_4080418644')));
  await run(`(() => { const s = document.querySelector('select[aria-label="Which listings to show"]'); s.value = 'any'; s.dispatchEvent(new Event('change')); })()`);
  assert.equal(await run(`document.querySelector('.listings').hidden`), true);
  await run(`fake.answer(${JSON.stringify(page)})`); // for the search before this change
  await sleep(50);
  assert.equal(await run(`document.querySelectorAll('.listing-table tbody tr').length`), 0);
  await run(`document.querySelector('.search-bar .primary').click()`);
  assert.equal((await lastQuery()).status.option, 'any');
  console.log('ok: unticking a mod and choosing which listings to show change the search');

  // This armour has nothing hidden, so the button to show more isn't there.
  assert.equal(await run(`document.querySelector('.more')`), null);
  await run(`document.querySelectorAll('.presets button')[1].click()`);
  await sleep(100);
  assert.equal(await run(`document.querySelector('.listings').hidden`), true);
  await run(`document.querySelector('.search-bar .primary').click()`);
  const base = await lastQuery();
  assert.equal(base.type, 'Soldier Cuirass');
  assert.equal(base.filters.type_filters.filters.ilvl.min, 80);
  console.log('ok: Base item hides the old listings until you search');
  await run(`fake.refuse("Error invoking remote method 'search-listings': Error: Try again in 40 seconds.")`);
  await sleep(100);
  assert.equal((await shown()).trim(), 'Try again in 40 seconds.');
  assert.equal(await run(`document.querySelector('.search-bar .primary').disabled`), false);
  await shot('panel-base');

  const orbText = 'Item Class: Stackable Currency\nRarity: Currency\nDivine Orb\n--------\nStack Size: 3/20';
  await send({ id: 2, search: build(orbText), item: { ...item, name: 'Divine Orb', baseType: 'Divine Orb', rarity: 'Currency', stack: 3, quality: 0, itemLevel: undefined },
    league: 'Forbidden Rites', exact: [{ name: 'Divine Orb', chaos: 450, divine: 1 }], other: [], divineInChaos: 450, ...links });
  await sleep(200);
  assert.ok((await calls('size')).at(-1) < 330);
  const sell = async () => (await run(`document.querySelector('.card .sell')?.innerText`))?.replace(/\s+/g, ' ').trim();
  assert.equal(await sell(), 'List it Match ~b/o 1 divine Sell fast ~b/o 405 exalted Currency Exchange: 1 for 450 ex');
  await run(`document.querySelector('.search-bar .primary').click()`);
  assert.deepEqual((await calls('search')).at(-1), { kind: 'bulk', league: 'Forbidden Rites', want: 'divine', have: 'exalted', status: 'any' });
  await run(`fake.answer(${JSON.stringify({ id: 'x', total: 60, more: false, listings: [
    listing('448 ex each', { detail: '12', seller: 'Online' }), listing('449.5 ex each', { note: '899 ex for 2', detail: '40', seller: 'AFK' })] })})`);
  await sleep(100);
  for (const words of ['448 ex each', '899 ex for 2', 'Stock']) assert.ok((await shown()).includes(words), words);
  await shot('panel-currency');
  console.log('ok: currency opens a short card, and Search shows bulk offers');

  // Anything with a price gets notes to list it, and currency a ratio for the Currency Exchange.
  const runeText = ['Item Class: Socketable', 'Rarity: Currency', 'Adept Rune', '--------', 'Stack Size: 1/10'].join('\n');
  await send({ id: 7, search: build(runeText), item: { ...item, name: 'Adept Rune', baseType: 'Adept Rune', rarity: 'Currency', itemClass: 'Socketable', stack: 1, quality: 0, itemLevel: undefined },
    league: 'Forbidden Rites', exact: [{ name: 'Adept Rune', chaos: 41.8, divine: 0.093 }], other: [], divineInChaos: 450, ...links });
  await sleep(200);
  assert.equal(await sell(), 'List it Match ~b/o 42 exalted Sell fast ~b/o 38 exalted Currency Exchange: 1 for 42 ex');
  await run(`document.querySelector('.card .copy-note').click()`);
  await sleep(100);
  assert.deepEqual((await calls('copy')).at(-1), '~b/o 42 exalted');
  await shot('panel-sell');
  console.log('ok: a priced item has price notes to copy, and currency a Currency Exchange ratio');

  const count = (await calls('search')).length;
  await send({ id: 3, item, search, exact: [], other: [], message: 'Can\'t reach the price server.' });
  await run(`document.querySelector('.search-bar .primary').click()`);
  await sleep(100);
  assert.equal((await calls('search')).length, count);
  assert.match(await run(`document.querySelector('.listings').innerText`), /Enter your league/);
  console.log('ok: it says what to do when the league isn\'t known');

  await send({ id: 4, item, search, loading: true, exact: [], other: [] });
  assert.equal(await run(`document.querySelector('.about-listings').hidden`), true);
  await run(`document.querySelector('.search-bar .primary').click()`);
  await sleep(100);
  assert.equal((await calls('search')).length, count);
  await send({ id: 4, item, search, league: 'Forbidden Rites', exact: [], other: [], ...links });
  await send({ id: 4, item, search, league: 'Forbidden Rites', exact: [], other: [], ...links });
  await sleep(100);
  assert.equal((await calls('search')).length, count + 1);
  console.log('ok: searching before the league is known waits for it, then searches once');

  // An unidentified Silk Robe could be Temporalis, which poe.ninja prices, or Cloak of Flame, which it doesn't.
  const robeText = ['Item Class: Body Armours', 'Rarity: Unique', 'Silk Robe', '--------', 'Item Level: 80', '--------', 'Unidentified'].join('\r\n');
  const robe = { itemClass: 'Body Armours', rarity: 'Unique', name: 'Silk Robe', baseType: 'Silk Robe', itemLevel: 80, links: 0, quality: 0,
    stack: 1, corrupted: false, identified: false };
  const robeSearch = build(robeText);
  assert.deepEqual(robeSearch.uniques.map(([name]) => name).sort(), ['Cloak of Flame', 'Temporalis']);
  const temporalis = [{ name: 'Temporalis', chaos: 2_925_000, divine: 6500, detail: 'Silk Robe', icon: robeSearch.uniques.find(([n]) => n === 'Temporalis')[1] }];
  await send({ id: 5, item: robe, search: robeSearch, league: 'Forbidden Rites', exact: [], other: temporalis, divineInChaos: 450, ...links,
    message: 'It\'s unidentified, so it could be any of these 2.' });
  const picks = () => run(`[...document.querySelectorAll('.card .pick')].map((b) => [...b.children].map((c) => c.textContent.trim()).join(' ') + ':' + b.getAttribute('aria-pressed'))`);
  assert.deepEqual(await picks(), ['Temporalis 6,500 div:false', 'Cloak of Flame No price:false']);
  const loaded = () => run(`[...document.querySelectorAll('.card ul.uniques img')].every((i) => i.complete && i.naturalWidth > 0)`);
  for (let i = 0; i < 50 && !await loaded(); i++) await sleep(100);
  assert.ok(await loaded(), 'The unique art did not load');
  assert.equal(await run(`document.querySelectorAll('.card ul.uniques img').length`), 2);
  const searches = (await calls('search')).length;
  await run(`document.querySelectorAll('.card .pick')[1].click()`);
  await sleep(100);
  assert.equal((await calls('search')).length, searches + 1);
  const named = await lastQuery();
  assert.deepEqual([named.name, named.type], ['Cloak of Flame', 'Silk Robe']);
  assert.equal(named.filters.misc_filters?.filters.identified, undefined);
  assert.deepEqual(await picks(), ['Temporalis 6,500 div:false', 'Cloak of Flame No price:true']);
  await shot('panel-unidentified');
  console.log('ok: an unidentified unique lists every unique on its base with its art, even unpriced ones, and picking one searches for it');

  // Gear is compared with what the character wears, once Path of Building has worked it out.
  win.setContentSize(560, 1440);
  const bowItem = { itemClass: 'Bows', rarity: 'Rare', name: 'Oblivion Strike', baseType: 'Rider Bow', itemLevel: 80, sockets: 0, quality: 0, stack: 1, corrupted: false, identified: true };
  const bowCheck = { id: 7, item: bowItem, search: build(BOW), exact: [], other: [] };
  await send({ ...bowCheck, loading: true, comparing: true });
  await sleep(100);
  const card = () => run(`document.querySelector('.card').innerText`);
  assert.match(await card(), /Comparing with your gear…/);
  await send({ ...bowCheck, compare: judge(bowAnswer, 'Twister') });
  await sleep(100);
  assert.match(await card(), /Worse than your weapon\s+−100% Twister damage\s+−3.1% effective health/);
  await shot('panel-compare');
  // A ring fits two slots: the best in full, then a line for the other.
  await send({ id: 8, item: { ...bowItem, itemClass: 'Rings', name: 'Test Loop', baseType: 'Ruby Ring' }, exact: [], other: [], compare: judge(ringAnswer, 'Twister') });
  await sleep(100);
  assert.match(await card(), /Trade-off against your right ring[\s\S]*Trade-off against your left ring: −38% Twister damage/);
  await send({ id: 9, item: bowItem, exact: [], other: [], compare: { item: { name: '', rarity: '' }, slots: [], error: 'Import your character in Path of Building to compare items with your gear.' } });
  await sleep(100);
  assert.match(await card(), /Import your character in Path of Building/);
  console.log('ok: gear says whether it is better or worse than what the character wears, slot by slot');

  assert.deepEqual(problems, []);
  console.log('Price panel test passed');
}

setTimeout(() => {
  console.error('The test took longer than 45 seconds');
  app.exit(1);
}, 45_000);

// Electron isn't ready until this file has finished loading, so don't await this.
app.whenReady().then(main).then(() => app.exit(0), (err) => {
  console.error(err);
  app.exit(1);
});
