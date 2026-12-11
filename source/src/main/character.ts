// The Character tab: when Path of Building (PoE2) imports a character, it saves what GGG sent as
// poe_api_response.json in its folder. Toolbelt watches that file, keeps a copy of the last character, and runs PoB's
// own calculations on it without opening PoB (static/pob/character.lua, with a small LuaJIT that uses PoB's lua51.dll).
// It only reads PoB's folder. It never sees or sends your Path of Exile login: PoB does the import.
import { app, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { damageOf, mainSkill, makeSheet, readGear, type CharacterSheet, type CharacterState, type PobResult } from '../shared/character.ts';
import { judge, type Comparison, type PobCompare } from '../shared/compare.ts';

const RESPONSE = 'poe_api_response.json';
const EXE = 'Path of Building-PoE2.exe';

/** Where the bundled LuaJIT and script are: beside the app when installed, in static/pob while developing. */
const luaDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'pob') : path.join(app.getAppPath(), 'static', 'pob'));

export const defaultPobDir = () => path.join(app.getPath('appData'), 'Path of Building Community (PoE2)');
const isPob = (dir: string) => ['Launch.lua', 'lua51.dll', path.join('Modules', 'Main.lua')].every((f) => fs.existsSync(path.join(dir, f)));
const pobVersion = (dir: string) => {
  try {
    return /<Version[^>]*number="([^"]+)"/.exec(fs.readFileSync(path.join(dir, 'manifest.xml'), 'utf8'))?.[1] ?? '';
  } catch {
    return '';
  }
};

/** How long PoB stays loaded for comparisons after the last one. It takes a few seconds to load and ~300 MB to keep. */
const COMPARE_IDLE = 15 * 60_000;

export function createCharacter(options: {
  dataDir: string; chosenDir: () => string; send: (state: CharacterState) => void;
  /** The skill chosen on the Character tab, by character name. */
  mainSkills: () => Record<string, string>;
  /** Tests point this at a character file of their own instead of PoB's. */
  responseFile?: string;
}) {
  const savedChar = path.join(options.dataDir, 'character.json');
  const savedSheet = path.join(options.dataDir, 'character-sheet.json');
  let state: CharacterState = { working: false };
  try {
    state.sheet = JSON.parse(fs.readFileSync(savedSheet, 'utf8')) as CharacterSheet;
    // Sheets saved by older versions lack some of the gear's details, which come straight from GGG's data.
    const char = JSON.parse(fs.readFileSync(savedChar, 'utf8')).character;
    if (char?.equipment) state.sheet.gear = readGear(char.equipment);
  } catch { /* nothing imported yet */ }
  let watching: string | undefined;
  let lastText = '';
  let again = false;

  const publish = (patch: Partial<CharacterState>) => {
    state = { ...state, ...patch };
    options.send(state);
  };
  const responseFile = () => options.responseFile ?? (state.pobDir ? path.join(state.pobDir, RESPONSE) : undefined);

  /** Runs PoB on the saved character. A request while it's running runs once more after it. */
  async function calculate() {
    if (state.working) { again = true; return; }
    const dir = state.pobDir;
    if (!dir) return;
    let char: any;
    try {
      char = JSON.parse(await fs.promises.readFile(savedChar, 'utf8')).character;
    } catch {
      return; // nothing imported yet
    }
    publish({ working: true, problem: undefined });
    const resultFile = path.join(options.dataDir, 'pob-result.json');
    await fs.promises.rm(resultFile, { force: true });
    const problem = await new Promise<string | undefined>((done) => {
      const child = spawn(path.join(luaDir(), 'luajit.exe'), [path.join(luaDir(), 'character.lua'), savedChar, resultFile], {
        cwd: dir, stdio: 'ignore', windowsHide: true, timeout: 90_000,
        env: { ...process.env, PATH: `${dir};${process.env.PATH ?? ''}`, TOOLBELT_POB_USER: path.join(options.dataDir, 'pob') },
      });
      child.on('error', (err) => done(`Couldn't run Path of Building's calculations: ${err.message}`));
      child.on('exit', (code, signal) => done(signal ? 'Path of Building took too long to work out this character.' : code ? `Path of Building stopped with error ${code}.` : undefined));
    });
    let result: PobResult | undefined;
    try {
      result = JSON.parse(await fs.promises.readFile(resultFile, 'utf8')) as PobResult;
    } catch { /* reported below */ }
    if (!result || result.error || problem) {
      // PoB keeps a downloaded update in Update/ until it's next opened, and a new league's characters need it.
      const updateWaiting = fs.existsSync(path.join(dir, 'Update', 'opFile.txt'));
      publish({
        working: false,
        problem: updateWaiting ? 'Path of Building has an update waiting, which this character may need. Open Path of Building to install it, then import your character again.'
          : result?.error ? `Path of Building couldn't read this character: ${result.error}` : problem ?? 'Path of Building finished without a result.',
      });
    } else {
      // If GGG's character data changes shape, say so rather than stay on "Working it out" for good.
      try {
        const importedAt = (await fs.promises.stat(savedChar)).mtimeMs;
        const sheet = makeSheet(char, result, importedAt, Date.now());
        await fs.promises.writeFile(savedSheet, JSON.stringify(sheet)).catch((err) => console.error(err));
        stopComparing(); // it has the old character loaded
        publish({ working: false, sheet });
      } catch (err) {
        console.error(err);
        publish({ working: false, problem: `Toolbelt couldn't read this character's data, which may have changed with a game update: ${(err as Error).message}` });
      }
    }
    if (again) { again = false; void calculate(); }
  }

  // ---- Comparing items: PoB stays loaded with the character, and answers each item in a few milliseconds ----

  type Server = { child: ReturnType<typeof spawn>; ready: Promise<string | undefined>; waiting: Map<number, (r: PobCompare) => void> };
  let server: Server | undefined;
  let requestId = 0;
  let idleTimer: NodeJS.Timeout | undefined;

  function stopComparing() {
    clearTimeout(idleTimer);
    const s = server;
    server = undefined;
    if (!s) return;
    for (const done of s.waiting.values()) done({ error: 'Path of Building was stopped.' });
    s.child.kill();
  }

  function startComparing(dir: string): Server {
    const child = spawn(path.join(luaDir(), 'luajit.exe'), [path.join(luaDir(), 'character.lua'), savedChar, '-', 'serve'], {
      cwd: dir, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
      env: { ...process.env, PATH: `${dir};${process.env.PATH ?? ''}`, TOOLBELT_POB_USER: path.join(options.dataDir, 'pob') },
    });
    const waiting = new Map<number, (r: PobCompare) => void>();
    let loaded: (problem?: string) => void = () => {};
    const ready = new Promise<string | undefined>((done) => { loaded = done; });
    const s: Server = { child, ready, waiting };
    readline.createInterface({ input: child.stdout! }).on('line', (line) => {
      if (!line.startsWith('@@')) return; // PoB prints other things too
      let msg: PobCompare & { ready?: boolean };
      try { msg = JSON.parse(line.slice(2)); } catch { return; }
      if (msg.id !== undefined) {
        waiting.get(msg.id)?.(msg);
        waiting.delete(msg.id);
      } else {
        loaded(msg.ready ? undefined : msg.error ?? 'Path of Building couldn\'t load this character.');
      }
    });
    const ended = (problem: string) => {
      loaded(problem);
      for (const done of waiting.values()) done({ error: problem });
      waiting.clear();
      if (server === s) server = undefined;
    };
    child.on('error', (err) => ended(`Couldn't run Path of Building's calculations: ${err.message}`));
    child.on('exit', () => ended('Path of Building stopped.'));
    child.stdin!.on('error', () => { /* it exited; reported above */ });
    return s;
  }

  /** How the item would change the character in each slot it fits. */
  async function compare(text: string): Promise<Comparison> {
    const none = (error: string): Comparison => ({ item: { name: '', rarity: '' }, slots: [], error });
    const sheet = state.sheet;
    const dir = state.pobDir;
    if (!dir || !sheet) return none('Import your character in Path of Building to compare items with your gear.');
    if (!fs.existsSync(savedChar)) return none('Import your character in Path of Building again to compare items.');
    const skill = mainSkill(sheet.skills.filter((s) => damageOf(s) > 0), options.mainSkills()[sheet.character.name]);
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stopComparing, COMPARE_IDLE);
    server ??= startComparing(dir);
    const s = server;
    const problem = await s.ready;
    if (problem) {
      stopComparing();
      return none(problem);
    }
    const id = ++requestId;
    const answer = await new Promise<PobCompare>((done) => {
      const timer = setTimeout(() => { s.waiting.delete(id); done({ error: 'Path of Building took too long to compare this item.' }); }, 20_000);
      s.waiting.set(id, (r) => { clearTimeout(timer); done(r); });
      s.child.stdin!.write(`${JSON.stringify({ id, text, group: skill?.group, part: skill?.part })}\n`);
    });
    return judge(answer, skill?.name);
  }

  /** Takes a new character from PoB's file, when there is one. Its other requests, such as the character list, are skipped. */
  async function check() {
    const file = responseFile();
    if (!file) return;
    let text: string;
    try {
      text = await fs.promises.readFile(file, 'utf8');
    } catch {
      return;
    }
    if (text === lastText) return;
    lastText = text;
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      return; // PoB may still be writing it
    }
    if (!data?.character?.equipment) return;
    let saved = '';
    try { saved = await fs.promises.readFile(savedChar, 'utf8'); } catch { /* first one */ }
    if (saved === text && state.sheet) return;
    await fs.promises.mkdir(options.dataDir, { recursive: true });
    await fs.promises.writeFile(savedChar, text);
    await calculate();
  }

  return {
    state: () => state,
    async start() {
      if (watching) fs.unwatchFile(watching);
      watching = undefined;
      stopComparing();
      lastText = '';
      const chosen = options.chosenDir().trim();
      const dir = chosen || defaultPobDir();
      if (!isPob(dir)) {
        publish({
          pobDir: undefined,
          problem: chosen ? 'There\'s no Path of Building (PoE2) in that folder. It\'s the folder with Path of Building-PoE2.exe in it.'
            : 'Couldn\'t find Path of Building (PoE2). Install it from pathofbuilding.community, or choose its folder below.',
        });
        return;
      }
      publish({ pobDir: dir, problem: undefined });
      watching = responseFile()!;
      fs.watchFile(watching, { interval: 2000 }, () => void check());
      await check();
      // A new PoB version can change the numbers, so work the saved character out again.
      if (state.sheet && state.sheet.pob !== pobVersion(dir) && !state.working) await calculate();
      else if (!state.sheet) await calculate();
    },
    refresh: () => calculate(),
    compare,
    stop: stopComparing,
    async openPob() {
      if (!state.pobDir) throw new Error('Path of Building (PoE2) wasn\'t found.');
      const problem = await shell.openPath(path.join(state.pobDir, EXE));
      if (problem) throw new Error(`Windows couldn't open Path of Building. ${problem}`);
    },
  };
}
