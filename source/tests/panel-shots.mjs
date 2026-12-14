// Saves pictures of the Character, Market, Tools, Regex, Notes and Settings tabs to tests/shots, using hidden windows and a stand-in for the rest of
// the app. Safe to run while playing. Run with Electron: npm run shots
import { app, BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'toolbelt-shots-')));
app.disableHardwareAcceleration();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { judge } = await import(`file://${path.resolve('dist/test-compare.mjs').replaceAll('\\', '/')}`);
// Path of Building's answers for a ring and a bow against the test character.
const [ringAnswer, , bowAnswer] = JSON.parse(fs.readFileSync('tests/fixtures/pob-compare.json', 'utf8'));
const ringCompared = { ...judge(ringAnswer, 'Twister'), at: Date.now() - 60_000 };
const bowCompared = { ...judge(bowAnswer, 'Twister'), at: Date.now() };

async function main() {
  const regexData = fs.readFileSync('dist/regex-data.json', 'utf8');
  const sheet = fs.readFileSync('tests/fixtures/character-sheet.json', 'utf8');
  const preload = path.join(app.getPath('userData'), 'preload.cjs');
  fs.writeFileSync(preload, `
    const { contextBridge } = require('electron');
    const settings = { league: '', opacity: 1, hotkeys: { panel: 'Alt+Q', check: 'Ctrl+D', wiki: 'F6', bar: 'Alt+R' }, notes: '', regexes: [],
      quickBar: [{ name: "Check'ms", searches: [{ name: 'Mapping', text: '"rarity: rare" !corrupted' }, { name: 'Breach tablets', text: 'breach' }] },
        { name: 'Rolling', searches: [{ name: 'Waystone drops', text: '"waystones found.*1[0-9]%"' }, { name: 'Far too long', text: 'x'.repeat(260) }] }, { name: 'Cards', searches: [] }],
      links: [{ name: 'My crafting guide', text: 'https://example.com/' }], watchlist: [{ type: 'Currency', name: 'Mirror Shard' }],
      clientLog: '', showStrip: false, pobPath: '', mainSkills: {}, priceAlert: 10 };
    const ago = (minutes) => Date.now() - minutes * 60000;
    let character = { pobDir: 'C:/PoB', working: false, sheet: ${sheet} };
    const nothing = async () => {};
    const data = ${regexData};
    const search = (target, picks = {}, filters = {}) => JSON.stringify({ target, need: 'any', picks, filters, extra: '' });
    const regexes = {
      'Maps/Safe for RF.json': search('maps', { 'Rare Monsters have Elemental Thorns reflecting # Elemental Damage': { avoid: true },
        'Players cannot Regenerate Life, Mana or Energy Shield': { avoid: true }, 'Players have #% less Recovery Rate of Life and Energy Shield': { avoid: true, min: 60 },
        'Area contains two Unique Bosses': {} }, { tier: '16', drops: '80', identified: 'yes' }),
      'Beasts/Worth selling.json': search('beasts', { 'Vivid Vulture': {} }),
      'Vendors/Three or more links.json': search('vendor', {}, { links: '3' }),
      'Waystones/Breach tablet.json': search('tablets', { '#% increased Quantity of Hiveblood found in Map': {}, '#% increased Quantity of Wombgifts found in Map': {} },
        { kind: 'Breach Tablet' }),
    };
    let online = false;
    const group = (name, ...labels) => labels.map((label) => ({ type: label, label, group: name, source: 'exchange' }));
    const catalog = { leagues: ['Covens'], categories: [...group('General', 'Currency', 'Fragments', 'Divination Cards', 'Ducats'),
      ...group('Atlas', 'Threads', 'Maps', 'Blighted Maps', 'Invitations', 'Astrolabes'), ...group('Crafting', 'Essences', 'Fossils', 'Oils', 'Omens', 'Tattoos'),
      ...group('Equipment', 'Unique Weapons', 'Unique Armours', 'Skill Gems')] };
    const market = { divineInChaos: 122, fetchedAt: Date.now() - 600000, rows: [['Mirror of Kalandra', 120886, 75], ["Hinekora's Lock", 18844, 117],
      ['Mirror Shard', 6349, 83], ['Soul Core of Intellect', 1862, -18], ['Fracturing Orb', 956, 16], ['Refracting Fog', 951, 1.2], ['Volatile Vaal Orb', 813, -104 / 2],
      ['Tailoring Orb', 647, 185], ['Tempering Orb', 568, -6.4], ['Divine Orb', 122, -43], ['Orb of Annulment', 61, -24], ['Exalted Orb', 14, 6.2], ['Orb of Dominance', 9.4, 0],
      ['Vaal Orb', 1.2, -13], ['Orb of Regret', 0.8, 22], ['Chromatic Orb', 0.09, -10]].map(([name, chaos, change], i) => ({ name, chaos, change,
        divine: chaos / 122, volume: Math.round(9e6 / (i + 1)), spark: [0, .1, .05, .3, .25, .6, 1].map((n) => n * change + i) })) };
    const on = {};
    contextBridge.exposeInMainWorld('toolbelt', {
      getSettings: async () => ({ settings, failedHotkeys: [] }),
      catalog: async () => { if (online) return catalog; throw new Error('Can\\'t reach poe.ninja. Check your internet connection, then try again.'); },
      saveSettings: async (patch) => { Object.assign(settings, patch); return { settings, failedHotkeys: [] }; },
      onSettings: () => {}, pasteSearch: nothing, barSize: nothing,
      toolsBounds: nothing, openTool: nothing, closeTool: nothing, lookUp: nothing, toolAction: nothing, hide: nothing,
      getUpdate: async () => ({ status: 'current', version: '0.9.6', checkedAt: Date.now() }), onUpdate: () => {},
      regexData: async () => data,
      prices: async (type) => type === 'Currency' ? market : ({ divineInChaos: 120, fetchedAt: 0, rows: [['Black Mórrigan', 480], ['Vivid Vulture', 60], ['Craicic Croaker', 3]].map(([name, chaos]) => ({ name, chaos })) }),
      createFile: async (kind, parent, folder, name, text) => { const p = parent + '/' + name + '.json'; regexes[p] = text; return p; },
      saveFile: async (kind, p, text) => { regexes[p] = text; return p; },
      listFiles: async (kind) => kind === 'regexes' ? [...new Set(Object.keys(regexes).map((p) => p.split('/')[0]))].map((path) => ({ path, folder: true }))
        .concat(Object.keys(regexes).map((path) => ({ path, folder: false }))) : [['Builds', 1], ['Builds/RF Chieftain', 1], ['Builds/RF Chieftain/Gear to buy.md', 0],
        ['Builds/RF Chieftain/A note with a really long name that has to be cut short.md', 0], ['Crafting', 1], ['Crafting/Boots.md', 0],
        ['Leveling', 1], ['Maps and bosses', 1], ['To do.md', 0]].map(([path, folder]) => ({ path, folder: !!folder })),
      readFile: async (kind, p) => kind === 'regexes' ? regexes[p] : 'Fractured move speed boots\\n\\n1. Buy a base with item level 86\\n2. Use Deafening Essence of Greed until it has resistances\\n3. Finish on the bench',
      searchFiles: async () => [{ path: 'Crafting/Boots.md', line: '2. Use Deafening Essence of Greed until it has resistances' }],
      onTools: (f) => { on.tools = f; }, onShowTab: nothing,
      areaData: async () => ({ source: '', areas: {} }), getLeveling: async () => ({ leveling: { area: { id: 'HideoutCanal', level: 65, at: ago(1) }, character: { name: 'Kiwi', className: 'Huntress', level: 81 },
        recent: [{ id: 'HideoutCanal', at: ago(1) }, { id: 'MapSinkhole', at: ago(12) }], visited: {},
        maps: [{ id: 'MapSinkhole', level: 79, seed: 1, at: ago(25) }, { id: 'MapBloomingField', level: 80, seed: 2, at: ago(12) }] }, notes: {} }),
      onLeveling: () => {}, getChecked: async () => [
        { name: 'Divine Orb', rarity: 'Currency', each: 180, stack: 3, divine: 180, at: ago(20) },
        { name: 'Headhunter', base: 'Heavy Belt', rarity: 'Unique', each: 4100, stack: 1, divine: 180, at: ago(5) },
        { name: 'Orb of Alchemy', rarity: 'Currency', each: 0.4, stack: 18, divine: 180, at: ago(40) },
      ], onChecked: () => {}, clearChecked: async () => {},
      getPriceAlerts: async () => [{ name: 'Mirror Shard', from: 5600, to: 6349, at: ago(4), divine: 122 }], onPriceAlerts: () => {}, saveSettings: async (patch) => { Object.assign(settings, patch); return { settings, failedHotkeys: [] }; },
      getCharacter: async () => character, onCharacter: (f) => { on.character = f; }, refreshCharacter: nothing, openPob: nothing,
      findCharacter: async () => character, choosePob: nothing,
      compareItem: async () => (${JSON.stringify(bowCompared)}), getCompared: async () => undefined, onCompared: (f) => { on.compared = f; },
    });
    contextBridge.exposeInMainWorld('fake', { online: () => { online = true; }, tools: (s) => on.tools(s), compared: (c) => on.compared(c),
      noCharacter: () => { character = { working: false, problem: "Couldn't find Path of Building (PoE2). Install it, or if you have it, open it or press Find it below." }; on.character(character); },
      waiting: (hint) => { character = { working: false, pobDir: 'D:\\\\Games\\\\PoB2', hint }; on.character(character); } });`);
  const win = new BrowserWindow({
    show: false, width: 1120, height: 740, frame: false, useContentSize: true,
    webPreferences: { preload, offscreen: true, contextIsolation: true, sandbox: true },
  });
  const problems = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') { problems.push(e.message); console.error(e.message); } });
  await win.loadFile(path.resolve('dist/index.html'), { hash: 'panel' });
  await sleep(500);
  const run = (code) => win.webContents.executeJavaScript(code).catch((err) => {
    throw new Error(`${err.message}
  while running: ${code.slice(0, 120)}
  page errors: ${problems.join(" / ") || "none"}`);
  });
  const shot = async (name) => {
    await sleep(400);
    fs.mkdirSync('tests/shots', { recursive: true });
    fs.writeFileSync(`tests/shots/${name}.png`, (await win.webContents.capturePage()).toPNG());
  };
  await shot('character');
  assert.equal(await run(`document.documentElement.scrollWidth <= innerWidth`), true);
  const slots = () => run(`[...document.querySelectorAll('#char-doll .slot')].map((s) => s.dataset.slot + ':' + (s.querySelector('.slot-caption')?.textContent ?? ''))`);
  assert.deepEqual(await slots(), ['Weapon:36 DPS', 'Helm:587 EV · 188 ES', 'Amulet:', 'Offhand:', 'Ring:', 'BodyArmour:962 EV · 297 ES', 'Ring2:',
    'Gloves:109 EV · 33 ES', 'Belt:', 'Boots:234 EV · 72 ES']);
  assert.equal(await run(`document.querySelectorAll('#char-flasks .slot').length`), 5);
  console.log('ok: the equipment is laid out like the game, with DPS above weapons and defences above armour');

  // Hovering an item shows its tooltip.
  await run(`document.querySelector('[data-slot=BodyArmour]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
  const tip = await run(`document.getElementById('item-tip').innerText`);
  for (const words of ['Blood Keep', 'Rambler Jacket', 'Evasion Rating: 962', 'Requires Level 70, 46 Dex, 46 Int', 'Bonded: +40 to maximum Life', '+11% to Chaos Resistance']) {
    assert.ok(tip.includes(words), words);
  }
  await shot('character-tip');
  await run(`document.getElementById('char-doll').dispatchEvent(new MouseEvent('mouseleave'))`);
  assert.equal(await run(`document.getElementById('item-tip').hidden`), true);

  // The second weapon set.
  await run(`document.querySelector('#char-sets [data-set="2"]').click()`);
  assert.deepEqual((await slots()).filter((s) => /^(Weapon|Offhand)/.test(s)), ['Weapon2:446 DPS', 'Offhand2:143 Spirit']);
  console.log("ok: hovering shows the item like the game's tooltip, and the second weapon set has its own slots");

  // A compared item lights up the slots it fits.
  await run(`fake.compared(${JSON.stringify(ringCompared)})`);
  await sleep(100);
  assert.equal(await run(`document.querySelector('#char-doll .best')?.dataset.slot`), 'Ring2');
  assert.equal(await run(`document.querySelector('[data-slot=Ring]').className`), 'slot r-rare v-mixed');
  const box = await run(`document.getElementById('char-compare').innerText`);
  for (const words of ['Test Loop', 'Trade-off against your right ring', 'Replacing Brimstone Grip', '−38% Twister damage', '+17% effective health']) {
    assert.ok(box.includes(words), words);
  }
  await shot('character-compare');
  // Pasting a weapon compares it, and shows the weapon set it was compared with.
  await run(`(() => { const e = new Event('paste', { bubbles: true }); e.clipboardData = { getData: () => 'Item Class: Bows\\nRarity: Rare\\nOblivion Strike\\nRider Bow' }; document.body.dispatchEvent(e); })()`);
  await sleep(200);
  assert.equal(await run(`document.querySelector('#char-doll .best')?.dataset.slot`), 'Weapon');
  assert.match(await run(`document.getElementById('char-compare').innerText`), /Worse than your weapon[\s\S]*−100% Twister damage/);
  console.log('ok: a compared item lights up its slots and says what changes, from a price check or pasted');
  await run(`document.querySelector('#character .scroll').scrollTop = 99999`);
  await shot('character-end');
  await run(`fake.noCharacter()`);
  await shot('character-none');
  await run(`fake.waiting()`);
  assert.match(await run(`document.getElementById('char-empty-status').innerText`), /Found Path of Building in D:\\Games\\PoB2\. Waiting/);
  await run(`fake.waiting('Path of Building is signed in. Now choose your character there and press Items and Skills.')`);
  assert.match(await run(`document.getElementById('char-empty-status').innerText`), /signed in/);
  await shot('character-waiting');
  console.log('ok: before an import, it says where it found Path of Building and what to press next');
  await run(`document.querySelector('[data-tab=market]').click()`);
  await shot('market-offline');
  await run(`fake.online(); document.querySelector('#market-out button').click()`);
  await sleep(300);
  await shot('market-new');
  await run(`document.getElementById('view-heat').click()`);
  await shot('heatmap-new');
  await run(`[...document.querySelectorAll('#categories button')].find((b) => b.innerText === 'Checked this session').click()`);
  assert.deepEqual(await run(`[...document.querySelectorAll('.session-list .session-name')].map((n) => n.innerText)`), ['Headhunter', 'Divine Orb ×3', 'Orb of Alchemy ×18']);
  await shot('market-checked');
  await run(`[...document.querySelectorAll('#categories button')].find((b) => b.innerText.includes('Watchlist')).click()`);
  await sleep(300);
  assert.equal(await run(`document.querySelector('.alerts select').value`), '10');
  assert.match(await run(`document.querySelector('.alerts-list').innerText`), /^Mirror Shard up 13% 45\.9 div to 52 div, /);
  await shot('market-watchlist');
  await run(`document.querySelector('[data-tab=leveling]').click()`);
  await sleep(300);
  // Divine Orbs from the first map and Headhunter from the second; the Alchemy was before the session.
  assert.match(await run(`document.getElementById('lev-maps-loot').innerText`), /^Loot 25\.8 div, 6\d\.\d div an hour\./);
  await shot('leveling-loot');
  await run(`document.querySelector('[data-tab=tools]').click()`);
  await shot('tools-start');
  await run(`fake.tools({ active: 'craft', open: ['craft', 'wiki', 'lookup:sites', 'page:1'], url: 'https://www.craftofexile.com/',
    title: 'Craft of Exile', loading: false, canGoBack: true, canGoForward: false, hasHome: true,
    pages: [{ id: 'lookup:sites', name: 'Headhunter - PoE Wiki' }, { id: 'page:1', name: 'A page with a really long name that has to be cut short' }] })`);
  await run(`document.getElementById('tool-add').click()`);
  await shot('tools-open');
  assert.equal(await run(`document.documentElement.scrollWidth <= innerWidth`), true);
  const pick = async (name, tree = 'note-tree') => {
    await run(`[...document.querySelectorAll('#${tree} button')].find((b) => b.querySelector('.name').innerText === '${name}').click()`);
    await sleep(150);
  };
  await run(`document.querySelector('[data-tab=regex]').click()`);
  await sleep(600);
  await shot('regex-start');
  await pick('Maps', 'regex-tree');
  await pick('Safe for RF', 'regex-tree');
  await sleep(500);
  await shot('regex-maps');
  await pick('Beasts', 'regex-tree');
  await pick('Worth selling', 'regex-tree');
  await sleep(500);
  await run(`document.getElementById('regex-worth-pick').click()`);
  await shot('regex-beasts');
  await pick('Waystones', 'regex-tree');
  await pick('Breach tablet', 'regex-tree');
  await sleep(500);
  await shot('regex-tablet');
  assert.equal(await run(`document.querySelector('.kind-field select').value`), 'Breach Tablet');
  assert.equal(await run(`document.querySelectorAll('#regex-options .pick').length < 40`), true); // 29 of the 83 can be on one
  assert.equal(await run(`document.documentElement.scrollWidth <= innerWidth && document.getElementById('regex-builder').scrollWidth <= document.getElementById('regex-builder').clientWidth`), true);
  await run(`document.querySelector('[data-tab=notes]').click()`);
  await sleep(200);
  await pick('Builds');
  await pick('RF Chieftain');
  await shot('notes-folder');
  await pick('Crafting');
  await pick('Boots');
  await shot('notes-open');
  assert.equal(await run(`document.documentElement.scrollWidth <= innerWidth && document.getElementById('note-tree').scrollWidth <= document.getElementById('note-tree').clientWidth`), true);
  await run(`(() => { const s = document.getElementById('note-search'); s.value = 'essence'; s.dispatchEvent(new Event('input')); document.getElementById('note-delete').click(); })()`);
  await shot('notes-search');
  await run(`document.querySelector('[data-tab=settings]').click()`);
  await shot('settings-new');

  // The strip over the game, in the hideout during a mapping session, with a price alert.
  const stripWin = new BrowserWindow({
    show: false, width: 900, height: 140, frame: false, transparent: true, useContentSize: true,
    webPreferences: { preload, offscreen: true, contextIsolation: true, sandbox: true },
  });
  stripWin.webContents.on('console-message', (e) => { if (e.level === 'error') { problems.push(e.message); console.error(e.message); } });
  await stripWin.loadFile(path.resolve('dist/index.html'), { hash: 'strip' });
  await sleep(800);
  const stripText = await stripWin.webContents.executeJavaScript(`document.getElementById('strip').innerText`);
  assert.match(stripText, /2 maps · loot 25\.8 div · 6\d\.\d div an hour/, stripText);
  assert.match(stripText, /Mirror Shard up 13%: 45\.9 div to 52 div/, stripText);
  fs.writeFileSync('tests/shots/strip-mapping.png', (await stripWin.webContents.capturePage()).toPNG());

  // The quick bar, on its own as it is over the game.
  const barWin = new BrowserWindow({
    show: false, width: 700, height: 720, frame: false, useContentSize: true,
    webPreferences: { preload, offscreen: true, contextIsolation: true, sandbox: true },
  });
  barWin.webContents.on('console-message', (e) => { if (e.level === 'error') { problems.push(e.message); console.error(e.message); } });
  await barWin.loadFile(path.resolve('dist/index.html'), { hash: 'bar' });
  await sleep(500);
  const barRun = (code) => barWin.webContents.executeJavaScript(code);
  const barShot = async (name) => {
    await sleep(300);
    const r = await barRun(`JSON.parse(JSON.stringify(document.getElementById('bar').getBoundingClientRect()))`);
    fs.writeFileSync(`tests/shots/${name}.png`, (await barWin.webContents.capturePage({ x: 0, y: 0, width: Math.ceil(r.width), height: Math.ceil(r.height) })).toPNG());
  };
  await barShot('bar');
  await barRun(`[...document.querySelectorAll('.bar-row button')].find((b) => b.innerText === 'Rolling').click()`);
  await barShot('bar-open');
  assert.equal(await barRun(`[...document.querySelectorAll('.bar-menu button')].map((b) => b.disabled).join()`), 'false,true');
  await barRun(`[...document.querySelectorAll('.bar-row button')].find((b) => b.innerText === 'Edit').click()`);
  await barShot('bar-edit');
  assert.equal(await barRun(`document.querySelectorAll('.edit-group').length`), 3);
  assert.deepEqual(problems, []);
  console.log('Pictures saved');
}

setTimeout(() => {
  console.error('This took longer than 30 seconds');
  app.exit(1);
}, 30_000);

// Electron isn't ready until this file has finished loading, so don't await this.
app.whenReady().then(main).then(() => app.exit(0), (err) => {
  console.error(err);
  app.exit(1);
});
