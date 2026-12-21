// Checks the leveling companion in the real app: a throwaway profile follows a stand-in Client.txt while lines are
// added to it, the way PoE 2 writes them. Shows no windows and presses no keys, so it's safe to run while playing.
// Run: npm run leveling
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

const PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await check()) return;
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

const stamp = (d) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${d.toTimeString().slice(0, 8)}`;
const line = (minutesAgo, text) => `${stamp(new Date(Date.now() - minutesAgo * 60000))} 1056111625 3ef23365 ${text}\r\n`;
const enter = (minutesAgo, id, level, seed = 2913) => line(minutesAgo, `[DEBUG Client 12032] Generating level ${level} area "${id}" with seed ${seed}`);
const levelUp = (minutesAgo, level) => line(minutesAgo, `[INFO Client 12032] : Kiwi (Huntress) is now level ${level}`);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbelt-leveling-'));
const log = path.join(profile, 'Client.txt');
fs.writeFileSync(log, 'older lines\r\n'.repeat(5) + enter(40, 'G1_1', 1) + levelUp(35, 2) + enter(30, 'G1_town', 15));
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ hotkeys: { panel: '', check: '', wiki: '' }, clientLog: log, setupDone: true }));
const app = spawn(electron, ['.', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], { stdio: 'ignore' });
let failed = false;
try {
  const panel = await connect('#panel');
  const strip = await connect('#strip');
  // The tabs answer clicks once the panel has started, which shows the first tab.
  await until(() => panel.run(`!!document.querySelector('nav button[aria-selected=true]')`), 'the panel to start');
  await panel.run(`document.querySelector('[data-tab=leveling]').click()`);
  const text = (id) => panel.run(`document.getElementById('${id}').innerText`);
  await until(async () => (await text('lev-here')).includes('Clearfell Encampment'), 'the town to show');
  assert.match(await text('lev-here'), /Act 1 · area level 15 · town/);
  assert.match(await text('lev-here'), /Kiwi \(Huntress\), level 2 — 13 levels below this area/);
  // The town leads back to The Riverbank, on to Clearfell, and to Act 2.
  const next = (await text('lev-next')).split('\n').map((l) => l.trim());
  assert.equal(next.length, 3, next.join(' / '));
  assert.ok(next.includes('The Riverbank level 1'), next.join(' / '));
  assert.match(await text('lev-clock'), /^4[01]:\d\d$/); // started in The Riverbank 40 minutes ago
  assert.match(await text('lev-log'), /Following .*Client\.txt/);
  console.log('ok: it finds the area, level and run from the end of the log');

  // New lines are picked up within a second or two.
  fs.appendFileSync(log, levelUp(1, 12) + enter(1, 'G1_4', 4) + enter(0, 'G2_1', 16));
  await until(async () => (await text('lev-here')).includes('Vastiri Outskirts') || (await text('lev-here')).includes('Act 2'), 'the new act');
  assert.match(await text('lev-splits'), /Act 1\s+\d+:\d\d\s+Act 2\s+0:\d\d/);
  console.log('ok: new lines are followed, and entering Act 2 is a split');

  // A note for this area is saved, and its first line goes on the strip.
  await panel.run(`(() => { const t = document.getElementById('lev-note'); t.focus(); t.value = 'Go north for the waypoint\\nthen the boss'; t.dispatchEvent(new Event('input')); t.blur(); })()`);
  await until(() => JSON.parse(fs.readFileSync(path.join(profile, 'leveling.json'), 'utf8')).notes?.G2_1 === 'Go north for the waypoint\nthen the boss', 'the note to save');
  await until(async () => (await strip.run(`document.getElementById('strip').innerText`)).includes('Go north for the waypoint'), 'the strip');
  const stripText = await strip.run(`document.getElementById('strip').innerText`);
  assert.match(stripText, /Act 2 · level 16/);
  assert.doesNotMatch(stripText, /then the boss/);
  console.log(`ok: notes are saved per area, and the strip shows: ${stripText.replace(/\s+/g, ' ')}`);

  // The strip is off by default, and turning it on is saved.
  assert.equal(await panel.run(`document.getElementById('lev-strip').checked`), false);
  await panel.run(`document.getElementById('lev-strip').click()`);
  await until(() => JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).showStrip === true, 'the setting to save');
  console.log('ok: the strip setting is saved');

  // The act checklist: this character has been to one Act 2 area so far.
  assert.match(await text('lev-act-title'), /^Act 2: 1 of \d+ areas$/);
  assert.match(await panel.run(`document.querySelector('#lev-act li.here').innerText`), /Vastiri Outskirts/);
  console.log(`ok: the act checklist: ${await text('lev-act-title')}`);

  // Mapping: two maps with a hideout trip in the first, then the hideout.
  fs.appendFileSync(log, enter(0, 'MapSinkhole', 79, 11) + enter(0, 'HideoutCanal', 65, 1) + enter(0, 'MapSinkhole', 79, 11)
    + enter(0, 'MapBloomingField', 80, 12) + enter(0, 'HideoutCanal', 65, 1));
  // The session is on the Endgame tab.
  await panel.run(`document.querySelector('[data-tab=endgame]').click()`);
  const maps = () => panel.run(`[...document.querySelectorAll('#eg-session .eg-maps tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
  await until(async () => (await maps()).length === 2, 'the mapping session');
  assert.match(await text('eg-session'), /Maps\s+2\b/);
  assert.match((await maps()).join(' / '), /^Blooming Field 80 .* \/ Sinkhole 79 /);
  console.log(`ok: maps are counted on the Endgame tab, with a hideout trip in the same map: ${(await maps()).join(' / ')}`);
  await panel.run(`document.querySelector('[data-tab=leveling]').click()`);

  // In the hideout, the strip also shows prices.
  await until(async () => /1 div = \d+ ex/.test(await strip.run(`document.getElementById('strip').innerText`)), 'prices on the strip', 30000);
  const stripLines = await strip.run(`[...document.querySelectorAll('.strip-prices')].map((n) => n.innerText)`);
  assert.equal(stripLines[0], '2 maps'); // no loot checked yet
  console.log(`ok: the strip shows maps and prices while mapping: ${stripLines.join(' / ')}`);

  // A wrong path says what to do.
  await panel.run(`(() => { document.getElementById('lev-path').value = 'C:\\\\nowhere\\\\Client.txt'; document.getElementById('lev-path-form').requestSubmit(); })()`);
  await until(async () => /There's no file at that path/.test(await text('lev-log')), 'the warning');
  console.log('ok: a wrong path says what to do');
  await panel.run(`(() => { document.getElementById('lev-path').value = ${JSON.stringify(log)}; document.getElementById('lev-path-form').requestSubmit(); })()`);
  await until(async () => /Following/.test(await text('lev-log')), 'the log again');
  // Reading the log again doesn't count anything twice, and the hideout has no act checklist.
  await sleep(1500);
  assert.equal((await maps()).length, 2);
  assert.equal(await panel.run(`document.getElementById('lev-act-box').hidden`), true);
  console.log('ok: reading the log again counts nothing twice');

  const shot = await panel.send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync('tests/shots', { recursive: true });
  fs.writeFileSync('tests/shots/leveling.png', Buffer.from(shot.data, 'base64'));
  console.log('Leveling test passed');
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  app.kill();
  await sleep(1500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);
