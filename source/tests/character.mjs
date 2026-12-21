// Checks the Character tab in the real app, with the real Path of Building (PoE2): a throwaway profile reads a copy of
// the character PoB last imported (poe_api_response.json), and PoB's calculations run on it. PoB's folder is only read,
// which this checks too. Shows no windows and presses no keys, so it's safe to run while playing.
// Needs Path of Building (PoE2) installed, with a character imported at least once.
// Run: npm run character, or npm run character:exe for the installed build (which always reads PoB's own file, so it
// skips the step that changes the character).
import { execSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

const PORT = 9342;
const POB = path.join(process.env.APPDATA, 'Path of Building Community (PoE2)');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const item = (...lines) => lines.join('\r\n');
const RING = item('Item Class: Rings', 'Rarity: Rare', 'Test Loop', 'Ruby Ring', '--------', 'Requires: Level 40', '--------', 'Item Level: 80',
  '--------', '+25% to Fire Resistance (implicit)', '--------', '+80 to maximum Life', '+40% to Cold Resistance', '+38% to Lightning Resistance');
const BELT = item('Item Class: Belts', 'Rarity: Magic', 'Heavy Belt of the Whelpling', '--------', 'Item Level: 60', '--------', '+60 to maximum Life');
/** How many LuaJITs are running: Path of Building's calculations. */
const luajits = () => {
  try {
    return (execSync('tasklist /fi "imagename eq luajit.exe" /fo csv /nh').toString().match(/luajit/gi) ?? []).length;
  } catch {
    return 0;
  }
};
async function until(check, what, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await check()) return;
  throw new Error(`Timed out waiting for ${what}`);
}
async function connect(match) {
  for (let i = 0; i < 100; i++, await sleep(250)) {
    const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => []);
    const target = list.find((t) => t.url.endsWith(match));
    if (!target) continue;
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); waiting.delete(m.id); };
    const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
    return { run, send };
  }
  throw new Error(`${match} never opened`);
}
/** Every file in PoB's folder with its size and time, to show nothing was written there. */
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
  const s = fs.statSync(path.join(dir, f));
  return `${f} ${s.size} ${s.mtimeMs}`;
}).join('\n');

const response = JSON.parse(fs.readFileSync(path.join(POB, 'poe_api_response.json'), 'utf8'));
if (!response.character) {
  console.log('Skipped: Path of Building\'s last request wasn\'t a character. Import one in PoB, then run this again.');
  process.exit(0);
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbelt-character-'));
const charFile = path.join(profile, 'poe_api_response.json');
fs.writeFileSync(charFile, JSON.stringify(response));
// The game's log, as PoE writes it: the imported character has levelled up three times since the import.
const clientLog = path.join(profile, 'Client.txt');
const stamp = (d = new Date()) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${d.toTimeString().slice(0, 8)}`;
const levelLine = (name, cls, level) => `${stamp()} 818450156 3ef23181 [INFO Client 2628] : ${name} (${cls}) is now level ${level}\r\n`;
const LEVEL = response.character.level + 3;
fs.writeFileSync(clientLog, levelLine(response.character.name, response.character.class, LEVEL));
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ hotkeys: { panel: '', check: '', wiki: '' }, clientLog, setupDone: true }));
const before = snapshot(POB);
const luajitsBefore = luajits();
const exe = process.argv[2];
const app = spawn(exe ?? electron, [...(exe ? [] : ['.']), `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], {
  stdio: 'ignore', env: { ...process.env, TOOLBELT_CHARACTER_FILE: charFile },
});
let failed = false;
try {
  const panel = await connect('#panel');
  const text = (id) => panel.run(`document.getElementById('${id}').innerText`);
  await until(() => panel.run(`!!document.querySelector('nav button')`), 'the panel to load', 10000);
  assert.equal(await panel.run(`document.querySelector('nav button').dataset.tab`), 'character');
  await until(async () => (await panel.run(`document.querySelector('nav button').getAttribute('aria-selected')`)) === 'true', 'the Character tab to open first', 10000);
  const waitingForPob = () => panel.run(`/update waiting/.test(document.getElementById('char-empty-status').innerText + document.getElementById('char-status').innerText)`);
  await until(async () => !(await panel.run(`document.getElementById('char-body').hidden`)) || await waitingForPob(), 'the character sheet')
    .catch(async (err) => { throw new Error(`${err.message}. The Character tab says: ${await text('char-empty-status')} ${await text('char-status')}`); });
  // A new league's character can need PoB's update, which only installs when PoB is opened.
  if (await waitingForPob()) throw Object.assign(new Error('Skipped: Path of Building has an update waiting, and Toolbelt says so. Open PoB to install it, import the character again, then run this again.'), { skip: true });
  assert.equal(await text('char-name'), response.character.name);
  // The level comes from the game's log, and the banner says the gear is from the import.
  await until(async () => new RegExp(`level ${LEVEL}\\b`).test(await text('char-class')), `level ${LEVEL} from the game's log`, 60000);
  assert.match(await text('char-class'), /playing now/);
  assert.match(await text('char-sync'), new RegExp(`from level ${response.character.level}\\. You're level ${LEVEL} in game`));
  console.log(`ok: the game's log levels the character to ${LEVEL}: ${await text('char-sync')}`.split('\n')[0]);
  const dps = async () => Number((await text('char-dps')).replace(/,/g, ''));
  assert.ok(await dps() > 0, 'the main skill has damage');
  const options = await panel.run(`[...document.querySelectorAll('#char-skill option')].map((o) => o.value)`);
  assert.ok(options.length > 0);
  assert.match(await text('char-status'), /Worked out with PoB \d/);
  assert.match(await text('char-defences'), /Life\s+[\d,]+/);
  assert.match(await text('char-resists'), /Fire\s+-?\d+%/);
  // Suggestions wait behind a button.
  assert.equal(await panel.run(`document.getElementById('char-tips').hidden`), true);
  assert.match(await text('char-tips-toggle'), /^Suggestions \(\d+\)$/);
  await panel.run(`document.getElementById('char-tips-toggle').click()`);
  assert.equal(await panel.run(`document.getElementById('char-tips').hidden`), false);
  const tips = await panel.run(`[...document.querySelectorAll('#char-tips li')].map((li) => li.innerText)`);
  assert.ok(tips.length > 0);
  const worn = await panel.run(`document.querySelectorAll('#char-doll .slot:not(.empty)').length`);
  assert.ok(worn > 0);
  assert.ok(await panel.run(`!!document.querySelector('#char-doll .slot-caption')`), 'a weapon or armour shows its DPS or defences');
  console.log(`ok: ${await text('char-name')}, ${await text('char-class')}: ${await text('char-dps')} DPS with ${await panel.run(`document.getElementById('char-skill').value`)}, ${options.length} skills, ${worn} items worn, ${tips.length} tips`);
  for (const t of tips) console.log(`   - ${t.split('\n')[0]}`);

  // Choosing another skill shows its damage, and is saved for this character.
  if (options.length > 1) {
    const first = await dps();
    const other = options[1];
    await panel.run(`(() => { const s = document.getElementById('char-skill'); s.value = ${JSON.stringify(other)}; s.dispatchEvent(new Event('change')); })()`);
    await until(async () => (await dps()) !== first, 'the other skill\'s damage');
    await until(() => JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).mainSkills?.[response.character.name] === other, 'the choice to save');
    console.log(`ok: switching to ${other} shows ${await text('char-dps')} DPS, and the choice is saved`);
  }

  // Path of Building compares an item with the gear: the first one loads PoB, later ones are quick.
  let started = Date.now();
  const ring = await panel.run(`window.toolbelt.compareItem(${JSON.stringify(RING)})`);
  const firstMs = Date.now() - started;
  assert.equal(ring.error, undefined);
  assert.equal(ring.item.name, 'Test Loop');
  assert.deepEqual(ring.slots.map((s) => s.slot).sort(), ['Ring', 'Ring2']);
  assert.ok(ring.slots.every((s) => ['better', 'worse', 'mixed', 'same'].includes(s.verdict) && s.lines.length > 0));
  await until(async () => (await panel.run(`document.querySelector('#char-doll .best')?.dataset.slot`)) === ring.slots[0].slot, 'the ring slot to light up', 5000);
  assert.match(await text('char-compare'), /Test Loop[\s\S]*(Better|Worse|Trade-off|About the same)/);
  started = Date.now();
  const again = await panel.run(`window.toolbelt.compareItem(${JSON.stringify(RING)})`);
  const againMs = Date.now() - started;
  assert.deepEqual(again.slots.map((s) => s.changes), ring.slots.map((s) => s.changes));
  assert.ok(againMs < 2000, `the second comparison took ${againMs}ms`);
  for (const s of ring.slots) console.log(`   - ${s.name}: ${s.verdict}, ${s.changes.slice(0, 3).map((c) => c.text).join(', ')}`);
  console.log(`ok: a ring is compared in both ring slots (${firstMs}ms with loading PoB, then ${againMs}ms)`);
  const currency = await panel.run(`window.toolbelt.compareItem('Rarity: Currency\\nDivine Orb').then(() => 'compared', (e) => e.message)`);
  assert.match(currency, /Only gear you can wear/);

  // The workbench: click an item to see what each mod gives, then change it.
  const benchSlot = await panel.run(`(() => { const s = [...document.querySelectorAll('#char-doll .slot.pickable')].map((b) => b.dataset.slot);
    return ['BodyArmour', 'Gloves', 'Helm', 'Boots', 'Ring', 'Belt'].find((x) => s.includes(x)) ?? s[0]; })()`);
  started = Date.now();
  await panel.run(`document.querySelector('#char-doll [data-slot="${benchSlot}"]').click()`);
  await until(() => panel.run(`!document.getElementById('char-bench').hidden && document.querySelectorAll('#char-bench .bench-mod').length > 0
    && !/Working out what each mod/.test(document.getElementById('char-bench').innerText)`), 'the workbench', 30000);
  assert.equal(await panel.run(`document.getElementById('char-compare').hidden`), true, 'the workbench takes the comparison\'s place');
  assert.ok(await panel.run(`document.querySelector('#char-doll .picked')?.dataset.slot === ${JSON.stringify(benchSlot)}`));
  const rows = await panel.run(`[...document.querySelectorAll('#char-bench .bench-mod')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
  assert.ok(rows.some((r) => /Gives [+−]/.test(r)), rows.join('\n'));
  console.log(`ok: the workbench shows the ${benchSlot}'s mods in ${Date.now() - started}ms`);
  for (const r of rows) console.log(`   - ${r}`);
  // Taking a mod off works the item out without it.
  await panel.run(`document.querySelector('#char-bench .bench-mod .bench-line button').click()`);
  await until(() => panel.run(`/With your changes/.test(document.getElementById('char-bench').innerText)`), 'the changed item', 20000);
  const changes = await panel.run(`document.querySelector('#char-bench .bench-result').innerText`);
  assert.ok(/[+−]/.test(changes) || /No change/.test(changes), changes);
  console.log(`ok: without its first mod: ${changes.replace(/\s+/g, ' ')}`);
  // A new tier, picked from the list.
  const picked = await panel.run(`(() => { const s = document.querySelector('#char-bench .bench-mod.edited select, #char-bench .bench-mod:not(.removed) .bench-controls select');
    if (!s || s.options.length < 2) return ''; s.value = s.options[0].value; s.dispatchEvent(new Event('change')); return s.options[0].text; })()`);
  if (picked) {
    await until(() => panel.run(`/With your changes/.test(document.getElementById('char-bench').innerText) && !/Working it out/.test(document.getElementById('char-bench').innerText)`), 'the new tier', 20000);
    console.log(`ok: picking ${picked.split(':')[0]}: ${(await panel.run(`document.querySelector('#char-bench .bench-result').innerText`)).replace(/\s+/g, ' ')}`);
  }

  // The upgrade finder goes through every item.
  started = Date.now();
  await panel.run(`document.getElementById('char-find-upgrades').click()`);
  await until(() => panel.run(`!document.getElementById('char-upgrades').hidden && !/Checking your/.test(document.getElementById('char-upgrades').innerText)`), 'the upgrades', 120000);
  const found = await panel.run(`[...document.querySelectorAll('#char-upgrades tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
  assert.ok(found.length > 0 || /Nothing on your gear/.test(await text('char-upgrades')), await text('char-upgrades'));
  console.log(`ok: the upgrade finder found ${found.length} upgrades in ${Date.now() - started}ms`);
  for (const r of found.slice(0, 5)) console.log(`   - ${r}`);
  if (found.length) {
    await panel.run(`document.querySelector('#char-upgrades tbody tr').click()`);
    await until(() => panel.run(`/With your changes/.test(document.getElementById('char-bench').innerText) && !/Working it out/.test(document.getElementById('char-bench').innerText)`), 'the upgrade in the workbench', 20000);
    console.log(`ok: clicking the top upgrade tries it: ${(await panel.run(`document.querySelector('#char-bench .bench-result').innerText`)).replace(/\s+/g, ' ')}`);
  }

  // Playing another character: the banner says so and offers to get it.
  fs.appendFileSync(clientLog, levelLine('SomeoneElse', 'Deadeye', 54));
  await until(async () => /You're playing SomeoneElse \(Deadeye, level 54\)/.test(await text('char-sync')), 'the other character', 10000);
  assert.match(await text('char-sync'), /Get SomeoneElse from Path of Building/);  console.log(`ok: playing another character: ${(await text('char-sync')).split('\n')[0]}`);

  // A new import (here, the same character without a belt) updates the sheet by itself.
  if (!exe) {
    const beltless = { character: { ...response.character, equipment: response.character.equipment.filter((e) => e.inventoryId !== 'Belt') } };
    fs.writeFileSync(charFile, JSON.stringify(beltless));
    await until(async () => (await text('char-tips')).includes('Belt'), 'the new import', 60000);
    assert.equal(await panel.run(`document.querySelector('#char-doll [data-slot=Belt]').className`), 'slot empty');
    console.log('ok: a new import updates the sheet, and an empty belt slot is a tip');
    // PoB is loaded again with the new character, so a belt goes in the empty slot.
    const belt = await panel.run(`window.toolbelt.compareItem(${JSON.stringify(BELT)})`);
    assert.equal(belt.error, undefined);
    assert.equal(belt.slots[0].slot, 'Belt');
    assert.equal(belt.slots[0].replacing, undefined);
    assert.ok(belt.slots[0].changes.some((c) => /life/.test(c.text) && c.good), JSON.stringify(belt.slots[0].changes));
    console.log(`ok: after a new import, a belt goes in the empty belt slot: ${belt.slots[0].changes.map((c) => c.text).join(', ')}`);
  }

  assert.equal(snapshot(POB), before, 'nothing in Path of Building\'s folder changed');
  console.log('ok: Path of Building\'s folder is unchanged');

  console.log('Character test passed');
} catch (err) {
  if (err.skip) console.log(err.message);
  else {
    failed = true;
    console.error(err);
  }
} finally {
  app.kill();
  await sleep(1500);
  // Path of Building stops when Toolbelt does, even when it's killed.
  if (!failed) {
    await until(() => luajits() <= luajitsBefore, 'Path of Building to stop', 10000).catch((err) => { failed = true; console.error(err); });
    if (!failed) console.log('ok: Path of Building stopped with Toolbelt');
  }
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);
