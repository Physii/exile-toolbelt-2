// The Character tab: when Path of Building (PoE2) imports a character, it saves what GGG sent as
// poe_api_response.json in its folder. Toolbelt watches that file, keeps a copy of the last character, and runs PoB's
// own calculations on it without opening PoB (static/pob/character.lua, with a small LuaJIT that uses PoB's lua51.dll).
// It only reads PoB's folder. It never sees or sends your Path of Exile login: PoB does the import.
import { app, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { damageOf, mainSkill, makeSheet, readGear, type CharacterSheet, type CharacterState, type PobResult } from '../shared/character.ts';
import { judge, type Comparison, type PobCompare } from '../shared/compare.ts';
import { affixRefs, type Edit, type ItemMods, type Playing, type Tried } from '../shared/workbench.ts';
import { EQUIP_SLOTS, withEquipped, type Equipped } from '../shared/equip.ts';

const RESPONSE = 'poe_api_response.json';
const EXE = 'Path of Building-PoE2.exe';

/** Where the bundled LuaJIT and script are: beside the app when installed, in static/pob while developing. */
export const luaDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'pob') : path.join(app.getAppPath(), 'static', 'pob'));

export const defaultPobDir = () => path.join(app.getPath('appData'), 'Path of Building Community (PoE2)');
const isPob = (dir: string) => ['Launch.lua', 'lua51.dll', path.join('Modules', 'Main.lua')].every((f) => fs.existsSync(path.join(dir, f)));

/** A command's output, or nothing if it fails. */
const output = (file: string, args: string[]) => new Promise<string>((done) => {
  execFile(file, args, { windowsHide: true, timeout: 10_000 }, (err, stdout) => done(err ? '' : String(stdout)));
});
const UNINSTALL_KEY = 'Microsoft\\Windows\\CurrentVersion\\Uninstall\\Path of Building Community (PoE2)';

/** Reads the folder out of `reg query ... /v InstallLocation`. */
export const installLocation = (regOutput: string) =>
  /InstallLocation\s+REG_\w+\s+(.+)/.exec(regOutput)?.[1].trim().replace(/^"(.*)"$/, '$1') || undefined;

/**
 * Path of Building (PoE2)'s folder. Where it's running from comes first, because that's where it saves imports. Then where
 * its installer put it, then the usual folders, so a copy from the zip or on another drive is found when it's open.
 */
export async function findPob(): Promise<string | undefined> {
  const listed = await output('tasklist.exe', ['/FI', `IMAGENAME eq ${EXE}`, '/NH', '/FO', 'CSV']);
  const running = listed.includes(EXE) ? (await output('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `(Get-CimInstance Win32_Process -Filter "Name='${EXE}'" | Select-Object -First 1).ExecutablePath`])).trim() : '';
  const installed: string[] = [];
  for (const root of ['HKCU\\Software', 'HKLM\\Software', 'HKLM\\Software\\WOW6432Node']) {
    const dir = installLocation(await output('reg.exe', ['query', `${root}\\${UNINSTALL_KEY}`, '/v', 'InstallLocation']));
    if (dir) installed.push(dir);
  }
  const { LOCALAPPDATA, ProgramFiles, 'ProgramFiles(x86)': ProgramFilesX86 } = process.env;
  const usual = [LOCALAPPDATA && path.join(LOCALAPPDATA, 'Programs'), ProgramFiles, ProgramFilesX86]
    .filter((d): d is string => !!d).map((d) => path.join(d, 'Path of Building Community (PoE2)'));
  return [running && path.dirname(running), ...installed, defaultPobDir(), ...usual].find((d) => d && isPob(d)) || undefined;
}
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
  /** Tests can say where PoB is, instead of looking. */
  findPob?: () => Promise<string | undefined>;
  /** The character being played, from the game's log. */
  playing?: () => Playing | undefined;
}) {
  const savedChar = path.join(options.dataDir, 'character.json');
  /** What PoB works out: the saved character at the level the game's log says it is now. */
  const runChar = path.join(options.dataDir, 'character-run.json');
  const savedSheet = path.join(options.dataDir, 'character-sheet.json');
  /** Items equipped in Toolbelt since the last import ("I equipped this"). */
  const equippedFile = path.join(options.dataDir, 'equipped.json');
  let equipped: Equipped | undefined;
  try { equipped = JSON.parse(fs.readFileSync(equippedFile, 'utf8')) as Equipped; } catch { /* none */ }
  let state: CharacterState = { working: false };
  try {
    state.sheet = JSON.parse(fs.readFileSync(savedSheet, 'utf8')) as CharacterSheet;
    // Sheets saved by older versions lack some of the gear's details, which come straight from GGG's data.
    const char = JSON.parse(fs.readFileSync(savedChar, 'utf8')).character;
    const current = equipped && equipped.name === char?.name && equipped.importedAt === fs.statSync(savedChar).mtimeMs ? equipped : undefined;
    if (char?.equipment) state.sheet.gear = withEquipped(readGear(char.equipment), current);
  } catch { /* nothing imported yet */ }
  let watching: string | undefined;
  /** The character and level last worked out because the game's log said so. */
  let levelTried = '';
  let lastText = '';
  let again = false;

  const publish = (patch: Partial<CharacterState>) => {
    state = { ...state, ...patch };
    options.send(state);
  };
  const responseFile = () => options.responseFile ?? (state.pobDir ? path.join(state.pobDir, RESPONSE) : undefined);

  /** The level to work the character out at: the game's, when it has levelled up since the import. */
  const levelNow = (char: any) => {
    const playing = options.playing?.();
    return playing && playing.name === char?.name && playing.level > (char?.level ?? 0) ? playing.level : char?.level;
  };
  /** The items equipped in Toolbelt, if they were equipped on this import of this character. */
  const equippedOn = (char: any, importedAt: number) =>
    (equipped && equipped.name === char?.name && equipped.importedAt === importedAt && Object.keys(equipped.items).length ? equipped : undefined);
  const importedAtNow = async () => (await fs.promises.stat(savedChar)).mtimeMs;
  async function writeRunChar(char: any) {
    const items = equippedOn(char, await importedAtNow().catch(() => 0))?.items ?? {};
    const equip = Object.fromEntries(Object.entries(items).map(([slot, { text }]) => [slot, text]));
    await fs.promises.writeFile(runChar, JSON.stringify({ character: { ...char, level: levelNow(char) }, toolbelt: { equip } }));
  }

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
    const importedLevel = char?.level;
    await writeRunChar(char);
    const resultFile = path.join(options.dataDir, 'pob-result.json');
    await fs.promises.rm(resultFile, { force: true });
    const problem = await new Promise<string | undefined>((done) => {
      const child = spawn(path.join(luaDir(), 'luajit.exe'), [path.join(luaDir(), 'character.lua'), runChar, resultFile], {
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
        const importedAt = await importedAtNow();
        const sheet = makeSheet(char, result, importedAt, Date.now(), importedLevel);
        const items = equippedOn(char, importedAt)?.items;
        if (items) {
          sheet.gear = withEquipped(sheet.gear, equippedOn(char, importedAt));
          sheet.equipped = Object.fromEntries(Object.entries(items).map(([slot, { at }]) => [slot, at]));
        }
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
    const child = spawn(path.join(luaDir(), 'luajit.exe'), [path.join(luaDir(), 'character.lua'), runChar, '-', 'serve'], {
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

  const currentSkill = (sheet: CharacterSheet) =>
    mainSkill(sheet.skills.filter((s) => damageOf(s) > 0), options.mainSkills()[sheet.character.name]);

  /**
   * Sends one request to PoB, loaded with the character, with the main skill's group and part. Answers { error } when
   * there's no character, PoB can't load it, or it takes longer than `ms`.
   */
  async function request<T extends { error?: string }>(payload: Record<string, unknown>, ms: number, slow: string): Promise<T> {
    const sheet = state.sheet;
    const dir = state.pobDir;
    if (!dir || !sheet) return { error: 'Import your character in Path of Building first.' } as T;
    if (!fs.existsSync(savedChar)) return { error: 'Import your character in Path of Building again.' } as T;
    if (!fs.existsSync(runChar)) {
      try { await writeRunChar(JSON.parse(await fs.promises.readFile(savedChar, 'utf8')).character); } catch { /* reported by PoB */ }
    }
    const skill = currentSkill(sheet);
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stopComparing, COMPARE_IDLE);
    server ??= startComparing(dir);
    const s = server;
    const problem = await s.ready;
    if (problem) {
      stopComparing();
      return { error: problem } as T;
    }
    const id = ++requestId;
    return new Promise<T>((done) => {
      const timer = setTimeout(() => { s.waiting.delete(id); done({ error: slow } as T); }, ms);
      s.waiting.set(id, (r) => { clearTimeout(timer); done(r as T); });
      s.child.stdin!.write(`${JSON.stringify({ ...payload, id, group: skill?.group, part: skill?.part })}\n`);
    });
  }

  /** How the item would change the character in each slot it fits. */
  async function compare(text: string): Promise<Comparison> {
    const answer = await request<PobCompare>({ text }, 20_000, 'Path of Building took too long to compare this item.');
    return judge(answer, state.sheet && currentSkill(state.sheet)?.name);
  }

  /** The mods of the item in a slot, as GGG's data names them, for PoB to find in its own mod data. */
  async function affixesIn(slot: string) {
    const char = JSON.parse(await fs.promises.readFile(savedChar, 'utf8')).character;
    // An item equipped in Toolbelt has no mod ids from GGG. PoB works them out from its lines.
    if (equippedOn(char, await importedAtNow())?.items[slot]) return [];
    const item = (char?.equipment ?? []).find((e: any) => e.inventoryId === slot);
    return item ? affixRefs(item) : undefined;
  }

  /** Puts an item, as the game copied it, in a slot of Toolbelt's copy of the character, or takes it out again. */
  async function equip(slot: string, text: string | undefined) {
    if (!EQUIP_SLOTS.includes(slot)) throw new Error('Not allowed');
    let char: any;
    try {
      char = JSON.parse(await fs.promises.readFile(savedChar, 'utf8')).character;
    } catch {
      throw new Error('Import your character in Path of Building first.');
    }
    const importedAt = await importedAtNow();
    const items = { ...(equippedOn(char, importedAt)?.items ?? {}) };
    if (text) items[slot] = { text, at: Date.now() }; else delete items[slot];
    equipped = { name: char.name, importedAt, items };
    await fs.promises.writeFile(equippedFile, JSON.stringify(equipped));
    stopComparing();
    await calculate();
  }

  /** The item in a slot: its mods with their tier and roll, and the mods its base can roll. */
  async function itemMods(slot: string): Promise<ItemMods | { error: string }> {
    const mods = await affixesIn(slot).catch(() => undefined);
    if (!mods) return { error: 'There\'s no item in that slot.' };
    return request<ItemMods>({ kind: 'mods', slot, mods }, 20_000, 'Path of Building took too long to read this item.');
  }

  /** The character's numbers with the item in a slot changed in each of these ways. */
  async function tryItem(slot: string, edits: Edit[]): Promise<Tried> {
    const mods = await affixesIn(slot).catch(() => undefined);
    if (!mods) return { error: 'There\'s no item in that slot.' };
    // PoB counts from 1.
    const variants = edits.map((e) => ({
      ...(e.remove?.length && { remove: e.remove.map((i) => i + 1) }),
      ...(e.set?.length && { set: e.set.map((x) => ({ ...x, i: x.i + 1 })) }),
      ...(e.add?.length && { add: e.add }),
      ...(e.lines && { lines: true }),
    }));
    return request<Tried>({ kind: 'try', slot, mods, variants }, 20_000 + edits.length * 250, 'Path of Building took too long to work this out.');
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
    if (!data?.character?.equipment) {
      // After signing in, PoB fetches the character list. The character itself comes with Items and Skills.
      if (Array.isArray(data?.characters) && !state.sheet) {
        publish({ hint: 'Path of Building is signed in. Now choose your character there and press Items and Skills.' });
      }
      return;
    }
    let saved = '';
    try { saved = await fs.promises.readFile(savedChar, 'utf8'); } catch { /* first one */ }
    if (saved === text && state.sheet) return;
    await fs.promises.mkdir(options.dataDir, { recursive: true });
    await fs.promises.writeFile(savedChar, text);
    // A new import has the gear as it is in game, so what was equipped in Toolbelt goes.
    if (equipped) {
      equipped = undefined;
      await fs.promises.rm(equippedFile, { force: true });
    }
    await calculate();
  }

  let starts = 0;
  async function start() {
    const run = ++starts;
    const chosen = options.chosenDir().trim();
    const dir = chosen || await (options.findPob ?? findPob)();
    if (run !== starts) return; // started again meanwhile
    if (watching) fs.unwatchFile(watching);
    watching = undefined;
    stopComparing();
    lastText = '';
    if (!dir || !isPob(dir)) {
      publish({
        pobDir: undefined, hint: undefined,
        problem: chosen ? 'There\'s no Path of Building (PoE2) in that folder. Press Find it and pick Path of Building-PoE2.exe.'
          : 'Couldn\'t find Path of Building (PoE2). Install it, or if you have it, open it or press Find it below.',
      });
      return;
    }
    publish({ pobDir: dir, problem: undefined });
    watching = responseFile()!;
    fs.watchFile(watching, { interval: 500 }, () => void check());
    await check();
    // A new PoB version can change the numbers, so work the saved character out again.
    if (state.sheet && state.sheet.pob !== pobVersion(dir) && !state.working) await calculate();
    else if (!state.sheet) await calculate();
  }

  return {
    state: () => state,
    start,
    /**
     * Before there's a character, looks for PoB again each time the tab is shown: it may have just been installed, or
     * opened from a folder Toolbelt didn't know.
     */
    async findAgain() {
      if (state.sheet || state.working || options.chosenDir().trim()) return state;
      const dir = await (options.findPob ?? findPob)();
      if (dir && dir !== state.pobDir) await start();
      else if (dir) await check();
      return state;
    },
    refresh: () => calculate(),
    compare,
    equip,
    itemMods,
    tryItem,
    /** The game's log says the character levelled up: work it out again at the new level, once for each level. */
    levelChanged() {
      const sheet = state.sheet;
      const playing = options.playing?.();
      if (!sheet || !playing || playing.name !== sheet.character.name || playing.level <= (sheet.character.level ?? 0)) return;
      const key = `${playing.name}|${playing.level}`;
      if (key === levelTried) return;
      levelTried = key;
      void calculate();
    },
    stop: stopComparing,
    /** Opens Path of Building, or brings it to the front if it's open already. */
    async openPob() {
      if (!state.pobDir) throw new Error('Path of Building (PoE2) wasn\'t found.');
      const listed = await output('tasklist.exe', ['/FI', `IMAGENAME eq ${EXE}`, '/NH', '/FO', 'CSV']);
      const pid = /"[^"]+","(\d+)"/.exec(listed.includes(EXE) ? listed : '')?.[1];
      if (pid) {
        await output('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(New-Object -ComObject WScript.Shell).AppActivate(${pid}) | Out-Null`]);
        return;
      }
      const problem = await shell.openPath(path.join(state.pobDir, EXE));
      if (problem) throw new Error(`Windows couldn't open Path of Building. ${problem}`);
    },
  };
}
