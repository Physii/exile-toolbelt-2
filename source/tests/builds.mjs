// Checks the Builds tab in the real app, with the real Path of Building (PoE2): a throwaway profile imports the
// character PoB last imported, then a public build from pob.codes is worked out and shown next to it. Needs the
// internet (pob.codes), Path of Building (PoE2) and a character imported in it at least once. PoB's folder is only
// read, which this checks too. Shows no windows and presses no keys. A new profile opens on the setup page first,
// which this checks as well.
// Run: npm run builds, or npm run builds:exe for the installed build. (npm run shots takes the tab's picture.)
import { execSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

const PORT = 9343;
const POB = path.join(process.env.APPDATA, 'Path of Building Community (PoE2)');
/** A public Ice Shot Deadeye build, shared on pob.codes. */
const LINK = 'https://pob.codes/b/1Z9BxzivEci';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const luajits = () => {
  try { return (execSync('tasklist /fi "imagename eq luajit.exe" /fo csv /nh').toString().match(/luajit/gi) ?? []).length; } catch { return 0; }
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
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
  const s = fs.statSync(path.join(dir, f));
  return `${f} ${s.size} ${s.mtimeMs}`;
}).join('\n');

const response = JSON.parse(fs.readFileSync(path.join(POB, 'poe_api_response.json'), 'utf8'));
if (!response.character) {
  console.log('Skipped: Path of Building\'s last request wasn\'t a character. Import one in PoB, then run this again.');
  process.exit(0);
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbelt-builds-'));
const charFile = path.join(profile, 'poe_api_response.json');
fs.writeFileSync(charFile, JSON.stringify(response));
const clientLog = path.join(profile, 'Client.txt'); // an empty game log, so the real one isn't read
fs.writeFileSync(clientLog, '');
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ hotkeys: { panel: '', check: '', wiki: '' }, clientLog }));
const before = snapshot(POB);
const luajitsBefore = luajits();
const exe = process.argv[2]; // the installed build, which always reads PoB's own file
const app = spawn(exe ?? electron, [...(exe ? [] : ['.']), `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], {
  stdio: 'ignore', env: { ...process.env, TOOLBELT_CHARACTER_FILE: charFile },
});
let failed = false;
try {
  const panel = await connect('#panel');
  const text = (id) => panel.run(`document.getElementById('${id}').innerText`);
  await until(() => panel.run(`!!document.querySelector('nav button')`), 'the panel to load', 10000);

  // The setup page comes first, and finds the game's log and Path of Building.
  assert.equal(await panel.run(`document.getElementById('setup').classList.contains('on')`), true);
  await until(async () => (await panel.run(`document.querySelectorAll('#setup-steps .setup-step.ok').length`)) === 2, 'the log and PoB to be found', 20000)
    .catch(async (err) => { throw new Error(`${err.message}. The setup page says: ${await text('setup-steps')}`); });
  const steps = await text('setup-steps');
  assert.match(steps, /The game's log Done[\s\S]*Found: .*Client\.txt/);
  assert.match(steps, /Path of Building \(PoE 2\) Done/);
  assert.match(steps, /League[\s\S]*Hotkeys[\s\S]*Price check the item under the cursor[\s\S]*Stream overlay/);
  await panel.run(`document.getElementById('setup-done').click()`);
  await until(() => panel.run(`document.getElementById('character').classList.contains('on')`), 'the Character tab after setup');
  await until(() => JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).setupDone === true, 'setup to be saved as done');
  // Settings can open it again.
  await panel.run(`document.getElementById('run-setup').click()`);
  assert.equal(await panel.run(`document.getElementById('setup').classList.contains('on')`), true);
  console.log('ok: the setup page comes first, finds the log and PoB, and Done saves it and opens the Character tab');

  await until(async () => !(await panel.run(`document.getElementById('char-body').hidden`)), 'the character sheet');
  await panel.run(`document.querySelector('[data-tab=builds]').click()`);
  assert.equal(await panel.run(`document.getElementById('builds').classList.contains('on')`), true);
  assert.match(await text('bc-compare'), /Add a build on the right/);
  assert.match(await text('bc-ninja'), /^Browse .*builds on poe\.ninja$/);

  // poe.ninja's own links are turned down with a way to get the code instead.
  const ninja = await panel.run(`window.toolbelt.addBuild('https://poe.ninja/poe2/pob/abc')`);
  assert.match(ninja.error, /copy the code/);
  assert.equal((await panel.run(`window.toolbelt.addBuild('not a build')`)).error.length > 0, true);
  console.log('ok: poe.ninja links and text that isn\'t a build are turned down with a reason');

  // A link from pob.codes, as a user pastes it.
  await panel.run(`(() => { document.getElementById('bc-code').value = ${JSON.stringify(LINK)}; document.getElementById('bc-form').requestSubmit(); })()`);
  await until(() => panel.run(`!!document.querySelector('.bc-table')`), 'the build next to the character', 120000)
    .catch(async (err) => { throw new Error(`${err.message}. The tab says: ${await text('bc-status')}`); });
  const rows = await panel.run(`[...document.querySelectorAll('.bc-table tbody tr')].map((r) => [...r.children].map((c) => c.innerText))`);
  const row = (label) => rows.find((r) => r[0].startsWith(label));
  assert.ok(row('Life') && Number(row('Life')[2].replace(/,/g, '')) > 0, 'their life');
  assert.match(row('DPS')[0], /Ice Shot/);
  assert.ok(Number(row('DPS')[2].replace(/,/g, '')) > 0, 'their DPS');
  assert.match(await text('bc-compare'), /Uniques[\s\S]*Keystones[\s\S]*Supports/);
  assert.match(await text('bc-list'), /Ice Shot Deadeye/);
  assert.equal(await panel.run(`document.getElementById('bc-code').value`), '');
  for (const r of rows) console.log(`   ${r.join(' | ')}`);
  console.log(`ok: ${LINK} is worked out by PoB and shown next to ${response.character.name}`);

  // It's kept, renamed and removed.
  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'builds.json'), 'utf8'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].source, LINK);
  assert.ok(!JSON.stringify(saved).includes('<PathOfBuilding2'), 'keeps PoB\'s numbers, not the build');
  await panel.run(`window.toolbelt.renameBuild(${JSON.stringify(saved[0].id)}, 'Volta Ice Shot')`);
  await until(async () => /Volta Ice Shot/.test(await text('bc-list')), 'the new name');
  await panel.run(`window.toolbelt.removeBuild(${JSON.stringify(saved[0].id)})`);
  await until(async () => /Add a build on the right/.test(await text('bc-compare')), 'the build to go');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile, 'builds.json'), 'utf8')), []);
  assert.deepEqual(fs.readdirSync(profile).filter((f) => /^build-/.test(f)), [], 'no files left over');
  console.log('ok: the build is saved, renamed and removed');
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  app.kill();
  await sleep(1500);
  const after = snapshot(POB);
  if (after !== before) { failed = true; console.error('Path of Building\'s folder changed.'); } else console.log('ok: Path of Building\'s folder is unchanged');
  if (luajits() > luajitsBefore) { failed = true; console.error('A LuaJIT was left running.'); }
  fs.rmSync(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
