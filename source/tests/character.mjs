// Checks the Character tab in the real app, with the real Path of Building (PoE2): a throwaway profile reads a copy of
// the character PoB last imported (poe_api_response.json), and PoB's calculations run on it. PoB's folder is only read,
// which this checks too. Shows no windows and presses no keys, so it's safe to run while playing.
// Needs Path of Building (PoE2) installed, with a character imported at least once.
// Run: npm run character, or npm run character:exe for the installed build (which always reads PoB's own file, so it
// skips the step that changes the character).
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

const PORT = 9342;
const POB = path.join(process.env.APPDATA, 'Path of Building Community (PoE2)');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ hotkeys: { panel: '', check: '', wiki: '' } }));
const before = snapshot(POB);
const exe = process.argv[2];
const app = spawn(exe ?? electron, [...(exe ? [] : ['.']), `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], {
  stdio: 'ignore', env: { ...process.env, TOOLBELT_CHARACTER_FILE: charFile },
});
let failed = false;
try {
  const panel = await connect('#panel');
  const text = (id) => panel.run(`document.getElementById('${id}').innerText`);
  assert.equal(await panel.run(`document.querySelector('nav button').dataset.tab`), 'character');
  await until(async () => (await panel.run(`document.querySelector('nav button').getAttribute('aria-selected')`)) === 'true', 'the Character tab to open first', 10000);
  await until(async () => !(await panel.run(`document.getElementById('char-body').hidden`)), 'the character sheet');
  assert.equal(await text('char-name'), response.character.name);
  assert.match(await text('char-class'), new RegExp(`level ${response.character.level}`));
  const dps = async () => Number((await text('char-dps')).replace(/,/g, ''));
  assert.ok(await dps() > 0, 'the main skill has damage');
  const options = await panel.run(`[...document.querySelectorAll('#char-skill option')].map((o) => o.value)`);
  assert.ok(options.length > 0);
  assert.match(await text('char-status'), /Worked out with PoB \d/);
  assert.match(await text('char-defences'), /Life\s+[\d,]+/);
  assert.match(await text('char-resists'), /Fire\s+-?\d+%/);
  const tips = await panel.run(`[...document.querySelectorAll('#char-tips li')].map((li) => li.innerText)`);
  assert.ok(tips.length > 0);
  const weapons = await panel.run(`document.querySelectorAll('#char-weapons li.gear').length`);
  console.log(`ok: ${await text('char-name')}, ${await text('char-class')}: ${await text('char-dps')} DPS with ${await panel.run(`document.getElementById('char-skill').value`)}, ${options.length} skills, ${weapons} weapons, ${tips.length} tips`);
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

  // A new import (here, the same character without a belt) updates the sheet by itself.
  if (!exe) {
  const beltless = { character: { ...response.character, equipment: response.character.equipment.filter((e) => e.inventoryId !== 'Belt') } };
  fs.writeFileSync(charFile, JSON.stringify(beltless));
  await until(async () => (await text('char-tips')).includes('Belt'), 'the new import', 60000);
  assert.ok(!(await text('char-gear')).includes('\nBelt\n'));
  console.log('ok: a new import updates the sheet, and an empty belt slot is a tip');
  }

  assert.equal(snapshot(POB), before, 'nothing in Path of Building\'s folder changed');
  console.log('ok: Path of Building\'s folder is unchanged');

  console.log('Character test passed');
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  app.kill();
  await sleep(1500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);
